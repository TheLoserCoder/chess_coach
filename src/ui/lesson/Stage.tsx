import { Chess } from 'chess.js';
import { createContext, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState, type ComponentProps, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import type { Course } from '../../lib/course';
import { createHistory } from '../../lib/history';
import { finalScore } from '../../lib/review';
import type { Analysis } from '../../lib/uci';
import { Board } from '../Board';
import { Bar } from '../BoardScreen';
import type { Settings } from '../storage';
import { engineArrows } from '../EngineLines';
import { useEngine, type EngineStatus } from '../useEngine';
import { useLast } from '../useLast';
import { squares } from './frame';

interface BoardProps extends Omit<ComponentProps<typeof Board>, 'check'> {
  /** The engine helps here: its arrows are drawn and `useHelp` gives its lines. It also looks at this earlier position. */
  helpFrom?: string;
}
interface Help {
  /** Of the position on the board. */
  analysis?: Analysis;
  /** Of the position before the last move. */
  before?: Analysis;
  status: EngineStatus;
  retry: () => void;
}
interface Shown {
  /** Changes with the step: then the pieces walk to the new position. */
  scene: string;
  board: BoardProps;
}

/** One move of the walk, in milliseconds. */
const PACE = 70;
/** Only this many moves are shown one by one. From further away all the pieces slide to their places at once. */
const FEW = 3;

const StageContext = createContext<{ host: HTMLElement; show: (shown: Shown) => void } | null>(null);
const WalkContext = createContext(false);
const HelpContext = createContext<Help | null>(null);

export const useHelp = () => useContext(HelpContext)!;

/** True while the board is on its way to the position of the step. */
export const useWalking = () => useContext(WalkContext);

/**
 * Holds the one board of a course. Steps come and go, the board stays, and between two steps its
 * pieces move to the new position, so that a lesson looks like one game and not like new positions.
 */
export function Stage({ course, settings, children }: { course: Course; settings: Settings; children: ReactNode }) {
  const history = useMemo(() => createHistory(course), [course]);
  const [host] = useState(() => {
    const element = document.createElement('div');
    element.className = 'stage';
    return element;
  });
  const [shown, setShown] = useState<Shown | null>(null);
  const [walk, setWalk] = useState<{ fen: string; uci?: string }[]>([]);
  const now = useRef<{ scene: string; fen: string } | null>(null);

  const show = useRef<(next: Shown) => void>(() => {});
  show.current = (next) => {
    const before = now.current;
    now.current = { scene: next.scene, fen: next.board.fen };
    if (before && before.scene !== next.scene) {
      const route = history.route(before.fen, next.board.fen);
      setWalk(route.length <= FEW ? route.slice(0, -1) : []);
    }
    setShown(next);
  };
  const context = useMemo(() => ({ host, show: (next: Shown) => show.current(next) }), [host]);

  useEffect(() => {
    if (!walk.length) return;
    const timer = setTimeout(() => setWalk((rest) => rest.slice(1)), PACE);
    return () => clearTimeout(timer);
  }, [walk]);

  const passing = walk[0];
  const fen = passing?.fen ?? shown?.board.fen ?? null;
  const { helpFrom, ...board } = shown?.board ?? {};
  const { find, status, retry } = useEngine(settings.assists.bar || helpFrom ? settings.engine : null, !passing ? fen : null, helpFrom ? [helpFrom] : []);
  const analysis = fen ? find(fen) : undefined;
  const before = helpFrom ? find(helpFrom) : undefined;
  const help = useMemo(() => ({ analysis, before, status, retry }), [analysis, before, status, retry]);
  const score = useLast(fen ? finalScore(fen) ?? analysis?.lines[0]?.score : undefined, course);
  const check = useMemo(() => !!fen && new Chess(fen).isCheck(), [fen]);

  return (
    <StageContext value={context}>
      <WalkContext value={walk.length > 0}>
        <HelpContext value={help}>{children}</HelpContext>
        {shown && createPortal(
          <>
            <Bar score={settings.assists.bar ? score : null} orientation={shown.board.orientation} />
            {passing
              ? <Board fen={passing.fen} lastMove={squares(passing.uci)} check={check} orientation={shown.board.orientation} onMove={() => {}} locked />
              : <Board {...shown.board} {...board} arrows={helpFrom ? [...engineArrows(analysis), ...(shown.board.arrows ?? [])] : shown.board.arrows} check={check} />}
          </>,
          host,
        )}
      </WalkContext>
    </StageContext>
  );
}

/** The place of the board on the screen of a step. */
export function StageBoard({ scene, ...board }: BoardProps & { scene: string }) {
  const stage = useContext(StageContext)!;
  const slot = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => void slot.current!.append(stage.host), [stage]);
  // Every render: the props hold new functions each time, and `show` does not render this component again.
  useLayoutEffect(() => stage.show({ scene, board }));
  return <div ref={slot} className="stage" />;
}
