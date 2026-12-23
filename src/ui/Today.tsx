import { BookOpen, ChessKnight, RotateCw, Target } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { buildReport } from '../lib/report';
import { advice } from './advice';
import { api } from './api';
import { MiniBoard } from './MiniBoard';
import { NextLesson } from './Lessons';
import { href } from './router';
import { useMoves } from './useReport';

/** The start screen: what to do now, one step per card. */
export function Today() {
  const { rows, error } = useMoves();
  const [due, setDue] = useState<number | null>(null);
  useEffect(() => {
    api.training().then((task) => setDue(task.left), () => setDue(null));
  }, [rows]);
  const weak = useMemo(() => (rows ? buildReport(rows).patterns[0] : undefined), [rows]);

  return (
    <main className="page narrow">
      <h1>Сегодня</h1>
      {error && <p className="error" role="alert">{error}</p>}
      <NextLesson icon={BookOpen} />
      {weak && (
        <article className="card">
          <MiniBoard fen={weak.examples[0].fen} orientation={weak.examples[0].fen.split(' ')[1] === 'w' ? 'white' : 'black'} />
          <div>
            <h2>{advice[weak.kind].title}</h2>
            <p className="muted">{advice[weak.kind].what}</p>
          </div>
          <a className="button" href={href('train', weak.kind)}><Target size={18} strokeWidth={1.75} />Тренировать</a>
        </article>
      )}
      {!!due && (
        <article className="card">
          <RotateCw className="card-icon" strokeWidth={1.5} />
          <div>
            <h2>Повторить</h2>
            <p className="muted">Позиций из ваших партий: {due}</p>
          </div>
          <a className="button" href="#/train">Решать</a>
        </article>
      )}
      <article className="card">
        <ChessKnight className="card-icon" strokeWidth={1.5} />
        <div>
          <h2>Сыграть</h2>
          <p className="muted">С Maia вашего уровня или за обе стороны</p>
        </div>
        <a className="button" href="#/play">К доске</a>
      </article>
      {rows?.length === 0 && (
        <p className="muted">Чтобы я нашёл ваши слабые места, <a href="#/games">загрузите свои партии</a>.</p>
      )}
    </main>
  );
}
