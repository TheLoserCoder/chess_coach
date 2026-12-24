import { RotateCcw, Undo2 } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import type { PlayStep } from '../../lib/course';
import { sideOf } from '../../lib/lesson';
import { moveSquares, pickHumanMove } from '../../lib/maia';
import { createTree, currentNode, goTo, outcome, playMove, takeBack, type GameTree, type MoveInput } from '../../lib/tree';
import { analyst } from '../analyst';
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

/** Plays the position from the lesson against Maia. */
export function Sparring({ step, frame }: { step: PlayStep; frame: Frame }) {
  const [left] = useState(() => {
    const spot = frame.spot as { tree: GameTree; game: string } | undefined;
    return spot?.tree.nodes[spot.tree.root]?.fen === createTree(step.fen).nodes[createTree(step.fen).root].fen ? spot : undefined;
  });
  const [tree, setTree] = useState<GameTree>(() => left?.tree ?? createTree(step.fen));
  const [game, setGame] = useState(() => left?.game ?? makeId());
  useKeep(frame, { tree, game });
  const node = currentNode(tree);
  const path = useMemo(() => {
    const list = [];
    for (let id: string | null = tree.current; id; id = tree.nodes[id].parent) list.unshift(tree.nodes[id]);
    return list;
  }, [tree]);
  const maia = useMaia(true, path.map((item) => item.fen), step.rating);
  const end = outcome(node.fen);
  const story = useStory(frame, step.fen, path);
  const mine = sideOf(node.fen) === step.side;
  const own = path.slice(1).filter((_, i) => sideOf(path[i].fen) === step.side).length;

  const play = (move: MoveInput) => {
    const played = playMove(tree, move);
    if (!played) return;
    const next = currentNode(played);
    sound(frame.settings, { san: next.move!.san, fen: next.fen }, mine);
    setTree(played);
    if (!mine) return;
    api
      .addGame(
        { id: game, source: 'maia', playedAt: new Date().toISOString(), side: step.side, opponent: `Maia-3 ${step.rating}`, result: '*' },
        [{ fen: node.fen, uci: next.move!.uci, san: next.move!.san, after: next.fen, assisted: false }],
      )
      .then(() => analyst.wake(), () => {});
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

  const enough = !!end || own >= ENOUGH;
  useEffect(() => {
    if (enough) void frame.save(0);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [enough]);

  const undo = () => {
    let back = takeBack(tree);
    if (sideOf(currentNode(back).fen) !== step.side && currentNode(back).parent) back = takeBack(back);
    setTree(back);
  };
  const restart = () => {
    setGame(makeId());
    setTree(createTree(step.fen));
  };

  const won = end === 'checkmate' && !mine;
  const text = end
    ? end !== 'checkmate' ? 'Ничья.' : won ? 'Мат, вы победили.' : 'Мат, победила Maia.'
    : maia.status.state === 'error'
      ? `Maia не запустилась: ${maia.status.message}`
      : mine ? 'Ваш ход.' : 'Maia думает…';
  return (
    <BoardScreen
      orientation={step.side}
      staged
      board={<StageBoard scene={frame.scene} fen={node.fen} lastMove={squares((node.move ?? story.last)?.uci)} orientation={step.side} onMove={play} locked={!mine || !!end} />}
      tools={[
        <IconButton icon={RotateCcw} label="Начать заново" onClick={restart} disabled={!node.parent} />,
        <IconButton icon={Undo2} label="Вернуть ход" onClick={undo} disabled={own === 0 || !mine} />,
        frame.barButton,
      ]}
      header={frame.header}
      footer={frame.footer(end ? <button className="primary" onClick={restart}><RotateCcw size={18} />Ещё партию</button> : undefined)}
    >
      <h2>{step.title ?? step.goal}</h2>
      {step.title && <p>{step.goal}</p>}
      <div className="task" role="status"><p className={end ? (won ? 'good' : 'bad') : 'muted'}>{text}</p></div>
      {step.text && !node.parent && <Prose text={step.text} />}
      {node.parent && <MoveList tree={tree} onSelect={(id) => setTree(goTo(tree, id))} />}
      <p className="muted">Соперник: Maia-3, {step.rating}. Ваши ходы попадут в «Ошибки».</p>
    </BoardScreen>
  );
}
