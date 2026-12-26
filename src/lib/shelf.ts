import type { Course } from './course';
import { allLessons } from './lesson';

export type GroupId = NonNullable<Course['group']>;
export type StateId = 'new' | 'started' | 'done' | 'due';

/** Groups in the order in which the lessons page shows them. */
export const GROUPS: readonly GroupId[] = ['defences', 'gambits', 'ideas', 'players', 'endgame'];

/** A course without a group of its own gets one by its tags. */
export function groupOf(course: Course): GroupId {
  if (course.group) return course.group;
  const has = (tag: string) => course.tags.includes(tag);
  if (has('игроки')) return 'players';
  if (has('эндшпиль')) return 'endgame';
  if (has('гамбит')) return 'gambits';
  return course.side === 'both' ? 'ideas' : 'defences';
}

/** «1.e4», «2...f5»: such tags serve the search and the filter by the first move. */
const isMove = (tag: string) => /^\d+\./.test(tag);
export const themesOf = (tags: string[]) => tags.filter((tag) => !isMove(tag));
export const firstMoveOf = (course: Course) => course.tags.find((tag) => /^1\.[^.]/.test(tag));

export interface ShelfItem {
  course: Course;
  /** The player's own tags of the course, or those it came with. */
  tags: string[];
  share: number;
  started: boolean;
  due: number;
}

export interface ShelfModule<T extends ShelfItem = ShelfItem> {
  title: string;
  /** One course, or all the variants of a family. */
  items: T[];
}

/** One module for every family and for every course without one. */
export function modulesOf<T extends ShelfItem>(items: T[]): ShelfModule<T>[] {
  const modules = new Map<string, ShelfModule<T>>();
  for (const item of items) {
    const { id, family, title } = item.course;
    const key = family ? `family:${family}` : id;
    const module = modules.get(key) ?? { title: family ?? title, items: [] };
    module.items.push(item);
    modules.set(key, module);
  }
  const byName = (a: string, b: string) => a.localeCompare(b, 'ru');
  for (const module of modules.values()) module.items.sort((a, b) => byName(a.course.variant ?? '', b.course.variant ?? ''));
  return [...modules.values()].sort((a, b) => byName(a.title, b.title));
}

/** Progress of a module: the mean of its variants. */
export const shareOf = ({ items }: ShelfModule) => items.reduce((sum, item) => sum + item.share, 0) / items.length;

export type SortId = 'more' | 'less' | 'recent' | 'title';

/**
 * Modules in the wanted order; equal ones keep the order they came in, that of titles.
 * `recent` lists course ids, the one worked on last first.
 */
export function sortModules<T extends ShelfItem>(modules: ShelfModule<T>[], sort: SortId, recent: string[]): ShelfModule<T>[] {
  if (sort === 'title') return modules;
  const keys = new Map(modules.map((module) => {
    // A module just begun may still have no finished step; it stands before the untouched ones all the same.
    const done = shareOf(module) + (module.items.some((item) => item.started) ? 1e-6 : 0);
    const place = module.items.some((item) => item.started) ? Math.min(...module.items.filter((item) => item.started).map((item) => recent.indexOf(item.course.id))) : Infinity;
    return [module, sort === 'recent' ? place : sort === 'less' ? done : -done];
  }));
  return [...modules].sort((a, b) => (keys.get(a) === keys.get(b) ? 0 : keys.get(a)! - keys.get(b)!));
}

export interface ShelfFilter {
  text?: string;
  group?: string;
  side?: string;
  move?: string;
  state?: string;
  themes?: string[];
}

const plain = (text: string) => text.toLowerCase().replaceAll('ё', 'е');

/** Whether every word of the search is somewhere in the texts. */
export function hasWords(search: string, texts: string[]): boolean {
  const all = plain(texts.join('\n'));
  return plain(search).split(/\s+/).every((word) => all.includes(word));
}

function inState({ share, started, due }: ShelfItem, state: string) {
  switch (state as StateId) {
    case 'new': return !started;
    case 'started': return started && share < 1;
    case 'done': return share === 1;
    case 'due': return due > 0;
  }
}

/** Every word of the search must be found in the title, summary, tags, openings or lesson titles. */
export function matches(item: ShelfItem, { text = '', group, side, move, state, themes = [] }: ShelfFilter): boolean {
  const { course, tags } = item;
  if (group && groupOf(course) !== group) return false;
  if (side && course.side !== side) return false;
  if (move && firstMoveOf(course) !== move) return false;
  if (state && !inState(item, state)) return false;
  if (!themes.every((theme) => tags.includes(theme))) return false;
  if (!text.trim()) return true;
  return hasWords(text, [course.title, course.family ?? '', course.variant ?? '', course.summary, ...course.tags, ...tags, ...course.openings, ...allLessons(course).map((lesson) => lesson.title)]);
}
