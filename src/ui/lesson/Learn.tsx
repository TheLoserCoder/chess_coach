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
    // A repetition starts from memory.
    return { show: shown ? true : !frame.spot && !(frame.mixed), spot: shown ?? frame.spot };
  });
  // Who has looked at the moves again has not repeated them from memory.
  const seen: DrillSpot | undefined = frame.mixed ? { moves: [], help: 0, mistakes: 1, counted: false, walked: [] } : undefined;
  const turn = (show: boolean) => setPhase({ show, spot: show ? undefined : seen });
  return phase.show
    ? <Reading step={step} frame={{ ...frame, spot: phase.spot }} onRepeat={() => turn(false)} />
    : <Drill step={step} frame={{ ...frame, spot: phase.spot }} onShow={() => turn(true)} />;
}
