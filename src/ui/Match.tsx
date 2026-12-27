import { ArrowUpDown, ChevronLeft, ChevronRight, Flag, RotateCcw, Search } from 'lucide-react';
import { Chess } from 'chess.js';
import { useCallback, useEffect, useMemo, useReducer, useRef, useState } from 'react';
import type { Side } from '../lib/course';
import { sideOf } from '../lib/lesson';
import { afterMove, clockText, flagged, isTicking, nameOf, newMatch, other, paceOf, pathOf, thinkTime, winFor, type Ending, type Match as Game } from '../lib/match';
import { moveSquares, pickHumanMove } from '../lib/maia';
import { lineOf } from '../lib/line';
import { currentNode, goBack, goForward, goTo, outcome, playMove, type MoveInput } from '../lib/tree';
import { Board } from './Board';
import { BoardScreen } from './BoardScreen';
import { Empty, IconButton } from './kit';
import { sound, squares } from './lesson/frame';
import { MoveList } from './MoveList';
import { keepMove, keepResult, STUCK, useStuck } from './outbox';
import type { SettingsProps } from './Play';
import { go } from './router';
import { play as playSound } from './sound';
import { loadMatch, makeId, openGame, save } from './storage';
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
  const stuck = useStuck();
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
    const next = afterMove(match, played, mover, time);
    setMatch(mover === side ? { ...next, helped: false } : next);
    if (mover !== side) return;
    const game = {
      id: match.id, source: 'maia' as const, playedAt: new Date().toISOString(), side, opponent: `Maia-3 ${rating}`, result: '*',
      clock: control ? nameOf(control) : undefined,
    };
    void keepMove(game, [{ fen: before, uci: move!.uci, san: move!.san, after: fen, assisted: !!match.helped }]);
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
    if (over) void keepResult(match.id, over);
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

  /** Leaving the board stops the clock, and this is what is kept then. */
  const leave = () => {
    if (end) return;
    kept.current = { ...match, helped: true };
    save('match', kept.current);
  };

  const review = () => {
    leave();
    openGame(goTo(tree, tree.root));
    change({ opponent: 'none', orientation: side });
    go('#/play?review');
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
    : paused ? ['Часы стоят.', 'muted'] : [mine ? 'Ваш ход.' : 'Maia думает…', 'muted'];

  return (
    <BoardScreen
      alone
      onSandbox={leave}
      game={() => lineOf(look)}
      orientation={orientation}
      board={<Board fen={shown.fen} lastMove={squares(shown.move?.uci)} check={check} orientation={orientation} onMove={play} locked={!mine || !!end || paused || !!view} />}
      tools={[
        null,
        <>
          <IconButton icon={ChevronLeft} label="Назад" onClick={() => select(goBack(look).current)} disabled={!shown.parent} />
          <IconButton icon={ChevronRight} label="Вперёд" onClick={() => select(goForward(look).current)} disabled={!shown.children.length} />
        </>,
        <IconButton icon={ArrowUpDown} label="Перевернуть доску" onClick={() => setOrientation(other(orientation))} />,
      ]}
      clocks={[clock(other(orientation)), clock(orientation)]}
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
          <button onClick={review} disabled={!node.parent}><Search size={18} />Разобрать</button>
          {paused && <button className="primary" onClick={() => setPaused(false)}>Продолжить</button>}
        </>
      )}
    >
      <p className={tone} role="status">{verdict}</p>
      {stuck && <p className="error" role="alert">{STUCK}</p>}
      {node.parent && <MoveList tree={look} onSelect={select} />}
    </BoardScreen>
  );
}
