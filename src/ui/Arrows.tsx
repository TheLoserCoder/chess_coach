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

const EDGE = 0.4;

/** Arrows lie under the pieces and start at the edge of the moving piece; their digits lie above the pieces. */
export function Arrows({ arrows, marks = [], orientation, occupied }: Props) {
  const center = (square: string) => {
    const file = square.charCodeAt(0) - 97;
    const rank = Number(square[1]) - 1;
    return orientation === 'white' ? [file + 0.5, 7.5 - rank] : [7.5 - file, rank + 0.5];
  };
  // The main arrow goes last and so stays on top.
  const sorted = [...arrows].sort((a, b) => Number(!!a.main) - Number(!!b.main));
  const badges: { at: number[]; tone: string; label: string }[] = [];
  return (
    <>
      <svg className="arrows" viewBox="0 0 8 8" aria-hidden="true">
        {marks.map(({ square, tone }) => {
          const [x, y] = center(square);
          return <rect key={square} className={`mark ${tone}`} x={x - 0.5} y={y - 0.5} width={1} height={1} />;
        })}
        {sorted.map(({ uci, main, tone, label }, i) => {
          const to = uci.slice(2, 4);
          const [x1, y1] = center(uci.slice(0, 2));
          const [x2, y2] = center(to);
          const length = Math.hypot(x2 - x1, y2 - y1);
          const [dx, dy] = [(x2 - x1) / length, (y2 - y1) / length];
          const tip = length - (occupied.has(to) ? EDGE : 0.08);
          const head = main ? 0.28 : 0.24;
          const half = main ? 0.16 : 0.13;
          const width = main ? 0.1 : 0.07;
          const at = (along: number, aside = 0) => `${x1 + dx * along - dy * aside},${y1 + dy * along + dx * aside}`;
          const neck = Math.max(EDGE, tip - head);
          const points = [
            at(EDGE, -width / 2), at(neck, -width / 2), at(neck, -half), at(tip), at(neck, half), at(neck, width / 2), at(EDGE, width / 2),
          ].join(' ');
          const badge = at(Math.max(EDGE + 0.1, neck - 0.2));
          if (label) badges.push({ at: badge.split(',').map(Number), tone, label });
          return <polygon key={i} className={tone} points={points} />;
        })}
      </svg>
      <svg className="arrows digits" viewBox="0 0 8 8" aria-hidden="true">
        {badges.map(({ at: [x, y], tone, label }) => (
          <g key={label} className={tone}>
            <circle cx={x} cy={y} r={0.125} />
            <text x={x} y={y} dy="0.054">{label}</text>
          </g>
        ))}
      </svg>
    </>
  );
}
