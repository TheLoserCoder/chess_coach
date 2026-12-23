import { Chess } from 'chess.js';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { EngineKind } from '../lib/engine';
import { moveSquares, pickHumanMove, RATINGS } from '../lib/maia';
import { candidates, isLearned, pickAwkwardMove } from '../lib/opponent';
import { finalScore, reviewMove } from '../lib/review';
import {
  createTree,
  currentNode,
  goBack,
  goForward,
  goTo,
  goToEnd,
  outcome,
  parseGame,
  playMove,
  promoteLine,
  removeBranch,
  takeBack,
  toPgn,
  type GameTree,
  type MoveInput,
} from '../lib/tree';
import { figurine, formatScore, numbered, pvToSan, winPercent } from '../lib/uci';
import { analyst } from './analyst';
import { api } from './api';
import type { BoardArrow } from './Arrows';
import { Board } from './Board';
import { MoveList } from './MoveList';
import { allAssists, loadGameId, loadSettings, loadTree, newGameId, noAssists, save, type Assists, type Settings } from './storage';
import { playSound, soundOf, type SoundSet } from './sound';
import { REVIEW_DEPTH, useEngine } from './useEngine';
import { useMaia } from './useMaia';

const assistNames: [keyof Assists, string][] = [
  ['bar', 'Градусник'],
  ['arrows', 'Стрелки'],
  ['lines', 'Линии движка'],
  ['review', 'Разбор хода'],
  ['people', 'Ходы людей'],
];

const outcomeText = { checkmate: 'Мат', stalemate: 'Пат, ничья', draw: 'Ничья' };

/** Keeps the last value while the next one is being computed, so that nothing on the page collapses. */
function useLast<T>(value: T | undefined, scope: unknown): T | undefined {
  const last = useRef<{ value?: T; scope: unknown }>({ scope });
  if (last.current.scope !== scope) last.current = { scope };
  if (value !== undefined) last.current.value = value;
  return last.current.value;
}

const LINES = [0, 1, 2];
const PEOPLE = [0, 1, 2, 3];

