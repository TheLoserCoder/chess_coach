import type { Reader } from '../../lib/notation';
import { Prose } from './Prose';

/** What a line has led to: who stands better, why and what to do next. */
export function Outcome({ text, reader }: { text?: string; reader: Reader }) {
  if (!text) return null;
  return (
    <section className="ahead outcome">
      <h3>Итог</h3>
      <Prose text={text} reader={reader} />
    </section>
  );
}
