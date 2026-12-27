import type { ReactNode } from 'react';
import { Arrows, type BoardArrow, type BoardMark } from './Arrows';

const roles: Record<string, string> = { p: 'pawn', n: 'knight', b: 'bishop', r: 'rook', q: 'queen', k: 'king' };

interface Props {
  fen: string;
  orientation?: 'white' | 'black';
  arrows?: BoardArrow[];
  /** Coloured squares. */
  marks?: BoardMark[];
  /** Squares drawn under the pieces. */
  children?: ReactNode;
}

/** A still picture of a position, cheap enough to show dozens at once. */
export function MiniBoard({ fen, orientation = 'white', arrows = [], marks, children }: Props) {
  const pieces: { square: string; name: string; left: number; top: number }[] = [];
  fen.split(' ')[0].split('/').forEach((row, y) => {
    let x = 0;
    for (const char of row) {
      if (char >= '1' && char <= '8') {
        x += Number(char);
        continue;
      }
      const [left, top] = orientation === 'white' ? [x, y] : [7 - x, 7 - y];
      const color = char === char.toLowerCase() ? 'black' : 'white';
      pieces.push({ square: 'abcdefgh'[x] + (8 - y), name: `${roles[char.toLowerCase()]} ${color}`, left, top });
      x++;
    }
  });
  return (
    <div className="mini cg-wrap" aria-hidden="true">
      {children}
      <Arrows arrows={arrows} marks={marks} orientation={orientation} occupied={new Set(pieces.map((piece) => piece.square))} />
      {pieces.map((piece) => (
        <piece key={piece.square} className={piece.name} style={{ left: `${piece.left * 12.5}%`, top: `${piece.top * 12.5}%` }} />
      ))}
    </div>
  );
}
