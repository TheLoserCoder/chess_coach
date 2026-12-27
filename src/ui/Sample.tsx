import type { CSSProperties } from 'react';
import type { BoardArrow } from './Arrows';
import { MiniBoard } from './MiniBoard';

const FEN = 'r1bqk2r/pppp1ppp/2n2n2/2b1p3/2B1P3/2N2N2/PPPP1PPP/R1BQK2R';
const ARROWS: BoardArrow[] = [{ uci: 'c5f2', tone: 'good', main: true }, { uci: 'e8g8', tone: 'other', label: '2' }];

/** Where a square stands, for the side of White. */
const place = (square: string): CSSProperties => ({ left: `${(square.charCodeAt(0) - 97) * 12.5}%`, top: `${(8 - Number(square[1])) * 12.5}%` });

/** The board that shows how the chosen look will be. */
export function Sample({ arrows = ARROWS }: { arrows?: BoardArrow[] }) {
  return (
    <div className="look-sample">
      <div className="preview">
        <MiniBoard fen={FEN} arrows={arrows}>
          <i className="moved-from" style={place('b1')} />
          <i className="moved-to" style={place('c3')} />
        </MiniBoard>
      </div>
    </div>
  );
}
