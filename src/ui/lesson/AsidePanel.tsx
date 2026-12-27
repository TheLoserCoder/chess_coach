import { Cpu } from 'lucide-react';
import { useMemo, type ReactNode } from 'react';
import { moveSquares } from '../../lib/maia';
import { finalScore, reviewMove } from '../../lib/review';
import { EngineLines } from '../EngineLines';
import { IconButton } from '../kit';
import { MoveReview } from '../MoveReview';
import { REVIEW_DEPTH } from '../useEngine';
import { useLast } from '../useLast';
import type { Frame } from './frame';
import { PointerContext } from './MoveText';
import { useHelp } from './Stage';
import { Transcript } from './Transcript';
import type { Aside } from './useAside';

/** Turns the engine's help on the player's own line on and off. */
export function HelpButton({ frame }: { frame: Frame }) {
  const { assists } = frame.settings;
  return <IconButton icon={Cpu} label="Подсказки движка" pressed={assists.branch} onClick={() => frame.change({ assists: { ...assists, branch: !assists.branch } })} />;
}

function EngineHelp({ aside }: { aside: Aside }) {
  const { analysis, before, status, retry } = useHelp();
  const move = aside.away!.moves[aside.away!.at - 1];
  const over = !!finalScore(aside.fen);
  const review = useMemo(() => {
    if (!move || !before || before.depth < REVIEW_DEPTH || (!over && (analysis?.depth ?? 0) < REVIEW_DEPTH)) return null;
    return reviewMove(before, move.uci, move.fen, analysis);
  }, [move, before, analysis, over]);
  const shown = useLast(analysis, aside.away!.start);
  if (status.state === 'error') {
    return <p className="error" role="alert">Движок не запустился: {status.message}. <button onClick={retry}>Повторить</button></p>;
  }
  return (
    <>
      <MoveReview san={move?.san} review={review} status={status} />
      <EngineLines analysis={over ? undefined : shown} fresh={!!analysis} onPlay={(uci) => aside.onMove(moveSquares(uci))} />
    </>
  );
}

/** The name of a step in the header. Its moves are live, except on the player's own line. */
export function AsideTitle({ aside: { away, pointer }, children }: { aside: Aside; children: ReactNode }) {
  return <PointerContext value={away?.own ? null : pointer}>{children}</PointerContext>;
}

/** The text of a step. It falls silent while the player follows a line of their own; there the engine helps instead. */
export function AsidePanel({ aside, frame, children }: { aside: Aside; frame: Frame; children: ReactNode }) {
  const { away, pointer, select } = aside;
  if (!away?.own) return <PointerContext value={pointer}>{children}</PointerContext>;
  return (
    <>
      <h2>Своя ветка</h2>
      <p className="muted">Объяснения вернутся вместе с позицией урока.</p>
      <Transcript start={away.start} moves={away.moves} current={away.moves[away.at - 1]} onSelect={select} />
      {frame.settings.assists.branch && <EngineHelp aside={aside} />}
    </>
  );
}
