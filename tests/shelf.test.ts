import { readdirSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { Course } from '../src/lib/course';
import { firstMoveOf, groupOf, matches, modulesOf, sortModules, themesOf, type ShelfItem } from '../src/lib/shelf';
import { coursesDir } from './lessons';

const course = (data: Partial<Course> = {}): Course => ({ id: 'a', title: 'Защита Алёхина', summary: '', side: 'black', tags: ['1.e4', '1...Nf6', 'атака'], openings: ['Alekhine Defense'], sections: [], ...data });
const item = (data: Partial<ShelfItem> = {}): ShelfItem => ({ course: course(), tags: ['атака'], share: 0, started: false, due: 0, ...data });

describe('shelf of the lessons page', () => {
  it('takes the group of the course and guesses a missing one', () => {
    expect(groupOf(course({ group: 'players' }))).toBe('players');
    expect(groupOf(course())).toBe('defences');
    expect(groupOf(course({ tags: ['гамбит'] }))).toBe('gambits');
    expect(groupOf(course({ side: 'both' }))).toBe('ideas');
    expect(groupOf(course({ side: 'both', tags: ['общие идеи', 'эндшпиль'] }))).toBe('endgame');
  });

  it('tells moves from themes', () => {
    expect(themesOf(course().tags)).toEqual(['атака']);
    expect(firstMoveOf(course())).toBe('1.e4');
    expect(firstMoveOf(course({ tags: ['1...c5'] }))).toBeUndefined();
  });

  it('searches every word, whatever its case and ё', () => {
    expect(matches(item(), { text: ' АЛЕХИНА  nf6 ' })).toBe(true);
    expect(matches(item(), { text: 'алехина каро' })).toBe(false);
  });

  it('puts all the filters together', () => {
    expect(matches(item(), { group: 'defences', side: 'black', move: '1.e4', state: 'new', themes: ['атака'] })).toBe(true);
    expect(matches(item(), { side: 'white' })).toBe(false);
    expect(matches(item(), { move: '1.d4' })).toBe(false);
    expect(matches(item(), { themes: ['атака', 'жертва'] })).toBe(false);
  });

  it('joins the variants of a family into one module', () => {
    const variant = (id: string, name: string) => item({ course: course({ id, title: id, family: 'Сицилианская защита', variant: name }) });
    const modules = modulesOf([variant('c', 'Найдорф'), item(), variant('b', 'Дракон')]);
    expect(modules.map(({ title, items }) => [title, items.map(({ course: { id } }) => id)])).toEqual([
      ['Защита Алёхина', ['a']],
      ['Сицилианская защита', ['b', 'c']],
    ]);
    expect(matches(variant('b', 'Дракон'), { text: 'сицилианская дракон' })).toBe(true);
  });

  it('sorts modules by progress, last use or title', () => {
    const named = (id: string, data: Partial<ShelfItem> = {}) => item({ course: course({ id, title: id }), ...data });
    const items = [named('c', { started: true }), named('d', { started: true, share: 0.5 }), named('b'), named('a')];
    const order = (sort: Parameters<typeof sortModules>[1]) =>
      sortModules(modulesOf(items), sort, items.map(({ course: { id } }) => id)).map(({ title }) => title).join('');
    expect(order('more')).toBe('dcab');
    expect(order('less')).toBe('abcd');
    expect(order('recent')).toBe('cdab');
    expect(order('title')).toBe('abcd');
  });

  it('filters by progress', () => {
    const half = item({ started: true, share: 0.5, due: 2 });
    expect(['new', 'started', 'done', 'due'].filter((state) => matches(half, { state }))).toEqual(['started', 'due']);
    expect(matches(item({ started: true, share: 1 }), { state: 'done' })).toBe(true);
  });

  it('every opening that comes with the app has a first move to filter by', () => {
    for (const file of readdirSync(coursesDir)) {
      const built: Course = JSON.parse(readFileSync(`${coursesDir}/${file}`, 'utf8'));
      if (built.openings.length) expect(firstMoveOf(built), file).toBeDefined();
    }
  });
});
