import { useCallback, useEffect, useState } from 'react';
import type { Course, Lesson, StepProgress } from '../../lib/course';
import { DAYS } from '../../lib/day';
import { allLessons, dueItems, nextLesson, partsOf, shareDone, type Item, type ProgressMap } from '../../lib/lesson';
import { expand, withoutRemoved } from '../../lib/module';
import { MIXED } from '../../lib/mix';
import { lastPlace } from '../../lib/place';
import { api, type MissingCourse } from '../api';
import { loadPlaces } from '../storage';

export interface OpenCourse {
  course: Course;
  progress: ProgressMap;
}

/**
 * Courses as they were last seen, whole ones and outlines: the lists and a module are drawn from here at once,
 * while the fresh data is on the way.
 */
const seen = new Map<string, OpenCourse>();
export const lastSeen = (id: string) => seen.get(id);

/** A removed course, or a removed lesson of a course that is still there. */
export interface RemovedItem {
  course: Course;
  lesson?: Lesson;
}
let gone: RemovedItem[] = [];
/** A module that can be loaded. */
export type MissingItem = OpenCourse & Omit<MissingCourse, 'course'>;
let absent: MissingItem[] = [];
/** Progress of the daily lessons. */
let days: ProgressMap = {};

/** Whether `seen` holds every course. */
let complete = false;

const byStep = (rows: StepProgress[]): ProgressMap => Object.fromEntries(rows.map((row) => [row.step, row]));

/** The one worked on last comes first. A random repetition is not work on a course. */
function shelf(): OpenCourse[] {
  const places = loadPlaces();
  const touched = ({ course, progress }: OpenCourse) =>
    Math.max(lastPlace(places, course.id)?.time ?? 0, ...Object.values(progress).map((row) => (row.lesson === MIXED ? 0 : row.at)));
  return [...seen.values()]
    .map((open) => [open, touched(open)] as const)
    .sort(([a, x], [b, y]) => y - x || a.course.title.localeCompare(b.course.title, 'ru'))
    .map(([open]) => open);
}

interface Shelf {
  courses: OpenCourse[];
  removed: RemovedItem[];
  missing: MissingItem[];
  days: ProgressMap;
}
const known = (): Shelf => ({ courses: shelf(), removed: gone, missing: absent, days });

/** Answers may overtake each other; the one asked for last counts. */
let latest: Promise<Shelf> | undefined;
function loadShelf(): Promise<Shelf> {
  const own: Promise<Shelf> = readShelf(() => own === latest).then((all) => all ?? latest!);
  return (latest = own);
}

async function readShelf(isLatest: () => boolean): Promise<Shelf | undefined> {
  const { courses, missing, progress, removed } = await api.shelf();
  if (!isLatest()) return undefined;
  const rows = Map.groupBy(progress, (row) => row.course);
  seen.clear();
  const whole = new Map(courses.map((course) => [course.id, expand(course)]));
  for (const [id, all] of whole) {
    const course = withoutRemoved(all, removed);
    if (course) seen.set(id, { course, progress: byStep(rows.get(id) ?? []) });
  }
  const hidden = new Set(removed.filter((row) => !row.lesson).map((row) => row.course));
  gone = removed.flatMap(({ course: id, lesson: lessonId }) => {
    const course = whole.get(id);
    if (!course || (lessonId && hidden.has(id))) return [];
    if (!lessonId) return [{ course }];
    const lesson = allLessons(course).find((item) => item.id === lessonId);
    return lesson ? [{ course, lesson }] : [];
  });
  absent = missing.flatMap(({ course: all, ...about }) => {
    const course = withoutRemoved(expand(all), removed);
    return course ? [{ ...about, course, progress: byStep(rows.get(course.id) ?? []) }] : [];
  });
  days = byStep(rows.get(DAYS) ?? []);
  complete = true;
  return known();
}

/** Another puzzle of a daily lesson, or with the id of the day alone the whole of it. */
export async function saveDay(day: string, step: string, done: boolean, clean = true): Promise<ProgressMap> {
  const row = await api.saveCourseProgress({ course: DAYS, lesson: day, step, mistakes: clean ? 0 : 1, repeat: 1, done });
  return (days = { ...days, [step]: row });
}

