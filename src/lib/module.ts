import type { Course, Lesson, PlayStep, Removed, Section, Side } from './course';
import { isDrill, isHard, partsOf, shareDone, type Item, type ProgressMap } from './lesson';

/** A course is a module: for each side its lessons are sorted into categories. */
export type CategoryId = 'basics' | 'traps' | 'puzzles' | 'deeper' | 'games' | 'exam' | 'rivals' | 'awards';

const KINDS: Record<CategoryId, Section['kind'][]> = {
  basics: ['article', 'opening'],
  traps: ['traps'],
  puzzles: ['puzzles'],
  deeper: ['offbeat', 'plans'],
  games: ['games'],
  exam: [],
  rivals: ['practice'],
  awards: [],
};
const ORDER = Object.keys(KINDS) as CategoryId[];

export interface Category {
  id: CategoryId;
  sections: Section[];
  lessons: Lesson[];
}

/** Lines in random order and without hints. `lesson` is where its result is kept. */
export interface Exam {
  lesson: Lesson;
  pool: Item[];
  size: number;
}

export interface ModuleSide {
  side: Course['side'];
  categories: Category[];
  exams: Exam[];
  /** The same opening against stronger and stronger opponents, each one a lesson of one game. */
  rivals: Lesson[];
}

export const RIVALS = [800, 1100, 1400, 1700, 2000];
/** Lessons the trainer makes itself start with a sign that no id in a course can have. */
const RIVAL = '~rival-';
export const isRival = (step: { id: string }): boolean => step.id.startsWith(RIVAL);

const itemsOf = (lessons: Lesson[]): Item[] => {
  const seen = new Set<string>();
  return lessons.flatMap((lesson) => lesson.steps.filter((step) => !seen.has(step.id) && seen.add(step.id)).map((step) => ({ lesson, step })));
};

/** Puts the steps a lesson takes from other lessons behind its own ones. */
export function expand(course: Course): Course {
  const steps = new Map(course.sections.flatMap((section) => section.lessons.flatMap((lesson) => lesson.steps.map((step) => [step.id, step] as const))));
  return {
    ...course,
    sections: course.sections.map((section) => ({
      ...section,
      lessons: section.lessons.map((lesson) => (lesson.uses ? { ...lesson, steps: [...lesson.steps, ...lesson.uses.flatMap((id) => steps.get(id) ?? [])] } : lesson)),
    })),
  };
}

/**
 * An expanded course without the lessons the player removed; `undefined` when nothing is left of it.
 * Steps other lessons took from a removed one stay there and from now on belong to the first of them.
 */
export function withoutRemoved(course: Course, removed: Removed[]): Course | undefined {
  const gone = new Set(removed.filter((row) => row.course === course.id).map((row) => row.lesson));
  if (!gone.size) return course;
  if (gone.has('')) return undefined;
  const sections = course.sections
    .map((section) => ({ ...section, lessons: section.lessons.filter((lesson) => !gone.has(lesson.id)) }))
    .filter((section) => section.lessons.length);
  if (!sections.length) return undefined;
  const owned = new Set(sections.flatMap(({ lessons }) => lessons.flatMap(({ steps, uses }) => steps.filter((step) => !uses?.includes(step.id)).map((step) => step.id))));
  return {
    ...course,
    sections: sections.map((section) => ({
      ...section,
      lessons: section.lessons.map((lesson) => (lesson.uses ? { ...lesson, uses: lesson.uses.filter((id) => owned.has(id) || !owned.add(id)) } : lesson)),
    })),
  };
}

/** Under these ids the progress of a lesson is kept; a test has one of its own and no steps. */
export const progressIds = ({ id, steps }: Lesson): string[] => (steps.length ? steps.map((step) => step.id) : [id]);

function examsOf(side: Course['side'], categories: Category[]): Exam[] {
  const drills = (ids: CategoryId[]) => itemsOf(categories.filter(({ id }) => ids.includes(id)).flatMap(({ lessons }) => lessons)).filter(({ step }) => isDrill(step));
  const exam = (id: string, title: string, size: number, pool: Item[]): Exam => ({ lesson: { id: `~exam-${id}-${side}`, title, steps: [] }, pool, size });
  return [
    exam('basics', 'Основы', 5, drills(['basics'])),
    exam('traps', 'Ловушки', 5, drills(['traps'])),
    exam('all', 'Весь модуль', 10, drills(ORDER)),
    exam('hard', 'Сложные варианты', 5, drills(ORDER).filter(({ step }) => isHard(step))),
  ].filter(({ pool, size }) => pool.length >= size);
}

function rivalsOf(side: Course['side'], categories: Category[]): Lesson[] {
  const start = categories.find(({ id }) => id === 'rivals')?.lessons.flatMap((lesson) => lesson.steps).find((step): step is PlayStep => step.type === 'play');
  if (!start) return [];
  return RIVALS.map((rating) => {
    const id = `${RIVAL}${side}-${rating}`;
    return { id, title: `Maia ${rating}`, steps: [{ id, type: 'play', fen: start.fen, side: start.side, rating, title: `Соперник ${rating}`, goal: 'Победите в партии из начальной позиции дебюта. Ходы назад не берутся.' }] };
  });
}

