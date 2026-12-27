import { useState } from 'react';
import { choose, FEWEST, FROM_GAMES, GAMES, kindFor, KINDS, MIX, MIXED, poolOf, shuffle, triedIn, type MixItem, type MixKind } from '../lib/mix';
import { api } from './api';
import { BoneBoard } from './bones';
import { Empty } from './kit';
import { libraryAddress } from './lesson/Library';
import { leftIn, Mix, type MixSet } from './lesson/Mix';
import { saveStep, useCourses, type OpenCourse } from './lesson/useCourse';
import type { SettingsProps } from './Play';
import { href } from './router';
import { read, write } from './sync';

export const kindNames: Record<MixKind, string> = { weak: 'Где были ошибки', old: 'Давно не повторяли', mix: 'Смесь повторений', any: 'Случайное повторение' };

/** Under this name, which no course can have, the places of repetitions from all courses are kept. */
const placeOf = (kind: MixKind) => [MIXED, kind] as const;
const TURN = 'repetition-turn';
/** Another kind may come every day and after every finished repetition, but not every time the screen is opened. */
const turn = () => (Number(read(TURN) ?? 0) + Math.floor(Date.now() / 86_400_000) * 0.618) % 1;

const everyTried = (courses: OpenCourse[]) => courses.flatMap(({ course, progress }) => triedIn(course, progress));
export const canRepeat = (courses: OpenCourse[]) => everyTried(courses).length >= FEWEST;

/** The random repetition for the start screen: the one that was left, or the kind whose turn it is. */
export function offered(courses: OpenCourse[], mistakes: number): { kind: MixKind; to: string; count: number } | undefined {
  const all = everyTried(courses);
  const own = Math.min(FROM_GAMES, mistakes);
  const sizes = { weak: poolOf('weak', all).length + own, old: poolOf('old', all).length, mix: all.length + own };
  for (const kind of ['weak', 'old', 'mix'] as const) {
    const left = leftIn(placeOf(kind));
    if (left) return { kind, to: href('repeat', kind), count: left.queue.length - left.index };
  }
  const kind = kindFor(turn(), sizes) as keyof typeof sizes | undefined;
  return kind && { kind, to: href('repeat', kind), count: Math.min(MIX, sizes[kind]) };
}

/** A random repetition from all courses. */
export function Repetition({ kind: name, settings, change }: SettingsProps & { kind?: string }) {
  const kind = KINDS.find((item) => item === name) ?? 'any';
  const { courses, error } = useCourses();
  const [unsaved, setUnsaved] = useState('');
  const home = kind === 'any' ? libraryAddress() : '#/';
  if (!courses) return error ? <main className="page"><Empty text={error} action={<a className="button" href={home}>Назад</a>} /></main> : <BoneBoard bar={settings.assists.bar} />;

  const draw = async (): Promise<MixSet> => {
    const moves = kind === 'weak' || kind === 'mix' ? await api.trainingSet(FROM_GAMES) : [];
    const own = moves.map(({ id }) => ({ course: GAMES, step: String(id) }));
    return { moves, queue: shuffle([...choose(kind, everyTried(courses), MIX - own.length), ...own]) };
  };
  const save = async ({ course, lesson, step }: MixItem, mistakes: number, repeat: number) => {
    try {
      if (course.id !== GAMES) return await saveStep(course.id, { lesson: { ...lesson, id: MIXED }, step }, mistakes, repeat);
      await api.saveTraining(Number(step.id), !mistakes);
    } catch (reason) {
      setUnsaved(`Прогресс не сохранён: ${(reason as Error).message}`);
    }
    return undefined;
  };
  return (
    <>
      <Mix
        title={kindNames[kind]}
        place={placeOf(kind)}
        draw={draw}
        save={save}
        settings={settings}
        change={change}
        home={home}
        onward={{ to: home, name: 'Готово' }}
        finish={() => write(TURN, Math.random())}
      />
      {unsaved && <p className="toast floating" role="alert">{unsaved}</p>}
    </>
  );
}
