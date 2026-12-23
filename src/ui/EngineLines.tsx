import { figurine, formatScore, numbered, pvToSan, type Analysis } from '../lib/uci';

const LINES = [0, 1, 2];

interface Props {
  /** The last analysis there was; it may still belong to the previous position. */
  analysis?: Analysis;
  /** Whether it is about the position on the board, so that its moves can be played. */
  fresh: boolean;
  onPlay: (uci: string) => void;
}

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
