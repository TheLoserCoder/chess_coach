import type { Reader } from '../../lib/notation';
import { MoveText } from './MoveText';

/** The name of a step and, for a line that is learnt, how many clean runs it has. */
export function StepTitle({ title, reader, runs }: { title: string; reader: Reader; runs?: { clean: number; of: number } }) {
  return (
    <div className="step-title">
      <h2 className="two-lines"><MoveText text={title} reader={reader} /></h2>
      {runs && (
        <span className="pips" role="img" aria-label={`Чистых проходов ${runs.clean} из ${runs.of}`}>
          {Array.from({ length: runs.of }, (_, i) => <i key={i} className={i < runs.clean ? 'on' : ''} />)}
        </span>
      )}
    </div>
  );
}
