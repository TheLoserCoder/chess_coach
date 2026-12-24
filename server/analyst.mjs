// Judges every move of the player in the background, whether or not the trainer's window is open.
import { Chess } from 'chess.js';
import { INACCURACY, judge, positionKey, TEMPO } from './judge.mjs';

/** A quick look at every move, and a careful one before a move is called a mistake. */
const QUICK = 14;
const CAREFUL = 18;
const PATH = 12;
const OPENING_MOVES = 15;
const RETRY = 60_000;

const numberOf = (fen) => Number(fen.split(' ')[5]);

/** Whether one move of the opponent leads from `fen` to `target`. */
const oneMoveApart = (fen, target) => new Chess(fen).moves({ verbose: true }).some((move) => positionKey(move.after) === positionKey(target));

/**
 * The player's own moves that lead to `move`, the latest first. A game keeps the moves of all its
 * branches, so the order they were made in is not enough.
 */
export function pathTo(move, moves, previous = new Map()) {
  const path = [];
  for (let at = move; path.length < PATH; ) {
    if (!previous.has(at.id)) {
      const number = numberOf(at.fen) - 1;
      const target = at.fen;
      previous.set(at.id, moves.find((other) => numberOf(other.fen) === number && other.id !== at.id && other.fen.split(' ')[1] === target.split(' ')[1] && oneMoveApart(other.after, target)) ?? null);
    }
    at = previous.get(at.id);
    if (!at) break;
    path.push(at);
  }
  return path;
}

/** Moves the courses teach the player to make, as «position|move». */
export async function courseMoves(courses) {
  const known = new Set();
  for (const { id } of await courses.list()) {
    const course = await courses.get(id);
    for (const section of course.sections) for (const lesson of section.lessons) for (const step of lesson.steps) {
      if (step.type !== 'line' || !step.play) continue;
      let fen = step.fen;
      for (const move of step.moves) {
        if (fen.split(' ')[1] === step.play[0]) known.add(`${positionKey(fen)}|${move.uci}`);
        fen = move.fen;
      }
    }
  }
  return known;
}

export function createAnalyst({ db, analyse, courses, library, log = console.warn }) {
  let running = null;
  let again = false;
  let retry;
  /** Moves the engine could not judge; they wait for the next start and do not hold up the others. */
  const failed = new Set();

  async function verdict(move, book) {
    const position = (fen, depth) => analyse({ fen, depth, lines: 1 });
    const path = pathTo(move, db.gamePath(move.gameId));
    const known = { path, book: book.has(`${positionKey(move.fen)}|${move.uci}`) };
    let result = judge(move, await position(move.fen, QUICK), await position(move.after, QUICK), known);
    if (result.kind || result.loss >= Math.min(TEMPO, INACCURACY)) {
      result = judge(move, await position(move.fen, CAREFUL), await position(move.after, CAREFUL), known);
    }
    return result;
  }

  async function nameOpenings() {
    const games = db.unnamedGames();
    if (!games.length) return;
    const lib = await library();
    for (const { id } of games) {
      const moves = db.gamePath(id).filter(({ fen }) => numberOf(fen) <= OPENING_MOVES).sort((a, b) => numberOf(b.fen) - numberOf(a.fen));
      let name = '';
      for (const { after } of moves) if ((name = lib.position({ fen: after }).opening?.name ?? '')) break;
      db.nameOpening(id, name);
    }
  }

  async function work() {
    while (again) {
      again = false;
      const book = await courseMoves(courses).catch((error) => (log('Courses unread:', error.message), new Set()));
      for (let move = db.nextPending([...failed]); move; move = db.nextPending([...failed])) {
        try {
          db.saveVerdict({ id: move.id, ...(await verdict(move, book)) });
        } catch (error) {
          failed.add(move.id);
          log(`Move ${move.id} not judged:`, error.message);
        }
      }
      await nameOpenings().catch((error) => log('Openings unnamed:', error.message));
    }
    if (!failed.size) return;
    failed.clear();
    clearTimeout(retry);
    retry = setTimeout(wake, RETRY);
    retry.unref();
  }

  /** Judges everything that waits. Unfinished work continues at the next start. */
  function wake() {
    again = true;
    running ??= work().catch((error) => log('Analyst paused:', error.message)).finally(() => {
      running = null;
    });
    return running;
  }
  return { wake };
}