export function moduleOf(course: Course): ModuleSide[] {
  const parts = partsOf(course);
  return [...new Set(parts.map((part) => part.side))].map((side) => {
    const sections = parts.filter((part) => part.side === side).flatMap((part) => part.sections);
    const all = ORDER.map((id) => {
      const own = sections.filter((section) => KINDS[id].includes(section.kind));
      return { id, sections: own, lessons: own.flatMap((section) => section.lessons) };
    });
    const exams = examsOf(side, all);
    return { side, exams, rivals: rivalsOf(side, all), categories: all.filter(({ id, lessons }) => lessons.length || id === 'awards' || (id === 'exam' && exams.length)) };
  });
}

/** Where a lesson stands, also one the trainer makes itself. */
export function findLesson(sides: ModuleSide[], id: string) {
  for (const { side, categories, exams, rivals } of sides) {
    const exam = exams.find((item) => item.lesson.id === id);
    if (exam) return { side, category: 'exam' as const, lesson: exam.lesson, exam };
    const rival = rivals.findIndex((lesson) => lesson.id === id);
    if (rival >= 0) return { side, category: 'rivals' as const, lesson: rivals[rival], next: rivals[rival + 1] };
    for (const { id: category, lessons } of categories) {
      const at = lessons.findIndex((lesson) => lesson.id === id);
      if (at >= 0) return { side, category, lesson: lessons[at], next: lessons[at + 1], previous: lessons[at - 1] };
    }
  }
  return undefined;
}

/** Another set of lines every time. */
export function draw({ pool, size }: Exam, random = Math.random): Item[] {
  const rest = [...pool];
  return Array.from({ length: Math.min(size, rest.length) }, () => rest.splice(Math.floor(random() * rest.length), 1)[0]);
}

/** Four lines of five without a mistake. */
export const toPass = (total: number): number => Math.ceil(total * 0.8);

/** Finished and all, for the list of categories. */
export function countOf({ exams, rivals, ...own }: ModuleSide, category: Category, progress: ProgressMap): [number, number] {
  const finished = (lessons: Lesson[]) => lessons.filter((lesson) => shareDone(lesson.steps, progress) === 1).length;
  if (category.id === 'exam') return [exams.filter(({ lesson }) => progress[lesson.id]?.done).length, exams.length];
  if (category.id === 'awards') {
    const awards = awardsOf({ exams, rivals, ...own }, progress);
    return [awards.filter(({ have, need }) => have >= need).length, awards.length];
  }
  const lessons = category.id === 'rivals' ? [...rivals, ...category.lessons] : category.lessons;
  return [finished(lessons), lessons.length];
}

export type AwardId = 'first' | 'basics' | 'traps' | 'puzzles' | 'memory' | 'exam' | 'rivals' | 'all';
export interface Award {
  id: AwardId;
  title: string;
  text: string;
  have: number;
  need: number;
}

/** Everything is counted from the progress, so an achievement cannot be lost or given twice. */
export function awardsOf({ side, categories, exams, rivals }: ModuleSide, progress: ProgressMap): Award[] {
  const lessonsOf = (id: CategoryId) => categories.find((category) => category.id === id)?.lessons ?? [];
  const finished = (lessons: Lesson[]) => lessons.filter((lesson) => shareDone(lesson.steps, progress) === 1).length;
  const done = (ids: string[]) => ids.filter((id) => progress[id]?.done).length;
  const everything = categories.flatMap(({ lessons }) => lessons);
  const steps = itemsOf(everything).map(({ step }) => step);
  const lines = steps.filter((step) => step.type === 'line' && step.play).map(({ id }) => id);
  const puzzles = steps.filter(({ type }) => type === 'puzzle').map(({ id }) => id);
  const examIds = exams.map(({ lesson }) => lesson.id);
  const rivalIds = rivals.map(({ id }) => id);
  const color: Record<Side | 'both', string> = { white: 'за белых', black: 'за чёрных', both: 'за обе стороны' };
  const awards: Award[] = [
    { id: 'first', title: 'Начало положено', text: 'Пройдите первый урок', have: Math.min(1, finished(everything)), need: 1 },
    { id: 'basics', title: 'Основа готова', text: 'Пройдите все уроки основ', have: finished(lessonsOf('basics')), need: lessonsOf('basics').length },
    { id: 'traps', title: 'Мастер ловушек', text: 'Пройдите ловушки и противоядия', have: finished(lessonsOf('traps')), need: lessonsOf('traps').length },
    { id: 'puzzles', title: 'Точный удар', text: 'Решите все задачи модуля', have: done(puzzles), need: puzzles.length },
    { id: 'memory', title: 'Всё наизусть', text: 'Выучите каждую линию', have: done(lines), need: lines.length },
    { id: 'exam', title: 'Без подсказок', text: 'Сдайте все проверки', have: done(examIds), need: examIds.length },
    { id: 'rivals', title: 'Гроза соперников', text: `Победите каждого до ${RIVALS[RIVALS.length - 1]}`, have: done(rivalIds), need: rivalIds.length },
    { id: 'all', title: 'Модуль пройден', text: `Все уроки ${color[side]}`, have: finished(everything), need: everything.length },
  ];
  return awards.filter(({ need }) => need);
}
