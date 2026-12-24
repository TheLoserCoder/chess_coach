import { useCallback, useEffect, useState } from 'react';
import type { Course, CourseSummary } from '../../lib/course';
import { dueItems, nextLesson, partsOf, shareDone, type Item, type ProgressMap } from '../../lib/lesson';
import { api } from '../api';

export interface OpenCourse {
  course: Course;
  progress: ProgressMap;
}

async function open(id: string): Promise<OpenCourse> {
  const [course, rows] = await Promise.all([api.course(id), api.courseProgress(id)]);
  return { course, progress: Object.fromEntries(rows.map((row) => [row.step, row])) };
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
        setData((all) => all && { ...all, progress: { ...all.progress, [step.id]: row } });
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

/** Every course with its progress; the one worked on last comes first. */
export function useCourses() {
  const [courses, setCourses] = useState<OpenCourse[]>();
  const [error, setError] = useState('');
  useEffect(() => {
    const load = async () => {
      const list: CourseSummary[] = await api.courses();
      const all = await Promise.all(list.map(({ id }) => open(id)));
      const touched = ({ progress }: OpenCourse) => Math.max(0, ...Object.values(progress).map((row) => row.at));
      setCourses(all.sort((a, b) => touched(b) - touched(a)));
    };
    load().catch((reason) => setError(reason.message));
  }, []);
  return { courses, error };
}

export function summaryOf({ course, progress }: OpenCourse) {
  const [main] = partsOf(course);
  return {
    /** Of the main part: going deeper is optional. */
    share: shareDone(main?.lessons.flatMap((lesson) => lesson.steps) ?? [], progress),
    started: Object.keys(progress).length > 0,
    next: nextLesson(course, progress),
    due: dueItems(course, progress).length,
  };
}
