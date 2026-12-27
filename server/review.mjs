// A whole game judged move by move for whoever explains it: numbers and lines only, the words are the agent's.
import { numbered, RequestError } from './chess.mjs';
import { BLUNDER, INACCURACY, MISTAKE } from './judge.mjs';
import { joinMoves, readPgn } from './pgn.mjs';

const MOMENTS = 10;
const LONGEST = 600;
const round = (value) => Math.round(value * 10) / 10;

/** `stored` finds a game of the player by id: its row, the own moves and their verdicts. */
export function createReview({ analyse, library, stored }) {
  function read({ id, pgn }) {
    if (!id) return { ...readPgn(pgn), verdicts: new Map() };
    const found = stored(String(id));
    if (!found) throw new RequestError('Нет такой партии. Список: GET /api/games', 404);
    const { moves, whole } = joinMoves(found.own);
    return { game: { ...found.game, whole }, moves, verdicts: new Map(found.own.map((move) => [`${move.fen}|${move.uci}`, move])) };
  }

  const summary = (moves) => {
    const count = (low, high = Infinity) => moves.filter(({ loss }) => loss >= low && loss < high).length;
    return {
      moves: moves.length,
      averageLoss: moves.length ? round(moves.reduce((sum, { loss }) => sum + loss, 0) / moves.length) : 0,
      inaccuracies: count(INACCURACY, MISTAKE), mistakes: count(MISTAKE, BLUNDER), blunders: count(BLUNDER),
    };
  };

  return async function review({ id, pgn, depth }) {
    const level = Math.min(20, Math.max(8, Math.trunc(Number(depth)) || 14));
    const { game, moves: played, verdicts } = read({ id, pgn });
    if (!played.length) throw new RequestError('В партии нет ходов');
    if (played.length > LONGEST) throw new RequestError(`Партия длиннее ${LONGEST} полуходов`);
    const lib = await library();

    let opening = null;
    let known = 0;
    for (const [i, { after }] of played.entries()) {
      const at = lib.position({ fen: after });
      if (at.opening) opening = at.opening;
      if (at.games && known === i) known++;
    }

    // One position after another, so that a question asked meanwhile does not wait for the whole game.
    const look = (fen) => analyse({ fen, depth: level, lines: 1 });
    let before = await look(played[0].before);
    const moves = [];
    for (const [i, move] of played.entries()) {
      const after = await look(move.after);
      const [best] = before.lines;
      const [answer] = after.lines;
      const sign = move.color === 'w' ? 1 : -1;
      const loss = best.uci === move.lan ? 0 : round(Math.max(0, sign * (best.win - answer.win)));
      const verdict = verdicts.get(`${move.before}|${move.lan}`);
      moves.push({
        ply: i + 1,
        move: numbered(move.before, [move.san]),
        by: move.color === 'w' ? 'white' : 'black',
        fen: move.before,
        loss,
        whiteWinChance: answer.win,
        score: answer.score,
        ...(best.uci !== move.lan && { better: numbered(move.before, best.san.slice(0, 5)) }),
        ...(answer.san.length && { reply: numbered(move.after, answer.san.slice(0, 5)) }),
        ...(verdict?.kind && { kind: verdict.kind, detail: verdict.detail }),
        ...(verdict?.assisted && { assisted: true }),
        ...(verdict?.book && { fromCourse: true }),
      });
      before = after;
    }
    const moments = [...moves].filter(({ loss }) => loss >= MISTAKE).sort((a, b) => b.loss - a.loss).slice(0, MOMENTS).sort((a, b) => a.ply - b.ply);
    return {
      game: { ...game, opening: opening?.name ?? null },
      start: played[0].before,
      line: numbered(played[0].before, played.map(({ san }) => san)),
      depth: level,
      /** How many first half-moves people play too, by the offline library. */
      knownPlies: known,
      white: summary(moves.filter(({ by }) => by === 'white')),
      black: summary(moves.filter(({ by }) => by === 'black')),
      /** Plies of the most costly moves of both sides, in the order of the game. */
      moments: moments.map(({ ply }) => ply),
      moves,
    };
  };
}
