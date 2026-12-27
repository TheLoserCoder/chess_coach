import { ArrowRight, Check, Eye, Lightbulb, RotateCcw, Undo2 } from 'lucide-react';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { mistakeStep, OWN_MISTAKES, partDone } from '../lib/day';
import type { ProgressMap } from '../lib/lesson';
import { joinLines, type Line } from '../lib/line';
import { lossOf } from '../lib/mistakes';
import { createReader, type TextMove } from '../lib/notation';
import { lineTo } from '../lib/rebuild';
import { createTree, currentNode, outcome, playMove, type MoveInput } from '../lib/tree';
import { numbered } from '../lib/uci';
import { advice, isMistakeKind } from './advice';
import { analyst } from './analyst';
import { api, type TrainingMove } from './api';
import { Board } from './Board';
import { BoardScreen } from './BoardScreen';
import { BoneBoard } from './bones';
import { DaySide, useDayPart } from './days';
import { Empty, IconButton } from './kit';
import { sound, squares } from './lesson/frame';
import { MoveText, PointerContext, type Pointer } from './lesson/MoveText';
import { saveDay } from './lesson/useCourse';
import { recordAttempt } from './record';
import { ANSWER_AFTER, play, soundOf } from './sound';
import { useScreen } from './tutor/store';

/** A move that loses less than this also solves the task. */
const ACCEPTED_LOSS = 4;

type Stage = 'think' | 'checking' | 'retry' | 'solved' | 'shown';

