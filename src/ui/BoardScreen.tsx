import type { ReactNode } from 'react';
import { formatScore, winPercent, type Score } from '../lib/uci';

interface Props {
  /** Shows the evaluation bar; null hides it but keeps its place. */
  score?: Score | null;
  orientation: 'white' | 'black';
  board: ReactNode;
  toolbar: ReactNode;
  /** Header, body and footer of the panel. The body scrolls, so the page never grows. */
  header: ReactNode;
  children: ReactNode;
  footer?: ReactNode;
}

/** The one layout for games, lessons and tasks: only the panel differs. */
export function BoardScreen({ score, orientation, board, toolbar, header, children, footer }: Props) {
  return (
    <main className="board-screen">
      <section className="table" aria-label="Доска">
        <div className="board-row">
          <div
            className={`bar ${orientation}`}
            role="img"
            aria-label={score ? `Оценка ${formatScore(score)}` : 'Градусник выключен'}
            style={{ visibility: score === null ? 'hidden' : undefined }}
          >
            <div className="bar-white" style={{ '--share': (score ? winPercent(score) : 50) / 100 } as never} />
          </div>
          {board}
        </div>
        <div className="toolbar">{toolbar}</div>
      </section>
      <aside className="panel">
        <header className="panel-header">{header}</header>
        <div className="panel-body">{children}</div>
        {footer && <footer className="panel-footer">{footer}</footer>}
      </aside>
    </main>
  );
}
