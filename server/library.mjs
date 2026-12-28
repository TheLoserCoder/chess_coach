// The offline library: opening statistics, sample games and puzzles from the Lichess open database (CC0).
// scripts/build-library.py makes the packed file, library.db.br. Files in packs/ next to it add more games and puzzles
// of single openings, scripts/build-packs.py makes them. The trainer keeps both in data/packages.
import { createHash } from 'node:crypto';
import { existsSync } from 'node:fs';
import { mkdir, readFile, readdir, rename, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { brotliDecompress } from 'node:zlib';
import { Chess } from 'chess.js';
import { playUci, readFen, RequestError, splitMoves } from './chess.mjs';
import { analyse } from './stockfish.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
/** Change it together with addPacks, so that old copies are made again. */
const LAYOUT = '2';
const decompress = promisify(brotliDecompress);

/** The same function is in scripts/build-library.py. */
export function positionHash(fen) {
  const key = fen.split(' ').slice(0, 4).join(' ');
  return createHash('sha256').update(key).digest().readUIntBE(0, 6);
}

/** Games behind a list of moves in the packed form. */
const countGames = (moves) =>
  moves.split(';').reduce((sum, entry) => sum + entry.split(' ').slice(1).join('/').split('/').reduce((n, cell) => n + (Number(cell) || 0), 0), 0);

/** Adds packs to a freshly unpacked library. A position keeps the statistics that rest on more games. */
export function addPacks(db, texts) {
  const old = db.prepare('SELECT moves FROM positions WHERE hash = ?');
  const position = db.prepare('INSERT OR REPLACE INTO positions VALUES (?, ?)');
  const game = db.prepare('INSERT OR IGNORE INTO games VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)');
  const puzzle = db.prepare('INSERT OR IGNORE INTO puzzles VALUES (?, ?, ?, ?, ?, ?, ?)');
  const packs = {};
  db.exec('BEGIN');
  for (const text of texts) {
    for (const line of text.split('\n')) {
      const [kind, ...row] = line.split('\t');
      if (kind === 'M') packs[row[0]] = Number(row[1]);
      else if (kind === 'G') game.run(...row);
      else if (kind === 'Z') puzzle.run(...row);
      else if (kind === 'P') {
        const known = old.get(Number(row[0]));
        if (!known || countGames(known.moves) < Number(row[1])) position.run(Number(row[0]), row[2]);
      }
    }
  }
  const meta = db.prepare('INSERT OR REPLACE INTO meta VALUES (?, ?)');
  meta.run('packs', JSON.stringify(packs));
  for (const table of ['positions', 'games', 'puzzles']) meta.run(table, String(db.prepare(`SELECT count(*) AS n FROM ${table}`).get().n));
  // Has everything a search looks at, already in the order of the answer.
  db.exec('CREATE INDEX puzzles_search ON puzzles (rating, id, openings, themes); DROP INDEX IF EXISTS puzzles_rating');
  db.exec('COMMIT');
}

/** Unpacks the library next to the player's data. The name depends on the content, so an update replaces it. */
async function unpack(folder, source) {
  const packed = path.join(source, 'library.db.br');
  const packFolder = path.join(source, 'packs');
  if (!existsSync(packed)) throw new RequestError('База партий и задач ещё не загружена. Для этого один раз нужен интернет', 409);
  const names = (await readdir(packFolder).catch(() => [])).filter((name) => name.endsWith('.txt.br')).sort();
  const [data, ...packs] = await Promise.all([packed, ...names.map((name) => path.join(packFolder, name))].map((file) => readFile(file)));
  const hash = createHash('sha256').update(data);
  for (const pack of packs) hash.update(pack);
  hash.update(LAYOUT);
  const name = `library-${hash.digest('hex').slice(0, 12)}.db`;
  const file = path.join(folder, name);
  if (existsSync(file)) {
    await clean(folder, name);
    return file;
  }
  await mkdir(folder, { recursive: true });
  const part = `${file}.${process.pid}.part`;
  await writeFile(part, await decompress(data));
  const db = new DatabaseSync(part);
  // The file can always be made again, so there is no need to protect it from a power cut.
  db.exec('PRAGMA journal_mode = OFF; PRAGMA synchronous = OFF');
  addPacks(db, (await Promise.all(packs.map((pack) => decompress(pack)))).map(String));
  db.close();
  await rename(part, file);
  await clean(folder, name);
  return file;
}

/** Older libraries. One that is still open on Windows cannot be removed and goes the next time. */
async function clean(folder, name) {
  for (const old of await readdir(folder)) {
    if (/^library-[0-9a-f]{12}\.db$/.test(old) && old !== name) await rm(path.join(folder, old), { force: true }).catch(() => {});
  }
}

const open = async (folder, source) => createLibrary(new DatabaseSync(await unpack(folder, source), { readOnly: true }));
let opening;
/** `source` holds the packed files. */
export function openLibrary(folder = path.join(root, 'data'), source = path.resolve(process.env.COACH_LESSONS ?? path.join(root, 'lessons'))) {
  opening ??= open(folder, source).catch((error) => {
    opening = undefined;
    throw error;
  });
  return opening;
}
/** After new games and puzzles were loaded. Until they are unpacked the library before them answers. */
export async function renewLibrary(folder, source) {
  const fresh = await open(folder, source);
  opening = Promise.resolve(fresh);
}

/** How much harder than the player's rating the long puzzles are. */
const HARDER = 250;
/** The climb starts a little above the rating, and each step adds some more. */
const START = 100;
const STEP = 50;
const limited = (value, high, otherwise) => Math.min(high, Math.max(1, Math.trunc(Number(value)) || otherwise));
const offsetOf = (value) => Math.max(0, Math.trunc(Number(value)) || 0);
const like = (text) => text.replace(/[\\%_]/g, '\\$&');
/** Lichess writes tags as Italian_Game_Two_Knights_Defense and Grunfeld_Defense. */
const tagOf = (name) => `%${like(name.normalize('NFD').replace(/[\p{M}'’:,.]/gu, '').trim().replace(/\s+/g, '_'))}%`;

/** Follows the only good moves from `fen`. Null if there is no clear single solution. */
async function solve(fen, depth) {
  const chess = new Chess(fen);
  const solution = [];
  let score = null;
  while (solution.length < 7 && !chess.isGameOver()) {
    const white = chess.turn() === 'w';
    const [best, second] = (await analyse({ fen: chess.fen(), depth, lines: 2 })).lines;
    const own = (line) => (white ? line.win : 100 - line.win);
    if (own(best) < 75 || (second && own(best) - own(second) < 20)) break;
    score ??= best.score;
    if (solution.length) solution.push(chess.history().at(-1));
    solution.push(chess.move(best.san[0]).san);
    if (!best.san[1]) break;
    chess.move(best.san[1]);
  }
  return solution.length ? { solution, score } : null;
}

function createLibrary(db) {
  const all = (sql, ...args) => db.prepare(sql).all(...args);
  const meta = Object.fromEntries(all('SELECT * FROM meta').map(({ key, value }) => [key, JSON.parse(value)]));
  const bands = [...meta.bands, null].map((to, id) => ({ id, from: meta.bands[id - 1] ?? 0, to }));

  const readBand = (value) => {
    if (value === undefined || value === null || value === '') return null;
    const band = Number(value);
    if (!bands[band]) throw new RequestError(`band: от 0 до ${bands.length - 1}, список в GET /api/library`);
    return band;
  };

  /** Moves people played here, the most common first. */
  function moves(fen, band) {
    const [row] = all('SELECT moves FROM positions WHERE hash = ?', positionHash(fen));
    if (!row) return [];
    const list = row.moves.split(';').map((entry) => {
      const [san, ...cells] = entry.split(' ');
      const sum = [0, 0, 0];
      cells.forEach((cell, i) => {
        if (cell !== '-' && (band === null || band === i)) cell.split('/').forEach((n, k) => (sum[k] += Number(n)));
      });
      return { san, games: sum[0] + sum[1] + sum[2], white: sum[0], draws: sum[1], black: sum[2] };
    });
    const total = list.reduce((n, move) => n + move.games, 0);
    return list
      .filter((move) => move.games)
      .sort((a, b) => b.games - a.games)
      .map((move) => ({ ...move, uci: new Chess(fen).move(move.san).lan, share: Math.round((1000 * move.games) / total) / 10 }));
  }

  const nameOf = (fen) => all('SELECT eco, name FROM openings WHERE hash = ? ORDER BY length(name) DESC LIMIT 1', positionHash(fen))[0];

  function position({ fen, moves: played, band }) {
    const chess = readFen(fen);
    let name = nameOf(chess.fen());
    for (const san of splitMoves(played)) {
      try {
        chess.move(san);
      } catch {
        throw new RequestError(`Ход ${san} невозможен после ${chess.history().join(' ') || 'начала'}`);
      }
      name = nameOf(chess.fen()) ?? name;
    }
    const list = moves(chess.fen(), readBand(band));
    return { fen: chess.fen(), opening: name ? { ...name } : null, games: list.reduce((n, move) => n + move.games, 0), moves: list };
  }

  /** `moves` is the start of the game, `winner` is white or black. */
  function games({ opening: name = '', moves: start, band, winner, maxPlies, limit, offset }) {
    const where = ['1'];
    const args = [];
    const add = (sql, value) => {
      where.push(sql);
      args.push(value);
    };
    // Names are matched in the index, so only the games of this opening are read.
    if (name) add(`opening IN (SELECT DISTINCT opening FROM games WHERE opening LIKE ? ESCAPE '\\')`, `%${like(name)}%`);
    const line = splitMoves(start).join(' ');
    if (line) add(`moves || ' ' LIKE ? ESCAPE '\\'`, `${like(line)} %`);
    if (readBand(band) !== null) add('band = ?', readBand(band));
    if (winner) add('result = ?', winner === 'white' ? '1-0' : '0-1');
    if (Number(maxPlies)) add('plies <= ?', Number(maxPlies));
    return all(
      `SELECT * FROM games WHERE ${where.join(' AND ')} ORDER BY white + black DESC, id LIMIT ? OFFSET ?`,
      ...args, limited(limit, 100, 20), offsetOf(offset),
    ).map((game) => ({ ...game, url: `https://lichess.org/${game.id}` }));
  }

  return {
    about: () => ({ ...meta, bands }),

    position,

    openings: ({ q = '', limit, offset }) =>
      all(
        `SELECT eco, name, moves, games FROM openings WHERE name LIKE ? ESCAPE '\\' OR eco = ? ORDER BY games DESC, name, moves LIMIT ? OFFSET ?`,
        `%${like(q)}%`, q.toUpperCase(), limited(limit, 200, 50), offsetOf(offset),
      ),

    games,

    puzzles({ id, opening: name, theme, min, max, side, limit, offset }) {
      // Puzzles found by the engine have no rating and are stored with 0.
      // The plus signs make SQLite walk the index in order and stop at the limit instead of sorting everything.
      const where = ['(+rating = 0 OR +rating BETWEEN ? AND ?)'];
      const args = [Number(min) || 0, Number(max) || 9999];
      const add = (sql, value) => {
        where.push(sql);
        args.push(value);
      };
      if (id) add('id = ?', id);
      if (name) add(`openings LIKE ? ESCAPE '\\'`, tagOf(name));
      if (theme) add(`' ' || themes || ' ' LIKE ? ESCAPE '\\'`, `% ${like(theme)} %`);
      // The stored position is one move earlier, so the other side is to move there.
      if (side) add('fen LIKE ?', `% ${side === 'white' ? 'b' : 'w'} %`);
      return all(
        `SELECT * FROM puzzles ${id ? '' : 'INDEXED BY puzzles_search'} WHERE ${where.join(' AND ')} ORDER BY rating, id LIMIT ? OFFSET ?`,
        ...args, limited(limit, 200, 20), offsetOf(offset),
      ).map(({ game, fen, moves: line, themes, openings, rating, ...puzzle }) => {
        const chess = new Chess(fen);
        const [first, ...solution] = line.split(' ');
        const before = playUci(chess, first);
        return {
          ...puzzle,
          rating: rating || undefined,
          fen: chess.fen(),
          lastMove: before.san,
          side: chess.turn() === 'w' ? 'white' : 'black',
          solution: solution.map((uci) => playUci(chess, uci).san),
          themes: themes.split(' ').filter(Boolean),
          openings: openings.split(' ').filter(Boolean),
          url: rating ? `https://lichess.org/training/${puzzle.id}` : `https://lichess.org/${game}`,
          game: `https://lichess.org/${game}`,
        };
      });
    },

    /**
     * One puzzle at random, a new one if there is any. In an opening the solver takes `side` when it is given.
     * `hard`: four moves of the player or more, above the rating. `level` is a step of the climb from middling to hard
     * puzzles, starting with 0.
     */
    randomPuzzle({ opening: name, theme, side, hard, level, rating, known = new Set() }) {
      const step = Math.min(12, Math.max(0, Math.trunc(Number(level)) || 0));
      const length = hard ? 'veryLong' : level === undefined ? '' : step < 3 ? 'short' : step < 8 ? 'long' : 'veryLong';
      const around = (Number(rating) || 1100) + (hard ? HARDER : length ? START + STEP * step : 0);
      const pick = (span) => {
        const where = [name ? '(+rating = 0 OR +rating BETWEEN ? AND ?)' : 'rating BETWEEN ? AND ?'];
        const args = [around - span, around + span];
        if (name) {
          where.push(`openings LIKE ? ESCAPE '\\'`);
          args.push(tagOf(name));
        }
        for (const tag of [theme, length].filter(Boolean)) {
          where.push(`' ' || themes || ' ' LIKE ? ESCAPE '\\'`);
          args.push(`% ${like(tag)} %`);
        }
        return all(`SELECT id FROM puzzles INDEXED BY puzzles_search WHERE ${where.join(' AND ')} ORDER BY random() LIMIT 1000`, ...args);
      };
      // The side is not in the index, so it is looked up one puzzle at a time. The stored position is one move earlier.
      const fits = ({ id }) => !side || all('SELECT fen FROM puzzles WHERE id = ?', id)[0].fen.split(' ')[1] === (side === 'white' ? 'b' : 'w');
      let old;
      for (const span of [150, 400, 3000]) {
        const list = pick(span);
        const fresh = list.find((row) => !known.has(row.id) && fits(row));
        if (fresh) return this.puzzles({ id: fresh.id })[0];
        old ??= list.find(fits);
      }
      if (old) return this.puzzles({ id: old.id })[0];
      // Long puzzles are rare: a variation without any takes those of its opening.
      const cut = length && name ? Math.max(name.lastIndexOf(','), name.lastIndexOf(':')) : -1;
      if (cut > 0) return this.randomPuzzle({ opening: name.slice(0, cut), theme, side, hard, level, rating, known });
      // Some openings have puzzles for one side only.
      if (side) return this.randomPuzzle({ opening: name, theme, hard, level, rating, known });
      return length && !hard ? this.randomPuzzle({ opening: name, theme, rating: around, known }) : null;
    },

    /** Looks for tactics in the library games themselves, for openings without ready puzzles. */
    async mine({ opening: name, moves: start, band, side, count, offset, depth }) {
      const line = splitMoves(start);
      if (!name && !line.length) throw new RequestError('Нужен opening или moves');
      if (side && !['white', 'black'].includes(side)) throw new RequestError('side: white или black');
      const list = games({ opening: name, moves: line, band, winner: side, limit: limited(count, 30, 10), offset });
      const found = [];
      const seen = new Set();
      for (const game of list) {
        const chess = new Chess();
        let skip = Math.max(6, line.length);
        for (const [ply, san] of game.moves.split(' ').entries()) {
          const last = chess.move(san);
          const turn = chess.turn() === 'w' ? 'white' : 'black';
          if (ply < skip || (side && side !== turn) || chess.isGameOver()) continue;
          const fen = chess.fen();
          // A quick look at every position, a careful one only where something is going on.
          const quick = await solve(fen, 8);
          if (!quick) continue;
          // Taking back a piece is not a puzzle.
          if (last.captured && new Chess(fen).move(quick.solution[0]).to === last.to) continue;
          const puzzle = await solve(fen, limited(depth, 22, 16));
          if (!puzzle) continue;
          // Games often share a position; look further in this one, after the known combination.
          if (seen.has(fen)) {
            skip = ply + puzzle.solution.length + 1;
            continue;
          }
          seen.add(fen);
          const played = game.moves.split(' ')[ply + 1] ?? null;
          found.push({ fen, side: turn, lastMove: last.san, ...puzzle, played, opening: game.opening, band: game.band, source: `${game.url}#${ply + 1}` });
          break;
        }
      }
      return { games: list.length, puzzles: found };
    },

    /** Popular human moves that the engine dislikes: the best places for a trap. */
    async traps({ fen, moves: played, band, depth, top }) {
      const here = position({ fen, moves: played, band });
      const popular = here.moves.slice(0, limited(top, 12, 8));
      if (!popular.length) return { ...here, best: null, moves: [] };
      const sign = here.fen.split(' ')[1] === 'w' ? 1 : -1;
      const best = (await analyse({ fen: here.fen, depth })).lines[0];
      const scored = [];
      for (const move of popular) {
        const [line] = (await analyse({ fen: here.fen, depth, moves: [move.san] })).lines;
        const loss = Math.max(0, Math.round(sign * (best.win - line.win) * 10) / 10);
        scored.push({ ...move, loss, score: line.score, punish: line.san.slice(1) });
      }
      return { ...here, best, moves: scored.sort((a, b) => b.loss * b.share - a.loss * a.share) };
    },
  };
}
