import { Chess } from 'chess.js';
import {
  ArrowUpDown, ChevronDown, ChevronFirst, ChevronLast, ChevronLeft, ChevronRight, ClipboardPaste, Copy, Ellipsis,
  GitBranch, Lightbulb, MessageSquareText, MoveUpRight, Plus, RotateCcw, Swords, Thermometer, Trash2, Undo2,
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { moveSquares, pickHumanMove, RATINGS } from '../lib/maia';
import { candidates, isLearned, pickAwkwardMove } from '../lib/opponent';
import { finalScore, reviewMove } from '../lib/review';
import {
  createTree, currentNode, goBack, goForward, goTo, goToEnd, outcome, parseGame, playMove, promoteLine, removeBranch, takeBack, toPgn,
  type GameTree, type MoveInput,
} from '../lib/tree';
import { figurine, formatScore, numbered, pvToSan } from '../lib/uci';
import { analyst } from './analyst';
import { api } from './api';
import type { BoardArrow } from './Arrows';
import { Board } from './Board';
import { BoardScreen } from './BoardScreen';
import { Choice, IconButton, Popover, useToast } from './kit';
import { MoveList } from './MoveList';
import { go } from './router';
import { playSound, soundOf } from './sound';
import { loadGameId, loadTree, newGameId, save, type Assists, type Settings } from './storage';
import { REVIEW_DEPTH, useEngine } from './useEngine';
import { useMaia } from './useMaia';

const outcomeText = { checkmate: 'Мат', stalemate: 'Пат', draw: 'Ничья' };
const sides = [['none', 'Нет'], ['white', 'Белые'], ['black', 'Чёрные']] as const;

export interface SettingsProps {
  settings: Settings;
  change: (part: Partial<Settings>) => void;
}

/** Keeps the last value while the next one is being computed, so that nothing on the page collapses. */
function useLast<T>(value: T | undefined, scope: unknown): T | undefined {
  const last = useRef<{ value?: T; scope: unknown }>({ scope });
  if (last.current.scope !== scope) last.current = { scope };
  if (value !== undefined) last.current.value = value;
  return last.current.value;
}

const LINES = [0, 1, 2];
const PEOPLE = [0, 1, 2, 3];

export function Play({ settings, change, fen: startFen }: SettingsProps & { fen?: string }) {
  const [tree, setTree] = useState(loadTree);
  const [tab, setTab] = useState<'review' | 'engine'>('review');
  const [hint, setHint] = useState(0);
  const [toast, setNotice] = useToast();
  const gameId = useRef('');
  gameId.current ||= loadGameId();

  useEffect(() => save('tree', tree), [tree]);

  // An address with a position, such as #/play?fen=…, opens it once and then becomes the plain one.
  useEffect(() => {
    if (!startFen) return;
    try {
      const opened = parseGame(startFen);
      gameId.current = newGameId();
      setTree(opened);
    } catch (reason) {
      setNotice((reason as Error).message);
    }
    go('#/play');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [startFen]);

  const node = currentNode(tree);
  const parent = node.parent ? tree.nodes[node.parent] : null;
  const { assists } = settings;
  const { opponent, rating, awkward } = settings;
  const sideToMove = node.fen.split(' ')[1] === 'w' ? 'white' : 'black';

  // Against Maia the review stays on the player's own move after Maia's reply.
  const maiaJustMoved = opponent !== 'none' && sideToMove !== opponent;
  const reviewed = maiaJustMoved && parent?.move ? parent : node;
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
  const maia = useMaia(tab === 'engine' || opponent !== 'none', fens, rating);
  const { prediction } = maia;

  const update = useCallback((next: (tree: GameTree) => GameTree) => {
    setHint(0);
    setTree(next);
  }, []);

  const play = useCallback((move: MoveInput) => update((t) => playMove(t, move) ?? t), [update]);

  /** The player's move. Against Maia it also goes to the analyst. */
  const onMove = (move: MoveInput) => {
    const played = opponent !== 'none' && sideToMove !== opponent ? playMove(tree, move) : null;
    play(move);
    if (!played) return;
    const next = currentNode(played);
    const assisted = hint > 0 || assists.arrows || tab === 'engine';
    const game = {
      id: gameId.current,
      source: 'maia' as const,
      playedAt: new Date().toISOString(),
      side: sideToMove,
      opponent: `Maia-3 ${rating}`,
      result: '*',
    } as const;
    api
      .addGame(game, [{ fen: node.fen, uci: next.move!.uci, san: next.move!.san, after: next.fen, assisted }])
      .then(() => analyst.wake())
      .catch((error) => setNotice(`Ход не попал к аналитику: ${error.message}`));
  };

  /** Takes back the player's last move, together with Maia's reply to it. */
  const undo = useCallback(
    () =>
      update((t) => {
        const back = takeBack(t);
        const { fen, parent: before } = currentNode(back);
        const maiaToMove = opponent !== 'none' && (fen.split(' ')[1] === 'w') === (opponent === 'white');
        return maiaToMove && before ? takeBack(back) : back;
      }),
    [opponent, update],
  );

  // Maia answers only at the end of a line, so that an old game can be browsed freely.
  const maiaToMove = sideToMove === opponent && node.children.length === 0;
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
  const check = useMemo(() => new Chess(node.fen).isCheck(), [node.fen]);
  const score = finalScore(node.fen) ?? analysis?.lines[0]?.score;

  const review = useMemo(() => {
    if (!reviewed.move || !beforeAnalysis || beforeAnalysis.depth < REVIEW_DEPTH) return null;
    if (!finalScore(reviewed.fen) && (!afterAnalysis || afterAnalysis.depth < REVIEW_DEPTH)) return null;
    return reviewMove(beforeAnalysis, reviewed.move.uci, reviewed.fen, afterAnalysis);
  }, [reviewed, beforeAnalysis, afterAnalysis]);

  const best = analysis?.lines[0]?.pv[0];
  const arrows = useMemo<BoardArrow[]>(() => {
    if (end || !best || hint === 1) return [];
    if (hint >= 2) return [{ uci: best, tone: 'good', main: true }];
    if (!assists.arrows || !analysis) return [];
    return analysis.lines.map((line, i) =>
      i === 0 ? { uci: line.pv[0], tone: 'good', main: true } : { uci: line.pv[0], tone: 'other', label: String(i + 1) },
    );
  }, [analysis, assists.arrows, best, end, hint]);

  const shownScore = useLast(score, tree.root);
  const shownAnalysis = useLast(analysis, tree.root);
  const shownPrediction = useLast(prediction, rating);

  // A sound for every step forward, whoever makes it.
  const heard = useRef(tree.current);
  useEffect(() => {
    if (node.move && node.parent === heard.current) {
      if (!settings.muted) void playSound(settings.soundSet, soundOf(node.move.san, end, opponent !== 'none' && sideToMove !== opponent));
    }
    heard.current = tree.current;
  }, [tree.current, node, end, opponent, sideToMove, settings.muted, settings.soundSet]);

  const toggle = (key: keyof Assists) => change({ assists: { ...assists, [key]: !assists[key] } });
  const restart = (next: GameTree) => {
    gameId.current = newGameId();
    update(() => next);
  };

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
      score={assists.bar ? shownScore : null}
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
      toolbar={
        <>
          <IconButton className="wide-only" icon={ChevronFirst} label="В начало" onClick={() => update((t) => goTo(t, t.root))} disabled={!parent} />
          <IconButton icon={ChevronLeft} label="Назад" onClick={() => update(goBack)} disabled={!parent} />
          <IconButton icon={ChevronRight} label="Вперёд" onClick={() => update(goForward)} disabled={!node.children.length} />
          <IconButton className="wide-only" icon={ChevronLast} label="В конец" onClick={() => update(goToEnd)} disabled={!node.children.length} />
          <span className="gap" />
          <IconButton icon={Undo2} label="Вернуть ход" onClick={undo} disabled={!parent} />
          <IconButton icon={Lightbulb} label={hintNames[Math.min(hint, 2)]} onClick={() => setHint((h) => h + 1)} disabled={!best || !!end || hint >= 2} />
          <IconButton icon={ArrowUpDown} label="Перевернуть доску" onClick={() => change({ orientation: settings.orientation === 'white' ? 'black' : 'white' })} />
          <span className="gap" />
          <IconButton icon={Thermometer} label="Градусник" pressed={assists.bar} onClick={() => toggle('bar')} />
          <IconButton icon={MoveUpRight} label="Стрелки движка" pressed={assists.arrows} onClick={() => toggle('arrows')} />
          <IconButton icon={MessageSquareText} label="Разбор хода" pressed={assists.review} onClick={() => toggle('review')} />
        </>
      }
      header={
        <>
          <Popover
            label="Соперник"
            className="chip"
            trigger={
              <>
                <Swords size={16} strokeWidth={1.75} />
                {opponent === 'none' ? 'Без соперника' : `Maia ${rating}, ${opponent === 'white' ? 'белые' : 'чёрные'}`}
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
    >
      <div className="tabs" role="tablist">
        <button role="tab" aria-selected={tab === 'review'} onClick={() => setTab('review')}>Разбор</button>
        <button role="tab" aria-selected={tab === 'engine'} onClick={() => setTab('engine')}>Движок и люди</button>
      </div>

      {tab === 'review' && (
        <>
          {assists.review && (
            <section className={`review ${review?.verdict ?? 'pending'}`} aria-live="polite">
              {reviewed.move ? (
                <h2>
                  {figurine(reviewed.move.san)}
                  <span>{review ? review.title : status.state === 'ready' ? 'Проверяю…' : 'Жду движок…'}</span>
                  {review?.better && (
                    <IconButton
                      icon={RotateCcw}
                      label="Переиграть с подсказкой"
                      onClick={() => {
                        undo();
                        setHint(1);
                      }}
                    />
                  )}
                </h2>
              ) : (
                <p className="muted">Сделайте ход за любую сторону</p>
              )}
              {review && <p>{figurine(review.text)}</p>}
            </section>
          )}
          <MoveList tree={tree} onSelect={(id) => update((t) => goTo(t, id))} />
        </>
      )}

      {tab === 'engine' && (
        <>
          <section className={`lines${analysis ? '' : ' stale'}`} aria-label="Линии движка">
            {LINES.map((i) => {
              // Lines of the previous position stay visible, but cannot be played.
              const line = end ? undefined : shownAnalysis?.lines[i];
              return (
                <button key={i} disabled={!line || !analysis} onClick={() => line && onMove(moveSquares(line.pv[0]))}>
                  <strong>{line && formatScore(line.score)}</strong>
                  <span>{line && shownAnalysis && figurine(numbered(shownAnalysis.fen, pvToSan(shownAnalysis.fen, line.pv)))}</span>
                </button>
              );
            })}
          </section>
          <section className={`people${prediction ? '' : ' stale'}`} aria-label="Ходы людей">
            <h2>Люди с рейтингом {rating}</h2>
            {PEOPLE.map((i) => {
              const move = end ? undefined : shownPrediction?.moves[i];
              return (
                <button key={i} disabled={!move || !prediction} onClick={() => move && onMove(moveSquares(move.uci))}>
                  <span>{move && figurine(move.san)}</span>
                  <span className="share"><i style={{ width: `${(move?.share ?? 0) * 100}%` }} /></span>
                  <strong>{move && `${Math.round(move.share * 100)}%`}</strong>
                </button>
              );
            })}
            <p className="muted">
              {shownPrediction
                ? `Белые выигрывают ${Math.round(shownPrediction.result.white * 100)}%, чёрные ${Math.round(shownPrediction.result.black * 100)}%`
                : 'Загружаю Maia-3…'}
            </p>
          </section>
          <p className="muted engine-state">
            {status.state === 'ready'
              ? `Stockfish 19, ${status.kind === 'full' ? 'полный' : 'лёгкий'}, потоков ${status.threads}, глубина ${shownAnalysis?.depth ?? 0}`
              : 'Загружаю Stockfish 19…'}
          </p>
        </>
      )}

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
