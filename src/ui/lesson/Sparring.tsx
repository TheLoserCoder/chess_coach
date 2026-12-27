import { RotateCcw, Undo2 } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import type { PlayStep } from '../../lib/course';
import { sideOf } from '../../lib/lesson';
import { isRival } from '../../lib/module';
import { endOf } from '../../lib/match';
import { moveSquares, pickHumanMove } from '../../lib/maia';
import { lineOf } from '../../lib/line';
import { createTree, currentNode, goTo, outcome, playMove, takeBack, type GameTree, type MoveInput } from '../../lib/tree';
import { api } from '../api';
import { BoardScreen } from '../BoardScreen';
import { IconButton } from '../kit';
import { MoveList } from '../MoveList';
import { useMaia } from '../useMaia';
import { makeId } from '../storage';
import { sound, squares, type Frame } from './frame';
import { Prose } from './Prose';
import { useKeep, useStory } from './useAside';
import { StageBoard, useWalking } from './Stage';

/** After so many own moves the position from the lesson has been played out. */
const ENOUGH = 10;

/** Plays the position from the lesson against Maia. A game with a rival is a real one: no help, no moves back, and only a win counts. */
export function Sparring({ step, frame }: { step: PlayStep; frame: Frame }) {
  const [left] = useState(() => {
    const spot = frame.spot as { tree: GameTree; game: string } | undefined;
    return spot?.tree.nodes[spot.tree.root]?.fen === createTree(step.fen).nodes[createTree(step.fen).root].fen ? spot : undefined;
  });
  const [tree, setTree] = useState<GameTree>(() => left?.tree ?? createTree(step.fen));
  const [game, setGame] = useState(() => left?.game ?? makeId());
  useKeep(frame, { tree, game });
  const rival = isRival(step);
  /** An earlier position the player looks at during a game with a rival. */
  const [view, setView] = useState<string | null>(null);
  const node = currentNode(tree);
  const path = useMemo(() => {
    const list = [];
    for (let id: string | null = tree.current; id; id = tree.nodes[id].parent) list.unshift(tree.nodes[id]);
    return list;
  }, [tree]);
  const maia = useMaia(true, path.map((item) => item.fen), step.rating);
  const result = rival ? endOf(tree) : null;
  const end = rival ? result?.by ?? null : outcome(node.fen);
  const story = useStory(frame, step.fen, path);
  const mine = sideOf(node.fen) === step.side;
  const own = path.slice(1).filter((_, i) => sideOf(path[i].fen) === step.side).length;

  const stored = useRef<Promise<unknown>>(Promise.resolve());
  const play = (move: MoveInput) => {
    const played = playMove(tree, move);
    if (!played) return;
    const next = currentNode(played);
    sound({ san: next.move!.san, fen: next.fen }, mine);
    setView(null);
    setTree(played);
    if (!mine) return;
    stored.current = stored.current
      .then(() => api.addGame(
        { id: game, source: 'maia', playedAt: new Date().toISOString(), side: step.side, opponent: `Maia-3 ${step.rating}`, result: '*' },
        [{ fen: node.fen, uci: next.move!.uci, san: next.move!.san, after: next.fen, assisted: false }],
      ))
      .catch(() => {});
  };

  const walking = useWalking();
  const { prediction } = maia;
  useEffect(() => {
    if (mine || end || walking || !prediction || node.children.length) return;
    const move = pickHumanMove(prediction.moves);
    const timer = setTimeout(() => move && play(moveSquares(move.uci)), 500);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mine, end, walking, prediction, node]);

  const won = end === 'checkmate' && !mine;
  // Against a bare king the task is to mate: ten moves or a stalemate are not enough.
  const bare = !(step.side === 'white' ? /[pnbrq]/ : /[PNBRQ]/).test(step.fen.split(' ')[0]);
  const strict = rival || bare;
  const enough = !!end || (!strict && own >= ENOUGH);
  const [over] = useState(enough);
  useEffect(() => {
    if (!enough || (rival && over && game === left?.game)) return;
    void frame.save(strict && !won ? 1 : 0);
    if (result) stored.current = stored.current.then(() => api.finishGame(game, result.result)).catch(() => {});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [enough]);

  const undo = () => {
    let back = takeBack(tree);
    if (sideOf(currentNode(back).fen) !== step.side && currentNode(back).parent) back = takeBack(back);
    setTree(back);
  };
  const restart = () => {
    setView(null);
    setGame(makeId());
    setTree(createTree(step.fen));
  };

  const text = end
    ? end !== 'checkmate' ? 'Ничья.' : won ? 'Мат, вы победили.' : 'Мат, победила Maia.'
    : maia.status.state === 'error'
      ? `Maia не запустилась: ${maia.status.message}`
      : mine ? 'Ваш ход.' : 'Maia думает…';
  const look = view ? goTo(tree, view) : tree;
  const shown = currentNode(look);
  return (
    <BoardScreen
      orientation={step.side}
      staged
      alone={rival}
      sandbox={!rival || !!end}
      game={() => story.game([], lineOf(look))}
      board={<StageBoard scene={frame.scene} fen={shown.fen} lastMove={squares((shown.move ?? story.last)?.uci)} orientation={step.side} onMove={play} locked={!mine || !!end || !!view} />}
      tools={[
        <IconButton icon={RotateCcw} label="Начать заново" onClick={restart} disabled={!node.parent} />,
        rival ? null : <IconButton icon={Undo2} label="Вернуть ход" onClick={undo} disabled={own === 0 || !mine} />,
        rival ? null : frame.barButton,
      ]}
      header={frame.header(<h2 className="two-lines">{step.title ?? step.goal}</h2>)}
      exit={frame.exit}
      footer={frame.footer(end ? <button className="primary" onClick={restart}><RotateCcw size={18} />Ещё партию</button> : undefined)}
    >
      {!frame.titled && <h2>{step.title ?? step.goal}</h2>}
      {step.title && <p>{step.goal}</p>}
      <div className="task" role="status"><p className={end ? (won ? 'good' : 'bad') : 'muted'}>{text}</p></div>
      {step.text && !node.parent && <Prose text={step.text} />}
      {node.parent && <MoveList tree={look} onSelect={(id) => (rival ? setView(id === tree.current ? null : id) : setTree(goTo(tree, id)))} />}
      <p className="muted">Соперник: Maia-3, {step.rating}. Ваши ходы попадут в «Ошибки».</p>
    </BoardScreen>
  );
}
