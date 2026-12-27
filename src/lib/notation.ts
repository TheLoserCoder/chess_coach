import { Chess } from 'chess.js';

/** A move mentioned in a text. `before` is the position it is made in. */
export interface TextMove {
  before: string;
  san: string;
  uci: string;
  fen: string;
}

/** A piece of a text: plain words, a move or a square. */
export interface TextPart {
  text: string;
  move?: TextMove;
  square?: string;
}

const SAN = 'O-O-O|O-O|[KQRBN][a-h]?[1-8]?x?[a-h][1-8]|[a-h]x[a-h][1-8](?:=[QRBN])?|[a-h][1-8](?:=[QRBN])?';
const TOKEN = new RegExp(`(?<![\\w-])(?:(\\d+)(\\.{3}|…|\\.)\\s?|(\\.{3}|…))?(${SAN})[+#]?(?![\\w-])`, 'g');

/** What stands between the moves of one list: «...d6, рокировка и f5». */
const LIST = /^[\s,]*(?:(?:и|или|затем|потом|короткая|длинная|рокировка)[\s,]+)*$/;

/** The move that comes next in a position, counted by halves: 2 is White's first, 3 is Black's. */
export const plyOf = (fen: string): number => {
  const [, turn, , , , full] = fen.split(' ');
  return Number(full) * 2 + (turn === 'b' ? 1 : 0);
};

function tryMove(before: string, san: string): TextMove | null {
  try {
    const chess = new Chess(before);
    const move = chess.move(san);
    return { before, san: move.san, uci: move.lan, fen: chess.fen() };
  } catch {
    return null;
  }
}

/** The same position with the other side to move, for plans such as «дальше ...d5». */
function passed(fen: string): string {
  const [pieces, turn, castling, , , full] = fen.split(' ');
  return [pieces, turn === 'w' ? 'b' : 'w', castling, '-', '0', turn === 'b' ? Number(full) + 1 : full].join(' ');
}

/**
 * Finds the moves in a text and the position each one belongs to. Texts of one article share a reader:
 * «5.Nxf7 Bxf2+» in one paragraph is where «6.Kf1» in the next one is played.
 * `line` leads to the current position and on, `book` gives other positions of the course before a move, the likelier first.
 * A big lesson has hundreds of readers and most never need the book, so it is asked only for a move nothing else explains.
 */
export function createReader(line: string[], current: string, book: (ply: number) => string[] = () => []) {
  /** Positions by the ply played in them, the ones from the text last. */
  const known = new Map<number, Set<string>>();
  const learn = (fen: string) => {
    const ply = plyOf(fen);
    const same = known.get(ply) ?? new Set();
    same.delete(fen);
    known.set(ply, same.add(fen));
  };
  // A threat such as «4.Qxf7#» is a move of the side that has just moved.
  [passed(current), ...line, current].forEach(learn);
  let plans = '';
  const unresolved: string[] = [];

  // A second reading of the same text gives the same moves, whatever was read in between.
  const done = new Map<string, TextPart[]>();
  const read = (text: string): TextPart[] => {
    const ready = done.get(text);
    if (ready) return ready;
    const parts: TextPart[] = [];
    let end = 0;
    let last: TextMove | null = null;
    for (const token of text.matchAll(TOKEN)) {
      const [whole, number, dots, plan, san] = token;
      const gap = text.slice(end, token.index);
      const black = plan !== undefined || (dots !== undefined && dots !== '.');
      let move: TextMove | null = null;
      if (number) {
        const ply = Number(number) * 2 + (black ? 1 : 0);
        for (const fen of [...(known.get(ply) ?? [])].reverse()) if ((move ??= tryMove(fen, san))) break;
        if (!move) for (const fen of book(ply)) if ((move ??= tryMove(fen, san))) break;
        if (!move) unresolved.push(whole);
      } else {
        const next: string[] = last && /^\s+$/.test(gap) && !plan ? [last.fen] : [];
        const isSquare = /^[a-h][1-8]$/.test(san);
        // A lone «f7» is a square, a lone «Qh4» is a move.
        if (plan || !isSquare) next.push(...[...(last ? [last.fen] : []), current, passed(current)].filter((fen) => !plan || fen.split(' ')[1] === 'b'));
        for (const fen of next) if ((move ??= tryMove(fen, san))) break;
        // Later moves of a plan need the earlier ones: ...d6 lets the bishop out to g4.
        // A lone square is a move only within a list of them: in «...f6, а ферзь с b6» no pawn goes to b6.
        const ahead: TextMove | null = plans && (plan || !isSquare || (last && LIST.test(gap))) ? tryMove(plans, san) : null;
        if (ahead) {
          move ??= ahead;
          plans = passed(ahead.fen);
        } else if (move) plans = passed(move.fen);
        // The other side answers a plan: ...c5 and then dxc5.
        if (!move && plans && !plan && !isSquare) move = tryMove(passed(plans), san);
        // Otherwise the text looks back at the moves that led here.
        if (!move && (plan || !isSquare)) {
          for (const [i, fen] of line.entries()) {
            const made = tryMove(fen, san);
            if (made && line[i + 1] === made.fen) move = made;
          }
        }
        if (!move && !isSquare) unresolved.push(whole);
      }
      if (gap) parts.push({ text: gap });
      if (move) {
        learn(move.fen);
        last = move;
        parts.push({ text: whole, move });
      } else {
        last = null;
        parts.push(/^[a-h][1-8]$/.test(san) ? { text: whole, square: san } : { text: whole });
      }
      end = token.index + whole.length;
    }
    if (end < text.length) parts.push({ text: text.slice(end) });
    done.set(text, parts);
    return parts;
  };
  return { read, unresolved };
}

export type Reader = ReturnType<typeof createReader>;