/** The player's own mistakes as tasks: find a better move than the one played. */
export function Training({ kind, day }: { kind?: string; day: string | null }) {
  const filter = isMistakeKind(kind) ? kind : undefined;
  const [task, setTask] = useState<{ left: number; move: TrainingMove | null } | null>(null);
  const [tried, setTried] = useState<{ fen: string; uci: string } | null>(null);
  /** The move of the text under the pointer. */
  const [target, setTarget] = useState<Parameters<Pointer['point']>[0]>(null);
  /** A move of the text that was opened on the board: only a look, not an answer. */
  const [visit, setVisit] = useState<TextMove | null>(null);
  /** How the game came to the position. */
  const [lead, setLead] = useState<Line | null>(null);
  const [stage, setStage] = useState<Stage>('think');
  const [hint, setHint] = useState(0);
  const [failed, setFailed] = useState(false);
  const [message, setMessage] = useState('');
  const [score, setScore] = useState({ solved: 0, total: 0 });
  const [rows, setRows] = useState<ProgressMap>();
  /** Mistakes that are due, without the one just solved. */
  const [left, setLeft] = useState<number>();
  const { state: today, part, next: onward } = useDayPart(day, 'mistakes', { rows, mistakes: left });

  const next = useCallback(async () => {
    try {
      const loaded = await api.training(filter);
      setTask(loaded);
      setTried(null);
      setTarget(null);
      setVisit(null);
      setStage('think');
      setHint(0);
      setFailed(false);
      setMessage('');
    } catch (reason) {
      setMessage((reason as Error).message);
    }
  }, [filter]);
  useEffect(() => void next(), [next]);

  const move = task?.move;
  const reader = useMemo(() => (move ? createReader([move.fen], move.fen) : undefined), [move]);
  useEffect(() => {
    setLead(null);
    if (!move) return;
    let current = true;
    // Without the game the sandbox opens with the position alone.
    api.gameMoves(move.gameId).then((moves) => current && setLead(lineTo(moves, move.fen)), () => {});
    return () => {
      current = false;
    };
  }, [move]);
  useScreen({
    title: 'Задача из ошибок ученика',
    note: move ? `Ученик ищет ход сильнее того, что сделал в партии. Позиция задачи: ${move.fen}. В партии было ${move.san}, сильнее ${move.bestLine}.` : undefined,
  });
  if (!task && !message) return <BoneBoard />;
  if (!move) {
    const summary = score.total ? `Решено с первого раза: ${score.solved} из ${score.total}.` : '';
    return (
      <main className="page">
        <Empty text={message || `${summary} Пока всё. Позиции вернутся позже, чтобы закрепиться.`} action={<a className="button primary" href={day ? onward ?? '#/' : '#/stats'}>{day ? 'Готово' : 'К ошибкам'}</a>} />
      </main>
    );
  }

  // With its number a pawn move is read as a move and not as a square.
  const inGame = numbered(move.fen, [move.san]);
  const pointer: Pointer = {
    point: setTarget,
    play: (next) => {
      sound(next);
      setTarget(null);
      setVisit(next);
    },
  };

  const finish = async (solved: boolean) => {
    setScore((all) => ({ solved: all.solved + Number(solved), total: all.total + 1 }));
    try {
      await api.saveTraining(move.id, solved);
      if (day && !(part && partDone(part))) {
        const rest = (await api.training()).left;
        setRows(await saveDay(day, mistakeStep(day), !rest || (part?.have ?? 0) + 1 >= OWN_MISTAKES, solved));
        setLeft(rest);
      }
    } catch (reason) {
      setMessage((reason as Error).message);
    }
  };

  const answer = async (input: MoveInput) => {
    const played = playMove(createTree(move.fen), input);
    if (!played) return;
    const node = currentNode(played);
    const { san, uci } = node.move!;
    const named = numbered(move.fen, [san]);
    play(soundOf(san, outcome(node.fen), false));
    recordAttempt('task', move.fen, node, hint > 0);
    setTried({ fen: node.fen, uci });
    setStage('checking');
    setMessage('Проверяю…');
    try {
      let loss: number | null = 0;
      if (uci !== move.best) {
        const [before, after] = [await analyst.analyse(move.fen), await analyst.analyse(node.fen)];
        loss = before && lossOf(before, uci, node.fen, after ?? undefined);
        if (loss === null) throw new Error('Движок не ответил, попробуйте ещё раз');
      }
      if (loss < ACCEPTED_LOSS) {
        setStage('solved');
        play('correct', ANSWER_AFTER);
        setMessage(`Верно. ${move.bestLine}`);
        await finish(!failed && hint < 2);
      } else {
        setFailed(true);
        play('wrong', ANSWER_AFTER);
        setStage('retry');
        setMessage(uci === move.uci ? `${named} уже был в партии. Поищите другое.` : `${named} слабее. Есть ход лучше.`);
      }
    } catch (reason) {
      setStage('retry');
      setMessage((reason as Error).message);
    }
  };

  const show = async () => {
    setTried(null);
    setVisit(null);
    setStage('shown');
    setMessage(`Сильнее ${move.bestLine}.${move.replyLine ? ` На ${inGame} соперник ответил бы ${move.replyLine}.` : ''}`);
    await finish(false);
  };
  const again = () => {
    setTried(null);
    setStage('think');
    setMessage('');
  };

  const side = move.fen.split(' ')[1] === 'w' ? 'white' : 'black';
  const done = stage === 'solved' || stage === 'shown';
  const enough = !!part && partDone(part);
  return (
    <BoardScreen
      game={() => {
        if (visit) {
          const line = { start: visit.before, moves: [visit.uci], at: 1 };
          return (lead && joinLines(lead, line)) ?? line;
        }
        const line = { start: move.fen, moves: tried ? [tried.uci] : [], at: tried ? 1 : 0 };
        return (lead && joinLines(lead, line)) ?? line;
      }}
      orientation={side}
      board={
        <Board
          key={move.id}
          fen={visit?.fen ?? tried?.fen ?? move.fen}
          lastMove={squares(visit?.uci)}
          check={false}
          orientation={side}
          arrows={[
            ...(stage === 'shown' && !visit ? [{ uci: move.best, tone: 'good' as const, main: true }] : []),
            ...(target?.move ? [{ uci: target.move.uci, tone: 'text' as const, main: true }] : []),
          ]}
          marks={target?.square ? [{ square: target.square, tone: 'text' }] : []}
          marked={stage === 'think' && !visit && hint >= 2 ? move.best.slice(0, 2) : undefined}
          onMove={answer}
          locked={stage !== 'think' || !!visit}
        />
      }
      tools={[
        <IconButton icon={RotateCcw} label="Вернуть ход" onClick={visit ? () => setVisit(null) : again} disabled={!visit && stage !== 'retry'} />,
        <>
          <button onClick={() => setHint((h) => h + 1)} disabled={hint >= 2 || stage !== 'think' || !!visit}><Lightbulb size={18} strokeWidth={1.75} />{hint === 0 ? 'Подсказка' : 'Показать фигуру'}</button>
          <button onClick={show} disabled={done || stage === 'checking'}><Eye size={18} strokeWidth={1.75} />Показать ответ</button>
        </>,
        null,
      ]}
      header={<><h2 className="crop">{part ? part.title : 'Найдите ход сильнее'}</h2><span className="muted count-text">{part ? `${part.have} / ${part.need}` : `ещё ${task.left}`}</span></>}
      footer={
        <>
          <a className="button" href="#/stats">К ошибкам</a>
          <span className="gap" />
          {visit && <button className={done ? '' : 'primary'} onClick={() => setVisit(null)}><Undo2 size={18} />К задаче</button>}
          {stage === 'retry' && !visit && <button className="primary" onClick={again}><RotateCcw size={18} />Ещё раз</button>}
          {done && enough && <button onClick={next}>Ещё позиция</button>}
          {done && enough && <a className="button primary" href={onward ?? '#/'}>{onward ? 'Дальше по плану' : 'Готово'}{onward ? <ArrowRight size={18} /> : <Check size={18} />}</a>}
          {done && !enough && <button className="primary" onClick={next}>Дальше<ArrowRight size={18} /></button>}
        </>
      }
    >
      <PointerContext value={pointer}>
        <p>{side === 'white' ? 'Ход белых' : 'Ход чёрных'}. В партии вы сыграли <b className="bad"><MoveText text={inGame} reader={reader} /></b>.</p>
        {hint >= 1 && move.kind && <p className="muted">{advice[move.kind].tip}</p>}
        <div className="task" role="status"><p className={done ? 'good' : stage === 'retry' ? 'bad' : 'muted'}>{message ? <MoveText text={message} reader={reader} /> : visit ? 'Это позиция после хода из партии.' : 'Сделайте ход на доске.'}</p></div>
      </PointerContext>
      {today && part && <DaySide state={today} current={part.key} />}
    </BoardScreen>
  );
}
