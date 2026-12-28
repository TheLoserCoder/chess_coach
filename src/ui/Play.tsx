import { Chess } from 'chess.js';
import {
  ArrowUpDown, ChevronDown, ChevronFirst, ChevronLast, ChevronLeft, ChevronRight, ClipboardPaste, Copy, Ellipsis,
  GitBranch, Lightbulb, MessageSquareText, MoveUpRight, Plus, RotateCcw, Search, Swords, Thermometer, Trash2, Undo2, Users,
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { lineOf } from '../lib/line';
import { moveSquares, pickHumanMove, RATINGS } from '../lib/maia';
import { candidates, isLearned, pickAwkwardMove } from '../lib/opponent';
import { finalScore, reviewMove } from '../lib/review';
import {
  createTree, currentNode, goBack, goForward, goTo, goToEnd, outcome, parseGame, playMove, promoteLine, removeBranch, takeBack, toPgn,
  type GameTree, type MoveInput,
} from '../lib/tree';
import { figurine, formatScore } from '../lib/uci';
import { analyst } from './analyst';
import { api } from './api';
import type { BoardArrow } from './Arrows';
import { Board } from './Board';
import { engineArrows, EngineLines } from './EngineLines';
import { GameReview, useGameReview } from './GameReview';
import { useLast } from './useLast';
import { BoardScreen } from './BoardScreen';
import { Choice, IconButton, Popover, useToast } from './kit';
import { MoveList } from './MoveList';
import { MoveReview } from './MoveReview';
import { keepMove, keepResult, STUCK, useStuck } from './outbox';
import { replace } from './router';
import { play as playSound, soundOf } from './sound';
import { loadGameId, loadTree, newGameId, openGame, save, takeReplaced, type Assists, type Settings } from './storage';
import { REVIEW_DEPTH, useEngine } from './useEngine';
import { isRare, Popular, useStats } from './Popular';
import { tutor, useScreen, useTutor } from './tutor/store';
import { useMaia } from './useMaia';

const outcomeText = { checkmate: 'Мат', stalemate: 'Пат', draw: 'Ничья' };
const sides = [['none', 'Нет'], ['white', 'Белые'], ['black', 'Чёрные']] as const;

export interface SettingsProps {
  settings: Settings;
  change: (part: Partial<Settings>) => void;
}

export function Play({ settings, change, fen: startFen, review: reviewAtOnce = false }: SettingsProps & { fen?: string; review?: boolean }) {
  const [tree, setTree] = useState(loadTree);
  const [tab, setTab] = useState<'review' | 'engine'>('review');
  const [hint, setHint] = useState(0);
  const [toast, setNotice] = useToast();
  const gameId = useRef('');
  gameId.current ||= loadGameId();
  /** The game in which the player has been told that moves with hints are kept apart. */
  const warned = useRef('');

  useEffect(() => save('tree', tree), [tree]);

  /** The game that has just left the board. The offer stands in the footer: a message over the panel would hide the review. */
  const [replaced, setReplaced] = useState<{ back: () => void } | null>(null);
  useEffect(() => {
    if (!replaced) return;
    const timer = setTimeout(() => setReplaced(null), 10_000);
    return () => clearTimeout(timer);
  }, [replaced]);

  /** After another game has taken the board. */
  const offerBack = () => {
    const old = takeReplaced();
    if (!old) return;
    setReplaced({
      back: () => {
        gameId.current = old.game;
        save('game', old.game);
        setTree(old.tree);
        change(old.settings);
        setReplaced(null);
      },
    });
  };
  // A game opened from another screen is on the board already.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(offerBack, []);

  // An address with a position, such as #/play?fen=…, opens it once and then becomes the plain one.
  useEffect(() => {
    if (!startFen) return;
    try {
      const opened = parseGame(startFen);
      gameId.current = openGame(opened);
      setTree(opened);
      offerBack();
    } catch (reason) {
      setNotice((reason as Error).message);
    }
    // Not a step of its own: «back» would come to the position again and start the game anew.
    replace('#/play');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [startFen]);

  const whole = useGameReview(tree);
  // «Разобрать» on another screen has put its game on the board.
  useEffect(() => {
    if (!reviewAtOnce) return;
    setTab('review');
    whole.run(tree);
    replace('#/play');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [reviewAtOnce]);

  const stuck = useStuck();
  const node = currentNode(tree);
  const parent = node.parent ? tree.nodes[node.parent] : null;
  const { assists } = settings;
  const { opponent, rating, awkward } = settings;
  const sideToMove = node.fen.split(' ')[1] === 'w' ? 'white' : 'black';
  // Claude can take a side in this very game instead of Maia.
  const claude = useTutor((state) => state.side);
  const rival = claude ?? opponent;

  // Against an opponent the review stays on the player's own move after the reply.
  const justAnswered = rival !== 'none' && sideToMove !== rival;
  const reviewed = justAnswered && parent?.move ? parent : node;
  const beforeReviewed = reviewed.parent ? tree.nodes[reviewed.parent] : null;
  const { status, retry, find } = useEngine(
    settings.engine,
    node.fen,
    beforeReviewed ? (reviewed === node ? [beforeReviewed.fen] : [beforeReviewed.fen, reviewed.fen]) : [],
  );
  const analysis = find(node.fen);
  const beforeAnalysis = beforeReviewed ? find(beforeReviewed.fen) : undefined;
  const afterAnalysis = find(reviewed.fen);

  const fens = useMemo(() => {
    const path = [];
    for (let at: string | null = tree.current; at; at = tree.nodes[at].parent) path.unshift(tree.nodes[at].fen);
    return path;
  }, [tree]);
  const maia = useMaia(tab === 'engine' || opponent !== 'none' || assists.people, fens, rating);
  const { prediction } = maia;
  const stats = useStats(tab === 'engine' ? node.fen : null);

  const update = useCallback((next: (tree: GameTree) => GameTree) => {
    setHint(0);
    setTree(next);
  }, []);

  const restart = (next: GameTree) => {
    gameId.current = openGame(next);
    playSound('start');
    update(() => next);
    offerBack();
  };

  // Maia's moves and the player's own are explained next to the board while the game goes on.
  const training = claude || opponent === 'none' ? undefined : { on: settings.coach, game: gameId.current, rival: opponent, rating };
  const coached = !!training?.on;
  useScreen({
    title: coached ? 'Учебная партия' : 'Обычная партия',
    note: coached ? `Ученик играет ${opponent === 'white' ? 'чёрными' : 'белыми'} против Maia ${rating}, тренер объясняет ходы обеих сторон.` : undefined,
    tree,
    setTree: update,
    training,
    setCoach: (coach) => change({ coach }),
    again: () => restart(createTree()),
  });
  useEffect(() => {
    if (coached) tutor.toggle(true);
  }, [coached]);
  // The next lesson must not open under the panel of this game.
  const guided = useRef(coached);
  guided.current = coached;
  useEffect(
    () => () => {
      if (guided.current) tutor.toggle(false);
    },
    [],
  );
  useEffect(() => {
    if (!claude) return;
    gameId.current = newGameId();
    change({ opponent: 'none', orientation: claude === 'white' ? 'black' : 'white' });
  }, [claude, change]);

  const play = useCallback((move: MoveInput) => update((t) => playMove(t, move) ?? t), [update]);

  /** The player's move. Against an opponent it also goes to the analyst. */
  const onMove = (move: MoveInput) => {
    const played = rival !== 'none' && sideToMove !== rival ? playMove(tree, move) : null;
    play(move);
    if (!played) return;
    const next = currentNode(played);
    const assisted = coached || hint > 0 || assists.arrows || assists.people || tab === 'engine';
    if (assisted && warned.current !== gameId.current) {
      warned.current = gameId.current;
      setNotice(coached
        ? 'Ходы учебной партии хранятся отдельно и не идут в статистику ошибок: тренер подсказывает.'
        : 'Ход с подсказкой хранится отдельно. В статистику ошибок идут ходы без стрелок и линий движка.');
    }
    const game = {
      id: gameId.current,
      source: 'maia' as const,
      playedAt: new Date().toISOString(),
      side: sideToMove,
      opponent: claude ? 'Claude' : `Maia-3 ${rating}`,
      result: '*',
    } as const;
    void keepMove(game, [{ fen: node.fen, uci: next.move!.uci, san: next.move!.san, after: next.fen, assisted }]);
  };

  /** Takes back the player's last move, together with the reply to it. */
  const undo = useCallback(
    () =>
      update((t) => {
        const back = takeBack(t);
        const { fen, parent: before } = currentNode(back);
        const rivalToMove = rival !== 'none' && (fen.split(' ')[1] === 'w') === (rival === 'white');
        return rivalToMove && before ? takeBack(back) : back;
      }),
    [rival, update],
  );

  // Maia answers only at the end of a line, so that an old game can be browsed freely.
  const maiaToMove = !claude && sideToMove === opponent && node.children.length === 0;
  useEffect(() => {
    if (!maiaToMove || !prediction) return;
    let cancelled = false;
    const choose = async () => {
      const usual = { move: pickHumanMove(prediction.moves), avoided: null };
      if (!awkward) return usual;
      const options = candidates(prediction.fen, prediction.moves);
      const answers = await api.answers(options.map((option) => option.key));
      if (!options.some((option) => isLearned(answers[option.key]))) return usual;
      return pickAwkwardMove(options, answers, await analyst.analyse(prediction.fen, 12, 12)) ?? usual;
    };
    const pause = new Promise((resolve) => setTimeout(resolve, 500));
    void Promise.all([choose().catch(() => ({ move: pickHumanMove(prediction.moves), avoided: null })), pause]).then(([{ move, avoided }]) => {
      if (cancelled || !move) return;
      play(moveSquares(move.uci));
      if (avoided) setNotice(`На ${figurine(avoided.san)} вы уже отвечаете хорошо, поэтому Maia сыграла ${figurine(move.san)}.`);
    });
    return () => {
      cancelled = true;
    };
    // setNotice only shows a message.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [maiaToMove, prediction, awkward, play]);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.ctrlKey || event.metaKey || event.altKey) return;
      if ((event.target as HTMLElement).closest('input, textarea, select')) return;
      const action = { ArrowLeft: goBack, ArrowRight: goForward, Home: (t: GameTree) => goTo(t, t.root), End: goToEnd }[event.key];
      if (!action) return;
      event.preventDefault();
      update(action);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [update]);

  const end = useMemo(() => outcome(node.fen), [node.fen]);
  // The player's own game that ended on the board gets its result.
  useEffect(() => {
    if (!end || rival === 'none' || !node.move) return;
    const result = end !== 'checkmate' ? '1/2-1/2' : sideToMove === 'white' ? '0-1' : '1-0';
    void keepResult(gameId.current, result);
  }, [end, rival, node, sideToMove]);
  const check = useMemo(() => new Chess(node.fen).isCheck(), [node.fen]);
  const score = finalScore(node.fen) ?? analysis?.lines[0]?.score;

  const review = useMemo(() => {
    if (!reviewed.move || !beforeAnalysis || beforeAnalysis.depth < REVIEW_DEPTH) return null;
    if (!finalScore(reviewed.fen) && (!afterAnalysis || afterAnalysis.depth < REVIEW_DEPTH)) return null;
    return reviewMove(beforeAnalysis, reviewed.move.uci, reviewed.fen, afterAnalysis);
  }, [reviewed, beforeAnalysis, afterAnalysis]);

  const best = analysis?.lines[0]?.pv[0];
  const arrows = useMemo<BoardArrow[]>(() => {
    if (end || hint === 1) return [];
    if (hint >= 2 && best) return [{ uci: best, tone: 'good', main: true }];
    const engine = assists.arrows ? engineArrows(analysis) : [];
    if (!assists.people || !prediction) return engine;
    // With people's moves on the board the engine keeps only its best one. Labels are shares in percent.
    const people: BoardArrow[] = prediction.moves
      .slice(0, 3)
      .filter((move) => move.share >= 0.05)
      .map((move) => ({ uci: move.uci, tone: 'people', label: String(Math.min(99, Math.round(move.share * 100))) }));
    const [first] = engine;
    const same = people.find((arrow) => arrow.uci === first?.uci);
    return [...(first ? [{ ...first, label: same?.label }] : []), ...people.filter((arrow) => arrow !== same)];
  }, [analysis, assists.arrows, assists.people, best, end, hint, prediction]);

  const shownScore = useLast(score, tree.root);
  const shownAnalysis = useLast(analysis, tree.root);

  // A sound for every step forward, whoever makes it.
  const heard = useRef(tree.current);
  useEffect(() => {
    if (node.move && node.parent === heard.current) {
      playSound(soundOf(node.move.san, end, rival !== 'none' && sideToMove !== rival));
    }
    heard.current = tree.current;
  }, [tree.current, node, end, rival, sideToMove]);

  const toggle = (key: keyof Assists) => change({ assists: { ...assists, [key]: !assists[key] } });
  const copyPgn = async () => {
    const pgn = toPgn(tree);
    try {
      await navigator.clipboard.writeText(pgn);
      setNotice('PGN скопирован');
    } catch {
      // Without https a phone gives no clipboard, so show the text itself.
      setNotice(pgn);
    }
  };

  const hintNames = ['Подсказать фигуру', 'Показать ход', 'Ход показан'];
  return (
    <BoardScreen
      bar
      score={assists.bar ? shownScore : null}
      game={() => lineOf(tree)}
      orientation={settings.orientation}
      board={
        <Board
          fen={node.fen}
          lastMove={node.move && [node.move.from, node.move.to]}
          check={check}
          orientation={settings.orientation}
          arrows={arrows}
          marked={hint === 1 && !end ? best?.slice(0, 2) : undefined}
          onMove={onMove}
        />
      }
      tools={[
        <>
          <IconButton icon={Undo2} label="Вернуть ход" onClick={undo} disabled={!parent} />
          <IconButton icon={Lightbulb} label={hintNames[Math.min(hint, 2)]} onClick={() => setHint((h) => h + 1)} disabled={!best || !!end || hint >= 2} />
        </>,
        <>
          <IconButton className="wide-only" icon={ChevronFirst} label="В начало" onClick={() => update((t) => goTo(t, t.root))} disabled={!parent} />
          <IconButton icon={ChevronLeft} label="Назад" onClick={() => update(goBack)} disabled={!parent} />
          <IconButton icon={ChevronRight} label="Вперёд" onClick={() => update(goForward)} disabled={!node.children.length} />
          <IconButton className="wide-only" icon={ChevronLast} label="В конец" onClick={() => update(goToEnd)} disabled={!node.children.length} />
        </>,
        <>
          <IconButton icon={Thermometer} label="Градусник" pressed={assists.bar} onClick={() => toggle('bar')} />
          <IconButton icon={MoveUpRight} label="Стрелки движка" pressed={assists.arrows} onClick={() => toggle('arrows')} />
          <IconButton icon={Users} label="Ходы людей" pressed={assists.people} onClick={() => toggle('people')} />
          <IconButton icon={MessageSquareText} label="Разбор хода" pressed={assists.review} onClick={() => toggle('review')} />
          <IconButton icon={ArrowUpDown} label="Перевернуть доску" onClick={() => change({ orientation: settings.orientation === 'white' ? 'black' : 'white' })} />
        </>,
      ]}
      header={
        <>
          <Popover
            label="Соперник"
            className="chip"
            trigger={
              <>
                <Swords size={16} strokeWidth={1.75} />
                {claude ? `Claude, ${claude === 'white' ? 'белые' : 'чёрные'}` : opponent === 'none' ? 'Соперник: нет' : `Maia ${rating}, ${opponent === 'white' ? 'белые' : 'чёрные'}`}
                <ChevronDown size={14} />
              </>
            }
          >
            {() => (
              <div className="settings">
                <span>Maia играет</span>
                <Choice
                  label="Maia играет"
                  value={opponent}
                  options={sides}
                  onChange={(next) => {
                    gameId.current = newGameId();
                    tutor.setSide(null);
                    change({
                      opponent: next,
                      orientation: next === 'none' ? settings.orientation : next === 'white' ? 'black' : 'white',
                    });
                  }}
                />
                <label htmlFor="rating">Рейтинг</label>
                <select id="rating" value={rating} onChange={(e) => change({ rating: Number(e.target.value) })}>
                  {RATINGS.map((value) => (
                    <option key={value}>{value}</option>
                  ))}
                </select>
                <label htmlFor="awkward" title="Реже то, на что вы уже хорошо отвечаете, и чаще то, где ошибались">Неудобные ходы</label>
                <input id="awkward" type="checkbox" checked={awkward} onChange={(e) => change({ awkward: e.target.checked })} />
                <label htmlFor="coach">Тренер объясняет ходы</label>
                <input id="coach" type="checkbox" checked={settings.coach} disabled={opponent === 'none'} onChange={(e) => change({ coach: e.target.checked })} />
              </div>
            )}
          </Popover>
          <span className="turn" role="status">
            {end ? outcomeText[end] : <i className={`side ${sideToMove}`} role="img" aria-label={sideToMove === 'white' ? 'Ход белых' : 'Ход чёрных'} />}
            {assists.bar && shownScore && <strong>{formatScore(shownScore)}</strong>}
          </span>
          <Popover label="Ещё" className="icon-button" trigger={<Ellipsis size={20} strokeWidth={1.75} />}>
            {(close) => (
              <Menu
                items={[
                  [Plus, 'Новая доска', () => restart(createTree()), false],
                  [Copy, 'Скопировать PGN', copyPgn, !tree.nodes[tree.root].children.length],
                  [GitBranch, 'Сделать ветку главной', () => update((t) => promoteLine(t, t.current)), !node.move],
                  [Trash2, 'Удалить ходы отсюда', () => update((t) => removeBranch(t, t.current)), !node.move],
                ]}
                onLoad={restart}
                close={close}
              />
            )}
          </Popover>
        </>
      }
      footer={
        <>
          {replaced && <button onClick={replaced.back}><Undo2 size={18} strokeWidth={1.75} />К прежней партии</button>}
          <span className="gap" />
          <button aria-label="Разобрать партию" onClick={() => { setTab('review'); whole.run(tree); }} disabled={whole.busy || whole.done || !tree.nodes[tree.root].children.length}>
            <Search size={18} strokeWidth={1.75} /><span>Разобрать<span className={replaced ? 'wide-only' : undefined}> партию</span></span>
          </button>
        </>
      }
    >
      <div className="tabs" role="tablist">
        <button role="tab" aria-selected={tab === 'review'} onClick={() => setTab('review')}>Разбор</button>
        <button role="tab" aria-selected={tab === 'engine'} onClick={() => setTab('engine')}>Движок и люди</button>
      </div>

      {tab === 'review' && (
        <>
          {assists.review && (
            <MoveReview
              san={reviewed.move?.san}
              review={review}
              status={status}
              action={review?.better && (
                <IconButton
                  icon={RotateCcw}
                  label="Переиграть с подсказкой"
                  onClick={() => {
                    undo();
                    setHint(1);
                  }}
                />
              )}
            />
          )}
          <MoveList tree={tree} onSelect={(id) => update((t) => goTo(t, id))} marks={whole.marks} />
          <GameReview review={whole} tree={tree} onSelect={(next) => update(() => next)} />
        </>
      )}

      {tab === 'engine' && (
        <>
          <EngineLines analysis={end ? undefined : shownAnalysis} fresh={!!analysis} onPlay={(uci) => onMove(moveSquares(uci))} />
          <Popular stats={end ? undefined : stats} prediction={isRare(stats) ? prediction : undefined} rating={rating} onPlay={(uci) => onMove(moveSquares(uci))} />
          <p className="muted engine-state">
            {status.state === 'ready'
              ? `Stockfish 19, ${{ native: 'на компьютере', full: 'полный', lite: 'лёгкий' }[status.kind]}, потоков ${status.threads}, глубина ${shownAnalysis?.depth ?? 0}`
              : 'Загружаю Stockfish 19…'}
          </p>
        </>
      )}

      {stuck && <p className="error" role="alert">{STUCK}</p>}
      {status.state === 'error' && (
        <p className="error" role="alert">
          Движок не запустился: {status.message}. <button onClick={retry}>Повторить</button>
        </p>
      )}
      {maia.status.state === 'error' && <p className="error" role="alert">Maia-3 не запустилась: {maia.status.message}.</p>}
      {toast}
    </BoardScreen>
  );
}

type MenuItem = [icon: typeof Plus, name: string, action: () => void, disabled: boolean];

function Menu({ items, onLoad, close }: { items: MenuItem[]; onLoad: (tree: GameTree) => void; close: () => void }) {
  const [text, setText] = useState<string | null>(null);
  const [error, setError] = useState('');
  if (text !== null) {
    return (
      <form
        onSubmit={(event) => {
          event.preventDefault();
          try {
            onLoad(parseGame(text));
            close();
          } catch (reason) {
            setError((reason as Error).message);
          }
        }}
      >
        <label htmlFor="game-text">Позиция (FEN) или партия (PGN)</label>
        <textarea id="game-text" rows={6} value={text} autoFocus onChange={(e) => setText(e.target.value)} />
        {error && <p className="error" role="alert">{error}</p>}
        <button className="primary" type="submit">Открыть</button>
      </form>
    );
  }
  return (
    <div className="menu">
      {items.map(([Icon, name, action, disabled]) => (
        <button key={name} disabled={disabled} onClick={() => { action(); close(); }}>
          <Icon size={18} strokeWidth={1.75} />
          {name}
        </button>
      ))}
      <button onClick={() => setText('')}>
        <ClipboardPaste size={18} strokeWidth={1.75} />
        Вставить партию
      </button>
    </div>
  );
}
