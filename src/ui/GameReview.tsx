import { useCallback, useEffect, useRef, useState } from 'react';
import { nodesOf, weakMoves, type GameReview as Answer } from '../lib/game-review';
import { lineOf, treeOf, type Line } from '../lib/line';
import { titles } from '../lib/review';
import { goTo, toPgn, type GameTree } from '../lib/tree';
import { figurine } from '../lib/uci';
import { api } from './api';

interface Reviewed { line: Line; answer?: Answer; error?: string }
const same = (a: Line, b: Line) => a.start === b.start && a.moves.join() === b.moves.join();

/** The last review, so that the way back to the board does not count the game anew. */
let last: Reviewed | undefined;

/** The whole game on the board judged by the engine. The review stays while its moves are in the tree. */
export function useGameReview(tree: GameTree) {
  const [reviewed, setReviewed] = useState(last);
  const run = useCallback((game: GameTree) => {
    const line = lineOf(game);
    if (!line.moves.length) return;
    const show = (next: Reviewed) => {
      last = next;
      setReviewed(next);
    };
    const waiting: Reviewed = { line };
    show(waiting);
    // A later question replaces this one. The line alone is sent, without its branches.
    api.reviewGame(toPgn(treeOf(line)!)).then(
      (answer) => last === waiting && show({ line, answer }),
      (reason) => last === waiting && show({ line, error: (reason as Error).message }),
    );
  }, []);
  const ids = reviewed && nodesOf(tree, reviewed.line);
  const shown = ids ? reviewed : undefined;
  return {
    run,
    shown,
    ids: ids ?? [],
    busy: !!shown && !shown.answer && !shown.error,
    /** The line on the board has its review. */
    done: !!shown?.answer && same(shown.line, lineOf(tree)),
    marks: shown?.answer && ids ? weakMoves(shown.answer, ids) : undefined,
  };
}

const sides = [['white', 'Белые'], ['black', 'Чёрные']] as const;

/** Where the game was decided: the count of both sides and its most costly moves, each opens on the board. */
export function GameReview({ review: { shown, ids, busy, marks }, tree, onSelect }: { review: ReturnType<typeof useGameReview>; tree: GameTree; onSelect: (tree: GameTree) => void }) {
  const section = useRef<HTMLElement>(null);
  // On a phone the review is under the moves. scrollIntoView would also scroll the page and pull the board away.
  useEffect(() => {
    const body = section.current?.closest('.panel-body');
    if (!body) return;
    const [mine, frame] = [section.current!.getBoundingClientRect(), body.getBoundingClientRect()];
    if (mine.bottom > frame.bottom) body.scrollTop += Math.min(mine.top - frame.top, mine.bottom - frame.bottom);
  }, [shown]);
  if (!shown) return null;
  const { answer, error } = shown;
  return (
    <section ref={section} className="game-review" aria-label="Разбор партии" aria-busy={busy}>
      <h3>Разбор партии</h3>
      {busy && <p className="muted" role="status">Движок разбирает всю партию. Обычно это меньше минуты.</p>}
      {error && <p className="error" role="alert">Не получилось разобрать партию: {error}</p>}
      {answer && (
        <>
          <table>
            <thead><tr><td /><th scope="col">Неточности</th><th scope="col">Ошибки</th><th scope="col">Грубые</th></tr></thead>
            <tbody>
              {sides.map(([side, name]) => (
                <tr key={side}>
                  <th scope="row"><i className={`side ${side}`} />{name}</th>
                  <td>{answer[side].inaccuracies}</td><td>{answer[side].mistakes}</td><td>{answer[side].blunders}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {answer.moments.length ? (
            <ul className="moments">
              {answer.moments.map((ply) => {
                const { move, by, better } = answer.moves[ply - 1];
                const verdict = marks![ids[ply]];
                return (
                  <li key={ply}>
                    <button aria-current={tree.current === ids[ply] ? 'step' : undefined} onClick={() => onSelect(goTo(tree, ids[ply]))}>
                      <i className={`side ${by}`} role="img" aria-label={by === 'white' ? 'Белые' : 'Чёрные'} />
                      <strong>{figurine(move)}</strong>
                      <span className="bad">{titles[verdict]}</span>
                      {better && <span className="muted">Сильнее было {figurine(better)}</span>}
                    </button>
                  </li>
                );
              })}
            </ul>
          ) : <p className="good">Ошибок движок не нашёл.</p>}
        </>
      )}
    </section>
  );
}
