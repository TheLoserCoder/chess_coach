import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
// @ts-expect-error plain JS module
import { readCourse } from '../server/courses.mjs';
// @ts-expect-error plain JS module
import { openPackages } from '../server/packages.mjs';
// @ts-expect-error plain JS module
import { build } from '../tools/packages.mjs';

const course = (id: string, text = 'a', step = 'one') => ({ id, title: `Курс ${id}`, side: 'white', sections: [{ id: 'main', title: 'M', kind: 'article', lessons: [{ id: 'first', title: 'F', steps: [{ id: step, type: 'text', text }] }] }] });

let root: string;
let site: http.Server;
let address: string;
/** Folders: lessons of the author, the published packages, the player's data. */
const at = (...parts: string[]) => path.join(root, ...parts);
const write = (file: string, data: unknown) => {
  mkdirSync(path.dirname(at(file)), { recursive: true });
  writeFileSync(at(file), typeof data === 'string' ? data : JSON.stringify(data));
};
const publish = () => build(at('lessons'), at('site'), at('site'));
const open = (more: object = {}) => openPackages({ folder: at('data'), seed: at('app'), site: address, validate: async (input: unknown) => readCourse(input), ...more });
const text = (id: string) => JSON.parse(readFileSync(at('data', 'courses', `${id}.json`), 'utf8')).sections[0].lessons[0].steps[0].text;

beforeAll(async () => {
  site = http.createServer((req, res) => {
    const file = at('site', new URL(req.url!, 'http://x').pathname);
    if (existsSync(file)) res.end(readFileSync(file));
    else res.writeHead(404).end();
  });
  await new Promise<void>((done) => site.listen(0, '127.0.0.1', done));
  address = `http://127.0.0.1:${(site.address() as AddressInfo).port}`;
});
afterAll(() => void site.close());
beforeEach(() => {
  root = mkdtempSync(path.join(os.tmpdir(), 'packages-'));
  write('lessons/courses/a.json', course('a'));
  write('lessons/courses/b.json', course('b'));
  write('lessons/days.json', { days: [{ id: 'day' }] });
  write('lessons/library.db.br', 'library');
  write('lessons/packs/extra.txt.br', 'extra');
  write('lessons/needs.json', { b: ['extra'] });
  return () => rmSync(root, { recursive: true, force: true });
});

describe('packages', () => {
  it('takes the lessons of the program into the data and keeps them when the program has none', async () => {
    cpSync(at('lessons'), at('app'), { recursive: true });
    await open().ready();
    rmSync(at('app'), { recursive: true });
    const later = open();
    expect(await later.days()).toEqual({ days: [{ id: 'day' }] });
    expect((await later.list()).map(({ name, from }: { name: string; from: string }) => [name, from])).toEqual([['a', 'app'], ['b', 'app'], ['days', 'app'], ['extra', 'app'], ['library', 'app']]);
    expect(text('a')).toBe('a');
  });

  it('loads a module with the games it needs, and only when it is asked for', async () => {
    await publish();
    const changed: Set<string>[] = [];
    const packages = open({ onChange: (kinds: Set<string>) => changed.push(kinds) });
    await packages.update();
    expect(existsSync(at('data/courses/a.json'))).toBe(false);
    expect(existsSync(at('data/library.db.br'))).toBe(true);
    expect(packages.missing().map(({ course: { id, title } }: { course: { id: string; title: string } }) => [id, title])).toEqual([['a', 'Курс a'], ['b', 'Курс b']]);
    await packages.install('b');
    expect(existsSync(at('data/packs/extra.txt.br'))).toBe(true);
    expect(packages.missing()).toHaveLength(1);
    expect(changed.at(-1)).toEqual(new Set(['course', 'db']));
    // The catalog and the module are there without the internet too.
    const offline = open({ site: 'http://127.0.0.1:9' });
    await offline.ready();
    expect(offline.missing()).toHaveLength(1);
    await expect(offline.install('a')).rejects.toThrow('нет связи с интернетом');
    expect(text('b')).toBe('a');
  });

  it('brings installed modules up to date, but the program does not replace a newer one', async () => {
    cpSync(at('lessons'), at('app'), { recursive: true });
    await open().ready();
    write('lessons/courses/a.json', course('a', 'new'));
    await publish();
    expect((await open().update()).updated).toEqual([{ kind: 'course', name: 'a' }]);
    await open().ready();
    expect(text('a')).toBe('new');
    expect((await open().update()).updated).toEqual([]);
  });

  it('refuses damaged files and packages of a newer format, the old ones stay', async () => {
    cpSync(at('lessons'), at('app'), { recursive: true });
    await open().ready();
    write('lessons/courses/a.json', course('a', 'new'));
    const catalog = await publish();
    writeFileSync(at('site/courses/a.json.gz'), 'broken');
    await expect(open().update()).rejects.toThrow('с ошибкой');
    expect(text('a')).toBe('a');
    for (const item of catalog.packages) item.format = 99;
    write('site/catalog.json', catalog);
    expect((await open().update()).updated).toEqual([]);
    await expect(open().install('a')).rejects.toThrow('новая версия');
    expect(text('a')).toBe('a');
  });

  it('ignores names in the catalog that lead out of the folder', async () => {
    const catalog = await publish();
    write('site/catalog.json', { ...catalog, packages: catalog.packages.map((item: object) => ({ ...item, name: '../../evil' })) });
    const packages = open();
    await packages.update();
    expect(packages.missing()).toEqual([]);
  });

  it('takes a module out of a file and refuses a wrong one', async () => {
    const packages = open();
    expect(await packages.importCourse(course('mine'))).toEqual({ name: 'mine', title: 'Курс mine' });
    expect(text('mine')).toBe('a');
    await expect(packages.importCourse({ id: 'x' })).rejects.toMatchObject({ status: 422 });
  });

  it('does not publish lessons whose ids are gone', async () => {
    await publish();
    write('lessons/courses/a.json', course('a', 'a', 'other'));
    write('lessons/days.json', { days: [] });
    await expect(publish()).rejects.toThrow(/пропал first\/one[\s\S]*пропал день day/);
    write('lessons/retired.json', { a: ['first/one'], days: ['day'] });
    await publish();
    rmSync(at('lessons/courses/a.json'));
    await expect(publish()).rejects.toThrow('Пропал курс a');
  });
});
