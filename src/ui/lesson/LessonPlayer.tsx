import { ArrowLeft, ArrowRight, Check, X } from 'lucide-react';
import { useState, type ReactNode } from 'react';
import type { Course, StepProgress } from '../../lib/course';
import { firstOpen, type Item, type ProgressMap } from '../../lib/lesson';
import { Empty } from '../kit';
import { go, href } from '../router';
import type { Settings } from '../storage';
import { Drill } from './Drill';
import type { Frame } from './frame';
import { Reading } from './Reading';
import { Sparring } from './Sparring';

interface Props {
  course: Course;
  title: string;
  items: Item[];
  progress: ProgressMap;
  save: (item: Item, mistakes: number, repeat?: number) => Promise<StepProgress | undefined>;
  settings: Settings;
  /** Address of the next lesson, opened after the last step. */
  next?: string;
}

/** Goes through the steps of a lesson, or through everything that is due. */
export function LessonPlayer({ course, title, items: given, progress, save, settings, next }: Props) {
  // Repetition shrinks as it goes, so the list is fixed when the player opens.
  const [items] = useState(given);
  const [index, setIndex] = useState(() => firstOpen(items.map((item) => item.step), progress));
  const home = href('lessons', course.id);
  const item = items[index];
  if (!item) {
    return <main className="page narrow"><Empty text="Повторять пока нечего." action={<a className="button primary" href={home}>К курсу</a>} /></main>;
  }

  const isLast = index === items.length - 1;
  const footer = (action?: ReactNode) => (
    <>
      <button className="step-back" aria-label="Предыдущий шаг" title="Предыдущий шаг" onClick={() => setIndex(index - 1)} disabled={!index}><ArrowLeft size={18} /></button>
      <span className="gap" />
      {action}
      <button className={action ? '' : 'primary'} onClick={() => (isLast ? go(next ?? home) : setIndex(index + 1))}>
        {isLast ? <>{next ? 'Следующий урок' : 'Готово'}<Check size={18} /></> : <>Дальше<ArrowRight size={18} /></>}
      </button>
    </>
  );
  const frame: Frame = {
    lesson: item.lesson,
    settings,
    progress: progress[item.step.id],
    save: (mistakes, repeat) => save(item, mistakes, repeat),
    header: (
      <>
        <strong className="crop">{title}</strong>
        <span className="muted count">{index + 1} / {items.length}</span>
        <a className="button icon-button" href={home} aria-label="Закрыть урок" title="Закрыть урок"><X size={20} strokeWidth={1.75} /></a>
        <span className="steps" aria-hidden="true">
          {items.map(({ step }, i) => <i key={step.id} className={i === index ? 'now' : progress[step.id]?.done ? 'done' : ''} />)}
        </span>
      </>
    ),
    footer,
  };
  const { step } = item;
  if (step.type === 'play') return <Sparring key={step.id} step={step} frame={frame} />;
  if (step.type === 'puzzle') return <Drill key={step.id} step={step} frame={frame} />;
  if (step.type === 'line' && step.play) return <Drill key={step.id} step={step} frame={frame} />;
  return <Reading key={step.id} step={step} frame={frame} />;
}
