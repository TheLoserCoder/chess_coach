import { useCallback, useEffect, useState } from 'react';
import type { DrawShape } from '@lichess-org/chessground/draw';
import { judgeMove, type MistakeKind } from '../lib/mistakes';
import { createTree, currentNode, playMove, type MoveInput } from '../lib/tree';
import { figurine } from '../lib/uci';
import { advice } from './advice';
import { analyst } from './analyst';
import { api, type TrainingMove } from './api';
import { Board } from './Board';

/** A move that loses less than this also solves the task. */
const ACCEPTED_LOSS = 4;

type Stage = 'think' | 'checking' | 'retry' | 'solved' | 'shown';

/** The player's own mistakes as tasks: find a better move than the one played. */
export function Training({ kind, onClose }: { kind?: MistakeKind; onClose: () => void }) {
  const [task, setTask] = useState<{ left: number; move: TrainingMove | null } | null>(null);
  const [fen, setFen] = useState('');
  const [stage, setStage] = useState<Stage>('think');
  const [failed, setFailed] = useState(false);
  const [message, setMessage] = useState('');

  const next = useCallback(async () => {
    try {
      const loaded = await api.training(kind);
      setTask(loaded);
      setFen(loaded.move?.fen ?? '');
      setStage('think');
      setFailed(false);
      setMessage('');
    } catch (reason) {
      setMessage((reason as Error).message);
    }
  }, [kind]);
  useEffect(() => void next(), [next]);

  const move = task?.move;
  if (!move) {
    return (
      <div className="analyst">
        <section>
          <h1>Ваши ошибки</h1>
          <p>{message || (task ? 'На сегодня всё решено. Позиции вернутся позже, чтобы закрепиться.' : 'Загружаю…')}</p>
          <button onClick={onClose}>К аналитику</button>
        </section>
      </div>
    );
  }

  const finish = async (solved: boolean) => {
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
    setFen(node.fen);
    setStage('checking');
    setMessage('Проверяю…');
    try {
      let loss = 0;
      if (node.move!.uci !== move.best) {
        const [before, after] = [await analyst.analyse(move.fen), await analyst.analyse(node.fen)];
        const verdict = before && judgeMove(before, node.move!.uci, node.fen, after ?? undefined);
        if (!verdict) throw new Error('Движок не ответил, попробуйте ещё раз');
        loss = verdict.loss;
      }
      if (loss < ACCEPTED_LOSS) {
        setStage('solved');
        setMessage(`${node.move!.san} решает. Линия движка: ${move.bestLine}.`);
        await finish(!failed);
      } else {
        setFailed(true);
        setStage('retry');
        setMessage(node.move!.uci === move.uci ? `${node.move!.san} уже был в партии. Поищите другое.` : `${node.move!.san} слабее. Есть ход лучше.`);
      }
    } catch (reason) {
      setStage('retry');
      setMessage((reason as Error).message);
    }
  };

  const show = async () => {
    setFen(move.fen);
    setStage('shown');
    setMessage(`Сильнее ${move.bestLine}.${move.replyLine ? ` А на ${move.san} соперник отвечал бы ${move.replyLine}.` : ''}`);
    await finish(false);
  };

  const side = move.fen.split(' ')[1] === 'w' ? 'white' : 'black';
  const shapes: DrawShape[] = stage === 'shown' ? [{ orig: move.best.slice(0, 2) as never, dest: move.best.slice(2, 4) as never, brush: 'green' }] : [];
  const done = stage === 'solved' || stage === 'shown';
  return (
    <main>
      <section className="table" aria-label="Доска">
        <Board key={`${move.id}-${stage === 'retry'}`} fen={fen} check={false} orientation={side} shapes={shapes} onMove={answer} locked={stage !== 'think'} />
      </section>
      <aside>
        <header>
          <h1>Найдите ход сильнее</h1>
        </header>
        <p>
          {side === 'white' ? 'Ход белых' : 'Ход чёрных'}. В партии вы сыграли {figurine(move.san)}.
        </p>
        {move.kind && <p className="muted">{advice[move.kind].tip}</p>}
        {message && <p role="status" className="result">{figurine(message)}</p>}
        <div className="tools">
          {stage === 'retry' && <button className="primary" onClick={() => { setFen(move.fen); setStage('think'); setMessage(''); }}>Ещё раз</button>}
          {!done && stage !== 'checking' && <button onClick={show}>Показать ответ</button>}
          {done && <button className="primary" onClick={next}>Дальше</button>}
          <button onClick={onClose}>К аналитику</button>
        </div>
        <p className="muted">Осталось на сегодня: {task.left}</p>
      </aside>
    </main>
  );
}
