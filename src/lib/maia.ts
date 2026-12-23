import { Chess, type Square } from 'chess.js';

export const HISTORY = 8;
const PLANES = 12;
export const RATINGS = Array.from({ length: 21 }, (_, i) => 600 + i * 100);

export interface HumanMove {
  uci: string;
  san: string;
  /** Share of players of this rating who would play the move, 0 to 1. */
  share: number;
}

export interface Prediction {
  fen: string;
  rating: number;
  /** Every legal move, most popular first. */
  moves: HumanMove[];
  /** Expected results of games between players of this rating, from White's side. */
  result: { white: number; draw: number; black: number };
}

const pieceOrder = 'pnbrqk';
const promotionOrder = 'qrbn';

/**
 * Input of the network: 64 squares (a1, b1, … h8) by 8 positions by 12 piece planes.
 * Each position is seen by the side to move in it: Black's boards are mirrored.
 * `fens` runs from the oldest position to the current one; a short game repeats its first.
 */
export function encodePositions(fens: string[]): Float32Array {
  const recent = fens.slice(-HISTORY);
  while (recent.length < HISTORY) recent.unshift(recent[0]);
  const width = HISTORY * PLANES;
  const tokens = new Float32Array(64 * width);
  recent.forEach((fen, step) => {
    const [placement, turn] = fen.split(' ');
    const black = turn === 'b';
    placement.split('/').forEach((row, fromTop) => {
      let file = 0;
      for (const char of row) {
        if (char >= '1' && char <= '8') {
          file += Number(char);
          continue;
        }
        const rank = black ? fromTop : 7 - fromTop;
        const own = (char === char.toLowerCase()) === black;
        const plane = pieceOrder.indexOf(char.toLowerCase()) + (own ? 0 : 6);
        tokens[(rank * 8 + file) * width + step * PLANES + plane] = 1;
        file += 1;
      }
    });
  });
  return tokens;
}

/** Position of a move in the network's answer. Black's moves are mirrored, like the board. */
export function moveIndex(uci: string, black: boolean): number {
  const square = (name: string) => (black ? 8 - Number(name[1]) : Number(name[1]) - 1) * 8 + name.charCodeAt(0) - 97;
  const from = square(uci.slice(0, 2));
  const to = square(uci.slice(2, 4));
  if (!uci[4]) return from * 64 + to;
  return 64 * 64 + (from % 8) * 32 + (to % 8) * 4 + promotionOrder.indexOf(uci[4]);
}

function softmax(logits: number[]): number[] {
  const max = Math.max(...logits);
  const weights = logits.map((x) => Math.exp(x - max));
  const total = weights.reduce((a, b) => a + b, 0);
  return weights.map((x) => x / total);
}

export function readPrediction(fen: string, rating: number, policy: ArrayLike<number>, value: ArrayLike<number>): Prediction {
  const chess = new Chess(fen);
  const black = chess.turn() === 'b';
  const legal = chess.moves({ verbose: true });
  const shares = softmax(legal.map((move) => policy[moveIndex(move.lan, black)]));
  const moves = legal.map((move, i) => ({ uci: move.lan, san: move.san, share: shares[i] })).sort((a, b) => b.share - a.share);
  const [loss, draw, win] = softmax([value[0], value[1], value[2]]);
  return { fen, rating, moves, result: black ? { white: loss, draw, black: win } : { white: win, draw, black: loss } };
}

/**
 * Picks a move the way people do: popular ones more often. The rarest 5% are cut off,
 * because there the network's guesses are mostly noise.
 */
export function pickHumanMove(moves: HumanMove[], random = Math.random()): HumanMove | undefined {
  const kept: HumanMove[] = [];
  let total = 0;
  for (const move of moves) {
    kept.push(move);
    total += move.share;
    if (total >= 0.95) break;
  }
  let left = random * total;
  return kept.find((move) => (left -= move.share) < 0) ?? kept.at(-1);
}

export const moveSquares = (uci: string) => ({
  from: uci.slice(0, 2) as Square,
  to: uci.slice(2, 4) as Square,
  promotion: uci[4],
});
