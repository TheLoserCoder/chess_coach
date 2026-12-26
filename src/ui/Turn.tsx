import type { ReactNode } from 'react';

interface Props {
  /** The player's colour. */
  side: 'white' | 'black';
  /** Whether the player is to move now. */
  mine: boolean;
  /** What to do with the move. */
  children?: ReactNode;
  /** What the opponent does meanwhile. */
  waiting?: string;
}

/** Whose move it is: the king of that colour, the words and the task. Both states are equally high, so nothing jumps between the moves. */
export function Turn({ side, mine, children, waiting = 'Ход соперника…' }: Props) {
  const color = mine === (side === 'white') ? 'white' : 'black';
  return (
    <div className={`turn-card${mine ? ' mine' : ''}`}>
      <span className={`cg-wrap ${color}`} aria-hidden="true"><piece className={`king ${color}`} /></span>
      <div>
        <strong>{mine ? `Ваш ход за ${side === 'white' ? 'белых' : 'чёрных'}` : waiting}</strong>
        {mine && children}
      </div>
    </div>
  );
}
