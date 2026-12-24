import type { ReactNode } from 'react';
import { PointerContext } from './MoveText';
import { Transcript } from './Transcript';
import type { Aside } from './useAside';

/** The text of a step. It falls silent while the player follows a line of their own. */
export function AsidePanel({ aside, children }: { aside: Aside; children: ReactNode }) {
  const { away, pointer, select } = aside;
  if (!away?.own) return <PointerContext value={pointer}>{children}</PointerContext>;
  return (
    <>
      <h2>Своя ветка</h2>
      <p className="muted">Объяснения вернутся вместе с позицией урока.</p>
      <Transcript start={away.start} moves={away.moves} current={away.moves[away.at - 1]} onSelect={select} />
    </>
  );
}
