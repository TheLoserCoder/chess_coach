import { ChessKnight, RotateCw } from 'lucide-react';
import { useEffect, useState } from 'react';
import { advice } from './advice';
import { api } from './api';
import { Row } from './kit';
import { LessonRows } from './Lessons';
import { MiniBoard } from './MiniBoard';
import { href } from './router';
import { useReport } from './useReport';

/** The start screen: what to do now, one step per row. */
export function Today() {
  const { report, waiting, error } = useReport();
  const [due, setDue] = useState<number | null>(null);
  useEffect(() => {
    api.training().then((task) => setDue(task.left), () => setDue(null));
  }, [report]);
  const weak = report?.patterns[0];

  return (
    <main className="page narrow">
      <h1>Сегодня</h1>
      {error && <p className="error" role="alert">{error}</p>}
      <ul className="rows">
        <LessonRows />
        {weak && (
          <Row
            media={<MiniBoard fen={weak.examples[0].fen} orientation={weak.examples[0].fen.split(' ')[1] === 'w' ? 'white' : 'black'} />}
            title={advice[weak.kind].title}
            text={advice[weak.kind].what}
            action={<a className="button action" href={href('train', weak.kind)}>Тренировать</a>}
          />
        )}
        {!!due && (
          <Row
            media={<RotateCw size={24} strokeWidth={1.75} />}
            title="Повторить ошибки"
            text={`Позиций из ваших партий: ${due}`}
            action={<a className="button action" href="#/train">Решать</a>}
          />
        )}
        <Row
          media={<ChessKnight size={24} strokeWidth={1.75} />}
          title="Сыграть"
          text="С Maia вашего уровня или за обе стороны"
          action={<a className="button action" href="#/play">К доске</a>}
        />
      </ul>
      {report?.total.moves === 0 && !waiting && (
        <p className="muted">Чтобы я нашёл ваши слабые места, <a href="#/games">загрузите свои партии</a>.</p>
      )}
    </main>
  );
}
