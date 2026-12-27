import { ArrowUpDown, ChevronLeft, ChevronRight, MoveUpRight, Thermometer, Undo2 } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import type { Line } from '../../lib/line';
import { finalScore } from '../../lib/review';
import { currentNode, goBack, goForward, outcome, takeBack, type GameTree } from '../../lib/tree';
import { Chess } from 'chess.js';
import { Board } from '../Board';
import { Bar, ToSandbox } from '../BoardScreen';
import { IconButton } from '../kit';
import { play, soundOf } from '../sound';
import { loadSettings } from '../storage';
import { useEngine } from '../useEngine';
import { useLast } from '../useLast';
import { sideToMove, tutor, useTutor } from './store';
import { TutorPanel } from './TutorPanel';

/** A game apart from the one on the screen: a variation, or a position played out against Claude. */
export function BranchScreen({ tree, game }: { tree: GameTree; game: () => Line }) {
  const [settings] = useState(loadSettings);
  const [bar, setBar] = useState(settings.assists.bar);
  const [arrows, setArrows] = useState(false);
  const side = useTutor((state) => state.side);
  const below = useTutor((state) => state.orientation);
  const [turned, setTurned] = useState(false);
  const natural = side ? (side === 'white' ? 'black' : 'white') : below;
  const orientation = turned ? (natural === 'white' ? 'black' : 'white') : natural;

  const node = currentNode(tree);
  const end = useMemo(() => outcome(node.fen), [node.fen]);
  const { find } = useEngine(bar || arrows ? settings.engine : null, node.fen, []);
  const analysis = find(node.fen);
  const score = useLast(finalScore(node.fen) ?? analysis?.lines[0]?.score, tree.root);

  const heard = useRef(tree.current);
  useEffect(() => {
    if (node.move && node.parent === heard.current) {
      play(soundOf(node.move.san, end, !!side && sideToMove(node.fen) !== side));
    }
    heard.current = tree.current;
  }, [tree.current, node, end, side]);

  // The lesson underneath listens to the same keys, so this one goes first and keeps them.
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (document.querySelector('dialog[open]') || event.ctrlKey || event.metaKey || event.altKey || (event.target as HTMLElement).closest('input, textarea, select')) return;
      const action = { ArrowLeft: goBack, ArrowRight: goForward }[event.key];
      if (!action) return;
      event.preventDefault();
      event.stopImmediatePropagation();
      tutor.change(action);
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, []);

  /** Takes back the player's own move, together with Claude's reply to it. */
  const undo = () => tutor.change((old) => {
    const back = takeBack(old);
    const now = currentNode(back);
    return side && sideToMove(now.fen) === side && now.parent ? takeBack(back) : back;
  });
  const lines = !arrows || end || !analysis ? [] : analysis.lines;
  return (
    <main className="board-screen">
      <section className="table" aria-label="Доска">
        <div className="board-row">
          <Bar score={bar ? score : null} orientation={orientation} />
          <Board
            fen={node.fen}
            lastMove={node.move && [node.move.from, node.move.to]}
            check={new Chess(node.fen).isCheck()}
            orientation={orientation}
            arrows={lines.map((line, i) => (i ? { uci: line.pv[0], tone: 'other', label: String(i + 1) } : { uci: line.pv[0], tone: 'good', main: true }))}
            onMove={tutor.play}
            locked={!!side && sideToMove(node.fen) === side && !node.children.length}
          />
        </div>
        <div className="toolbar">
          <div className="group">
            <IconButton icon={Undo2} label="Вернуть ход" onClick={undo} disabled={!node.parent} />
          </div>
          <div className="group">
            <IconButton icon={ChevronLeft} label="Назад" onClick={() => tutor.change(goBack)} disabled={!node.parent} />
            <IconButton icon={ChevronRight} label="Вперёд" onClick={() => tutor.change(goForward)} disabled={!node.children.length} />
          </div>
          <div className="group">
            <IconButton icon={Thermometer} label="Градусник" pressed={bar} onClick={() => setBar(!bar)} />
            <IconButton icon={MoveUpRight} label="Стрелки движка" pressed={arrows} onClick={() => setArrows(!arrows)} />
            <IconButton icon={ArrowUpDown} label="Перевернуть доску" onClick={() => setTurned(!turned)} />
            <ToSandbox game={game} orientation={orientation} />
          </div>
        </div>
      </section>
      <aside className="panel"><TutorPanel branch={tree} /></aside>
    </main>
  );
}
