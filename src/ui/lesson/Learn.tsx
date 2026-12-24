import { useState } from 'react';
import type { LineStep } from '../../lib/course';
import { teaches, type DrillSpot, type ReadingSpot } from '../../lib/place';
import { Drill } from './Drill';
import type { Frame } from './frame';
import { Reading } from './Reading';

/** A line to learn: first its moves are shown one by one with their reasons, then the player repeats them. */
export function Learn({ step, frame }: { step: LineStep; frame: Frame }) {
  const [phase, setPhase] = useState(() => {
    const shown = teaches(frame.spot as ReadingSpot | DrillSpot | undefined);
    // What is due starts from memory.
    return { show: shown ? true : !frame.spot && !(frame.review && frame.progress?.tries), spot: shown ?? frame.spot };
  });
  const turn = (show: boolean) => setPhase({ show, spot: undefined });
  return phase.show
    ? <Reading step={step} frame={{ ...frame, spot: phase.spot }} onRepeat={() => turn(false)} />
    : <Drill step={step} frame={{ ...frame, spot: phase.spot }} onShow={() => turn(true)} />;
}
