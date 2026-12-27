// Finds the learner's moves that say too little about their purpose, and puts written reasons into the courses.
// node tools/reasons.mjs list <course id> [...]      the moves to explain, with facts from the board and the engine
// node tools/reasons.mjs check <file> [...]          reads reasons (lines «key|text») and compares them with the board
// node tools/reasons.mjs put <file> [...]            the same, and writes them into the courses of the folder COACH_LESSONS (content without it)
// A key stands for a position and a move in it, so one text serves every line where the move occurs.
// SCOPE=main leaves only the lines to learn with their continuations, without the side lines and shown games.
// MAX=60 is the length below which a comment counts as too short, DEPTH=12 the depth of the engine (0 turns it off).
import { createHash } from 'node:crypto';
import { spawn } from 'node:child_process';
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createInterface } from 'node:readline';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { Chess } from 'chess.js';

const COURSES = process.env.COACH_LESSONS ? pathToFileURL(path.resolve(process.env.COACH_LESSONS, 'courses') + path.sep) : new URL('../content/courses/', import.meta.url);
const MAX = Number(process.env.MAX ?? 60);
const MAIN = process.env.SCOPE === 'main';
const DEPTH = Number(process.env.DEPTH ?? 12);
const NAMES = { p: 'пешка', n: 'конь', b: 'слон', r: 'ладья', q: 'ферзь', k: 'король' };
const WORDS = { кон: 'n', слон: 'b', ферз: 'q', ладь: 'r', ладей: 'r', корол: 'k', пеш: 'p' };

