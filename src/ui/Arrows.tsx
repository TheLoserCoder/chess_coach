import { useContext } from 'react';
import { ArrowContext } from './look';

export interface BoardArrow {
  uci: string;
  /** The first line is drawn larger than the others, which are all alike. */
  main?: boolean;
  /** `text` is a move the reader points at. */
  tone: 'good' | 'other' | 'bad' | 'people' | 'text';
  label?: string;
}

export interface BoardMark {
  square: string;
  tone: BoardArrow['tone'];
}

interface Props {
  marks?: BoardMark[];
  arrows: BoardArrow[];
  orientation: 'white' | 'black';
  /** Squares with pieces, so that arrow tips stop in front of them. */
  occupied: Set<string>;
}

/** How far from the centre of its square an arrow starts, and how far it stops from the centre of a taken square. */
const START = 0.38;
const STOP = 0.24;
/** A move by one square goes further in, or nothing but the head would be left of its arrow. */
const STOP_NEAR = 0.12;

/** Arrows go from the edge of the moving piece; a digit stands in the head of its arrow, always over the pieces. Squares are coloured under them. */
export function Arrows({ arrows, marks = [], orientation, occupied }: Props) {
  const look = useContext(ArrowContext);
  const center = (square: string) => {
    const file = square.charCodeAt(0) - 97;
    const rank = Number(square[1]) - 1;
    return orientation === 'white' ? [file + 0.5, 7.5 - rank] : [7.5 - file, rank + 0.5];
  };
  // The main arrow goes last and so stays on top.
  const sorted = [...arrows].sort((a, b) => Number(!!a.main) - Number(!!b.main));
  const digits: { x: number; y: number; label: string }[] = [];
  return (
    <>
      <svg className="arrows" viewBox="0 0 8 8" aria-hidden="true">
        {marks.map(({ square, tone }) => {
          const [x, y] = center(square);
          return <rect key={square} className={`mark ${tone}`} x={x - 0.5} y={y - 0.5} width={1} height={1} />;
        })}
      </svg>
      <svg className={look.over ? 'arrows over' : 'arrows'} viewBox="0 0 8 8" aria-hidden="true">
        {sorted.map(({ uci, main, tone, label }, i) => {
          const to = uci.slice(2, 4);
          const [x1, y1] = center(uci.slice(0, 2));
          const [x2, y2] = center(to);
          const length = Math.hypot(x2 - x1, y2 - y1);
          const [dx, dy] = [(x2 - x1) / length, (y2 - y1) / length];
          const tip = length - (occupied.has(to) ? (length > 1 ? STOP : STOP_NEAR) : 0.08);
          const digit = look.digits && label;
          // The head grows slower than the shaft, and never gets too small for its digit.
          const grown = 1 + (look.width / 100 - 1) * 0.4;
          const size = digit ? Math.max(1, grown) : grown;
          const head = (main ? 0.34 : 0.3) * size;
          const half = (main ? 0.21 : 0.18) * size;
          const width = ((main ? 0.1 : 0.07) * look.width) / 100;
          const neck = tip - head;
          const at = (along: number, aside = 0) => [x1 + dx * along - dy * aside, y1 + dy * along + dx * aside];
          const points = [
            at(START, -width / 2), at(neck, -width / 2), at(neck, -half), at(tip), at(neck, half), at(neck, width / 2), at(START, width / 2),
          ].join(' ');
          const [x, y] = at(neck + head * 0.36);
          if (digit) digits.push({ x, y, label: digit });
          return <polygon key={i} className={tone} points={points} />;
        })}
      </svg>
      <svg className="arrows over" viewBox="0 0 8 8" aria-hidden="true">
        {digits.map(({ x, y, label }, i) => <text key={i} x={x} y={y} dy="0.057">{label}</text>)}
      </svg>
    </>
  );
}
