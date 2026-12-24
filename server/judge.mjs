// What was wrong with a move of the player. Everything here follows from the board and from two engine
// results, before and after the move, so a doubtful case gets no name instead of a guess.
import { Chess } from 'chess.js';
import { numbered } from './chess.mjs';

/** Raise it when the rules change: moves judged by older rules are then judged again. */
export const RULES = 1;
/** Loss of winning chances, in percent, from which a move counts as a mistake. */
export const MISTAKE = 10;
export const BLUNDER = 15;
export const INACCURACY = 5;
/** A lost tempo costs little by itself, but the engine still has to see the cost. */
export const TEMPO = 3;

/** Every kind of mistake belongs to one group. */
export const KINDS = {
  'allowed-mate': 'blunders', 'moved-into-attack': 'blunders', 'left-hanging': 'blunders', 'lost-tactic': 'blunders', 'gave-draw': 'blunders',
  'missed-mate': 'missed', 'missed-tactic': 'missed', 'missed-chance': 'missed',
  'lost-tempo': 'tempo',
  'king-safety': 'position', 'bad-trade': 'position', plan: 'position',
};

const VALUE = { p: 1, n: 3, b: 3, r: 5, q: 9 };
const HOME = { w: { n: ['b1', 'g1'], b: ['c1', 'f1'] }, b: { n: ['b8', 'g8'], b: ['c8', 'f8'] } };
const OPENING = 12;

/** Position without move counters, so that the same position from different games matches. */
export const positionKey = (fen) => fen.split(' ').slice(0, 4).join(' ');
const numberOf = (fen) => Number(fen.split(' ')[5]);
const isCastling = (san) => san.startsWith('O-O');
const other = (color) => (color === 'w' ? 'b' : 'w');

/** White's material minus Black's, in pawns. */
export function material(fen) {
  let total = 0;
  for (const char of fen.split(' ')[0]) {
    const value = VALUE[char.toLowerCase()];
    if (value) total += char === char.toLowerCase() ? -value : value;
  }
  return total;
}

export function phaseOf(fen) {
  let pieces = 0;
  for (const char of fen.split(' ')[0].toLowerCase()) if (char !== 'p') pieces += VALUE[char] ?? 0;
  if (pieces <= 20) return 'endgame';
  return numberOf(fen) <= 10 ? 'opening' : 'middlegame';
}

/** Plays a line and returns its moves with all details. */
function follow(fen, sans) {
  const chess = new Chess(fen);
  return sans.map((san) => chess.move(san));
}

/**
 * Material the side to move in `fen` gains along a line that starts there, once the exchanges are over:
 * at the first quiet place not earlier than `after` moves of the line.
 */
function gain(fen, line, after) {
  let at = Math.min(after, line.length);
  while (at < line.length && line[at].captured) at++;
  const change = material(line[at - 1]?.after ?? fen) - material(fen);
  return fen.split(' ')[1] === 'w' ? change : -change;
}
/** A simple exchange is over by the first number of moves, a combination by the second. */
const HORIZONS = [2, 6];

const undeveloped = (chess, color) =>
  Object.entries(HOME[color]).flatMap(([type, squares]) =>
    squares.filter((square) => chess.get(square)?.type === type && chess.get(square).color === color));

/** Whether a move develops: castling, a minor piece leaving home or a quiet first step of a central pawn. */
const develops = ({ san, piece, from, color, captured }) =>
  isCastling(san) || (HOME[color][piece]?.includes(from) ?? false) ||
  (piece === 'p' && !captured && 'cde'.includes(from[0]) && from[1] === (color === 'w' ? '2' : '7'));

/**
 * How the move lost time, if it did.
 * `path` holds the player's own earlier moves of the game that lead here, the latest first.
 */
