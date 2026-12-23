import { Chess } from 'chess.js';

/** A position being set up by hand. */
export interface Setup {
  /** The first field of a FEN. */
  pieces: string;
  turn: 'w' | 'b';
  /** Castling the player allows, for example «KQkq»; only what the pieces permit gets into the FEN. */
  castling: string;
}

export const START_SETUP: Setup = { pieces: 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR', turn: 'w', castling: 'KQkq' };
export const EMPTY_BOARD = '8/8/8/8/8/8/8/8';

const homes: Record<string, [king: string, rook: string]> = { K: ['e1', 'h1'], Q: ['e1', 'a1'], k: ['e8', 'h8'], q: ['e8', 'a8'] };

function pieceAt(pieces: string, square: string): string | undefined {
  const row = pieces.split('/')[8 - Number(square[1])].replace(/\d/g, (n) => ' '.repeat(Number(n)));
  return row[square.charCodeAt(0) - 97].trim() || undefined;
}

/** Castling is possible only with the king and the rook at home. */
export function canCastle(pieces: string, right: string): boolean {
  const [king, rook] = homes[right];
  const white = right === right.toUpperCase();
  return pieceAt(pieces, king) === (white ? 'K' : 'k') && pieceAt(pieces, rook) === (white ? 'R' : 'r');
}

export function setupFen({ pieces, turn, castling }: Setup): string {
  const rights = [...'KQkq'].filter((right) => castling.includes(right) && canCastle(pieces, right)).join('');
  return `${pieces} ${turn} ${rights || '-'} - 0 1`;
}

/** Why the position cannot be played, or null if it can. */
export function setupProblem(setup: Setup): string | null {
  const count = (piece: string) => setup.pieces.split(piece).length - 1;
  if (count('K') !== 1) return count('K') ? 'У белых больше одного короля.' : 'Поставьте белого короля.';
  if (count('k') !== 1) return count('k') ? 'У чёрных больше одного короля.' : 'Поставьте чёрного короля.';
  const rows = setup.pieces.split('/');
  if (/p/i.test(rows[0] + rows[7])) return 'Пешки не могут стоять на первой и последней линии.';
  try {
    if (new Chess(setupFen({ ...setup, turn: setup.turn === 'w' ? 'b' : 'w' })).isCheck()) {
      return `Король ${setup.turn === 'w' ? 'чёрных' : 'белых'} под шахом, а ход не за ними.`;
    }
    new Chess(setupFen(setup));
  } catch {
    return 'Такая позиция невозможна.';
  }
  return null;
}

/** Reads a FEN into a setup. Null if it is not one. */
export function readSetup(text: string): Setup | null {
  const [pieces, turn = 'w', castling = '-'] = text.trim().split(/\s+/);
  const rows = pieces.split('/');
  const full = rows.length === 8 && rows.every((row) => /^[1-8pnbrqk]+$/i.test(row) && [...row].reduce((n, c) => n + (Number(c) || 1), 0) === 8);
  return full && /^[wb]$/.test(turn) ? { pieces, turn: turn as 'w' | 'b', castling } : null;
}
