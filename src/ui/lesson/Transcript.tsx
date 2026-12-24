import { Fragment, useEffect, useRef } from 'react';
import type { CourseMove } from '../../lib/course';
import { plyNumber } from '../../lib/lesson';
import type { Reader } from '../../lib/notation';
import { figurine } from '../../lib/uci';
import { inline, Prose } from './Prose';

interface Props {
  /** Position before the first move. */
  start: string;
  moves: CourseMove[];
  /** Makes a reader for the comment to the last move of the given path. */
  readerAt?: (path: CourseMove[]) => Reader;
  current?: CourseMove;
  /** Opens a move; `path` leads to it from the first move. Without it the moves are plain text. */
  onSelect?: (path: CourseMove[]) => void;
}

/** Moves with comments and side lines, like a study on Lichess. */
export function Transcript({ start, moves, current, onSelect, readerAt }: Props) {
  const active = useRef<HTMLElement>(null);
  useEffect(() => {
    // Only the panel scrolls: scrollIntoView would also move the page on a phone.
    const [move, box] = [active.current, active.current?.closest('.panel-body')];
    if (!move || !box) return;
    const [inner, outer] = [move.getBoundingClientRect(), box.getBoundingClientRect()];
    if (inner.bottom > outer.bottom - 16) box.scrollTop += Math.min(inner.bottom - outer.bottom + 16, inner.top - outer.top - 16);
    else if (inner.top < outer.top + 16) box.scrollTop -= outer.top + 16 - inner.top;
  }, [current]);

  const line = (list: CourseMove[], before: string, prefix: CourseMove[]) =>
    list.map((move, i) => {
      const from = list[i - 1]?.fen ?? before;
      // A move with a comment has a line of its own, so it needs its number as well.
      const interrupted = i === 0 || !!move.comment || !!list[i - 1].comment || !!list[i - 1].variations;
      const number = plyNumber(from, interrupted);
      const san = figurine(move.san);
      const path = [...prefix, ...list.slice(0, i + 1)];
      const isCurrent = move === current;
      return (
        <Fragment key={i}>
          <span ref={isCurrent ? active : undefined} className={`ply${move.comment ? ' told' : ''}${isCurrent ? ' current' : ''}`}>
            {number && <span className="number">{number}</span>}
            {onSelect
              ? <button className="move" aria-current={isCurrent || undefined} onClick={() => onSelect(path)}>{san}</button>
              : <b className="move" aria-current={isCurrent || undefined}>{san}</b>}
            {move.comment && <span className="comment">{inline(move.comment, readerAt?.(path))}</span>}
          </span>
          {move.article && isCurrent && <Prose text={move.article} reader={readerAt?.(path)} />}
          {move.variations?.map((side, k) => (
            <span key={k} className="variation">{line(side, from, path.slice(0, -1))}</span>
          ))}
        </Fragment>
      );
    });
  return <div className="transcript">{line(moves, start, [])}</div>;
}
