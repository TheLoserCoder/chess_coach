import { useState, type ReactNode } from 'react';
import { api } from '../api';
import { useToast } from '../kit';
import { reloadCourses, type MissingItem } from './useCourse';

const number = new Intl.NumberFormat('ru', { maximumFractionDigits: 1 });
export const sizeOf = (bytes: number) => (bytes < 1e6 ? `${Math.max(1, Math.round(bytes / 1e3))} КБ` : `${number.format(bytes / 1e6)} МБ`);

/** Modules on their way. A card may leave the screen and come back before its module is here. */
const loading = new Map<string, Promise<void>>();

/** Loads a module of the catalog; the open pages then show it like any other. */
export function LoadButton({ item: { course, size, tooNew } }: { item: MissingItem }) {
  const [busy, setBusy] = useState(loading.has(course.id));
  const [problem, setProblem] = useState('');
  const load = () => {
    setBusy(true);
    setProblem('');
    const work = api.installCourse(course.id).then(reloadCourses);
    loading.set(course.id, work);
    work.catch((reason) => setProblem(reason.message)).finally(() => {
      loading.delete(course.id);
      setBusy(false);
    });
  };
  return (
    <div className="load">
      <button onClick={load} disabled={busy || tooNew} aria-label={`Загрузить модуль «${course.title}»`}>
        {busy ? 'Загружается' : 'Загрузить'}
      </button>
      <span className="muted">{sizeOf(size)}</span>
      {(problem || tooNew) && <p className={problem ? 'error' : 'muted'} role="status">{problem || 'Сначала обновите тренажёр.'}</p>}
    </div>
  );
}

async function readModule(file: File): Promise<object> {
  const packed = new Uint8Array(await file.slice(0, 2).arrayBuffer());
  const data = packed[0] === 0x1f && packed[1] === 0x8b ? file.stream().pipeThrough(new DecompressionStream('gzip')) : file.stream();
  const course = JSON.parse(await new Response(data).text());
  if (!course || typeof course !== 'object') throw new Error();
  return course;
}

/** Takes a module out of a file, and the message about how it went. */
export function useImport(): [ReactNode, (file: File) => void] {
  const [toast, say] = useToast();
  const take = async (file: File) => {
    const course = await readModule(file).catch(() => null);
    if (!course) return say('Это не файл модуля');
    try {
      const { title } = await api.importCourse(course);
      await reloadCourses();
      say(`Модуль «${title}» добавлен`);
    } catch (reason) {
      say((reason as Error).message);
    }
  };
  return [toast, (file) => void take(file)];
}
