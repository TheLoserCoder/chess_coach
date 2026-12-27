import { useCallback, useMemo, useState } from 'react';
import type { TextMove } from '../lib/notation';
import type { BoardArrow, BoardMark } from './Arrows';
import { sound } from './lesson/frame';
import type { Pointer } from './lesson/MoveText';

/** Moves in the text of a task: one under the pointer shows its arrow, a click opens it on the board. That is only a look, not an answer. */
export function useTextMoves() {
  const [target, setTarget] = useState<Parameters<Pointer['point']>[0]>(null);
  const [visit, setVisit] = useState<TextMove | null>(null);
  const pointer = useMemo<Pointer>(() => ({
    point: setTarget,
    play: (move) => {
      sound(move);
      setTarget(null);
      setVisit(move);
    },
  }), []);
  const leave = useCallback(() => {
    setTarget(null);
    setVisit(null);
  }, []);
  const arrows: BoardArrow[] = target?.move ? [{ uci: target.move.uci, tone: 'text', main: true }] : [];
  const marks: BoardMark[] = target?.square ? [{ square: target.square, tone: 'text' }] : [];
  return { pointer, visit, leave, arrows, marks };
}
