import { Fragment, useEffect, useRef, type ReactNode } from 'react';
import { titles, type Verdict } from '../lib/review';
import { moveLabel, type GameTree } from '../lib/tree';
import { figurine } from '../lib/uci';

interface Props {
  tree: GameTree;
  onSelect: (id: string) => void;
  /** Weak moves of a reviewed game. */
  marks?: Record<string, Verdict>;
}

export function MoveList({ tree, onSelect, marks }: Props) {
  const active = useRef<HTMLButtonElement>(null);
  // scrollIntoView would also scroll the page and pull the board away on a phone.
  useEffect(() => {
    const move = active.current;
    const list = move?.closest('.moves');
    if (!move || !list) return;
    const [item, frame] = [move.getBoundingClientRect(), list.getBoundingClientRect()];
    if (item.top < frame.top) list.scrollTop -= frame.top - item.top + 8;
    else if (item.bottom > frame.bottom) list.scrollTop += item.bottom - frame.bottom + 8;
  }, [tree.current]);

  const move = (id: string, forceNumber: boolean) => {
    const label = moveLabel(tree, id, forceNumber);
    const current = id === tree.current;
    return (
      <span className="ply" key={id}>
        {label && <span className="number">{label}</span>}
        <button
          ref={current ? active : undefined}
          className={`move ${marks?.[id] ?? ''}`.trim()}
          data-tip={marks?.[id] && titles[marks[id]]}
          aria-current={current ? 'step' : undefined}
          onClick={() => onSelect(id)}
        >
          {figurine(tree.nodes[id].move!.san)}
        </button>
      </span>
    );
  };

  const line = (start: string, forceNumber: boolean): ReactNode[] => {
    const parts: ReactNode[] = [];
    let node = tree.nodes[start];
    let force = forceNumber;
    while (node.children.length) {
      const [main, ...rest] = node.children;
      parts.push(move(main, force));
      for (const side of rest) {
        parts.push(
          <span className="variation" key={`v${side}`}>
            {move(side, true)}
            {line(side, false)}
          </span>,
        );
      }
      force = rest.length > 0;
      node = tree.nodes[main];
    }
    return parts;
  };

  const moves = line(tree.root, true);
  return (
    <div className="moves" aria-label="Ходы">
      {moves.length ? <Fragment>{moves}</Fragment> : <p className="muted">Вернитесь назад и сыграйте иначе, и появится ветка.</p>}
    </div>
  );
}
