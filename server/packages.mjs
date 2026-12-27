// Lessons, games and puzzles are packages apart from the program. They lie in data/packages and are taken from the
// branch `packages` of the repository, which tools/packages.mjs fills. Once loaded they work without the internet.
import { createHash, randomBytes } from 'node:crypto';
import { mkdir, readFile, readdir, rename, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { promisify } from 'node:util';
import { gunzip } from 'node:zlib';
import { RequestError } from './chess.mjs';

/** Raise it when an older program could not read the new packages. Such a program keeps the packages it has. */
export const FORMAT = 1;
export const SITE = 'https://raw.githubusercontent.com/TheLoserCoder/chess_coach/packages';
const NAME = /^[a-z0-9][a-z0-9-]{0,60}$/;
/** The catalog is asked for again when it is older than this and a page with lessons is open. */
const HOUR = 3_600_000;
const unpack = promisify(gunzip);
export const digest = (data) => createHash('sha256').update(data).digest('hex');

/** Where a package lies in data/packages, the same place as in the branch `lessons`. `db` packages are games and puzzles. */
export const KINDS = {
  course: (name) => `courses/${name}.json`,
  db: (name) => (name === 'library' ? 'library.db.br' : `packs/${name}.txt.br`),
  days: () => 'days.json',
};
export const keyOf = ({ kind, name }) => `${kind}/${name}`;
/** The plan of days and the common library belong to every trainer, so they are loaded without asking. */
const ALWAYS = ['days/days', 'db/library'];

/** All packages that lie in a folder laid out like the branch `lessons`. */
export async function packagesIn(folder) {
  const names = async (inner, end) =>
    (await readdir(path.join(folder, inner)).catch(() => [])).filter((name) => name.endsWith(end) && NAME.test(name.slice(0, -end.length))).map((name) => name.slice(0, -end.length)).sort();
  const top = await names('', '.json');
  const main = await names('', '.db.br');
  return [
    ...(await names('courses', '.json')).map((name) => ({ kind: 'course', name })),
    ...main.filter((name) => name === 'library').map((name) => ({ kind: 'db', name })),
    ...(await names('packs', '.txt.br')).map((name) => ({ kind: 'db', name })),
    ...top.filter((name) => name === 'days').map((name) => ({ kind: 'days', name })),
  ];
}

async function readJson(file, otherwise) {
  try {
    return JSON.parse(await readFile(file, 'utf8'));
  } catch (error) {
    // A file cut short by a switched off computer is the same as none: it can be made again.
    if (error.code === 'ENOENT' || error instanceof SyntaxError) return otherwise;
    throw error;
  }
}

/**
 * `seed` is the folder with the few lessons that come with the program itself, `validate` checks a course like
 * readCourse, `onChange` hears the kinds of the packages that were replaced.
 */
export function openPackages({ folder, seed, validate, site = SITE, onChange = () => {} }) {
  const at = (...parts) => path.join(folder, ...parts);
  const files = { installed: at('installed.json'), catalog: at('catalog.json') };
  /** What is installed: sha256 of the file and where it came from, `app`, `site` or `file`. */
  let installed = {};
  let catalog = { packages: [] };
  let asked = 0;

  async function put(file, data) {
    await mkdir(path.dirname(file), { recursive: true });
    const part = `${file}.${randomBytes(4).toString('hex')}.part`;
    await writeFile(part, data);
    await rename(part, file);
  }
  const remember = () => put(files.installed, `${JSON.stringify(installed, null, 2)}\n`);

  /** Lessons that came with the program go to the player's data. What was loaded from the site is newer and stays. */
  async function plant() {
    let changed = false;
    for (const item of await packagesIn(seed)) {
      const key = keyOf(item);
      if (installed[key] && installed[key].from !== 'app') continue;
      const place = KINDS[item.kind](item.name);
      const data = await readFile(path.join(seed, place));
      const sha256 = digest(data);
      if (installed[key]?.sha256 === sha256) continue;
      await put(at(place), data);
      installed[key] = { sha256, from: 'app' };
      changed = true;
    }
    if (changed) await remember();
  }

  let opening;
  const ready = () => (opening ??= (async () => {
    installed = await readJson(files.installed, {});
    catalog = await readJson(files.catalog, catalog);
    // A package whose file is gone must be loaded again.
    const there = new Set((await packagesIn(folder)).map(keyOf));
    installed = Object.fromEntries(Object.entries(installed).filter(([key]) => there.has(key)));
    if (seed) await plant();
  })().catch((error) => {
    opening = undefined;
    throw error;
  }));

  /** Changes go one after another: two at once would lose a line of installed.json. */
  let changes = Promise.resolve();
  const inTurn = (work) => {
    const run = changes.then(work);
    changes = run.catch(() => {});
    return run;
  };

  async function load(address, time) {
    let response;
    try {
      response = await fetch(`${site}/${address}`, { signal: AbortSignal.timeout(time) });
      if (response.ok) return Buffer.from(await response.arrayBuffer());
    } catch {
      throw new RequestError('Не получилось загрузить: нет связи с интернетом', 502);
    }
    throw new RequestError(`Не получилось загрузить: сервер ответил ${response.status}`, 502);
  }

  const known = (kind, name) => catalog.packages.find((item) => item.kind === kind && item.name === name);
  const have = (item) => installed[keyOf(item)];
  /** The package itself and the games and puzzles it needs, only what is not here yet. */
  const wanted = (item) => [item, ...(item.needs ?? []).map((name) => known('db', name))].filter((one) => one && have(one)?.sha256 !== one.sha256);

  async function fetchCatalog() {
    asked = Date.now();
    const fresh = JSON.parse(String(await load('catalog.json', 20_000)));
    if (!Array.isArray(fresh.packages)) throw new RequestError('Каталог уроков повреждён', 502);
    // The names become names of files, so nothing strange may come through.
    catalog = { ...fresh, packages: fresh.packages.filter((item) => Object.hasOwn(KINDS, item.kind) && NAME.test(item.name)) };
    await put(files.catalog, JSON.stringify(catalog));
  }

  async function fetchPackage(item) {
    if (item.format > FORMAT) throw new RequestError('Этому модулю нужна более новая версия тренажёра', 409);
    // The branch may be renewed at this very moment; the hash also keeps old copies on the way from being used.
    const data = await load(`${item.file}?v=${item.sha256.slice(0, 12)}`, 600_000);
    const content = item.file.endsWith('.gz') ? await unpack(data).catch(() => null) : data;
    if (!content || digest(content) !== item.sha256) throw new RequestError('Файл загрузился с ошибкой. Попробуйте ещё раз через несколько минут', 502);
    await put(at(KINDS[item.kind](item.name)), content);
    installed[keyOf(item)] = { sha256: item.sha256, from: 'site', updatedAt: item.updatedAt };
    await remember();
  }

  async function fetchAll(items) {
    const done = [];
    try {
      for (const item of items) {
        await fetchPackage(item);
        done.push(item.kind);
      }
    } finally {
      if (done.length) onChange(new Set(done));
    }
  }

  /** Brings what is installed up to date. New modules wait until the player asks for them. */
  const update = () => ready().then(() => inTurn(async () => {
    await fetchCatalog();
    const own = catalog.packages.filter((item) => item.format <= FORMAT && (have(item) || ALWAYS.includes(keyOf(item))));
    const items = [...new Set(own.flatMap(wanted))].filter((item) => item.format <= FORMAT);
    await fetchAll(items);
    return { updated: items.map(({ kind, name }) => ({ kind, name })) };
  }));

  return {
    ready,
    update,

    /** Called when a page with lessons opens; nobody waits for it. */
    refresh() {
      if (Date.now() - asked < HOUR) return;
      asked = Date.now();
      update().catch((error) => console.warn(`Уроки не обновлены: ${error.message}`));
    },

    list: () => ready().then(() => {
      const names = new Map(catalog.packages.map((item) => [keyOf(item), item]));
      const row = (key) => {
        const [kind, name] = key.split('/');
        const item = names.get(key);
        const mine = installed[key];
        return { kind, name, title: item?.course?.title, size: item?.size, installed: Boolean(mine), from: mine?.from, updatedAt: mine?.updatedAt, newer: Boolean(mine && item && item.sha256 !== mine.sha256) };
      };
      return [...new Set([...names.keys(), ...Object.keys(installed)])].sort().map(row);
    }),

    /** Modules of the catalog that are not here: an outline for the card and how much there is to load. */
    missing: () => catalog.packages
      .filter((item) => item.kind === 'course' && !have(item))
      .map((item) => ({ course: item.course, size: wanted(item).reduce((sum, one) => sum + one.size, 0), tooNew: item.format > FORMAT })),

    install: (name) => ready().then(() => inTurn(async () => {
      const item = known('course', name);
      if (!item) throw new RequestError('Такого модуля нет в каталоге', 404);
      await fetchAll(wanted(item));
      return { name };
    })),

    /** A course out of a file. The catalog keeps it up to date if it knows its id. */
    importCourse: (input) => ready().then(() => inTurn(async () => {
      const { course, errors } = await validate(input);
      if (errors.length) throw new RequestError(`В файле нет исправного модуля, ошибок: ${errors.length}`, 422, errors);
      const data = `${JSON.stringify(course, null, 2)}\n`;
      const item = { kind: 'course', name: course.id };
      await put(at(KINDS.course(course.id)), data);
      installed[keyOf(item)] = { sha256: digest(data), from: 'file', updatedAt: new Date().toISOString() };
      await remember();
      return { name: course.id, title: course.title };
    })),

    days: () => ready().then(() => readJson(at('days.json'), { days: [] })),
  };
}
