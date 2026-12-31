// Courses made by agents. Loaded ones are in data/packages/courses (packages.mjs), the ones added through the API are in data/courses.
import { randomBytes } from 'node:crypto';
import { mkdir, readFile, readdir, rename, rm, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { Chess } from 'chess.js';
import { readFen, RequestError, splitMoves } from './chess.mjs';
import { analyse } from './stockfish.mjs';

const ID = /^[a-z0-9][a-z0-9-]{0,60}$/;
const SQUARE = /^[a-h][1-8]$/;
/** Stages of learning: ideas, main moves, traps, puzzles, unusual moves, plans, model games, play against Maia. */
export const KINDS = ['article', 'opening', 'traps', 'puzzles', 'offbeat', 'plans', 'games', 'practice'];
const SIDES = ['white', 'black'];
export const GROUPS = ['defences', 'gambits', 'ideas', 'players', 'endgame'];
/** Fields of each step type besides the common ones. */
export const FIELDS = {
  text: ['fen', 'orientation', 'shapes'],
  line: ['fen', 'orientation', 'play', 'repeat', 'game', 'shapes', 'moves', 'next', 'outcome'],
  puzzle: ['puzzle', 'fen', 'solution', 'hints', 'wrong', 'explain', 'next', 'rating', 'source'],
  play: ['fen', 'side', 'rating', 'goal'],
};
const COLORS = ['good', 'other', 'bad'];
const START_FEN = new Chess().fen();
/** Winning chances lost, in percent. The analyst counts a mistake from the same number. */
const MISTAKE = 10;

const isObject = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);

/** Collects readable problems instead of stopping at the first one. */
class Reader {
  errors = [];
  ids = new Set();
  used = [];

  fail(where, text) {
    this.errors.push({ path: where, text });
  }

  /** A mistyped field must not disappear silently. */
  only(source, where, keys) {
    for (const key of Object.keys(source)) {
      if (!keys.includes(key)) this.fail(`${where}.${key}`, `Неизвестное поле. Допустимо: ${keys.join(', ')}`);
    }
  }

  text(source, key, where, required = false) {
    const value = source[key];
    if (value === undefined || value === null || value === '') {
      if (required) this.fail(`${where}.${key}`, 'Обязательное поле');
      return undefined;
    }
    if (typeof value !== 'string') return void this.fail(`${where}.${key}`, 'Нужна строка');
    return value;
  }

  number(source, key, where, low, high) {
    const value = source[key];
    if (value === undefined) return undefined;
    if (!Number.isInteger(value) || value < low || value > high) return void this.fail(`${where}.${key}`, `Нужно целое число от ${low} до ${high}`);
    return value;
  }

  oneOf(source, key, where, allowed, required = false) {
    const value = source[key];
    if (value === undefined && !required) return undefined;
    if (!allowed.includes(value)) return void this.fail(`${where}.${key}`, `Допустимо: ${allowed.join(', ')}`);
    return value;
  }

  list(source, key, where) {
    const value = source[key] ?? [];
    if (Array.isArray(value)) return value;
    this.fail(`${where}.${key}`, 'Нужен список');
    return [];
  }

  strings(source, key, where) {
    return this.list(source, key, where).filter((value, i) => typeof value === 'string' || this.fail(`${where}.${key}[${i}]`, 'Нужна строка'));
  }

  slug(source, where) {
    if (typeof source.id === 'string' && ID.test(source.id)) return source.id;
    this.fail(`${where}.id`, 'Нужен id из строчных латинских букв, цифр и дефисов');
    return '';
  }

  shapes(source, where) {
    const shapes = this.list(source, 'shapes', where).map((shape, i) => {
      const at = `${where}.shapes[${i}]`;
      if (!isObject(shape)) return void this.fail(at, 'Нужен объект');
      this.only(shape, at, ['from', 'to', 'color', 'label']);
      for (const key of ['from', 'to']) {
        if (key === 'to' && shape.to === undefined) continue;
        if (!SQUARE.test(shape[key])) this.fail(`${at}.${key}`, 'Нужно поле доски, например e4');
      }
      const label = this.text(shape, 'label', at);
      if (label && [...label].length > 2) this.fail(`${at}.label`, 'Не длиннее двух символов');
      return { from: shape.from, to: shape.to, color: this.oneOf(shape, 'color', at, COLORS), label };
    });
    return shapes.length ? shapes : undefined;
  }

