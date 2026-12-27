import type { Api } from '@lichess-org/chessground/api';
import type { Color, Role } from '@lichess-org/chessground/types';
import { Chess } from 'chess.js';
import { ArrowUpDown, ChevronLeft, ChevronRight, Copy, Eraser, Hand, MoveUpRight, RotateCcw, Swords, Thermometer, Trash2 } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { moveSquares } from '../lib/maia';
import { finalScore } from '../lib/review';
import { canCastle, EMPTY_BOARD, readSetup, setupFen, setupProblem, START_SETUP, type Setup } from '../lib/setup';
import { createTree, currentNode, goBack, goForward, goTo, outcome, playMove, type GameTree, type MoveInput } from '../lib/tree';
import { PositionBookmark } from './BookmarkButtons';
import type { BoardArrow } from './Arrows';
import { Board } from './Board';
import { BoardScreen } from './BoardScreen';
import { EditorBoard, type Tool } from './EditorBoard';
import { EngineLines } from './EngineLines';
import { Choice, IconButton, useToast } from './kit';
import { MoveList } from './MoveList';
import type { SettingsProps } from './Play';
import { play as playSound, soundOf } from './sound';
import { loadSandbox, save } from './storage';
import { useScreen, useTutor } from './tutor/store';
import { useEngine } from './useEngine';
import { useLast } from './useLast';

const roles: [Role, string][] = [['king', 'король'], ['queen', 'ферзь'], ['rook', 'ладья'], ['bishop', 'слон'], ['knight', 'конь'], ['pawn', 'пешка']];
const colors: [Color, string][] = [['white', 'Белый'], ['black', 'Чёрный']];
const castles = [['K', 'Белые O-O'], ['Q', 'Белые O-O-O'], ['k', 'Чёрные O-O'], ['q', 'Чёрные O-O-O']] as const;

interface Props extends SettingsProps {
  /** A position brought from another screen: it opens ready for moves. */
  fen?: string;
  side: 'white' | 'black';
  /** The visit in the history: coming back to it finds the moves that were tried. */
  visit: string;
}

interface Kept { setup: Setup; tree: GameTree | null; orientation: 'white' | 'black' }
const visits = new Map<string, Kept>();

function begin(fen: string | undefined, side: 'white' | 'black'): Kept {
  const setup = fen ? readSetup(fen) : null;
  if (!fen || !setup || setupProblem(setup)) return { setup: loadSandbox(), tree: null, orientation: 'white' };
  try {
    return { setup, tree: createTree(fen), orientation: side };
  } catch {
    return { setup, tree: null, orientation: side };
  }
}

