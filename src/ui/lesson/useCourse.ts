import { useCallback, useEffect, useState } from 'react';
import type { Course, StepProgress } from '../../lib/course';
import { allLessons, dueItems, nextLesson, partsOf, shareDone, type Item, type ProgressMap } from '../../lib/lesson';
import { expand } from '../../lib/module';
import { lastPlace } from '../../lib/place';
import { api } from '../api';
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

/** Whether `seen` holds every course. */
let complete = false;

const byStep = (rows: StepProgress[]): ProgressMap => Object.fromEntries(rows.map((row) => [row.step, row]));

/** The one worked on last comes first. */
function shelf(): OpenCourse[] {
  const places = loadPlaces();
  const touched = ({ course, progress }: OpenCourse) =>
    Math.max(lastPlace(places, course.id)?.time ?? 0, ...Object.values(progress).map((row) => row.at));
  return [...seen.values()]
    .map((open) => [open, touched(open)] as const)
    .sort(([a, x], [b, y]) => y - x || a.course.title.localeCompare(b.course.title, 'ru'))
    .map(([open]) => open);
}

async function loadShelf(): Promise<OpenCourse[]> {
  const { courses, progress } = await api.shelf();
  const rows = Map.groupBy(progress, (row) => row.course);
  seen.clear();
  for (const course of courses) seen.set(course.id, { course: expand(course), progress: byStep(rows.get(course.id) ?? []) });
  complete = true;
  return shelf();
}

/** All the variants of the family of a course, the course itself included; empty without a family, `undefined` until they are known. */
export function useFamily({ family }: Course): Course[] | undefined {
  const { courses, error } = useCourses(!!family);
  if (!family || error) return [];
  return courses?.map(({ course }) => course).filter((item) => item.family === family).sort((a, b) => a.variant!.localeCompare(b.variant!, 'ru'));
}

async function open(id: string): Promise<OpenCourse> {
  const [course, rows] = await Promise.all([api.course(id), api.courseProgress(id)]);
  const loaded = { course: expand(course), progress: byStep(rows) };
  seen.set(id, loaded);
  return loaded;
}

export function useCourse(id: string) {
  const [data, setData] = useState<OpenCourse>();
  const [error, setError] = useState('');
  useEffect(() => {
    let current = true;
    setData(undefined);
    setError('');
    open(id).then((loaded) => current && setData(loaded), (reason) => current && setError(reason.message));
    return () => {
      current = false;
    };
  }, [id]);

  const save = useCallback(
    async ({ lesson, step }: Item, mistakes: number, repeat = 1) => {
      try {
        const row = await api.saveCourseProgress({ course: id, lesson: lesson.id, step: step.id, mistakes, repeat });
        const add = (all: OpenCourse) => ({ ...all, progress: { ...all.progress, [step.id]: row } });
        setData((all) => all && add(all));
        // The lists must not show the old progress when the player comes back to them.
        const known = seen.get(id);
        if (known) seen.set(id, add(known));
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
  const [courses, setCourses] = useState(() => (complete ? shelf() : undefined));
  const [error, setError] = useState('');
  useEffect(() => {
    if (!wanted) return;
    let current = true;
    loadShelf().then((all) => current && setCourses(all), (reason) => current && setError(reason.message));
    return () => {
      current = false;
    };
  }, [wanted]);
  return { courses, error };
}

/** Sides whose main part is finished: for them the opening counts as learnt. */
export const learntSides = ({ course, progress }: OpenCourse) =>
  partsOf(course)
    .filter((part) => part.core && shareDone(part.lessons.flatMap((lesson) => lesson.steps), progress) === 1)
    .map((part) => part.side);

export function summaryOf({ course, progress }: OpenCourse) {
  const main = partsOf(course).filter((part) => part.core);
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
