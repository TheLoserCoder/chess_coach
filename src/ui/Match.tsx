import { ArrowUpDown, ChevronLeft, ChevronRight, Flag, RotateCcw, Search } from 'lucide-react';
import { Chess } from 'chess.js';
import { useCallback, useEffect, useMemo, useReducer, useRef, useState } from 'react';
import type { Side } from '../lib/course';
import { sideOf } from '../lib/lesson';
import { afterMove, clockText, flagged, isTicking, nameOf, newMatch, other, paceOf, pathOf, thinkTime, winFor, type Ending, type Match as Game } from '../lib/match';
import { moveSquares, pickHumanMove } from '../lib/maia';
import { currentNode, goBack, goForward, goTo, outcome, playMove, type MoveInput } from '../lib/tree';
import { api } from './api';
import { Board } from './Board';
import { BoardScreen } from './BoardScreen';
import { Empty, IconButton } from './kit';
import { sound, squares } from './lesson/frame';
import { MoveList } from './MoveList';
import type { SettingsProps } from './Play';
import { Turn } from './Turn';
import { go } from './router';
import { play as playSound } from './sound';
import { loadMatch, makeId, newGameId, save } from './storage';
import { useMaia } from './useMaia';

const endings: Record<Ending, string> = { checkmate: 'Мат', stalemate: 'Пат', draw: 'Ничья', time: 'Время вышло', resign: 'Вы сдались' };

function verdictOf({ end, side }: Game): readonly [string, string] {
  if (end!.result === '1/2-1/2') return [end!.by === 'draw' ? 'Ничья.' : `${endings[end!.by]}, ничья.`, 'muted'];
  const won = end!.result === winFor(side);
  if (end!.by === 'resign') return ['Вы сдались.', 'bad'];
  return [`${endings[end!.by]}. ${won ? 'Вы победили.' : 'Победила Maia.'}`, won ? 'good' : 'bad'];
}

/** The current game against Maia: clocks, no help, and a result at the end. */
export function Match(props: SettingsProps) {
  const [stored, setStored] = useState(loadMatch);
  if (!stored) {
    return <main className="page"><Empty text="Партия ещё не начата." action={<a className="button primary" href="#/">Выбрать время</a>} /></main>;
  }
  const again = () => {
    const next = newMatch(makeId(), stored.control, other(stored.side), stored.rating);
    save('match', next);
    setStored(next);
  };
  return <Table key={stored.id} start={stored} again={again} {...props} />;
}

