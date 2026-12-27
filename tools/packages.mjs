// Makes the packages the trainer loads: node tools/packages.mjs <folder with lessons> <folder for packages> [the packages before them]
// The workflow of the branch `lessons` runs it and puts the result into the branch `packages`.
import { cp, mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { gzipSync } from 'node:zlib';
import { outlineOf, readCourse } from '../server/courses.mjs';
import { digest, FORMAT, keyOf, KINDS, packagesIn } from '../server/packages.mjs';

const json = async (file, otherwise) => {
  try {
    return JSON.parse(await readFile(file, 'utf8'));
  } catch (error) {
    if (error.code === 'ENOENT' && otherwise !== undefined) return otherwise;
    throw error;
  }
};

/** Ids the player's progress and bookmarks hang on. */
const idsOf = (course) => course.sections.flatMap((section) => section.lessons.flatMap((lesson) => [lesson.id, ...lesson.steps.map((step) => `${lesson.id}/${step.id}`)]));

/** Returns the catalog. Throws a list of everything that must not be published. */
export async function build(from, to, before) {
  const problems = [];
  const old = before ? (await json(path.join(before, 'catalog.json'), { packages: [] })).packages : [];
  const previous = new Map(old.map((item) => [keyOf(item), item]));
  const needs = await json(path.join(from, 'needs.json'));
  // Ids that are gone on purpose: {"course id": ["lesson" or "lesson/step"]}, for whole courses and days {"courses": [...], "days": [...]}.
  const retired = await json(path.join(from, 'retired.json'), {});
  const gone = (name, ids, now) => ids.filter((id) => !now.has(id) && !retired[name]?.includes(id) && !retired[name]?.includes(id.split('/')[0]));

  const items = await packagesIn(from);
  const packs = new Set(items.filter(({ kind, name }) => kind === 'db' && name !== 'library').map(({ name }) => name));
  const names = new Set(items.map(keyOf));
  for (const [name, list] of Object.entries(needs)) {
    if (!names.has(`course/${name}`) && name !== 'library') problems.push(`needs.json: нет курса ${name}`);
    for (const pack of list) if (!packs.has(pack)) problems.push(`needs.json: ${name} нужен пакет ${pack}, а его нет`);
  }
  for (const pack of packs) if (!Object.values(needs).flat().includes(pack)) problems.push(`needs.json: пакет ${pack} никому не нужен`);
  const lost = old.filter((item) => !names.has(keyOf(item)) && item.kind === 'course' && !retired.courses?.includes(item.name));
  for (const { name } of lost) problems.push(`Пропал курс ${name}`);

  const packages = [];
  for (const item of items) {
    const { kind, name } = item;
    const place = KINDS[kind](name);
    const data = await readFile(path.join(from, place));
    const sha256 = digest(data);
    const known = previous.get(keyOf(item));
    const packed = place.endsWith('.json');
    const file = packed ? `${place}.gz` : place;
    const entry = { kind, name, format: FORMAT, file, sha256, needs: needs[name] && kind !== 'days' ? needs[name] : undefined };
    if (kind === 'course') {
      const source = JSON.parse(String(data));
      const { course, errors } = readCourse(source);
      problems.push(...errors.map(({ path: where, text }) => `${name}: ${where}: ${text}`));
      if (errors.length) continue;
      if (course.id !== name) problems.push(`${place}: внутри курс ${course.id}`);
      entry.course = outlineOf(course);
      if (known) problems.push(...gone(name, idsOf(known.course), new Set(idsOf(course))).map((id) => `${name}: пропал ${id}, прогресс ученика потеряется`));
    }
    if (kind === 'days') {
      entry.days = JSON.parse(String(data)).days.map(({ id }) => id);
      problems.push(...gone('days', known?.days ?? [], new Set(entry.days)).map((id) => `days.json: пропал день ${id}`));
    }
    const bytes = packed ? gzipSync(data, { level: 9 }) : data;
    entry.size = bytes.length;
    entry.updatedAt = known?.sha256 === sha256 ? known.updatedAt : new Date().toISOString();
    packages.push(entry);
    await mkdir(path.dirname(path.join(to, file)), { recursive: true });
    if (packed) await writeFile(path.join(to, file), bytes);
    else await cp(path.join(from, place), path.join(to, file));
  }
  if (problems.length) throw new Error(`Пакеты не собраны:\n${problems.join('\n')}`);
  const catalog = { format: FORMAT, packages };
  await writeFile(path.join(to, 'catalog.json'), JSON.stringify(catalog));
  return catalog;
}

if (process.argv[1] && path.resolve(process.argv[1]) === import.meta.filename) {
  const [from, to, before] = process.argv.slice(2);
  if (!to) {
    console.error('node tools/packages.mjs <папка с уроками> <папка для пакетов> [прежние пакеты]');
    process.exit(1);
  }
  try {
    const { packages } = await build(from, to, before);
    console.log(`Пакетов: ${packages.length}, ${(packages.reduce((sum, { size }) => sum + size, 0) / 1e6).toFixed(1)} МБ`);
  } catch (error) {
    console.error(error.message);
    process.exit(1);
  }
}
