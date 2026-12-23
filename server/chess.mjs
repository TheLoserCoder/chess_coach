import { Chess } from 'chess.js';

export const START_FEN = new Chess().fen();

/** An error the caller can fix. `status` becomes the HTTP code. */
export class RequestError extends Error {
  constructor(message, status = 400, details) {
    super(message);
    this.status = status;
    this.details = details;
  }
}

export function readFen(fen) {
  try {
    return new Chess(fen || START_FEN);
  } catch {
    throw new RequestError(`Неверный FEN: ${fen}`);
  }
}

/** «1. d4 d5 2. Bf4» or a list of moves -> a list of SAN texts. */
export const splitMoves = (moves) =>
  Array.isArray(moves) ? moves : String(moves ?? '').replace(/\d+\.+/g, ' ').trim().split(/\s+/).filter(Boolean);

export const playUci = (chess, uci) => chess.move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] });

export function toSan(fen, moves) {
  const chess = new Chess(fen);
  return moves.map((uci) => playUci(chess, uci).san);
}
