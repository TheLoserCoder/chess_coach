// The offline library: opening statistics, sample games and puzzles from the Lichess open database (CC0).
// The packed file is in content/, scripts/build-library.py makes it.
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
const packed = path.join(root, 'content', 'library.db.br');

/** The same function is in scripts/build-library.py. */
export function positionHash(fen) {
  const key = fen.split(' ').slice(0, 4).join(' ');
  return createHash('sha256').update(key).digest().readUIntBE(0, 6);
}

/** Unpacks the library next to the player's data. The name depends on the content, so an update replaces it. */
async function unpack(folder) {
  const data = await readFile(packed);
  const name = `library-${createHash('sha256').update(data).digest('hex').slice(0, 12)}.db`;
  const file = path.join(folder, name);
  if (existsSync(file)) return file;
  await mkdir(folder, { recursive: true });
  const part = `${file}.${process.pid}.part`;
  await writeFile(part, await promisify(brotliDecompress)(data));
  await rename(part, file);
  for (const old of await readdir(folder)) {
    if (/^library-[0-9a-f]{12}\.db$/.test(old) && old !== name) await rm(path.join(folder, old), { force: true }).catch(() => {});
  }
  return file;
}

let opening;
export function openLibrary(folder = path.join(root, 'data')) {
  opening ??= unpack(folder)
    .then((file) => createLibrary(new DatabaseSync(file, { readOnly: true })))
    .catch((error) => {
      opening = undefined;
      throw error;
    });
  return opening;
}

const limited = (value, high, otherwise) => Math.min(high, Math.max(1, Math.trunc(Number(value)) || otherwise));
const offsetOf = (value) => Math.max(0, Math.trunc(Number(value)) || 0);
const like = (text) => text.replace(/[\\%_]/g, '\\$&');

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
    const where = [`opening LIKE ? ESCAPE '\\'`];
    const args = [`%${like(name)}%`];
    const add = (sql, value) => {
      where.push(sql);
      args.push(value);
    };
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
      const where = ['rating BETWEEN ? AND ?'];
      const args = [Number(min) || 0, Number(max) || 9999];
      const add = (sql, value) => {
        where.push(sql);
        args.push(value);
      };
      if (id) add('id = ?', id);
      // Lichess writes tags as Italian_Game_Two_Knights_Defense.
      if (name) add(`openings LIKE ? ESCAPE '\\'`, `%${like(name.replace(/['’:,.]/g, '').trim().replace(/\s+/g, '_'))}%`);
      if (theme) add(`' ' || themes || ' ' LIKE ? ESCAPE '\\'`, `% ${like(theme)} %`);
      // The stored position is one move earlier, so the other side is to move there.
      if (side) add('fen LIKE ?', `% ${side === 'white' ? 'b' : 'w'} %`);
      return all(
        `SELECT * FROM puzzles WHERE ${where.join(' AND ')} ORDER BY rating, id LIMIT ? OFFSET ?`,
        ...args, limited(limit, 200, 20), offsetOf(offset),
      ).map(({ game, fen, moves: line, themes, openings, ...puzzle }) => {
        const chess = new Chess(fen);
        const [first, ...solution] = line.split(' ');
        const before = playUci(chess, first);
        return {
          ...puzzle,
          fen: chess.fen(),
          lastMove: before.san,
          side: chess.turn() === 'w' ? 'white' : 'black',
          solution: solution.map((uci) => playUci(chess, uci).san),
          themes: themes.split(' ').filter(Boolean),
          openings: openings.split(' ').filter(Boolean),
          url: `https://lichess.org/training/${puzzle.id}`,
          game: `https://lichess.org/${game}`,
        };
      });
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
