import { ArrowRight, Eye, Lightbulb, RotateCcw } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { lossOf } from '../lib/mistakes';
import { createTree, currentNode, outcome, playMove, type MoveInput } from '../lib/tree';
import { figurine } from '../lib/uci';
import { advice, isMistakeKind } from './advice';
import { analyst } from './analyst';
import { api, type TrainingMove } from './api';
import { Board } from './Board';
import { BoardScreen } from './BoardScreen';
import { BoneBoard } from './bones';
import { Empty, IconButton } from './kit';
import { recordAttempt } from './record';
import { ANSWER_AFTER, play, soundOf } from './sound';
import { Turn } from './Turn';
import { useScreen } from './tutor/store';

/** A move that loses less than this also solves the task. */
const ACCEPTED_LOSS = 4;

type Stage = 'think' | 'checking' | 'retry' | 'solved' | 'shown';

/** The player's own mistakes as tasks: find a better move than the one played. */
export function Training({ kind }: { kind?: string }) {
  const filter = isMistakeKind(kind) ? kind : undefined;
  const [task, setTask] = useState<{ left: number; move: TrainingMove | null } | null>(null);
  const [fen, setFen] = useState('');
  const [stage, setStage] = useState<Stage>('think');
  const [hint, setHint] = useState(0);
  const [failed, setFailed] = useState(false);
  const [message, setMessage] = useState('');
  const [score, setScore] = useState({ solved: 0, total: 0 });

  const next = useCallback(async () => {
    try {
      const loaded = await api.training(filter);
      setTask(loaded);
      setFen(loaded.move?.fen ?? '');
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
  useScreen({
    title: 'Задача из ошибок ученика',
    note: move ? `Ученик ищет ход сильнее того, что сделал в партии. Позиция задачи: ${move.fen}. В партии было ${move.san}, сильнее ${move.bestLine}.` : undefined,
  });
  if (!task && !message) return <BoneBoard />;
  if (!move) {
    const summary = score.total ? `Решено с первого раза: ${score.solved} из ${score.total}.` : '';
    return (
      <main className="page">
        <Empty text={message || `${summary} Пока всё. Позиции вернутся позже, чтобы закрепиться.`} action={<a className="button primary" href="#/stats">К ошибкам</a>} />
      </main>
    );
  }

  const finish = async (solved: boolean) => {
    setScore((all) => ({ solved: all.solved + Number(solved), total: all.total + 1 }));
    try {
      await api.saveTraining(move.id, solved);
    } catch (reason) {
      setMessage((reason as Error).message);
    }
  };

  const answer = async (input: MoveInput) => {
    const played = playMove(createTree(move.fen), input);
    if (!played) return;
    const node = currentNode(played);
    const { san, uci } = node.move!;
    play(soundOf(san, outcome(node.fen), false));
    recordAttempt('task', move.fen, node, hint > 0);
    setFen(node.fen);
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
        setMessage(uci === move.uci ? `${san} уже был в партии. Поищите другое.` : `${san} слабее. Есть ход лучше.`);
      }
    } catch (reason) {
      setStage('retry');
      setMessage((reason as Error).message);
    }
  };

  const show = async () => {
    setFen(move.fen);
    setStage('shown');
    setMessage(`Сильнее ${move.bestLine}.${move.replyLine ? ` На ${move.san} соперник ответил бы ${move.replyLine}.` : ''}`);
    await finish(false);
  };
  const again = () => {
    setFen(move.fen);
    setStage('think');
    setMessage('');
  };

  const side = move.fen.split(' ')[1] === 'w' ? 'white' : 'black';
  const done = stage === 'solved' || stage === 'shown';
  return (
    <BoardScreen
      orientation={side}
      board={
        <Board
          key={move.id}
          fen={fen}
          check={false}
          orientation={side}
          arrows={stage === 'shown' ? [{ uci: move.best, tone: 'good', main: true }] : []}
          marked={stage === 'think' && hint >= 2 ? move.best.slice(0, 2) : undefined}
          onMove={answer}
          locked={stage !== 'think'}
          turn={stage === 'think'}
        />
      }
      tools={[
        <IconButton icon={RotateCcw} label="Вернуть ход" onClick={again} disabled={stage !== 'retry'} />,
        <>
          <button onClick={() => setHint((h) => h + 1)} disabled={hint >= 2 || stage !== 'think'}><Lightbulb size={18} strokeWidth={1.75} />{hint === 0 ? 'Подсказка' : 'Показать фигуру'}</button>
          <button onClick={show} disabled={done || stage === 'checking'}><Eye size={18} strokeWidth={1.75} />Показать ответ</button>
        </>,
        null,
      ]}
      header={<><h2 className="crop">Найдите ход сильнее</h2><span className="muted count-text">ещё {task.left}</span></>}
      footer={
        <>
          <a className="button" href="#/stats">К ошибкам</a>
          <span className="gap" />
          {stage === 'retry' && <button className="primary" onClick={again}><RotateCcw size={18} />Ещё раз</button>}
          {done && <button className="primary" onClick={next}>Дальше<ArrowRight size={18} /></button>}
        </>
      }
    >
      <p>В партии вы сыграли <b className="bad">{figurine(move.san)}</b>.</p>
      {hint >= 1 && move.kind && <p className="muted">{advice[move.kind].tip}</p>}
      <div className="task" role="status">{stage === 'think' ? <Turn side={side} mine><p>Сделайте ход на доске.</p></Turn> : <p className={done ? 'good' : stage === 'retry' ? 'bad' : 'muted'}>{figurine(message)}</p>}</div>
    </BoardScreen>
  );
}