const position = (fen) => fen.split(' ').slice(0, 4).join(' ');
const keyOf = (fen, san) => createHash('sha1').update(`${position(fen)}|${san}`).digest('hex').slice(0, 7);
// A mate may be explained shorter: what gives it and why the king has no way out.
const isShort = (move) => (move.comment ?? '').length < (/#$/.test(move.san) ? 25 : MAX);
const load = (id) => JSON.parse(readFileSync(new URL(`${id}.json`, COURSES), 'utf8'));
const other = (color) => (color === 'w' ? 'b' : 'w');

/** Calls visit(move, fen before it, whether the learner makes it, whether it stands in a side line) for every move of a step. */
function eachMove(step, side, visit) {
  const walk = (moves, start, aside) => {
    let fen = start;
    for (const move of moves) {
      visit(move, fen, fen.split(' ')[1] === side, aside);
      for (const line of move.variations ?? []) walk(line, fen, true);
      fen = move.fen;
    }
    return fen;
  };
  const end = walk(step.moves, step.fen, false);
  if (step.next) walk(step.next, end, false);
}

function* linesOf(course) {
  for (const section of course.sections) for (const lesson of section.lessons) for (const step of lesson.steps) {
    if (step.type === 'line') yield { section, lesson, step, side: (step.play ?? step.orientation ?? 'white')[0] };
  }
}

/** What the move changes on the board: the pieces it starts to attack and to defend, the lines it opens for others. */
function facts(fen, san) {
  const before = new Chess(fen);
  const after = new Chess(fen);
  const move = after.move(san);
  const { color, to } = move;
  const named = ({ square, type }) => `${NAMES[type]} ${square}`;
  const pieces = after.board().flat().filter(Boolean);
  const mine = (piece) => after.attackers(piece.square, color);
  const had = (piece) => (before.get(piece.square) ? before.attackers(piece.square, color) : []);
  const parts = [];
  const list = (word, found) => found.length && parts.push(`${word}: ${found.map(named).join(', ')}`);
  const foes = pieces.filter((piece) => piece.color !== color);
  const friends = pieces.filter((piece) => piece.color === color && piece.type !== 'k' && piece.square !== to);
  list('бьёт', foes.filter((piece) => mine(piece).includes(to)));
  list('открыт удар на', foes.filter((piece) => mine(piece).some((from) => from !== to && !had(piece).includes(from))));
  list('защищает', friends.filter((piece) => mine(piece).includes(to)));
  list('без защиты и под боем', pieces.filter((piece) => piece.color === color && piece.type !== 'k' && after.attackers(piece.square, other(color)).length && !mine(piece).length));
  if (after.attackers(to, other(color)).length) parts.push('сам под боем');
  return parts.join('; ');
}

class Engine {
  constructor() {
    this.process = spawn(process.execPath, [fileURLToPath(new URL('../node_modules/stockfish/bin/stockfish-19-single.js', import.meta.url))]);
    createInterface({ input: this.process.stdout }).on('line', (line) => this.read?.(line));
  }

  /** The value for the side to move and the first moves of the best line. */
  search(fen, length) {
    return new Promise((done) => {
      let last = '';
      this.read = (line) => {
        if (/ pv /.test(line) && !/bound/.test(line)) last = line;
        if (!line.startsWith('bestmove')) return;
        const [, kind, value] = last.match(/score (cp|mate) (-?\d+)/) ?? [, 'cp', '0'];
        const chess = new Chess(fen);
        const moves = (last.split(' pv ')[1] ?? '').split(' ').filter(Boolean).slice(0, length).map((uci) => {
          const number = chess.turn() === 'w' ? `${chess.moveNumber()}.` : '';
          return number + chess.move(uci).san;
        });
        if (moves.length && fen.split(' ')[1] === 'b') moves[0] = `${fen.split(' ')[5]}...${moves[0]}`;
        done({ value: kind === 'mate' ? (value.startsWith('-') ? -100 : 100) : Number(value) / 100, moves });
      };
      this.process.stdin.write(`position fen ${fen}\ngo depth ${DEPTH}\n`);
    });
  }

  stop() { this.process.kill(); }
}

const show = (value) => (Math.abs(value) === 100 ? (value > 0 ? 'мат' : 'получаем мат') : `${value > 0 ? '+' : ''}${value.toFixed(1)}`);

async function engineNotes(engine, fen, move) {
  const best = await engine.search(fen, 1);
  if (new Chess(move.fen).isGameOver()) return '';
  const reply = await engine.search(move.fen, 6);
  const parts = [`оценка ${show(-reply.value)}`];
  if (best.moves[0]?.replace(/^\d+\.+/, '') !== move.san && best.value + reply.value > 0.5) parts.push(`лучше ${best.moves[0]} ${show(best.value)}`);
  parts.push(`дальше ${reply.moves.join(' ')}`);
  if (!new Chess(move.fen).inCheck()) {
    // The threat: the learner moves twice.
    const fields = move.fen.split(' ');
    const again = [fields[0], fields[1] === 'w' ? 'b' : 'w', fields[2], '-', '0', fields[5]].join(' ');
    const threat = await engine.search(again, 3);
    parts.push(`если соперник пропустит ход: ${show(threat.value)} ${threat.moves.join(' ')}`);
  }
  return parts.join(' | ');
}

const numbered = (fen, san) => `${fen.split(' ')[5]}${fen.split(' ')[1] === 'w' ? '.' : '...'}${san}`;

async function list(ids) {
  const engine = DEPTH > 0 && new Engine();
  const seen = new Set();
  for (const id of ids) {
    const course = load(id);
    console.log(`# ${id}: ${course.title}`);
    for (const { lesson, step, side } of linesOf(course)) {
      if (MAIN && !step.play) continue;
      const rows = [];
      let count = 0;
      eachMove(step, side, (move, fen, mine, aside) => {
        const key = keyOf(fen, move.san);
        const wanted = mine && !(MAIN && aside) && isShort(move) && !seen.has(key);
        if (wanted) { seen.add(key); count++; }
        rows.push({ move, fen, wanted, key });
      });
      if (!count) continue;
      console.log(`\n## ${lesson.title} / ${step.title ?? ''} [${step.id}], мы играем ${side === 'w' ? 'белыми' : 'чёрными'}`);
      let last;
      let quiet = [];
      for (const { move, fen, wanted, key } of rows) {
        // A step back in the tree or a long quiet part: the board is named again.
        if (fen !== last || (wanted && quiet.length > 4)) { quiet = []; if (wanted || fen !== last) quiet.push(`[${fen}]`); }
        last = move.fen;
        if (!wanted) { quiet.push(numbered(fen, move.san) + (move.comment ? ` {${move.comment.slice(0, 160)}}` : '')); continue; }
        if (quiet.length) console.log(quiet.slice(-5).join(' '));
        quiet = [];
        const notes = [facts(fen, move.san), engine && await engineNotes(engine, fen, move)].filter(Boolean).join(' | ');
        console.log(`${key} ${numbered(fen, move.san)}${move.comment ? ` {${move.comment}}` : ''} | ${notes}`);
      }
    }
  }
  engine && engine.stop();
}

/** Statements of a text that the board does not confirm. */
function doubts(fen, san, text) {
  const found = [];
  const before = new Chess(fen);
  const after = new Chess(fen);
  const { color } = after.move(san);
  const prose = text.replace(/\d+\.(\.\.)?\s*\S+(\s+(?:\d+\.(\.\.)?\s*)?(?:O-O|[KQRBN]?[a-h]?[1-8]?x?[a-h][1-8])\S*)*/g, ' ');
  for (const [, word, square] of prose.matchAll(/(кон|слон|ферз|ладь|ладей|корол|пеш)[а-яё]* ([a-h][1-8])/gi)) {
    const type = WORDS[word.toLowerCase()];
    if (![before, after].some((board) => board.get(square)?.type === type)) found.push(`нет: ${word}… ${square}`);
  }
  for (const [phrase] of prose.matchAll(/(?:бь[её]т|бь[её]м|нападает|нападаем|нападением|под боем|под ударом)[^.:;]*/gi)) {
    for (const [square] of phrase.matchAll(/\b[a-h][1-8]\b/g)) {
      const piece = after.get(square);
      if (!after.attackers(square, color).length && !after.attackers(square, other(color)).length) found.push(`не бито ${square}`);
      else if (piece && piece.color !== color && !after.attackers(square, color).length) found.push(`мы не бьём ${square}`);
    }
  }
  // Numbered moves are played on: each one in the line where its number fits.
  const path = [after];
  const base = after.moveNumber() * 2 + (after.turn() === 'b' ? 1 : 0);
  const pattern = /(?:(\d+)(\.\.\.|\.)\s*)?((?:O-O-O|O-O|[KQRBN]?[a-h]?[1-8]?x?[a-h][1-8](?:=[QRBN])?)[+#]?)(?![\wа-яё])/g;
  let end = -1;
  for (const match of text.matchAll(pattern)) {
    const [whole, number, dots, name] = match;
    let at;
    if (number) at = Number(number) * 2 + (dots === '...' ? 1 : 0) - base;
    else if (end >= 0 && /^\s*$/.test(text.slice(end, match.index))) at = path.length - 1;
    else { end = -1; continue; }
    if (at < 0) { end = -1; continue; }
    if (at >= path.length) { found.push(`не сыграть ${whole}`); end = -1; continue; }
    path.length = at + 1;
    const board = new Chess(path[at].fen());
    try { board.move(name); } catch { found.push(`не сыграть ${whole}`); end = -1; continue; }
    if (/#$/.test(name) !== board.isCheckmate()) found.push(`${whole}: ${board.isCheckmate() ? 'это мат' : 'это не мат'}`);
    path.push(board);
    end = match.index + whole.length;
  }
  if (/(^|[^а-яё])мат([^а-яё]|$)/i.test(text) && !text.includes('#') && !/гроз|мата|матом/.test(text) && !after.isCheckmate()) found.push('мат без хода');
  return found;
}

function readReasons(files) {
  const reasons = new Map();
  for (const file of files) for (const line of readFileSync(file, 'utf8').split(/\r?\n/)) {
    const match = line.match(/^([0-9a-f]{7})\|(.+)$/);
    if (match) { if (match[2].trim() !== '=') reasons.set(match[1], match[2].trim()); }
    else if (line.trim() && !line.startsWith('#')) console.log(`Непонятная строка: ${line}`);
  }
  return reasons;
}

function apply(files, write) {
  const reasons = readReasons(files);
  const used = new Set();
  let moves = 0;
  for (const name of readdirSync(COURSES).filter((file) => file.endsWith('.json'))) {
    const url = new URL(name, COURSES);
    const raw = readFileSync(url, 'utf8');
    const course = JSON.parse(raw);
    let changed = false;
    for (const { step, side } of linesOf(course)) eachMove(step, side, (move, fen, mine) => {
      const key = keyOf(fen, move.san);
      if (!mine || !reasons.has(key)) return;
      const text = reasons.get(key);
      if (!used.has(key)) {
        used.add(key);
        const found = doubts(fen, move.san, text);
        if (found.length) console.log(`${key} ${numbered(fen, move.san)} ${found.join(', ')} | ${text} | ${fen}`);
      }
      if (!isShort(move) || move.comment === text) return;
      move.comment = text;
      changed = true;
      moves++;
    });
    if (!write || !changed) continue;
    const indent = raw.match(/^\{\n( +)/)?.[1].length;
    writeFileSync(url, JSON.stringify(course, null, indent) + (raw.endsWith('\n') ? '\n' : ''));
  }
  for (const key of reasons.keys()) if (!used.has(key)) console.log(`${key}: такого хода нет`);
  console.log(`Текстов: ${reasons.size}, ходов ${write ? 'дополнено' : 'будет дополнено'}: ${moves}`);
}

const [command, ...rest] = process.argv.slice(2);
if (command === 'list' && rest.length) await list(rest);
else if ((command === 'check' || command === 'put') && rest.length) apply(rest, command === 'put');
else {
  console.error('Usage: node tools/reasons.mjs list <course id>... | check <file>... | put <file>...');
  process.exitCode = 1;
}