function Table({ start, again, change }: { start: Game; again: () => void } & SettingsProps) {
  const [match, setMatch] = useState(start);
  // A game that was left waits until the player is back at the board.
  const [paused, setPaused] = useState(() => isTicking(start));
  const [view, setView] = useState<string | null>(null);
  const [orientation, setOrientation] = useState<Side>(start.side);
  const [sure, setSure] = useState(false);
  const [problem, setProblem] = useState('');
  const [, tick] = useReducer((n: number) => n + 1, 0);

  const { tree, side, control, rating, end } = match;
  const node = currentNode(tree);
  const turn = sideOf(node.fen);
  const mine = turn === side;
  const fens = useMemo(() => pathOf(tree), [tree]);
  const maia = useMaia(!end, fens, rating);
  const { prediction } = maia;

  /** When the side to move began to think. Maia's clock waits until her network has answered. */
  const since = useRef<number | null>(null);
  const spent = () => (since.current === null ? 0 : performance.now() - since.current);
  const ticking = isTicking(match) && !paused;
  const thinking = !end && !paused && (mine || !!prediction);
  const leftOf = (who: Side) => match.left[who] - (ticking && who === turn ? spent() : 0);

  useEffect(() => {
    since.current = thinking ? performance.now() : null;
    if (!thinking || !ticking) return;
    const timer = setInterval(() => {
      if (match.left[turn] - spent() <= 0) setMatch(flagged(match, turn));
      else tick();
    }, 100);
    return () => clearInterval(timer);
  }, [match, thinking, ticking, turn]);

  // Leaving the board stops the clock: the game is kept with the time that was left.
  const kept = useRef(match);
  useEffect(() => {
    kept.current = match;
    save('match', match);
  }, [match]);
  const running = useRef(false);
  running.current = ticking && mine;
  useEffect(() => {
    const keep = () => {
      const game = kept.current;
      if (running.current) save('match', { ...game, left: { ...game.left, [game.side]: Math.max(1, game.left[game.side] - spent()) } });
    };
    window.addEventListener('pagehide', keep);
    return () => {
      window.removeEventListener('pagehide', keep);
      keep();
    };
  }, []);

  useEffect(() => {
    if (!start.end && !currentNode(start.tree).parent) playSound('start');
  }, [start]);

  const stored = useRef<Promise<unknown>>(Promise.resolve());
  const play = useCallback((input: MoveInput) => {
    const mover = sideOf(currentNode(match.tree).fen);
    const played = playMove(match.tree, input);
    if (!played || match.end) return;
    const time = spent();
    if (isTicking(match) && match.left[mover] <= time) return setMatch(flagged(match, mover));
    const before = currentNode(match.tree).fen;
    const { fen, move } = currentNode(played);
    sound({ san: move!.san, fen }, mover === side);
    setView(null);
    setMatch(afterMove(match, played, mover, time));
    if (mover !== side) return;
    const game = {
      id: match.id, source: 'maia' as const, playedAt: new Date().toISOString(), side, opponent: `Maia-3 ${rating}`, result: '*',
      clock: control ? nameOf(control) : undefined,
    };
    stored.current = stored.current
      .then(() => api.addGame(game, [{ fen: before, uci: move!.uci, san: move!.san, after: fen, assisted: false }]))
      .catch((error) => setProblem(`Ход не сохранён: ${error.message}`));
  }, [match, side, rating, control]);

  useEffect(() => {
    if (mine || end || paused || !prediction) return;
    const move = pickHumanMove(prediction.moves);
    const timer = setTimeout(() => move && play(moveSquares(move.uci)), thinkTime(match));
    return () => clearTimeout(timer);
    // The timer belongs to the position: a changed setting must not start it anew.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [match, mine, end, paused, prediction]);

  const over = end?.result;
  useEffect(() => {
    if (!over) return;
    stored.current = stored.current.then(() => api.finishGame(match.id, over)).catch((error) => setProblem(`Результат не сохранён: ${error.message}`));
  }, [over, match.id]);
  useEffect(() => {
    // A mate or a stalemate on the board has sounded with its move.
    if (end && end !== start.end && !outcome(node.fen)) {
      playSound(end.result === '1/2-1/2' ? 'draw' : end.result === winFor(side) ? 'victory' : 'defeat');
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [end]);

  useEffect(() => {
    if (!sure) return;
    const timer = setTimeout(() => setSure(false), 3000);
    return () => clearTimeout(timer);
  }, [sure]);
  const resign = () => (sure ? setMatch({ ...match, end: { by: 'resign', result: winFor(other(side)) } }) : setSure(true));

  const look = view ? goTo(tree, view) : tree;
  const shown = currentNode(look);
  const select = (id: string) => setView(id === tree.current ? null : id);
  const check = useMemo(() => new Chess(shown.fen).isCheck(), [shown.fen]);
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const step = { ArrowLeft: goBack, ArrowRight: goForward }[event.key];
      if (!step || event.ctrlKey || event.metaKey || event.altKey) return;
      event.preventDefault();
      select(step(look).current);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  const review = () => {
    newGameId();
    save('tree', goTo(tree, tree.root));
    change({ opponent: 'none', orientation: side });
    go('#/play');
  };

  const clock = (who: Side) => {
    const time = leftOf(who);
    return (
      <div className={`clock${!end && who === turn ? ' on' : ''}${control && time < 20_000 && !end ? ' low' : ''}`}>
        <span className="with-icon"><i className={`side ${who}`} role="img" aria-label={who === 'white' ? 'Белые' : 'Чёрные'} />{who === side ? 'Вы' : 'Maia'}</span>
        {control && <strong role="timer">{clockText(time)}</strong>}
      </div>
    );
  };
  const [verdict, tone] = end ? verdictOf(match) : maia.status.state === 'error'
    ? [`Maia не запустилась: ${maia.status.message}`, 'bad']
    : paused ? ['Часы стоят.', 'muted'] : [null, ''];

  return (
    <BoardScreen
      alone
      sandbox={!!end}
      orientation={orientation}
      board={<Board fen={shown.fen} lastMove={squares(shown.move?.uci)} check={check} orientation={orientation} onMove={play} locked={!mine || !!end || paused || !!view} turn={mine && !end && !paused && !view} />}
      tools={[
        <>
          <IconButton icon={ChevronLeft} label="Назад" onClick={() => select(goBack(look).current)} disabled={!shown.parent} />
          <IconButton icon={ChevronRight} label="Вперёд" onClick={() => select(goForward(look).current)} disabled={!shown.children.length} />
        </>,
        null,
        <IconButton icon={ArrowUpDown} label="Перевернуть доску" onClick={() => setOrientation(other(orientation))} />,
      ]}
      header={<><h2 className="crop">Maia {rating}</h2><span className="muted count-text">{control ? `${paceOf(control)} ${nameOf(control)}` : 'Без часов'}</span></>}
      footer={end ? (
        <>
          <button onClick={again}><RotateCcw size={18} />Реванш</button>
          <span className="gap" />
          <button className="primary" onClick={review}><Search size={18} />Разобрать</button>
        </>
      ) : (
        <>
          <button className={sure ? 'bad' : undefined} onClick={resign}><Flag size={18} />{sure ? 'Точно сдаться?' : 'Сдаться'}</button>
          <span className="gap" />
          {paused && <button className="primary" onClick={() => setPaused(false)}>Продолжить</button>}
        </>
      )}
    >
      <div className="clocks">{clock(other(side))}{clock(side)}</div>
      <div className="task" role="status">{verdict ? <p className={tone}>{verdict}</p> : <Turn side={side} mine={mine} waiting="Maia думает…" />}</div>
      {problem && <p className="error" role="alert">{problem}</p>}
      {node.parent && <MoveList tree={look} onSelect={select} />}
    </BoardScreen>
  );
}
