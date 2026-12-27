import { FlaskConical, GraduationCap } from 'lucide-react';
import type { ReactNode } from 'react';
import { joinLines, lineOf, sandboxHref, type Line } from '../lib/line';
import { formatScore, winPercent, type Score } from '../lib/uci';
import { IconButton } from './kit';
import { go } from './router';
import { BranchScreen } from './tutor/BranchScreen';
import { tutor, useTutor } from './tutor/store';
import { TutorPanel } from './tutor/TutorPanel';

interface Props {
  /** Shows the evaluation bar; null hides it but keeps its place. Without the prop there is no bar at all. */
  score?: Score | null;
  bar?: boolean;
  orientation: 'white' | 'black';
  board: ReactNode;
  /** `board` brings a bar of its own. */
  staged?: boolean;
  /** A game without help: no Claude and no moves of other people. */
  alone?: boolean;
  /** Whether the position can be opened in the sandbox: everywhere but in the sandbox itself. */
  sandbox?: boolean;
  /** Called just before the sandbox opens. */
  onSandbox?: () => void;
  /** The moves that led to the board and those after it that the player may see. The sandbox opens with them. */
  game: () => Line;
  /** The clocks: of the side at the top of the board and of the one at its bottom. */
  clocks?: [top: ReactNode, bottom: ReactNode];
  /**
   * Buttons under the board, in the same order everywhere. At the left edge what changes the game: take back, start anew.
   * In the middle the way through the moves, or the hint in a task. At the right edge the view: bar, arrows, turned board, sandbox.
   */
  tools: [left: ReactNode, middle: ReactNode, right: ReactNode];
  /** Header, body and footer of the panel. The body scrolls, so the page never grows. */
  header: ReactNode;
  /** The cross that leaves the screen: always the last one in the header. */
  exit?: ReactNode;
  children: ReactNode;
  footer?: ReactNode;
}

/** Five characters fit in the bar: from a pawn ten up the tenths do not matter. */
const short = (score: Score) => ('cp' in score && Math.abs(score.cp) >= 1000 ? `${score.cp > 0 ? '+' : '−'}${Math.round(Math.abs(score.cp) / 100)}` : formatScore(score));

/** The balance of the game: how much is White's, a line in the middle and the number next to it, on the stronger side's half. */
export function Bar({ score, orientation }: { score?: Score | null; orientation: 'white' | 'black' }) {
  const share = score ? winPercent(score) / 100 : 0.5;
  const white = share >= 0.5;
  return (
    <div
      className={`bar ${orientation}`}
      role="img"
      aria-label={score ? `Оценка ${formatScore(score)}` : 'Градусник выключен'}
      style={{ visibility: score === null ? 'hidden' : undefined }}
    >
      <div className="bar-white" style={{ '--share': share } as never} />
      <i className="bar-middle" />
      {score && <b className={`${white === (orientation === 'white') ? 'low' : 'high'}${white ? ' on-white' : ''}`}>{short(score)}</b>}
    </div>
  );
}

/** Opens the game on the board in the sandbox; «back» returns to the lesson or the game. */
export function ToSandbox({ game, orientation, onOpen }: { game: () => Line; orientation: 'white' | 'black'; onOpen?: () => void }) {
  return <IconButton icon={FlaskConical} label="Открыть в лаборатории" onClick={() => { onOpen?.(); go(sandboxHref(game(), orientation)); }} />;
}

/** The one layout for games, lessons and tasks: only the panel differs. */
export function BoardScreen({ score, bar = false, staged = false, alone = false, sandbox = true, onSandbox, game, orientation, board, clocks, tools, header, exit, children, footer }: Props) {
  const open = useTutor((state) => state.open);
  // The game or lesson waits underneath and goes on from the same place.
  const branch = useTutor((state) => state.branch);
  if (branch) return <BranchScreen tree={branch} game={() => joinLines(game(), lineOf(branch)) ?? lineOf(branch)} />;
  return (
    <main className={`board-screen${bar || staged ? '' : ' no-bar'}${clocks ? ' timed' : ''}`}>
      {clocks?.[0]}
      <section className="table" aria-label="Доска">
        <div className="board-row">
          {bar && <Bar score={score} orientation={orientation} />}
          {board}
        </div>
        <div className="toolbar">
          {tools.map((group, i) => <div className="group" key={i}>{group}{i === 2 && sandbox && <ToSandbox game={game} orientation={orientation} onOpen={onSandbox} />}</div>)}
        </div>
      </section>
      <aside className="panel">
        {open && !alone ? <TutorPanel /> : (
          <>
            <header className="panel-header">
              {header}
              {!alone && <IconButton icon={GraduationCap} label="Claude и ходы людей" onClick={() => tutor.toggle(true)} />}
              {exit}
            </header>
            <div className="panel-body">{children}</div>
            {footer && <footer className="panel-footer">{footer}</footer>}
          </>
        )}
      </aside>
      {clocks?.[1]}
    </main>
  );
}