/** Any position: set the pieces up by hand, then try moves with the engine watching. */
export function Sandbox({ fen: brought, side: from, visit, settings, change }: Props) {
  const [first] = useState(() => visits.get(visit) ?? begin(brought, from));
  const [setup, setSetup] = useState(first.setup);
  const [tree, setTree] = useState(first.tree);
  const [tool, setTool] = useState<Tool>(null);
  const [orientation, setOrientation] = useState(first.orientation);
  const [toast, setNotice] = useToast();
  const board = useRef<Api | null>(null);
  // A position that was only brought here does not replace the one set up by hand.
  useEffect(() => {
    if (setup !== first.setup) save('sandbox', setup);
  }, [setup, first]);
  useEffect(() => void visits.set(visit, { setup, tree, orientation }), [visit, setup, tree, orientation]);

  const problem = useMemo(() => setupProblem(setup), [setup]);
  const fen = setupFen(setup);
  const node = tree && currentNode(tree);
  const shownFen = node?.fen ?? fen;
  // Before the first move the pieces that stand on the board are the whole game.
  const game = useMemo(() => tree ?? (problem ? undefined : createTree(fen)), [tree, problem, fen]);
  useScreen({ title: 'Песочница', tree: game, setTree: game && ((next) => setTree((old) => next(old ?? game))) });
  const claude = useTutor((state) => state.side);
  useEffect(() => {
    if (claude) setOrientation(claude === 'white' ? 'black' : 'white');
  }, [claude]);
  const playable = !!node || !problem;
  const end = useMemo(() => (playable ? outcome(shownFen) : null), [playable, shownFen]);

  const { status, retry, find } = useEngine(settings.engine, playable ? shownFen : null, []);
  const analysis = playable ? find(shownFen) : undefined;
  const scope = tree ? 'moves' : 'setup';
  const shownAnalysis = useLast(analysis, scope);
  const shownScore = useLast(playable ? finalScore(shownFen) ?? analysis?.lines[0]?.score : undefined, scope);
  const { assists } = settings;
  const toggle = (key: 'bar' | 'arrows') => change({ assists: { ...assists, [key]: !assists[key] } });

  const arrows = useMemo<BoardArrow[]>(
    () => (!assists.arrows || end || !analysis ? [] : analysis.lines.map((line, i) =>
      i === 0 ? { uci: line.pv[0], tone: 'good', main: true } : { uci: line.pv[0], tone: 'other', label: String(i + 1) })),
    [analysis, assists.arrows, end],
  );

  const edit = (part: Partial<Setup>) => {
    setTree(null);
    setSetup((old) => ({ ...old, ...part }));
  };
  const play = (move: MoveInput) => {
    const played = playMove(tree ?? createTree(fen), move);
    if (!played) return;
    const next = currentNode(played);
    playSound(soundOf(next.move!.san, outcome(next.fen), false));
    setTree(played);
  };
  const paste = (text: string) => {
    const read = readSetup(text);
    if (read) edit(read);
    else setNotice('Это не похоже на FEN.');
  };
  const reset = () => {
    if (!tree) return;
    setTree(createTree(tree.nodes[tree.root].fen));
    setNotice('Партия сброшена', () => setTree(tree));
  };
  const copy = () => {
    navigator.clipboard?.writeText(shownFen).then(() => setNotice('FEN скопирован'), () => setNotice(shownFen)) ?? setNotice(shownFen);
  };

  const side = shownFen.split(' ')[1] === 'w' ? 'white' : 'black';
  return (
    <BoardScreen
      bar
      sandbox={false}
      score={assists.bar ? (playable ? shownScore : undefined) : null}
      orientation={orientation}
      board={
        tree && node ? (
          <Board fen={node.fen} lastMove={node.move && [node.move.from, node.move.to]} check={new Chess(node.fen).isCheck()} orientation={orientation} arrows={arrows} onMove={play} />
        ) : (
          <EditorBoard pieces={setup.pieces} orientation={orientation} tool={tool} onChange={(pieces) => edit({ pieces })} onReady={(api) => (board.current = api)} />
        )
      }
      tools={[
        tree ? (
          <>
            <IconButton icon={ChevronLeft} label="Назад" onClick={() => setTree(goBack(tree))} disabled={!node?.parent} />
            <IconButton icon={ChevronRight} label="Вперёд" onClick={() => setTree(goForward(tree))} disabled={!node?.children.length} />
            <IconButton icon={RotateCcw} label="Сбросить партию" onClick={reset} disabled={!tree.nodes[tree.root].children.length} />
          </>
        ) : (
          <>
            <IconButton icon={Hand} label="Двигать фигуры" pressed={tool === null} onClick={() => setTool(null)} />
            <IconButton icon={Eraser} label="Убирать фигуры" pressed={tool === 'erase'} onClick={() => setTool('erase')} />
          </>
        ),
        <>
          <IconButton icon={ArrowUpDown} label="Перевернуть доску" onClick={() => setOrientation(orientation === 'white' ? 'black' : 'white')} />
          <IconButton icon={Copy} label="Скопировать FEN" onClick={copy} disabled={!playable} />
        </>,
        <>
          <IconButton icon={Thermometer} label="Градусник" pressed={assists.bar} onClick={() => toggle('bar')} />
          <IconButton icon={MoveUpRight} label="Стрелки движка" pressed={assists.arrows} onClick={() => toggle('arrows')} disabled={!tree} />
        </>,
      ]}
      header={
        <>
          <div className="tabs" role="tablist">
            <button role="tab" aria-selected={!tree} onClick={() => setTree(null)}>Расстановка</button>
            <button role="tab" aria-selected={!!tree} disabled={!playable} onClick={() => setTree((old) => old ?? createTree(fen))}>Анализ</button>
          </div>
          <PositionBookmark fen={playable ? shownFen : null} side={orientation} say={setNotice} />
        </>
      }
      footer={
        <>
          <a className="button" aria-disabled={!playable || undefined} href={playable ? `#/play?fen=${encodeURIComponent(shownFen)}` : undefined}>
            <Swords size={18} strokeWidth={1.75} />Играть отсюда
          </a>
          <span className="gap" />
          {!tree && <button className="primary" disabled={!playable} onClick={() => setTree(createTree(fen))}>Анализировать</button>}
        </>
      }
    >
      {!tree && (
        <>
          <div className="palette" role="group" aria-label="Фигуры">
            {colors.flatMap(([color, colorName]) => roles.map(([role, name]) => {
              const chosen = tool !== null && tool !== 'erase' && tool.role === role && tool.color === color;
              return (
                <button
                  key={color + role}
                  className="piece-button"
                  aria-label={`${colorName} ${name}`}
                  aria-pressed={chosen}
                  onClick={() => setTool(chosen ? null : { role, color })}
                  // A drag puts one piece, a click chooses it for several squares.
                  onPointerDown={(event) => event.pointerType === 'mouse' && board.current?.dragNewPiece({ role, color }, event.nativeEvent as never)}
                >
                  <span className="cg-wrap"><piece className={`${role} ${color}`} /></span>
                </button>
              );
            }))}
          </div>
          <div className="settings">
            <span>Ход</span>
            <Choice label="Ход" value={setup.turn} options={[['w', 'Белых'], ['b', 'Чёрных']]} onChange={(turn) => edit({ turn })} />
            {castles.map(([right, name]) => {
              const possible = canCastle(setup.pieces, right);
              return [
                <label key={right} htmlFor={`castle-${right}`} className={possible ? undefined : 'muted'}>{name}</label>,
                <input
                  key={`${right}-box`}
                  id={`castle-${right}`}
                  type="checkbox"
                  disabled={!possible}
                  checked={possible && setup.castling.includes(right)}
                  onChange={(event) => edit({ castling: event.target.checked ? setup.castling + right : setup.castling.replace(right, '') })}
                />,
              ];
            })}
          </div>
          <div className="filters">
            <button onClick={() => edit(START_SETUP)}><RotateCcw size={18} strokeWidth={1.75} />Начальная позиция</button>
            <button onClick={() => edit({ pieces: EMPTY_BOARD })}><Trash2 size={18} strokeWidth={1.75} />Очистить</button>
          </div>
          <label className="fen">
            <span className="muted">FEN</span>
            <input key={fen} defaultValue={fen} spellCheck={false} onFocus={(event) => event.target.select()} onChange={(event) => readSetup(event.target.value) && paste(event.target.value)} onKeyDown={(event) => event.key === 'Enter' && paste(event.currentTarget.value)} />
          </label>
        </>
      )}
      {!playable ? <p className="bad" role="alert">{problem}</p> : end ? (
        <p>{end === 'checkmate' ? `Мат, победили ${side === 'white' ? 'чёрные' : 'белые'}.` : 'Ничья.'}</p>
      ) : (
        <EngineLines analysis={shownAnalysis} fresh={!!analysis} onPlay={(uci) => play(moveSquares(uci))} />
      )}
      {tree && <MoveList tree={tree} onSelect={(id) => setTree(goTo(tree, id))} />}
      {status.state === 'error' && (
        <p className="error" role="alert">Движок не запустился: {status.message}. <button onClick={retry}>Повторить</button></p>
      )}
      {toast}
    </BoardScreen>
  );
}
