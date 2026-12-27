import { createContext, Fragment, useContext, type KeyboardEvent } from 'react';
import type { Reader, TextMove } from '../../lib/notation';
import { figurine } from '../../lib/uci';

/** What a move or a square in a text does to the board. */
export interface Pointer {
  point: (target: { move?: TextMove; square?: string } | null) => void;
  play: (move: TextMove) => void;
}
export const PointerContext = createContext<Pointer | null>(null);

/** Text in which every move can be pointed at and played. */
export function MoveText({ text, reader }: { text: string; reader?: Reader }) {
  const pointer = useContext(PointerContext);
  if (!pointer || !reader) return figurine(text);
  return reader.read(text).map(({ text: words, move, square }, i) => {
    if (!move && !square) return <Fragment key={i}>{figurine(words)}</Fragment>;
    const events = { onPointerEnter: () => pointer.point({ move, square }), onPointerLeave: () => pointer.point(null) };
    if (!move) return <span key={i} className="square" {...events}>{words}</span>;
    const press = (event: KeyboardEvent) => {
      if (event.key !== 'Enter' && event.key !== ' ') return;
      event.preventDefault();
      pointer.play(move);
    };
    // Not a <button>: after one of those a line may break, and the full stop would start the next line.
    return (
      <span key={i} className="move-link" role="button" tabIndex={0} {...events} onKeyDown={press} onFocus={() => pointer.point({ move })} onBlur={() => pointer.point(null)} onClick={() => pointer.play(move)}>
        {figurine(words)}
      </span>
    );
  });
}
