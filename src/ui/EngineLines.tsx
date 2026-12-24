import { figurine, formatScore, numbered, pvToSan, type Analysis } from '../lib/uci';
import type { BoardArrow } from './Arrows';

const LINES = [0, 1, 2];

interface Props {
  /** The last analysis there was; it may still belong to the previous position. */
  analysis?: Analysis;
  /** Whether it is about the position on the board, so that its moves can be played. */
  fresh: boolean;
  onPlay: (uci: string) => void;
}

/** The best move of every line; the second and the third carry their numbers. */
export const engineArrows = (analysis?: Analysis): BoardArrow[] =>
  (analysis?.lines ?? []).map((line, i) =>
    i === 0 ? { uci: line.pv[0], tone: 'good', main: true } : { uci: line.pv[0], tone: 'other', label: String(i + 1) },
  );

export function EngineLines({ analysis, fresh, onPlay }: Props) {
  return (
    <section className={`lines${fresh ? '' : ' stale'}`} aria-label="Линии движка">
      {LINES.map((i) => {
        const line = analysis?.lines[i];
        return (
          <button key={i} disabled={!line || !fresh} onClick={() => line && onPlay(line.pv[0])}>
            <strong>{line && formatScore(line.score)}</strong>
            <span>{line && analysis && figurine(numbered(analysis.fen, pvToSan(analysis.fen, line.pv)))}</span>
          </button>
        );
      })}
    </section>
  );
}