/** Open pages that show courses. */
const watchers = new Set<() => void>();
/** After lessons were loaded or removed or the progress was reset, every open page takes the new state. */
export async function reloadCourses(): Promise<void> {
  await loadShelf();
  for (const update of watchers) update();
}

/** All the variants of the family of a course, the course itself included; empty without a family, `undefined` until they are known. */
export function useFamily({ family }: Course): Course[] | undefined {
  const { courses, error } = useCourses(!!family);
  if (!family || error) return [];
  return courses?.map(({ course }) => course).filter((item) => item.family === family).sort((a, b) => a.variant!.localeCompare(b.variant!, 'ru'));
}

async function open(id: string): Promise<OpenCourse> {
  const [all, rows, removed] = await Promise.all([api.course(id), api.courseProgress(id), api.removed()]);
  const course = withoutRemoved(expand(all), removed);
  if (!course) {
    seen.delete(id);
    throw new Error('Этот модуль удалён. Вернуть его можно на странице «Уроки» в разделе «Удалённые».');
  }
  const loaded = { course, progress: byStep(rows) };
  seen.set(id, loaded);
  return loaded;
}

/** Records one run of a step, also for the lists: they must not show the old progress when the player comes back to them. */
export async function saveStep(course: string, { lesson, step }: Item, mistakes: number, repeat = 1): Promise<StepProgress> {
  const row = await api.saveCourseProgress({ course, lesson: lesson.id, step: step.id, mistakes, repeat });
  const known = seen.get(course);
  if (known) seen.set(course, { ...known, progress: { ...known.progress, [step.id]: row } });
  return row;
}

export function useCourse(id: string) {
  const [data, setData] = useState<OpenCourse>();
  const [error, setError] = useState('');
  useEffect(() => {
    let current = true;
    setData(undefined);
    setError('');
    const update = () =>
      void open(id).then((loaded) => {
        if (!current) return;
        setData(loaded);
        setError('');
      }, (reason) => {
        if (!current) return;
        setData(undefined);
        setError(reason.message);
      });
    update();
    watchers.add(update);
    return () => {
      current = false;
      watchers.delete(update);
    };
  }, [id]);

  const save = useCallback(
    async (item: Item, mistakes: number, repeat = 1) => {
      try {
        const row = await saveStep(id, item, mistakes, repeat);
        setData((all) => all && { ...all, progress: { ...all.progress, [item.step.id]: row } });
        return row;
      } catch (reason) {
        setError(`Прогресс не сохранён: ${(reason as Error).message}`);
        return undefined;
      }
    },
    [id],
  );
  return { ...data, error, save };
}

/** Every course as an outline with its progress; the one worked on last comes first. Known at once after the first time. */
export function useCourses(wanted = true) {
  const [all, setAll] = useState(() => (complete ? known() : undefined));
  const [error, setError] = useState('');
  useEffect(() => {
    if (!wanted) return;
    let current = true;
    loadShelf().then((loaded) => current && setAll(loaded), (reason) => current && setError(reason.message));
    const update = () => setAll(known());
    watchers.add(update);
    return () => {
      current = false;
      watchers.delete(update);
    };
  }, [wanted]);
  return { courses: all?.courses, removed: all?.removed, missing: all?.missing, days: all?.days, error };
}

/** Sides whose main part is finished: for them the opening counts as learnt. */
export const learntSides = ({ course, progress }: OpenCourse) =>
  partsOf(course)
    .filter((part) => part.core && shareDone(part.lessons.flatMap((lesson) => lesson.steps), progress) === 1)
    .map((part) => part.side);

export function summaryOf({ course, progress }: OpenCourse) {
  const parts = partsOf(course);
  const core = parts.filter((part) => part.core);
  // A module of separate lessons has no main part, so all of it counts.
  const main = core.length ? core : parts;
  const left = lastPlace(loadPlaces(), course.id)?.lesson;
  return {
    /** Of the main part for both sides: going deeper is optional. */
    share: shareDone(main.flatMap((part) => part.lessons).flatMap((lesson) => lesson.steps), progress),
    started: !!left || Object.keys(progress).length > 0,
    /** The lesson that was left open, or the one after the last finished. */
    next: allLessons(course).find((lesson) => lesson.id === left) ?? nextLesson(course, progress),
    due: dueItems(course, progress).length,
  };
}