  fen(source, where, required = false) {
    if (source.fen === undefined && !required) return undefined;
    try {
      if (typeof source.fen !== 'string') throw new Error();
      return new Chess(source.fen).fen();
    } catch {
      this.fail(`${where}.fen`, 'Неверный FEN');
      return undefined;
    }
  }

  /** Plays the move and returns its normal SAN, or undefined with an error. */
  move(chess, san, where) {
    try {
      return chess.move(String(san));
    } catch {
      this.fail(where, `Ход ${san} невозможен в позиции ${chess.fen()}`);
      return undefined;
    }
  }

  legal(fen, list, where) {
    const sans = list.map((san, i) => this.move(new Chess(fen), san, `${where}[${i}]`)?.san).filter(Boolean);
    return sans.length ? sans : undefined;
  }

  wrong(fen, source, where) {
    if (source.wrong === undefined) return undefined;
    if (!isObject(source.wrong)) return void this.fail(`${where}.wrong`, 'Нужен объект «ход: пояснение»');
    const entries = Object.entries(source.wrong).map(([san, why]) => {
      if (typeof why !== 'string' || !why) this.fail(`${where}.wrong.${san}`, 'Нужно пояснение');
      return [this.move(new Chess(fen), san, `${where}.wrong.${san}`)?.san, why];
    });
    return Object.fromEntries(entries.filter(([san]) => san));
  }

  /** `moves` is a list of objects or SAN texts, or one text like «1. d4 d5 2. Bf4». */
  moves(fen, source, where) {
    const chess = new Chess(fen);
    const result = [];
    if (!Array.isArray(source) && typeof source !== 'string') {
      this.fail(where, 'Нужен список ходов или строка');
      return result;
    }
    for (const [i, raw] of splitMoves(source).entries()) {
      const at = `${where}[${i}]`;
      const input = typeof raw === 'string' ? { san: raw } : raw;
      if (!isObject(input)) {
        this.fail(at, 'Нужен ход');
        break;
      }
      this.only(input, at, ['san', 'uci', 'fen', 'comment', 'article', 'shapes', 'hint', 'accept', 'wrong', 'risky', 'variations']);
      const before = chess.fen();
      const move = this.move(chess, input.san, `${at}.san`);
      // The rest of the line makes no sense after an impossible move.
      if (!move) break;
      const variations = this.list(input, 'variations', at).map((line, k) => this.moves(before, line, `${at}.variations[${k}]`));
      const comment = this.text(input, 'comment', at);
      if (input.risky && !comment) this.fail(`${at}.comment`, 'У рискованного хода нужен честный комментарий, чем он плох');
      result.push({
        san: move.san,
        uci: move.lan,
        fen: chess.fen(),
        comment,
        article: this.text(input, 'article', at),
        shapes: this.shapes(input, at),
        hint: this.text(input, 'hint', at),
        accept: this.legal(before, this.strings(input, 'accept', at), `${at}.accept`),
        wrong: this.wrong(before, input, at),
        risky: input.risky ? true : undefined,
        variations: variations.length ? variations : undefined,
      });
    }
    return result;
  }

  /** The tree of ideas after the last move. */
  next(input, fen, where) {
    if (input.next === undefined || !fen) return undefined;
    const moves = this.moves(fen, input.next, `${where}.next`);
    return moves.length ? moves : undefined;
  }

