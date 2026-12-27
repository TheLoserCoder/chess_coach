import { RotateCcw, Search, Undo2 } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import type { PlayStep } from '../../lib/course';
import { sideOf } from '../../lib/lesson';
import { isRival } from '../../lib/module';
import { endOf } from '../../lib/match';
import { moveSquares, pickHumanMove } from '../../lib/maia';
import { lineOf, treeOf } from '../../lib/line';
import { createTree, currentNode, goTo, outcome, playMove, takeBack, type GameTree, type MoveInput } from '../../lib/tree';
import { BoardScreen } from '../BoardScreen';
import { IconButton } from '../kit';
import { MoveList } from '../MoveList';
import { keepMove, keepResult } from '../outbox';
import { useMaia } from '../useMaia';
import { go } from '../router';
import { makeId, openGame } from '../storage';
import { sound, squares, type Frame } from './frame';
import { Prose } from './Prose';
import { useKeep, useStory } from './useAside';
import { StageBoard, useWalking } from './Stage';

/** After so many own moves the position from the lesson has been played out. */
const ENOUGH = 10;

/** Plays the position from the lesson against Maia. A game with a rival is a real one: no help, no moves back, and only a win counts. */
export function Sparring({ step, frame }: { step: PlayStep; frame: Frame }) {
  const [left] = useState(() => {
    const spot = frame.spot as { tree: GameTree; game: string; helped?: boolean } | undefined;
    return spot?.tree.nodes[spot.tree.root]?.fen === createTree(step.fen).nodes[createTree(step.fen).root].fen ? spot : undefined;
  });
  const [tree, setTree] = useState<GameTree>(() => left?.tree ?? createTree(step.fen));
  const [game, setGame] = useState(() => left?.game ?? makeId());
  /** Opened in the sandbox since the player's last move: the next one is not only their own. */
  const [helped, setHelped] = useState(!!left?.helped);
  useKeep(frame, { tree, game, helped });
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

  const play = (move: MoveInput) => {
    const played = playMove(tree, move);
    if (!played) return;
    const next = currentNode(played);
    sound({ san: next.move!.san, fen: next.fen }, mine);
    setView(null);
    setTree(played);
    if (!mine) return;
    setHelped(false);
    void keepMove(
      { id: game, source: 'maia', playedAt: new Date().toISOString(), side: step.side, opponent: `Maia-3 ${step.rating}`, result: '*' },
      [{ fen: node.fen, uci: next.move!.uci, san: next.move!.san, after: next.fen, assisted: helped }],
    );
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
    if (result) void keepResult(game, result.result);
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
    setHelped(false);
    setTree(createTree(step.fen));
  };

  const leave = () => {
    if (!end) frame.keep({ tree, game, helped: true });
  };
  /** The whole game, with the moves of the opening before it, goes to the big board. */
  const review = () => {
    const whole = treeOf(story.game([], lineOf(tree)));
    if (!whole) return;
    leave();
    openGame(goTo(whole, whole.root));
    frame.change({ opponent: 'none', orientation: step.side });
    go('#/play?review');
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
      onSandbox={leave}
      game={() => story.game([], lineOf(look))}
      board={<StageBoard scene={frame.scene} fen={shown.fen} lastMove={squares((shown.move ?? story.last)?.uci)} orientation={step.side} onMove={play} locked={!mine || !!end || !!view} />}
      tools={[
        <>
          {!rival && <IconButton icon={Undo2} label="Вернуть ход" onClick={undo} disabled={own === 0 || !mine} />}
          <IconButton icon={RotateCcw} label="Начать заново" onClick={restart} disabled={!node.parent} />
        </>,
        null,
        rival ? null : frame.barButton,
      ]}
      header={frame.header(<h2 className="two-lines">{step.title ?? step.goal}</h2>)}
      exit={frame.exit}
      footer={frame.footer(node.parent && (
        <>
          <button onClick={review}><Search size={18} />Разобрать</button>
          {end && <button className="primary" onClick={restart}><RotateCcw size={18} />Ещё партию</button>}
        </>
      ))}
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
