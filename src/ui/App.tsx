import type { DrawShape } from '@lichess-org/chessground/draw';
import type { Key } from '@lichess-org/chessground/types';
import { Chess } from 'chess.js';
import { useCallback, useEffect, useMemo, useState } from 'react';
import type { EngineKind } from '../lib/engine';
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
import { Board } from './Board';
import { MoveList } from './MoveList';
import { allAssists, loadSettings, loadTree, noAssists, save, type Assists } from './storage';
import { REVIEW_DEPTH, useEngine } from './useEngine';

const assistNames: [keyof Assists, string][] = [
  ['bar', 'Градусник'],
  ['arrows', 'Стрелки'],
  ['lines', 'Линии движка'],
  ['review', 'Разбор хода'],
];

const outcomeText = { checkmate: 'Мат', stalemate: 'Пат, ничья', draw: 'Ничья' };

const arrow = (uci: string, brush: string, lineWidth?: number): DrawShape => ({
  orig: uci.slice(0, 2) as Key,
  dest: uci.slice(2, 4) as Key,
  brush,
  modifiers: lineWidth ? { lineWidth } : undefined,
});

export function App() {
  const [tree, setTree] = useState(loadTree);
  const [settings, setSettings] = useState(loadSettings);
  const [hint, setHint] = useState(0);
  const [importing, setImporting] = useState(false);
  const [notice, setNotice] = useState('');

  useEffect(() => save('tree', tree), [tree]);
  useEffect(() => save('settings', settings), [settings]);

  const node = currentNode(tree);
  const parent = node.parent ? tree.nodes[node.parent] : null;
  const { assists } = settings;
  const { status, retry, analysis, previous } = useEngine(settings.engine, node.fen, parent?.fen ?? null);

  const update = useCallback((change: (tree: GameTree) => GameTree) => {
    setHint(0);
    setNotice('');
    setTree(change);
  }, []);

  const onMove = useCallback((move: MoveInput) => update((t) => playMove(t, move) ?? t), [update]);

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
    if (!node.move || !previous || previous.depth < REVIEW_DEPTH) return null;
    if (!end && (!analysis || analysis.depth < REVIEW_DEPTH)) return null;
    return reviewMove(previous, node.move.uci, node.fen, analysis);
  }, [node, previous, analysis, end]);

  const best = analysis?.lines[0]?.pv[0];
  const shapes = useMemo<DrawShape[]>(() => {
    if (end) return [];
    if (hint === 1 && best) return [{ orig: best.slice(0, 2) as Key, brush: 'green' }];
    if (hint >= 2 && best) return [arrow(best, 'green')];
    if (!assists.arrows || !analysis) return [];
    return analysis.lines
      .map((line, i) => (i === 0 ? arrow(line.pv[0], 'green') : arrow(line.pv[0], 'paleBlue', 7 - i * 2)))
      .reverse();
  }, [analysis, assists.arrows, best, end, hint]);

  const setAssists = (next: Assists) => setSettings((s) => ({ ...s, assists: next }));
  const flip = () => setSettings((s) => ({ ...s, orientation: s.orientation === 'white' ? 'black' : 'white' }));
  const whiteShare = score ? winPercent(score) : 50;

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
            <div className={`bar ${settings.orientation}`} role="img" aria-label={`Оценка ${score ? formatScore(score) : 'ещё считается'}`}>
              <div className="bar-white" style={{ height: `${whiteShare}%` }} />
            </div>
          )}
          <Board
            fen={node.fen}
            lastMove={node.move && [node.move.from, node.move.to]}
            check={check}
            orientation={settings.orientation}
            shapes={shapes}
            onMove={onMove}
          />
        </div>
        <div className="controls">
          <button onClick={() => update((t) => goTo(t, t.root))} disabled={!parent} aria-label="В начало">⏮</button>
          <button onClick={() => update(goBack)} disabled={!parent} aria-label="Назад">◀</button>
          <button onClick={() => update(goForward)} disabled={!node.children.length} aria-label="Вперёд">▶</button>
          <button onClick={() => update(goToEnd)} disabled={!node.children.length} aria-label="В конец">⏭</button>
          <button className="wide" onClick={() => update(takeBack)} disabled={!parent}>Вернуть ход</button>
          <button className="wide" onClick={flip}>Перевернуть</button>
        </div>
      </section>

      <aside>
        <header>
          <h1>Песочница</h1>
          <p className="turn" role="status">
            {end ? outcomeText[end] : node.fen.split(' ')[1] === 'w' ? 'Ход белых' : 'Ход чёрных'}
            {(assists.bar || assists.lines) && score && <strong className="score">{formatScore(score)}</strong>}
          </p>
        </header>

        {assists.review && node.move && (
          <section className={`review ${review?.verdict ?? 'pending'}`} aria-live="polite">
            <h2>
              {figurine(node.move.san)}
              <span>{review ? review.title : status.state === 'ready' ? 'Проверяю ход…' : 'Жду движок…'}</span>
            </h2>
            {review && <p>{figurine(review.text)}</p>}
            {review?.better && (
              <button
                onClick={() => {
                  update(takeBack);
                  setHint(1);
                  window.scrollTo(0, 0);
                }}
              >
                Переиграть с подсказкой
              </button>
            )}
          </section>
        )}

        {assists.lines && !end && (
          <section className="lines" aria-label="Линии движка">
            {analysis?.lines.map((line) => (
              <button
                key={line.rank}
                onClick={() => onMove({ from: line.pv[0].slice(0, 2), to: line.pv[0].slice(2, 4), promotion: line.pv[0][4] })}
              >
                <strong>{formatScore(line.score)}</strong>
                <span>{figurine(numbered(node.fen, pvToSan(node.fen, line.pv)))}</span>
              </button>
            ))}
          </section>
        )}

        {!assists.arrows && !end && (
          <button className="hint" disabled={!best || hint >= 2} onClick={() => setHint((h) => h + 1)}>
            {hint === 0 ? 'Подсказать фигуру' : hint === 1 ? 'Показать ход' : 'Ход показан'}
          </button>
        )}

        <MoveList tree={tree} onSelect={(id) => update((t) => goTo(t, id))} />
        {node.move && (
          <div className="tools">
            <button onClick={() => update((t) => promoteLine(t, t.current))}>Сделать главной</button>
            <button onClick={() => update((t) => removeBranch(t, t.current))}>Удалить отсюда</button>
          </div>
        )}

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
        </fieldset>

        <div className="tools">
          <button onClick={() => update(() => createTree())}>Новая доска</button>
          <button onClick={() => setImporting((open) => !open)} aria-expanded={importing}>Вставить партию</button>
          <button onClick={copyPgn} disabled={!tree.nodes[tree.root].children.length}>Скопировать PGN</button>
        </div>
        {importing && (
          <ImportForm
            onLoad={(next) => {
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
              {analysis && `, глубина ${analysis.depth}`}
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