export function Sandbox() {
  const [tree, setTree] = useState(loadTree);
  const [settings, setSettings] = useState(loadSettings);
  const [hint, setHint] = useState(0);
  const [importing, setImporting] = useState(false);
  const [notice, setNotice] = useState('');
  const gameId = useRef('');
  gameId.current ||= loadGameId();

  useEffect(() => save('tree', tree), [tree]);
  useEffect(() => save('settings', settings), [settings]);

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
  const maia = useMaia(assists.people || opponent !== 'none', fens, rating);
  const { prediction } = maia;

  const update = useCallback((change: (tree: GameTree) => GameTree) => {
    setHint(0);
    setNotice('');
    setTree(change);
  }, []);

  const play = useCallback((move: MoveInput) => update((t) => playMove(t, move) ?? t), [update]);

  /** The player's move. Against Maia it also goes to the analyst. */
  const onMove = (move: MoveInput) => {
    const played = opponent !== 'none' && sideToMove !== opponent ? playMove(tree, move) : null;
    play(move);
    if (!played) return;
    const next = currentNode(played);
    const assisted = hint > 0 || assists.arrows || assists.lines || assists.people;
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
      void playSound(settings.sound, soundOf(node.move.san, end, opponent !== 'none' && sideToMove !== opponent));
    }
    heard.current = tree.current;
  }, [tree.current, node, end, opponent, sideToMove, settings.sound]);

  const setAssists = (next: Assists) => setSettings((s) => ({ ...s, assists: next }));
  const flip = () => setSettings((s) => ({ ...s, orientation: s.orientation === 'white' ? 'black' : 'white' }));
  const whiteShare = shownScore ? winPercent(shownScore) : 50;

  const copyPgn = async () => {
    const pgn = toPgn(tree);
    try {
      await navigator.clipboard.writeText(pgn);
      setNotice('PGN скопирован.');
    } catch {
      setNotice(pgn);
    }
  };

  return (
    <main>
      <section className="table" aria-label="Доска">
        <div className={`board-row${assists.bar ? '' : ' no-bar'}`}>
          {assists.bar && (
            <div className={`bar ${settings.orientation}`} role="img" aria-label={`Оценка ${shownScore ? formatScore(shownScore) : 'ещё считается'}`}>
              <div className="bar-white" style={{ height: `${whiteShare}%` }} />
            </div>
          )}
          <Board
            fen={node.fen}
            lastMove={node.move && [node.move.from, node.move.to]}
            check={check}
            orientation={settings.orientation}
            arrows={arrows}
            marked={hint === 1 && !end ? best?.slice(0, 2) : undefined}
            onMove={onMove}
          />
        </div>
        <div className="controls">
          <button onClick={() => update((t) => goTo(t, t.root))} disabled={!parent} aria-label="В начало">⏮</button>
          <button onClick={() => update(goBack)} disabled={!parent} aria-label="Назад">◀</button>
          <button onClick={() => update(goForward)} disabled={!node.children.length} aria-label="Вперёд">▶</button>
          <button onClick={() => update(goToEnd)} disabled={!node.children.length} aria-label="В конец">⏭</button>
          <button className="wide" onClick={undo} disabled={!parent}>Вернуть ход</button>
          <button className="wide" onClick={flip}>Перевернуть</button>
        </div>
      </section>

      <aside>
        <header>
          <h1>Песочница</h1>
          <p className="turn" role="status">
            {end ? outcomeText[end] : node.fen.split(' ')[1] === 'w' ? 'Ход белых' : 'Ход чёрных'}
            {(assists.bar || assists.lines) && shownScore && <strong className="score">{formatScore(shownScore)}</strong>}
          </p>
        </header>

        {assists.review && (
          <section className={`review ${review?.verdict ?? 'pending'}`} aria-live="polite">
            {reviewed.move ? (
              <h2>
                {figurine(reviewed.move.san)}
                <span>{review ? review.title : status.state === 'ready' ? 'Проверяю ход…' : 'Жду движок…'}</span>
              </h2>
            ) : (
              <p className="muted">Здесь будет разбор вашего хода.</p>
            )}
            {review && <p>{figurine(review.text)}</p>}
            {review?.better && (
              <button
                onClick={() => {
                  undo();
                  setHint(1);
                  window.scrollTo(0, 0);
                }}
              >
                Переиграть с подсказкой
              </button>
            )}
          </section>
        )}

        {assists.lines && (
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
        )}

        {assists.people && (
          <section className={`people${prediction ? '' : ' stale'}`} aria-label="Ходы людей">
            <h2>Как сыграют люди с рейтингом {rating}</h2>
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
                ? `Белые выигрывают ${Math.round(shownPrediction.result.white * 100)}%, чёрные ${Math.round(shownPrediction.result.black * 100)}%.`
                : 'Загружаю Maia-3…'}
            </p>
          </section>
        )}
        {maia.status.state === 'error' && <p className="error" role="alert">Maia-3 не запустилась: {maia.status.message}.</p>}

        {!assists.arrows && !end && (
          <button className="hint" disabled={!best || hint >= 2} onClick={() => setHint((h) => h + 1)}>
            {hint === 0 ? 'Подсказать фигуру' : hint === 1 ? 'Показать ход' : 'Ход показан'}
          </button>
        )}

        <MoveList tree={tree} onSelect={(id) => update((t) => goTo(t, id))} />
        <div className="tools">
          <button disabled={!node.move} onClick={() => update((t) => promoteLine(t, t.current))}>Сделать главной</button>
          <button disabled={!node.move} onClick={() => update((t) => removeBranch(t, t.current))}>Удалить отсюда</button>
        </div>

        <fieldset>
          <legend>Помощь</legend>
          <div className="tools">
            <button onClick={() => setAssists(allAssists)}>Включить всё</button>
            <button onClick={() => setAssists(noAssists)}>Играть без подсказок</button>
          </div>
          {assistNames.map(([key, name]) => (
            <label key={key}>
              <input type="checkbox" checked={assists[key]} onChange={(e) => setAssists({ ...assists, [key]: e.target.checked })} />
              {name}
            </label>
          ))}
          <label>
            Звук
            <select value={settings.sound} onChange={(e) => setSettings((s) => ({ ...s, sound: e.target.value as SoundSet }))}>
              <option value="wood">дерево</option>
              <option value="piano">пианино</option>
              <option value="off">выключен</option>
            </select>
          </label>
        </fieldset>

        <fieldset>
          <legend>Соперник</legend>
          <label>
            Maia-3
            <select
              value={opponent}
              onChange={(e) => {
                const next = e.target.value as Settings['opponent'];
                gameId.current = newGameId();
                setSettings((s) => ({
                  ...s,
                  opponent: next,
                  orientation: next === 'none' ? s.orientation : next === 'white' ? 'black' : 'white',
                }));
              }}
            >
              <option value="none">не играет</option>
              <option value="black">играет чёрными</option>
              <option value="white">играет белыми</option>
            </select>
          </label>
          <label>
            Рейтинг
            <select value={rating} onChange={(e) => setSettings((s) => ({ ...s, rating: Number(e.target.value) }))}>
              {RATINGS.map((value) => (
                <option key={value}>{value}</option>
              ))}
            </select>
          </label>
          <label className="full">
            <input type="checkbox" checked={awkward} onChange={(e) => setSettings((s) => ({ ...s, awkward: e.target.checked }))} />
            Неудобные ходы
          </label>
          <p className="muted full">Maia реже играет то, на что вы уже трижды хорошо ответили без подсказок, и чаще то, где вы ошибались.</p>
        </fieldset>

        <div className="tools">
          <button
            onClick={() => {
              gameId.current = newGameId();
              update(() => createTree());
            }}
          >
            Новая доска
          </button>
          <button onClick={() => setImporting((open) => !open)} aria-expanded={importing}>Вставить партию</button>
          <button onClick={copyPgn} disabled={!tree.nodes[tree.root].children.length}>Скопировать PGN</button>
        </div>
        {importing && (
          <ImportForm
            onLoad={(next) => {
              gameId.current = newGameId();
              update(() => next);
              setImporting(false);
              window.scrollTo(0, 0);
            }}
          />
        )}
        {notice && <p className="notice" role="status">{notice}</p>}

        <footer>
          {status.state === 'loading' && <span>Загружаю Stockfish 19…</span>}
          {status.state === 'error' && (
            <span>
              Движок не запустился: {status.message}. <button onClick={retry}>Повторить</button>
            </span>
          )}
          {status.state === 'ready' && (
            <span>
              Stockfish 19, {status.kind === 'full' ? 'полный' : 'лёгкий'}, потоков: {status.threads}
              {shownAnalysis && `, глубина ${shownAnalysis.depth}`}
            </span>
          )}
          <select
            aria-label="Версия движка"
            value={settings.engine}
            onChange={(e) => setSettings((s) => ({ ...s, engine: e.target.value as EngineKind | 'auto' }))}
          >
            <option value="auto">Автовыбор</option>
            <option value="full">Полный</option>
            <option value="lite">Лёгкий</option>
          </select>
        </footer>
      </aside>
    </main>
  );
}

function ImportForm({ onLoad }: { onLoad: (tree: GameTree) => void }) {
  const [text, setText] = useState('');
  const [error, setError] = useState('');
  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        try {
          onLoad(parseGame(text));
        } catch (reason) {
          setError((reason as Error).message);
        }
      }}
    >
      <label htmlFor="game-text">FEN или PGN законченной партии. Побочные варианты из PGN пока не читаются.</label>
      <textarea id="game-text" rows={5} value={text} onChange={(e) => setText(e.target.value)} />
      {error && <p className="error" role="alert">{error}</p>}
      <button type="submit">Открыть</button>
    </form>
  );
}
