import { ArrowLeft, ArrowRight, Check, ChevronDown, Thermometer, X } from 'lucide-react';
import { useMemo, useState, type ReactNode } from 'react';
import type { Course, Lesson, Step, StepProgress } from '../../lib/course';
import { isRival } from '../../lib/module';
import { firstOpen, type Item, type ProgressMap } from '../../lib/lesson';
import { endOfStep } from '../../lib/place';
import { StepBookmark } from '../BookmarkButtons';
import { Empty, IconButton, Popover, useToast } from '../kit';
import { go, href } from '../router';
import { useScreen, useTutor } from '../tutor/store';
import { describe } from '../tutor/describe';
import { forgetPlace, loadPlace, savePlace, type Settings } from '../storage';
import { Drill } from './Drill';
import type { Frame } from './frame';
import { Learn } from './Learn';
import { LessonMenu, type LessonGroup } from './LessonMenu';
import { Reading } from './Reading';
import { Sparring } from './Sparring';
import { StepList } from './StepList';
import { useStepSide } from './StepSide';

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
  /** The parts of the daily lesson this one belongs to; `next` then leads to the next of them. */
  day?: ReactNode;
  /** Whether the names of the steps stand next to the board where there is room; elsewhere they are in a window under the count. */
  list: boolean;
  /** Whether these are steps that are due, not a lesson. */
  review: boolean;
  /** The lessons to switch between. */
  groups: LessonGroup[];
  /** The lesson before this one: going back from the first step leads to its last one. */
  previous?: Lesson;
}

/** Goes through the steps of a lesson, or through everything that is due. */
export function LessonPlayer({ course, id, title, items: given, progress, save, settings, change, home, next, day, list, review, groups, previous }: Props) {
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
  const [listed, side] = useStepSide(list);
  const [toast, say] = useToast();
  // A branch has the screen to itself.
  const branch = useTutor((state) => !!state.branch);
  if (!item) {
    return <main className="page"><Empty text="Повторять пока нечего." action={<a className="button primary" href={home}>К модулю</a>} /></main>;
  }

  const isLast = index === items.length - 1;
  const forward = !isLast ? 'Дальше' : next ? (day ? 'Дальше по плану' : 'Следующий урок') : 'Готово';
  const Forward = isLast && !(day && next) ? Check : ArrowRight;
  // A finished lesson has no place to come back to: next time it opens from its start. A game with a rival goes on.
  const close = () => {
    if (items.every(({ step }) => progress[step.id]?.done && !isRival(step))) forgetPlace(course.id, id);
  };
  const endOf = (step: Step) => (progress[step.id]?.done ? endOfStep(step) : undefined);
  /** To the step before as it was left; a finished one that was not opened in this visit, at its end. A step picked from the list starts anew. */
  const back = () => {
    if (index) {
      const { step } = items[index - 1];
      if (!spots.has(step.id)) spots.set(step.id, endOf(step));
      return setIndex(index - 1);
    }
    const step = previous!.steps.at(-1)!;
    savePlace(course.id, previous!.id, step.id, endOf(step));
    go(href('lessons', course.id, previous!.id));
  };
  const footer = (action?: ReactNode) => (
    <>
      <button className="icon-button captioned" aria-label={index || !previous ? 'Предыдущий раздел' : 'Предыдущий урок'} onClick={back} disabled={!index && !previous}><ArrowLeft size={18} strokeWidth={1.75} /><small>{index || !previous ? 'Раздел' : 'Урок'}</small></button>
      <span className="gap" />
      {action}
      {/* The arrows under the board go through the moves. These go through the steps, and a word under them says so. */}
      <button
        className={action ? 'icon-button captioned' : progress[item.step.id]?.done ? 'primary' : ''}
        aria-label={forward}
        onClick={() => {
          if (!isLast) return setIndex(index + 1);
          close();
          go(next ?? home);
        }}
      >
        {!action && forward}<Forward size={18} strokeWidth={1.75} />{action && <small>{!isLast ? 'Раздел' : next ? (day ? 'Дальше' : 'Урок') : 'Готово'}</small>}
      </button>
    </>
  );
  const { assists } = settings;
  const several = items.length > 1;
  const count = `${index + 1} / ${items.length}`;
  const name = <LessonMenu course={course} id={id} title={title} groups={groups} progress={progress} leave={close} />;
  const frame: Frame = {
    course,
    scene: item.step.id,
    barButton: <IconButton icon={Thermometer} label="Градусник" pressed={assists.bar} onClick={() => change({ assists: { ...assists, bar: !assists.bar } })} />,
    lesson: item.lesson,
    review,
    settings,
    change,
    progress: progress[item.step.id],
    spot,
    keep: (left) => {
      spots.set(item.step.id, left);
      savePlace(course.id, id, item.step.id, left);
    },
    save: (mistakes, repeat) => save(item, mistakes, repeat),
    titled: listed,
    exit: <a className="button icon-button" href={home} onClick={close} aria-label="Закрыть урок" data-tip="Закрыть урок"><X size={20} strokeWidth={1.75} /></a>,
    header: (step) => (
      <>
        {listed ? step || <h2 className="two-lines">{title}</h2> : name}
        {listed ? null : !several ? <span className="muted count-text">{count}</span> : (
          <Popover label="Разделы урока" className="count-text" trigger={<>{count}<ChevronDown size={18} strokeWidth={1.75} /></>}>
            {(close) => <><StepList items={items} index={index} progress={progress} open={(to) => { close(); setIndex(to); }} />{day}</>}
          </Popover>
        )}
        {/* Games with a rival are made by the trainer and are no steps of a lesson. */}
        {!item.lesson.id.startsWith('~') && <StepBookmark course={course} item={item} spot={() => spots.get(item.step.id) ?? spot} say={say} />}
        {!listed && (
          <span className="steps" aria-hidden="true">
            {items.map(({ step }, i) => <i key={step.id} className={i === index ? 'now' : progress[step.id]?.done ? 'done' : ''} />)}
          </span>
        )}
      </>
    ),
    footer,
  };
  const { step } = item;
  return (
    <>
      {side(!branch && (
        <>
          <header>{name}<span className="muted count-text">{count}</span></header>
          <StepList items={items} index={index} progress={progress} open={setIndex} />
          {day}
        </>
      ))}
      {step.type === 'play' ? <Sparring key={step.id} step={step} frame={frame} />
        : step.type === 'puzzle' ? <Drill key={step.id} step={step} frame={frame} />
        : step.type === 'line' && step.play ? <Learn key={step.id} step={step} frame={frame} />
        : <Reading key={step.id} step={step} frame={frame} />}
      {toast && <div className="toast-place">{toast}</div>}
    </>
  );
}
