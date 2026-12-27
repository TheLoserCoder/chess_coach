import { Check, ChevronRight, Download, Puzzle, RotateCw } from 'lucide-react';
import { useMemo } from 'react';
import { partAfter, partDone, planOf, todayOf, type DayState, type PartKind, type PartState } from '../lib/day';
import type { ProgressMap } from '../lib/lesson';
import { api } from './api';
import { Row } from './kit';
import { Ring } from './Lessons';
import { useCourses, type OpenCourse } from './lesson/useCourse';
import { href } from './router';
import { useLoaded } from './useLoaded';

export const partNames: Record<PartKind, string> = {
  opening: 'Дебют', strategy: 'Стратегия', tactics: 'Тактика', endgame: 'Эндшпиль', game: 'Партия', play: 'Игра', puzzles: 'Задачи', mistakes: 'Повторение',
};

export function addressOfPart({ day }: DayState, part: PartState): string {
  const query = new URLSearchParams({ day: day.id });
  if (part.open) return `${href('lessons', part.open.course.id, part.open.lesson.id)}?${query}`;
  if (part.theme) query.set('theme', part.theme);
  return `${part.theme ? '#/puzzle' : '#/train'}?${query}`;
}

/** What changed on this screen since the courses were read. */
interface Fresh {
  open?: OpenCourse;
  rows?: ProgressMap;
  mistakes?: number;
}

/** The plan of all days; `undefined` until everything it is counted from is known. */
export function usePlan(wanted = true, { open, rows: newer, mistakes: left }: Fresh = {}) {
  const { courses, missing, days, error } = useCourses(wanted);
  const { data: list, error: noDays } = useLoaded('days', () => (wanted ? api.days() : Promise.resolve(undefined)));
  const { data: training, error: noTraining } = useLoaded('training', () => (wanted ? api.training() : Promise.resolve(undefined)));
  const mistakes = left ?? training?.left;
  const rows = newer ?? days;
  const plan = useMemo(
    () => {
      if (!wanted || !list || !courses || !missing || !rows || mistakes === undefined) return undefined;
      const here = courses.map((item) => (item.course.id === open?.course.id ? open : item));
      return planOf(list, [...here, ...missing.filter(({ course }) => course.id !== open?.course.id).map((item) => ({ ...item, absent: true }))], rows, mistakes);
    },
    [wanted, list, courses, missing, rows, mistakes, open],
  );
  return { plan, courses, rows, mistakes, error: error || noDays || noTraining };
}

/** The lesson of today on this computer, which may be without the internet now. */
export const todayHere = (plan: DayState[]) => todayOf(plan, Date.now(), navigator.onLine);

/** A screen opened as a part of a day: where it stands in it and where to go on. */
export function useDayPart(id: string | null, key: string, fresh?: Fresh) {
  const { plan, rows, error } = usePlan(!!id, fresh);
  const state = plan?.find(({ day }) => day.id === id);
  const next = state && partAfter(state, key);
  return { state, rows, error, part: state?.parts.find((part) => part.key === key), next: state && next && addressOfPart(state, next) };
}


const mark = (part: PartState) => {
  if (partDone(part)) return <Check className="good" size={20} aria-label="Пройдено" />;
  if (part.load) return <Download size={20} strokeWidth={1.75} aria-label="Модуль нужно загрузить" />;
  if (part.have) return <Ring share={part.have / part.need} />;
  return part.kind === 'puzzles' ? <Puzzle size={20} strokeWidth={1.75} /> : part.kind === 'mistakes' ? <RotateCw size={20} strokeWidth={1.75} /> : <Ring share={0} />;
};

/** The parts of a day, each one a link. */
export function DayParts({ state, current }: { state: DayState; current?: string }) {
  return (
    <ul className="rows small day-parts">
      {state.parts.map((part) => (
        <Row
          key={part.key}
          href={addressOfPart(state, part)}
          current={part.key === current}
          media={mark(part)}
          title={part.title}
          aside={<><span className="muted">{partNames[part.kind]}</span><ChevronRight className="muted" size={16} /></>}
        />
      ))}
    </ul>
  );
}

/** The day next to one of its parts. */
export const DaySide = ({ state, current }: { state: DayState; current: string }) => (
  <section className="day-side"><h3>Урок на сегодня: {state.day.title}</h3><DayParts state={state} current={current} /></section>
);
