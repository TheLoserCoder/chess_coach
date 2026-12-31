// Lessons that a teacher makes for the player out of a position on the board. Before such a lesson is saved,
// its moves are compared with Stockfish, every sentence with the board, and every arrow with the pieces.
import { randomBytes } from 'node:crypto';
import { Chess } from 'chess.js';
import { lostArrows } from './arrows.mjs';
import { asPersonal, checkCourse, PERSONAL } from './courses.mjs';
import { readFen, RequestError, splitMoves } from './chess.mjs';

/** After so many tries what is still wrong is left out. */
const TRIES = 3;
/** An impossible move cannot be left out, so there the teacher gets a few tries more. */
const LAST = 6;
const STEPS = 12;
const DRAFTS = 10;

const SQUARE = /(?<![\w-])[KQRBN]?[a-h]?[1-8]?x?[a-h][1-8](?![\w-])/;

const isObject = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);
const words = (value) => (typeof value === 'string' ? value.trim() : '');
const without = (object, ...keys) => Object.fromEntries(Object.entries(object).filter(([key]) => !keys.includes(key)));

/** «steps[1].moves[3].comment» as the object it stands in and the last key; null where there is no such place. */
function place(root, path) {
  const keys = String(path).match(/[^.[\]]+/g) ?? [];
  const last = keys.pop();
  let object = root;
  for (const key of keys) {
    if (object === null || typeof object !== 'object' || !Object.hasOwn(object, key)) return null;
    object = object[key];
  }
  return object !== null && typeof object === 'object' && last !== undefined && last !== '__proto__' ? [object, last] : null;
}

/**
 * The draft in the format of the courses, and everything in it that has to be checked: `texts` with the positions
 * they are about and `pictures`. `at` is the board the teacher spoke about.
 */
export function readDraft({ title, summary, steps }, at) {
  const texts = [];
  const pictures = [];
  const problems = [];

  /** Where a step begins: a position of its own, or the one on the board, some moves back or on. */
  function begin(step, where) {
    try {
      const back = Math.max(0, Math.trunc(Number(step.back)) || 0);
      if (!step.fen && back >= at.fens.length) throw new RequestError(at.fens.length ? `back не больше ${at.fens.length - 1}` : 'Доска не открыта, нужен fen');
      const fens = step.fen ? [readFen(step.fen).fen()] : at.fens.slice(0, at.fens.length - back);
      const moves = step.fen ? [] : at.moves.slice(0, at.moves.length - back);
      const chess = new Chess(fens.at(-1));
      for (const san of splitMoves(step.lead)) {
        try {
          moves.push(chess.move(san).san);
        } catch {
          throw new RequestError(`Ход ${san} из lead невозможен`);
        }
        fens.push(chess.fen());
      }
      return { fens, moves };
    } catch (error) {
      problems.push({ at: where, wrong: [error.message] });
      return null;
    }
  }

  const tell = (source, key, where, story) => {
    const text = words(source[key]);
    if (!text) return;
    // A step may speak about its own moves without naming them once more.
    const own = splitMoves(source.solution ?? source.moves).map((move) => (isObject(move) ? move.san : move)).filter(Boolean);
    const claims = source.claims?.length && own.length ? [...source.claims, { kind: 'line', moves: own }] : source.claims;
    texts.push({ at: `${where}.${key}`, text, claims, opinion: source.opinion, ...story });
  };
  /** Hints, goals and the like speak in general, so only the second reader looks at them. */
  const mention = (text, where, story) => words(text) && texts.push({ at: where, text: words(text), loose: true, ...story });
  const refuse = (wrong, where, story) => {
    for (const [san, why] of Object.entries(isObject(wrong) ? wrong : {})) mention(`${san}: ${why}`, `${where}.wrong`, story);
  };
  const marked = (text, opinion) => (opinion && words(text) ? `*Мнение тренера:* ${words(text)}` : text);

  function line(source, story, where) {
    if (!Array.isArray(source) && typeof source !== 'string') return source;
    const chess = new Chess(story.fens.at(-1));
    let { fens, moves } = story;
    let broken = false;
    return splitMoves(source).filter((raw) => raw !== null && raw !== undefined).map((given, i) => {
      const raw = isObject(given) ? given : { san: given };
      const here = `${where}[${i}]`;
      const before = { fens, moves };
      const move = without(raw, 'claims', 'opinion');
      if (broken) return move;
      try {
        const { san, lan } = chess.move(raw.san);
        [fens, moves] = [[...fens, chess.fen()], [...moves, san]];
        if (Array.isArray(raw.shapes)) pictures.push({ at: `${here}.shapes`, fen: chess.fen(), shapes: raw.shapes, played: lan });
      } catch {
        // The format check names the move; nothing after it can be read.
        broken = true;
        return move;
      }
      tell(raw, 'comment', here, { fens, moves });
      mention(raw.hint, `${here}.hint`, before);
      refuse(raw.wrong, here, before);
      if (raw.comment !== undefined) move.comment = marked(raw.comment, raw.opinion);
      if (Array.isArray(raw.variations)) move.variations = raw.variations.map((side, k) => line(side, before, `${here}.variations[${k}]`));
      return move;
    });
  }

  // The board does not turn round between the steps: the player looks from the side they play.
  const played = (Array.isArray(steps) ? steps : []).filter(isObject).map(({ play, side }) => play ?? side).find(Boolean);

  const ready = (Array.isArray(steps) ? steps : []).map((step, i) => {
    const where = `steps[${i}]`;
    if (!isObject(step)) return step;
    const story = begin(step, where);
    if (!story) return null;
    tell(step, 'text', where, story);
    tell(step, 'explain', where, story);
    mention(step.goal, `${where}.goal`, story);
    if (Array.isArray(step.hints)) for (const hint of step.hints) mention(hint, `${where}.hints`, story);
    refuse(step.wrong, where, story);
    const fen = story.fens.at(-1);
    if (Array.isArray(step.shapes)) pictures.push({ at: `${where}.shapes`, fen, shapes: step.shapes });
    return {
      // The ending of a line is not checked against the board here, so it does not come through.
      ...without(step, 'claims', 'opinion', 'back', 'lead', 'id', 'outcome'),
      fen,
      text: marked(step.text, step.opinion),
      ...(step.explain && { explain: marked(step.explain, step.opinion) }),
      ...(['text', 'line'].includes(step.type) && { orientation: step.play ?? played ?? step.orientation ?? at.view ?? undefined }),
      // A lesson about one position is not a drill: one clean run is enough unless the teacher wants more.
      ...(step.play && { repeat: step.repeat ?? 1 }),
      ...(step.moves !== undefined && { moves: line(step.moves, story, `${where}.moves`) }),
    };
  });
  mention(title, 'title', at);
  mention(summary, 'summary', at);
  return { lesson: { title, summary, steps: ready }, texts, pictures, problems };
}

