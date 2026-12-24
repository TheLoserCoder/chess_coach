import type { ReactNode } from 'react';
import type { Review } from '../lib/review';
import { figurine } from '../lib/uci';
import type { EngineStatus } from './useEngine';

interface Props {
  /** The reviewed move; without it the block invites to make one. */
  san?: string;
  review: Review | null;
  status: EngineStatus;
  action?: ReactNode;
}

/** What the engine thinks of the last move, in words. */
export function MoveReview({ san, review, status, action }: Props) {
  return (
    <section className={`review ${review?.verdict ?? 'pending'}`} aria-live="polite">
      {san ? (
        <h2>
          {figurine(san)}
          <span>{review ? review.title : status.state === 'ready' ? 'Проверяю…' : 'Жду движок…'}</span>
          {action}
        </h2>
      ) : (
        <p className="muted">Сделайте ход за любую сторону</p>
      )}
      {review && <p>{figurine(review.text)}</p>}
    </section>
  );
}