function tempo({ before, move, best, reply, path }) {
  const { color, piece, from, to, san } = move;
  if (move.captured || /[+#]/.test(san) || isCastling(san) || move.promotion) return null;
  const forced = before.attackers(from, other(color)).length > 0;
  const last = path[0]?.uci;
  if (piece !== 'p' && !forced && last && last.slice(2, 4) === from && last.slice(0, 2) === to) return 'back';

  const waiting = undeveloped(before, color);
  const early = numberOf(move.before) <= OPENING;
  const wanted = early && best && develops(best);
  const walked = path.some(({ uci }) => uci.slice(2, 4) === from);
  if (wanted && !'pk'.includes(piece) && !forced && walked && waiting.length >= 2) return 'twice';

  const [hit, away] = reply;
  if (!'pk'.includes(piece) && hit && away && !hit.captured && away.from === to) {
    const board = new Chess(move.after);
    const already = board.attackers(to, other(color)).length > 0;
    const now = new Chess(hit.after).attackers(to, other(color)).includes(hit.to);
    if (!already && now && (hit.piece === 'p' || develops(hit)) && (VALUE[hit.piece] ?? 0) < VALUE[piece]) return 'chased';
  }

  if (wanted && best.piece !== 'p' && piece === 'p' && 'abgh'.includes(from[0]) && !forced && waiting.length >= 3) {
    const board = new Chess(move.after);
    const row = Number(to[1]) + (color === 'w' ? 1 : -1);
    const useful = [-1, 1].some((side) => {
      const target = board.get(String.fromCharCode(to.charCodeAt(0) + side) + row);
      return target && target.color !== color;
    });
    if (!useful) return 'pawn';
  }
  return null;
}

/** How the move left the own king worse off. */
function king({ before, move, best, reply }) {
  const { color, piece, from } = move;
  if (isCastling(move.san)) return null;
  if (best && isCastling(best.san)) return 'no-castle';
  const rights = (fen) => fen.split(' ')[2].split('').some((char) => (color === 'w' ? 'KQ' : 'kq').includes(char));
  if ('kr'.includes(piece) && rights(move.before) && !rights(move.after) && phaseOf(move.before) !== 'endgame') return 'lost-castling';
  const home = before.findPiece({ type: 'k', color })[0];
  const near = Math.abs(home.charCodeAt(0) - from.charCodeAt(0)) <= 1 && home[1] === (color === 'w' ? '1' : '8');
  const checked = reply.some(({ san, color: by }) => by !== color && /[+#]/.test(san));
  if (piece === 'p' && near && checked && before.findPiece({ type: 'q', color: other(color) }).length) return 'shield';
  if (reply.filter(({ san, color: by }) => by !== color && /[+#]/.test(san)).length >= 2) return 'attack';
  return null;
}

/**
 * Judges a move by the engine's results `before` and `next` it (see stockfish.mjs).
 * `book` marks a move of a course the player learns: a gambit is not a mistake there.
 */
export function judge({ fen, uci, san }, before, next, { path = [], book = false } = {}) {
  const chess = new Chess(fen);
  const white = chess.turn() === 'w';
  const mine = ({ win }) => (white ? win : 100 - win);
  const mates = ({ score }, own) => 'mate' in score && score.mate > 0 === (white === own);
  const [best] = before.lines;
  const [answer] = next.lines;
  const move = new Chess(fen).move(san);
  const loss = best.uci === uci ? 0 : Math.max(0, mine(best) - mine(answer));
  const reply = follow(move.after, answer.san);
  const line = follow(fen, best.san);
  const about = { before: chess, move, best: line[0], reply: reply.slice(0, 6), path };
  const round = (value) => Math.round(value * 10) / 10;
  // What the opponent's last move gave away: the chances now against those after the previous own move.
  const earlier = path[0]?.chanceAfter ?? null;
  const gift = earlier === null ? null : round(Math.max(0, mine(best) - earlier));

  let kind = null;
  let detail = null;
  if (!book && loss >= MISTAKE) {
    const [won, kept] = [line, [move, ...reply]].map((moves) => HORIZONS.map((after) => gain(fen, moves, after)));
    // Material counts only if the better move would not have lost it as well.
    const lost = kept.some((change, i) => change <= -2 && won[i] - change >= 2);
    const missed = won.some((change, i) => change >= 2 && change - kept[i] >= 2);
    const hit = reply[0]?.captured ? reply[0].to : null;
    if (mates(answer, false) && !mates(best, false)) kind = 'allowed-mate';
    else if (next.over) kind = 'gave-draw';
    else if (mates(best, true) && !mates(answer, true)) kind = 'missed-mate';
    else if (lost && hit) kind = hit === move.to ? 'moved-into-attack' : 'left-hanging';
    else if (lost) kind = 'lost-tactic';
    else if (missed) kind = 'missed-tactic';
    else if ((detail = tempo(about))) kind = 'lost-tempo';
    else if ((detail = king(about))) kind = 'king-safety';
    else if (move.captured && move.captured !== 'p' && hit === move.to && Math.abs(kept[0]) <= 1) kind = 'bad-trade';
    else if (gift >= MISTAKE) kind = 'missed-chance';
    else kind = 'plan';
  } else if (!book && loss >= TEMPO && (detail = tempo(about))) kind = 'lost-tempo';

  return {
    gift,
    loss: round(loss),
    kind,
    detail,
    book: book ? 1 : 0,
    phase: phaseOf(fen),
    chanceBefore: round(mine(best)),
    chanceAfter: round(best.uci === uci ? mine(best) : mine(answer)),
    best: best.uci,
    bestLine: numbered(fen, best.san.slice(0, 5)),
    replyLine: answer.san.length ? numbered(move.after, answer.san.slice(0, 5)) : '',
  };
}