export function createWorkshop({ courses, checker, analyse }) {
  const drafts = new Map();

  function correct(draft, fixes) {
    for (const { at, value } of fixes) {
      const found = /^(steps|title|summary)\b/.test(at) && place(draft, at);
      if (!found) throw new RequestError(`Нет места ${at}. Пишите путь так, как он назван в problems`);
      const [object, key] = found;
      // A step that was taken out leaves a hole, so that the names of the others stay true until the lesson is ready.
      if (value === undefined || value === null) delete object[key];
      else object[key] = value;
    }
  }

  /** Takes out what could not be put right: a comment alone, or the whole step when it cannot stand without it. */
  function prune(draft, problems) {
    const left = [];
    for (const { at } of problems) {
      const step = /^steps\[\d+\]/.exec(at)?.[0];
      const bare = /\.(comment|explain|shapes|hints?|wrong|text)$/.test(at) && !(at.endsWith('.text') && place(draft, at)?.[0].type === 'text');
      const [object, key] = place(draft, bare ? at : step ?? at) ?? [];
      if (!object) continue;
      // A risky move must be explained, so without its words the whole step goes.
      if (bare && !(key === 'comment' && object.risky)) {
        delete object[key];
      } else if (step) {
        const [list, index] = place(draft, step);
        delete list[index];
      } else delete object[key];
      left.push(at);
    }
    return left;
  }

  /** What is wrong with the draft. `hard` means that it is not even a lesson yet. */
  async function examine(draft, read) {
    const { lesson, texts, pictures, problems } = readDraft(draft, draft.at);
    // The numbers of the steps in the draft, since the ones taken out do not go into the lesson.
    const numbers = lesson.steps.map((step, i) => (step === null || step === undefined ? -1 : i)).filter((i) => i >= 0);
    const { course, errors } = await courses.validate(asPersonal({ ...lesson, id: draft.id, steps: numbers.map((i) => lesson.steps[i]) }));
    const hard = [
      ...problems,
      ...errors.map(({ path, text }) => ({
        at: path.replace(/^course\.sections\[0\]\.lessons\[0\]\.?/, '').replace(/^steps\[(\d+)\]/, (_, i) => `steps[${numbers[i]}]`),
        wrong: [text],
      })),
    ];
    if (hard.length) return { hard: true, problems: hard };

    const [ready] = course.sections[0].lessons;
    const found = new Map();
    const add = (at, wrong) => wrong.length && found.set(at, [...(found.get(at) ?? []), ...wrong]);
    // These make a lesson better, but it can do without them, so they are asked for once.
    if (!draft.asked) {
      draft.asked = true;
      draft.steps.forEach((step, i) => {
        if (step?.type !== 'puzzle') return;
        if (!words(step.explain)) add(`steps[${i}].explain`, ['Объясните решение: почему ход работает']);
        if (step.hints?.some?.((hint) => SQUARE.test(hint))) add(`steps[${i}].hints`, ['Подсказка не называет ходов и полей: она говорит, на что смотреть']);
      });
    }
    for (const { at, fen, shapes, played } of pictures) {
      const lost = lostArrows(fen, shapes, played);
      if (lost.length) add(at, [`Стрелки ${lost.join(', ')}: ни одна фигура так не ходит. Начинайте стрелку с фигуры или с конца другой стрелки`]);
    }
    const keyOf = (text) => JSON.stringify([text.text, text.fens.at(-1), text.claims]);
    const fresh = texts.filter((text) => !draft.passed.has(keyOf(text)));
    const [{ issues }, reviews, notes] = await Promise.all([
      checkCourse(course, { engine: analyse }),
      Promise.all(fresh.map((text) => (text.loose ? [] : checker.review([text], text)))),
      read ? read(fresh) : [],
    ]);
    for (const { step, move, text } of issues) add(`steps[${numbers[ready.steps.findIndex(({ id }) => id === step)]}]`, [`${move}: ${text}`]);
    fresh.forEach((text, i) => {
      const wrong = [...(reviews[i][0]?.wrong ?? []), ...notes.filter(({ index }) => index === i).map(({ why }) => String(why))];
      if (wrong.length) add(text.at, wrong);
      else draft.passed.add(keyOf(text));
    });
    return { ready, problems: [...found].map(([at, wrong]) => ({ at, wrong })) };
  }

  return {
    /**
     * Makes a lesson or, with `draft` and `fixes`, puts one right. Answers with the problems until there are none.
     * `read` is a second reader of the texts; `wanted` tells whether someone still waits for the lesson.
     */
    async build({ title, summary, steps, draft: known, fixes = [], lesson }, at, { read, wanted = () => true } = {}) {
      let draft;
      if (known) {
        draft = drafts.get(known);
        if (!draft) throw new RequestError('Такого черновика нет, пришлите разбор целиком', 404);
        if (!Array.isArray(fixes) || !fixes.length || !fixes.every(isObject)) throw new RequestError('Нужны fixes: [{at, value}]');
        correct(draft, fixes);
      } else {
        if (!words(title)) throw new RequestError('Нужен title');
        if (!Array.isArray(steps) || !steps.length || steps.length > STEPS) throw new RequestError(`Нужны steps, от 1 до ${STEPS}`);
        const id = typeof lesson === 'string' && lesson ? lesson : `r-${new Date().toISOString().slice(0, 10)}-${randomBytes(3).toString('hex')}`;
        draft = { id, title: words(title), summary: words(summary) || undefined, steps: structuredClone(steps), at, tries: 0, passed: new Set() };
        drafts.set(id, draft);
        if (drafts.size > DRAFTS) drafts.delete(drafts.keys().next().value);
      }
      draft.tries++;
      let result = await examine(draft, read);
      const removed = [];
      // Taking one thing out can make another one impossible, for instance a line without its first step.
      while (result.problems.length && draft.tries >= (result.hard ? LAST : TRIES)) {
        const gone = prune(draft, result.problems);
        if (!gone.length || !draft.steps.some(Boolean)) {
          drafts.delete(draft.id);
          throw new RequestError('Разбор не прошёл проверку и не сохранён. Объясните позицию обычным ответом.', 422);
        }
        removed.push(...gone);
        result = await examine(draft, read);
      }
      if (result.problems.length) {
        if (process.env.COACH_TIMING) console.log(`[claude] разбор, попытка ${draft.tries}: ${JSON.stringify(result.problems)}`);
        return { saved: false, draft: draft.id, problems: result.problems, next: 'Исправьте только эти места: build_lesson с draft и fixes [{at, value}]. at берите отсюда, value это новое значение целиком; для хода или шага пришлите весь объект, null убирает его.' };
      }
      if (!wanted()) throw new RequestError('Ученик остановил ответ', 409);
      await courses.savePersonal(result.ready);
      drafts.delete(draft.id);
      return { saved: true, course: PERSONAL, lesson: draft.id, title: draft.title, summary: draft.summary, steps: result.ready.steps.length, ...(removed.length ? { removed, note: 'Эти места не прошли проверку и убраны, не упоминайте их.' } : {}) };
    },
  };
}
