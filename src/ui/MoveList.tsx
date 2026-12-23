import { Fragment, useEffect, useRef, type ReactNode } from 'react';
import { moveLabel, type GameTree } from '../lib/tree';
import { figurine } from '../lib/uci';

interface Props {
  tree: GameTree;
  onSelect: (id: string) => void;
}

export function MoveList({ tree, onSelect }: Props) {
  const active = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    // New browsers return a promise here, and React would take it for a cleanup function.
    active.current?.scrollIntoView({ block: 'nearest' });
  }, [tree.current]);

  const move = (id: string, forceNumber: boolean) => {
    const label = moveLabel(tree, id, forceNumber);
    const current = id === tree.current;
    return (
      <span className="ply" key={id}>
        {label && <span className="number">{label}</span>}
        <button
          ref={current ? active : undefined}
          className="move"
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
      {moves.length ? <Fragment>{moves}</Fragment> : <p className="muted">Сделайте ход за любую сторону. Вернитесь назад и сыграйте иначе, и появится ветка.</p>}
    </div>
  );
}
