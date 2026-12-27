import { ArrowRight, Check, RotateCcw, X } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import type { Course, StepProgress } from '../../lib/course';
import type { Item, ProgressMap } from '../../lib/lesson';
import { draw, toPass, type Exam as ExamOf } from '../../lib/module';
import { Row } from '../kit';
import { href } from '../router';
import { forgetPlace, loadPlace, savePlace, type Settings } from '../storage';
import { Drill } from './Drill';
import type { Aids, Frame } from './frame';
import { Stage } from './Stage';

interface Props {
  course: Course;
  exam: ExamOf;
  progress: ProgressMap;
  save: (item: Item, mistakes: number, repeat?: number) => Promise<StepProgress | undefined>;
  settings: Settings;
  change: (part: Partial<Settings>) => void;
  home: string;
}

/** An exam that was left before its end. */
interface ExamSpot {
  /** Steps in the order they were drawn. */
  lines: string[];
  index: number;
  results: number[];
  run?: unknown;
  aids?: Aids;
}

const noAids: Aids = { hints: false, arrows: false };

function resume(course: string, { lesson, pool }: ExamOf) {
  const spot = loadPlace(course, lesson.id)?.spot as ExamSpot | undefined;
  const items = spot?.lines.map((id) => pool.find(({ step }) => step.id === id));
  // The module may have changed since.
  return spot && items?.length && items.every((item) => !!item) ? { ...spot, items } : undefined;
}

/** Lines of the module in random order: one run each, from memory. */
export function Exam({ course, exam, progress, save, settings, change, home }: Props) {
  const [begun] = useState(() => resume(course.id, exam));
  const [items, setItems] = useState(() => begun?.items ?? draw(exam));
  const [index, setIndex] = useState(begun?.index ?? 0);
  /** Mistakes in every finished line. */
  const [results, setResults] = useState<number[]>(begun?.results ?? []);
  /** The run on the board. */
  const [run, setRun] = useState<unknown>(begun?.run);
  /** Every exam begins without help. */
  const [aids, setAids] = useState(begun?.aids ?? noAids);
  const opened = useRef(run);
  const over = index === items.length;
  // An exam that was left goes on from the same line with the same mistakes.
  useEffect(() => {
    const id = exam.lesson.id;
    if (over) forgetPlace(course.id, id);
    else savePlace(course.id, id, id, { lines: items.map(({ step }) => step.id), index, results, run, aids } satisfies ExamSpot);
  }, [course.id, exam.lesson.id, over, items, index, results, run, aids]);
  const open = (next: number) => {
    opened.current = undefined;
    setRun(undefined);
    setIndex(next);
  };
  // The evaluation bar would tell which moves are good.
  const quiet = useMemo(() => ({ ...settings, assists: { ...settings.assists, bar: false, branch: false } }), [settings]);
  const { lesson } = exam;
  const title = `Проверка: ${lesson.title}`;
  const clean = results.filter((mistakes) => !mistakes).length;
  const need = toPass(items.length);

  if (over) {
    const passed = clean >= need;
    return (
      <main className="page">
        <header className="page-header"><h1>{title}</h1></header>
        <p className={passed ? 'good' : 'bad'} role="status">{passed ? 'Сдано' : 'Не сдано'}: без ошибок {clean} из {items.length}, нужно {need}.</p>
        <ul className="rows lessons">
          {items.map(({ lesson: from, step }, i) => (
            <Row
              key={step.id}
              href={href('lessons', course.id, from.id)}
              media={results[i] ? <X className="bad" size={20} aria-label="С ошибками" /> : <Check className="good" size={20} aria-label="Без ошибок" />}
              title={step.title ?? 'Линия'}
              text={from.title}
            />
          ))}
        </ul>
        <div className="filters">
          <button
            className="primary"
            onClick={() => {
              setItems(draw(exam));
              setResults([]);
              setAids(noAids);
              open(0);
            }}
          >
            <RotateCcw size={18} />Ещё раз
          </button>
          <a className="button" href={home}>К модулю</a>
        </div>
      </main>
    );
  }

  const { step } = items[index];
  const last = index === items.length - 1;
  const done = results.length > index;
  if (step.type !== 'line' && step.type !== 'puzzle') return null;
  const frame: Frame = {
    course,
    scene: `${index} ${step.id}`,
    barButton: null,
    lesson,
    exam: true,
    aids: { ...aids, toggle: (key) => setAids((all) => ({ ...all, [key]: !all[key] })) },
    settings: quiet,
    change,
    progress: progress[step.id],
    spot: opened.current,
    keep: setRun,
    save: (mistakes, repeat) => {
      const all = [...results, mistakes];
      setResults(all);
      if (last) {
        const wrong = all.filter(Boolean).length;
        void save({ lesson, step: { ...step, id: lesson.id } }, all.length - wrong >= need ? 0 : wrong);
      }
      return save({ lesson, step }, mistakes, repeat);
    },
    exit: <a className="button icon-button" href={home} aria-label="Закрыть проверку" data-tip="Закрыть проверку"><X size={20} strokeWidth={1.75} /></a>,
    header: () => (
      <>
        <h2 className="crop">{title}</h2>
        <span className="muted count-text">{index + 1} / {items.length}</span>
        <span className="steps" aria-hidden="true">
          {items.map((item, i) => <i key={item.step.id} className={i === index && !done ? 'now' : i < results.length ? (results[i] ? 'failed' : 'done') : ''} />)}
        </span>
      </>
    ),
    footer: (action) => (
      <>
        <span className="gap" />
        {action}
        {done && <button className="primary" onClick={() => open(index + 1)}>{last ? 'Результат' : 'Дальше'}<ArrowRight size={18} /></button>}
      </>
    ),
  };
  return (
    <Stage course={course} settings={quiet}>
      <Drill key={`${index} ${step.id}`} step={step} frame={frame} />
    </Stage>
  );
}