  step(input, where, puzzles) {
    if (!isObject(input)) return void this.fail(where, 'Нужен объект');
    const id = input.id === undefined ? `s-${randomBytes(4).toString('hex')}` : this.slug(input, where);
    if (this.ids.has(id)) this.fail(`${where}.id`, `id ${id} уже есть в курсе`);
    this.ids.add(id);
    const type = this.oneOf(input, 'type', where, Object.keys(FIELDS), true);
    if (type) this.only(input, where, ['id', 'type', 'title', 'text', ...FIELDS[type]]);
    const base = { id, type, title: this.text(input, 'title', where), text: this.text(input, 'text', where, type === 'text') };
    const orientation = this.oneOf(input, 'orientation', where, SIDES);
    if (type === 'text') return { ...base, fen: this.fen(input, where), orientation, shapes: this.shapes(input, where) };
    if (type === 'line') {
      const start = input.fen === undefined ? new Chess().fen() : this.fen(input, where);
      if (!start) return base;
      const play = this.oneOf(input, 'play', where, SIDES);
      if (input.repeat !== undefined && !play) this.fail(`${where}.repeat`, 'Повторять можно только линию с play');
      const repeat = play && (this.number(input, 'repeat', where, 1, 10) ?? 3);
      const moves = this.moves(start, input.moves, `${where}.moves`);
      if (!moves.length) this.fail(`${where}.moves`, 'Нужен хотя бы один ход');
      const next = this.next(input, moves.at(-1)?.fen, where);
      if (next && !play) this.fail(`${where}.next`, 'Продолжение бывает у линии с play; без play пишите ходы в moves');
      let game;
      if (isObject(input.game)) {
        const at = `${where}.game`;
        this.only(input.game, at, ['white', 'black', 'event', 'year', 'result', 'url']);
        game = Object.fromEntries(['white', 'black', 'event', 'result', 'url'].map((key) => [key, this.text(input.game, key, at)]));
        game.year = this.number(input.game, 'year', at, 1000, 3000);
        if (game.url && !/^https:\/\//.test(game.url)) this.fail(`${at}.url`, 'Нужна ссылка https://');
      }
      return { ...base, fen: start, orientation: orientation ?? play ?? 'white', play, repeat, game, shapes: this.shapes(input, where), moves, next, outcome: this.text(input, 'outcome', where) };
    }
    if (type === 'puzzle') {
      const ready = input.puzzle === undefined ? null : puzzles(input.puzzle);
      if (input.puzzle !== undefined && !ready) return void this.fail(`${where}.puzzle`, `В базе нет задачи ${input.puzzle}`);
      const source = ready ? { rating: ready.rating, source: ready.url, ...input, fen: ready.fen, solution: ready.solution } : input;
      const start = this.fen(source, where, true);
      if (!start) return base;
      const chess = new Chess(start);
      const solution = [];
      for (const [i, san] of splitMoves(source.solution).entries()) {
        const move = this.move(chess, san, `${where}.solution[${i}]`);
        if (!move) break;
        solution.push(move.san);
      }
      if (!solution.length) this.fail(`${where}.solution`, 'Нужно решение');
      return {
        ...base,
        fen: start,
        solution,
        hints: this.strings(source, 'hints', where),
        wrong: this.wrong(start, source, where),
        explain: this.text(source, 'explain', where),
        rating: this.number(source, 'rating', where, 0, 4000),
        source: this.text(source, 'source', where),
      };
    }
    if (type === 'play') {
      return {
        ...base,
        fen: this.fen(input, where, true),
        side: this.oneOf(input, 'side', where, SIDES, true),
        rating: this.number(input, 'rating', where, 600, 2600) ?? 1100,
        goal: this.text(input, 'goal', where, true),
      };
    }
    return base;
  }

  group(source, key, where, read) {
    const seen = new Set();
    return this.list(source, key, where).map((input, i) => {
      const at = `${where}.${key}[${i}]`;
      if (!isObject(input)) return void this.fail(at, 'Нужен объект');
      const id = this.slug(input, at);
      if (seen.has(id)) this.fail(`${at}.id`, `id ${id} повторяется`);
      seen.add(id);
      if (key === 'sections') this.only(input, at, ['id', 'title', 'kind', 'side', 'lessons']);
      return read(input, at, id);
    });
  }

  /** Steps of other lessons. They may stand further on in the course, so they are looked up at the end. */
  uses(source, where) {
    const ids = [...new Set(this.strings(source, 'uses', where))];
    this.used.push(...ids.map((id, i) => ({ id, at: `${where}.uses[${i}]` })));
    return ids.length ? ids : undefined;
  }

  course(input, puzzles) {
    const lessons = new Set();
    this.only(input, 'course', ['id', 'title', 'summary', 'side', 'group', 'family', 'variant', 'tags', 'openings', 'sections', 'updatedAt', 'check']);
    return {
      id: this.slug(input, 'course'),
      title: this.text(input, 'title', 'course', true),
      summary: this.text(input, 'summary', 'course') ?? '',
      side: this.oneOf(input, 'side', 'course', [...SIDES, 'both'], true),
      group: this.oneOf(input, 'group', 'course', GROUPS),
      family: this.text(input, 'family', 'course', Boolean(input.variant)),
      variant: this.text(input, 'variant', 'course', Boolean(input.family)),
      tags: this.strings(input, 'tags', 'course'),
      openings: this.strings(input, 'openings', 'course'),
      sections: this.group(input, 'sections', 'course', (section, at, id) => ({
        id,
        title: this.text(section, 'title', at, true),
        kind: this.oneOf(section, 'kind', at, KINDS, true),
        side: this.oneOf(section, 'side', at, SIDES),
        lessons: this.group(section, 'lessons', at, (lesson, where, lessonId) => {
          this.only(lesson, where, ['id', 'title', 'summary', 'steps', 'uses']);
          if (lessons.has(lessonId)) this.fail(`${where}.id`, `Урок ${lessonId} уже есть в другом разделе`);
          lessons.add(lessonId);
          return {
            id: lessonId,
            title: this.text(lesson, 'title', where, true),
            summary: this.text(lesson, 'summary', where),
            steps: this.list(lesson, 'steps', where).map((step, i) => this.step(step, `${where}.steps[${i}]`, puzzles)),
            uses: this.uses(lesson, where),
          };
        }),
      })),
    };
  }
}

/** Checks every field and move, fills in step ids, uci and fen. `puzzles` finds a library puzzle by id. */
export function readCourse(input, puzzles = () => null) {
  if (!isObject(input)) throw new RequestError('Нужен объект курса');
  const reader = new Reader();
  const course = reader.course(input, puzzles);
  for (const { id, at } of reader.used) if (!reader.ids.has(id)) reader.fail(at, `Нет шага ${id}`);
  // Drops empty fields, so a saved course reads back exactly the same.
  return { course: JSON.parse(JSON.stringify(course)), errors: reader.errors };
}

/** Compares the course with Stockfish. Returns the places the author must fix or explain. */
export async function checkCourse(course, { depth = 16, lesson: only, engine = analyse } = {}) {
  const issues = [];
  let positions = 0;
  const lessons = course.sections.flatMap((section) => section.lessons.map((lesson) => ({ ...lesson, side: section.side ?? course.side }))).filter((lesson) => !only || lesson.id === only);
  if (!lessons.length && only) throw new RequestError('Нет такого урока', 404);

  /** Winning chances of the side to move: the best move and the given one. */
  async function compare(fen, san) {
    positions++;
    const sign = fen.split(' ')[1] === 'w' ? 1 : -1;
    const own = (line) => (sign > 0 ? line.win : 100 - line.win);
    const best = (await engine({ fen, depth, lines: 2 })).lines;
    const same = best.find((line) => line.san[0] === san);
    const played = same ?? (await engine({ fen, depth, moves: [san] })).lines[0];
    // A separate search of one move can come out slightly better than the common one.
    return { best: best[0], loss: Math.max(0, own(best[0]) - own(played)), gap: best[1] ? own(best[0]) - own(best[1]) : 100, reply: played.san[1] };
  }

  for (const lesson of lessons) {
    for (const step of lesson.steps) {
      const report = (move, text) => issues.push({ lesson: lesson.id, step: step.id, move, text });
      const judge = async (fen, san, risky) => {
        const { best, loss, reply } = await compare(fen, san);
        if (loss >= MISTAKE && !risky) {
          report(san, `Ход теряет ${Math.round(loss)}% шансов, сильнее ${best.san[0]}${reply ? `, соперник ответит ${reply}` : ''}. Исправьте или поставьте risky и объясните.`);
        }
      };
      const refute = async (fen, wrong = {}) => {
        for (const san of Object.keys(wrong)) {
          const { loss } = await compare(fen, san);
          if (loss < MISTAKE / 2) report(san, `Ход назван неверным, но теряет только ${Math.round(loss)}% шансов.`);
        }
      };
      /** The tree of ideas is only shown, so nothing but the course's own side is judged in it. */
      const explore = async (start, moves, side) => {
        let fen = start;
        for (const move of moves) {
          if (side === (fen.split(' ')[1] === 'w' ? 'white' : 'black')) await judge(fen, move.san, move.risky);
          for (const variation of move.variations ?? []) await explore(fen, variation, side);
          fen = move.fen;
        }
      };
      if (step.type === 'line') {
        const side = step.play ?? (step.game ? 'none' : lesson.side);
        let fen = step.fen;
        for (const move of step.moves) {
          const turn = fen.split(' ')[1] === 'w' ? 'white' : 'black';
          if (side === 'both' || side === turn) {
            await judge(fen, move.san, move.risky);
            for (const san of move.accept ?? []) await judge(fen, san, false);
          }
          await refute(fen, move.wrong);
          fen = move.fen;
        }
        await explore(fen, step.next ?? [], step.play);
      }
      if (step.type === 'puzzle') {
        const chess = new Chess(step.fen);
        for (const [i, san] of step.solution.entries()) {
          if (i % 2 === 0) {
            const { best, loss, gap } = await compare(chess.fen(), san);
            if (loss >= MISTAKE / 2) report(san, `Решение слабее, чем ${best.san[0]}.`);
            else if (gap < MISTAKE && !new Chess(chess.fen()).move(san).san.endsWith('#')) report(san, 'Есть второй почти такой же сильный ход, решение не единственное.');
          }
          chess.move(san);
        }
        await refute(step.fen, step.wrong);
        await explore(chess.fen(), step.next ?? [], step.fen.split(' ')[1] === 'w' ? 'white' : 'black');
      }
    }
  }
  return { depth, positions, issues };
}

/** The position on the card of a course: the first one that is not the start of a game. */
const coverOf = (steps) => steps.find((step) => step.fen && step.fen !== START_FEN)?.fen;

/** What lists need of a course: its lessons and the kinds of their steps, without texts and moves. A tenth of the whole or less. */
/** The same rule as `isHard` in src/lib/lesson.ts: an outline has no moves to count there. */
function isHard({ type, play, fen, moves, solution }) {
  if (type === 'puzzle') return solution.length >= 7;
  return type === 'line' && !!play && Math.floor((moves.length + (fen.split(' ')[1] === play[0] ? 1 : 0)) / 2) >= 8;
}

export function outlineOf({ check, sections, ...course }) {
  const step = (full) => {
    const { id, type, play, fen, side } = full;
    return { id, type, play, ...(type === 'play' && { fen, side }), ...(isHard(full) && { hard: true }) };
  };
  return {
    ...course,
    cover: coverOf(sections.flatMap((section) => section.lessons.flatMap((lesson) => lesson.steps))),
    sections: sections.map((section) => ({ ...section, lessons: section.lessons.map((lesson) => ({ ...lesson, steps: lesson.steps.map(step) })) })),
  };
}

/** The module with the lessons that Claude makes for this player out of their own positions. */
export const PERSONAL = 'coach';
const personal = {
  id: PERSONAL, title: 'Разборы с тренером', side: 'both', group: 'ideas', tags: [], openings: [],
  summary: 'Личные уроки, которые Claude собрал по вашим позициям и вопросам.',
  sections: [{ id: 'lessons', title: 'Разборы', kind: 'games', lessons: [] }],
};
/** A lesson as the only one of a personal module, for the checks. */
export const asPersonal = (lesson) => ({ ...personal, sections: [{ ...personal.sections[0], lessons: [lesson] }] });

export function openCourses({ ready, own, puzzles }) {
  const fileOf = (folder, id) => {
    if (!ID.test(id)) throw new RequestError('Неверный id курса');
    return path.join(folder, `${id}.json`);
  };
  const read = async (folder, id) => {
    try {
      return JSON.parse(await readFile(fileOf(folder, id), 'utf8'));
    } catch (error) {
      if (error.code === 'ENOENT') return null;
      throw error;
    }
  };
  const idsIn = async (folder) =>
    (await readdir(folder).catch(() => [])).filter((name) => name.endsWith('.json')).map((name) => name.slice(0, -5)).filter((id) => ID.test(id));

  async function get(id) {
    const course = (await read(own, id)) ?? (await read(ready, id));
    if (!course) throw new RequestError('Нет такого курса', 404);
    return course;
  }

  /** Outlines by file. A file is read again only after it has changed. */
  const outlines = new Map();
  async function outline(folder, id) {
    const file = fileOf(folder, id);
    const { mtimeMs, size } = await stat(file);
    const known = outlines.get(file);
    if (known?.mtimeMs === mtimeMs && known.size === size) return known;
    const course = JSON.parse(await readFile(file, 'utf8'));
    const fresh = { mtimeMs, size, checked: Boolean(course.check), course: outlineOf(course) };
    outlines.set(file, fresh);
    return fresh;
  }
  /** The outlines of all courses; a course of the player's own hides the built-in one with the same id. */
  async function all() {
    const [mine, built] = await Promise.all([idsIn(own), idsIn(ready)]);
    return Promise.all([
      ...mine.map(async (id) => ({ ...(await outline(own, id)), builtIn: false })),
      ...built.filter((id) => !mine.includes(id)).map(async (id) => ({ ...(await outline(ready, id)), builtIn: true })),
    ]);
  }

  async function write(course) {
    await mkdir(own, { recursive: true });
    const file = fileOf(own, course.id);
    const part = `${file}.${randomBytes(4).toString('hex')}.part`;
    await writeFile(part, `${JSON.stringify(course, null, 2)}\n`);
    await rename(part, file);
    return course;
  }

  /** Changes go one after another, so two agents adding lessons at once do not lose each other's work. */
  let changes = Promise.resolve();
  const inTurn = (work) => {
    const run = changes.then(work);
    changes = run.catch(() => {});
    return run;
  };

  async function validate(input) {
    const find = await puzzles();
    return readCourse(input, find);
  }

  async function store(id, input) {
    const { course, errors } = await validate({ ...input, id });
    if (errors.length) throw new RequestError(`Курс не сохранён, ошибок: ${errors.length}`, 422, errors);
    return write({ ...course, updatedAt: new Date().toISOString() });
  }

  return {
    get,
    validate,
    isOwn: async (id) => Boolean(await read(own, id)),
    /** The course without texts and moves: enough to find the place of a lesson. */
    outline: async (id) => outlineOf(await get(id)),
    async lesson(id, sectionId, lessonId) {
      const lesson = (await get(id)).sections.find((section) => section.id === sectionId)?.lessons.find((item) => item.id === lessonId);
      if (!lesson) throw new RequestError('Нет такого урока', 404);
      return lesson;
    },
    save: (id, input) => inTurn(() => store(id, input)),

    async list() {
      return (await all())
        .map(({ course: { sections, cover, ...course }, checked, builtIn }) => {
          const lessons = sections.flatMap((section) => section.lessons);
          return { ...course, builtIn, lessons: lessons.length, steps: lessons.reduce((n, lesson) => n + lesson.steps.length, 0), checked };
        })
        .sort((a, b) => a.title.localeCompare(b.title, 'ru'));
    },

    /** Every course as an outline, for the lists of the trainer. */
    outlines: async () => (await all()).map(({ course }) => course),

    /** Adds a lesson to a section or replaces the lesson with the same id. */
    saveLesson: (id, sectionId, lessonId, lesson) =>
      inTurn(async () => {
        const course = await get(id);
        const section = course.sections.find((item) => item.id === sectionId);
        if (!section) throw new RequestError('Нет такого раздела', 404);
        const next = { ...lesson, id: lessonId };
        const index = section.lessons.findIndex((item) => item.id === lessonId);
        if (index < 0) section.lessons.push(next);
        else section.lessons[index] = next;
        return store(id, course);
      }),

    /** Adds a lesson to the personal module or replaces the one with the same id. */
    savePersonal: (lesson) =>
      inTurn(async () => {
        const course = (await read(own, PERSONAL)) ?? asPersonal(lesson);
        const { lessons } = course.sections[0];
        const index = lessons.findIndex((item) => item.id === lesson.id);
        if (index < 0) lessons.push(lesson);
        else lessons[index] = lesson;
        return store(PERSONAL, course);
      }),

    async remove(id) {
      const file = fileOf(own, id);
      if (!(await read(own, id))) throw new RequestError((await read(ready, id)) ? 'Встроенный курс удалить нельзя' : 'Нет такого курса', 404);
      await rm(file);
      return {};
    },

    /** Checks the whole course and remembers the result, or checks one lesson. */
    async check(id, { depth, lesson } = {}) {
      const course = await get(id);
      const level = Math.min(22, Math.max(8, Math.trunc(Number(depth)) || 16));
      const result = await checkCourse(course, { depth: level, lesson });
      // A built-in course is a part of the program: a copy of it would hide its future updates.
      if (lesson || !(await read(own, id))) return result;
      return inTurn(async () => {
        const now = await get(id);
        if (now.updatedAt !== course.updatedAt) throw new RequestError('Курс изменился во время проверки, повторите её', 409);
        await write({ ...now, check: { at: new Date().toISOString(), depth: level, issues: result.issues } });
        return result;
      });
    },
  };
}
