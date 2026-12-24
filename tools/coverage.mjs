// Shows which share of the opponent's real replies a course answers.
// node tools/coverage.mjs <course id> "<moves to the start of the opening>" [bands] [fewest games] [white|black]
// The last one is the side that learns, for a course with both; by default the course's own.
// Needs a running trainer (TRAINER_URL, http://localhost:4173 by default) with the library loaded.
import { Chess } from 'chess.js';

const [id, opening = '', bands = '0,1', fewest = '15', chosen] = process.argv.slice(2);
if (!id) {
  console.error('Usage: node tools/coverage.mjs <course id> "<opening moves>" [bands] [fewest games] [white|black]');
  process.exit(1);
}
const server = process.env.TRAINER_URL ?? 'http://localhost:4173';
const get = async (path) => {
  const response = await fetch(`${server}/api/${path}`);
  if (!response.ok) throw new Error(`${path}: ${response.status}`);
  return response.json();
};
const keyOf = (fen) => fen.split(' ').slice(0, 4).join(' ');

const course = await get(`courses/${id}`);
const learner = chosen ?? course.side;
if (learner === 'both') throw new Error('Name the side: white or black');
const mine = learner === 'white' ? 'w' : 'b';

/** Position -> moves the course plays in it. */
const book = new Map();
const add = (moves, start) => {
  let before = start;
  for (const move of moves) {
    const key = keyOf(before);
    book.set(key, (book.get(key) ?? new Set()).add(move.san));
    for (const side of move.variations ?? []) add(side, before);
    before = move.fen;
  }
};
for (const section of course.sections) {
  // Annotated games show moves, they do not teach the answers.
  if (section.kind === 'games' || (section.side ?? course.side) !== learner) continue;
  for (const lesson of section.lessons) for (const step of lesson.steps) if (step.type === 'line') add([...step.moves, ...(step.next ?? [])], step.fen);
}

const seen = new Set();
const rows = [];
async function walk(path) {
  const chess = new Chess();
  for (const san of path) chess.move(san);
  const key = keyOf(chess.fen());
  const known = book.get(key);
  if (!known || seen.has(key)) return;
  seen.add(key);
  if (chess.turn() !== mine) {
    const replies = new Map();
    for (const band of bands.split(',')) {
      const { moves = [] } = await get(`library/position?band=${band}&moves=${encodeURIComponent(path.join(' '))}`);
      for (const { san, games } of moves) replies.set(san, (replies.get(san) ?? 0) + games);
    }
    const total = [...replies.values()].reduce((sum, games) => sum + games, 0);
    if (total >= Number(fewest)) {
      // A move that leads to another line of the course is answered too.
      const answered = ([san]) => {
        const after = new Chess(chess.fen());
        after.move(san);
        return known.has(san) || book.has(keyOf(after.fen()));
      };
      const missing = [...replies].filter((reply) => !answered(reply)).sort((a, b) => b[1] - a[1]);
      const lost = missing.reduce((sum, [, games]) => sum + games, 0);
      rows.push({ path, total, share: 1 - lost / total, missing: missing.slice(0, 4).map(([san, games]) => `${san} ${Math.round((100 * games) / total)}%`) });
    }
  }
  for (const san of known) await walk([...path, san]);
}
await walk(opening.split(/\s+/).filter(Boolean));

const games = rows.reduce((sum, row) => sum + row.total, 0);
const percent = (share) => `${(100 * share).toFixed(0)}%`;
console.log(`${course.title}: ${percent(rows.reduce((sum, row) => sum + row.share * row.total, 0) / games)} of replies in ${rows.length} positions`);
for (const row of rows.sort((a, b) => b.total - a.total)) {
  console.log(percent(row.share).padStart(4), String(row.total).padStart(6), row.path.slice(-8).join(' '), row.missing.length ? `| ${row.missing.join(', ')}` : '');
}
