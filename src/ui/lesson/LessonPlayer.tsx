import { ArrowLeft, ArrowRight, Check, Thermometer, X } from 'lucide-react';
import { useMemo, useState, type ReactNode } from 'react';
import type { Course, Lesson, StepProgress } from '../../lib/course';
import { isRival } from '../../lib/module';
import { firstOpen, type Item, type ProgressMap } from '../../lib/lesson';
import { endOfStep } from '../../lib/place';
import { Empty, IconButton } from '../kit';
import { go, href } from '../router';
import { useScreen } from '../tutor/store';
import { describe } from '../tutor/describe';
import { forgetPlace, loadPlace, savePlace, type Settings } from '../storage';
import { Drill } from './Drill';
import type { Frame } from './frame';
import { Reading } from './Reading';
import { Sparring } from './Sparring';

interface Props {
  course: Course;
  /** Name of the lesson in the address; its place is remembered under it. */
  id: string;
  title: string;
  items: Item[];
  progress: ProgressMap;
  save: (item: Item, mistakes: number, repeat?: number) => Promise<StepProgress | undefined>;
  settings: Settings;
  change: (part: Partial<Settings>) => void;
  /** Where the lesson closes to: its category. */
  home: string;
  /** Address of the next lesson, opened after the last step. */
  next?: string;
  /** The lesson before this one: going back from the first step leads to its last one. */
  previous?: Lesson;
}

/** Goes through the steps of a lesson, or through everything that is due. */
export function LessonPlayer({ course, id, title, items: given, progress, save, settings, change, home, next, previous }: Props) {
  // Repetition shrinks as it goes, so the list is fixed when the player opens.
  const [items] = useState(given);
  const [index, setIndex] = useState(() => {
    const left = loadPlace(course.id, id)?.step;
    const at = items.findIndex(({ step }) => step.id === left);
    return at >= 0 ? at : firstOpen(items.map((item) => item.step), progress);
  });
  // Where every visited step was left: going back or on again finds it as it was.
  const [spots] = useState(() => new Map<string, unknown>());
  const item = items[index];
  useScreen({ title: `Урок «${title}»`, note: useMemo(() => item && describe(course, item), [course, item]) });
  const stepId = item?.step.id;
  const spot = useMemo(() => {
    const place = loadPlace(course.id, id);
    return place && place.step === stepId ? place.spot : stepId && spots.get(stepId);
  }, [course.id, id, stepId, spots]);
  if (!item) {
    return <main className="page"><Empty text="Повторять пока нечего." action={<a className="button primary" href={home}>К модулю</a>} /></main>;
  }

  const isLast = index === items.length - 1;
  const forward = !isLast ? 'Дальше' : next ? 'Следующий урок' : 'Готово';
  const Forward = isLast ? Check : ArrowRight;
  // A finished lesson has no place to come back to: next time it opens from its start. A game with a rival goes on.
  const close = () => {
    if (items.every(({ step }) => progress[step.id]?.done && !isRival(step))) forgetPlace(course.id, id);
  };
  const back = () => {
    const step = index ? items[index - 1].step : previous!.steps.at(-1)!;
    const end = progress[step.id]?.done ? endOfStep(step) : undefined;
    if (index) {
      if (!spots.has(step.id)) spots.set(step.id, end);
      return setIndex(index - 1);
    }
    savePlace(course.id, previous!.id, step.id, end);
    go(href('lessons', course.id, previous!.id));
  };
  const footer = (action?: ReactNode) => (
    <>
      <IconButton icon={ArrowLeft} label={index || !previous ? 'Предыдущий шаг' : 'Предыдущий урок'} onClick={back} disabled={!index && !previous} />
      <span className="gap" />
      {action}
      {/* Two labelled buttons do not fit side by side on a phone, so next to the step's own button this one is an icon. */}
      <button
        className={action ? 'icon-button' : progress[item.step.id]?.done ? 'primary' : ''}
        aria-label={forward}
        title={forward}
        onClick={() => {
          if (!isLast) return setIndex(index + 1);
          close();
          go(next ?? home);
        }}
      >
        {!action && forward}<Forward size={18} />
      </button>
    </>
  );
  const { assists } = settings;
  const frame: Frame = {
    course,
    scene: item.step.id,
    barButton: <IconButton icon={Thermometer} label="Градусник" pressed={assists.bar} onClick={() => change({ assists: { ...assists, bar: !assists.bar } })} />,
    lesson: item.lesson,
    settings,
    change,
    progress: progress[item.step.id],
    spot,
    keep: (left) => {
      spots.set(item.step.id, left);
      savePlace(course.id, id, item.step.id, left);
    },
    save: (mistakes, repeat) => save(item, mistakes, repeat),
    header: (
      <>
        <h2 className="crop">{title}</h2>
        <span className="muted count-text">{index + 1} / {items.length}</span>
        <a className="button icon-button" href={home} onClick={close} aria-label="Закрыть урок" title="Закрыть урок"><X size={20} strokeWidth={1.75} /></a>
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
