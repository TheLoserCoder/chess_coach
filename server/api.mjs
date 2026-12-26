import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createAnalyst } from './analyst.mjs';
import { app, build, fromThisComputer } from './app.mjs';
import { openCourses, PERSONAL } from './courses.mjs';
import { RequestError } from './chess.mjs';
import { openDatabase } from './db.mjs';
import { fetchGames } from './fetch-games.mjs';
import { openLibrary } from './library.mjs';
import { createLive } from './live.mjs';
import { maiaDir } from './maia.mjs';
import { preparePage, searchForPage } from './page-engine.mjs';
import { moves, report } from './stats.mjs';
import { analyse, analyseQuietly } from './stockfish.mjs';
import { createTutor } from './tutor.mjs';

const MAX_BODY = 5_000_000;
let database;
const db = () => (database ??= openDatabase(process.env.COACH_DB ?? path.join(maiaDir, 'coach.db')));

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const library = () => openLibrary(maiaDir);
const courses = openCourses({
  ready: path.join(root, 'content', 'courses'),
  own: process.env.COACH_COURSES ? path.resolve(process.env.COACH_COURSES) : path.join(maiaDir, 'courses'),
  puzzles: async () => {
    const { puzzles } = await library();
    return (id) => puzzles({ id: String(id) })[0];
  },
});
const statistics = { report: (query) => report(db().moves(), query), moves: (query) => moves(db().moves(), query) };
/** A new lesson is shown even when the player has removed the whole module; the lessons removed with it stay away. */
const savePersonal = async (lesson) => {
  const course = await courses.savePersonal(lesson);
  if (db().removedCourses().some((row) => row.course === PERSONAL && !row.lesson)) {
    const old = course.sections[0].lessons.filter(({ id }) => id !== lesson.id).map(({ id }) => ({ course: PERSONAL, lesson: id }));
    db().saveRemovedCourses({ items: old, removed: true });
    db().saveRemovedCourses({ items: [{ course: PERSONAL }], removed: false });
  }
  return course;
};
const live = createLive({ analyse, library, statistics, courses: { ...courses, savePersonal }, chat: () => db().chat });
const tutor = createTutor({ live, folder: path.join(maiaDir, 'claude') });
let analyst;
/** Goes on judging the player's moves. The server calls it at its start, every new move calls it again. */
export function judgeMoves() {
  analyst ??= createAnalyst({ db: db(), analyse: analyseQuietly, courses, library });
  return void analyst.wake();
}
/** Whether the player let phones connect the last time. */
export const networkAllowed = () => db().state().network?.value === true;

function onlyHere(req) {
  if (!fromThisComputer(req)) throw new RequestError('Это можно сделать только на компьютере с тренажёром', 403);
}

const params = (query) => Object.fromEntries(query);

/** A part of the path that starts with a colon is passed to the handler by name. A text answer is sent as it is. */
const routes = {
  'GET /api/app': async (_, __, ___, req) => ({ ...(await app.about()), here: fromThisComputer(req) }),
  'POST /api/app/network': async ({ on }, _, __, req) => {
    onlyHere(req);
    db().saveState('network', { value: on === true });
    return { ...(await app.setNetwork(on === true)), here: true };
  },
  'POST /api/app/stop': (_, __, ___, req) => {
    onlyHere(req);
    return app.stop();
  },
  'GET /api/guide': () => readFile(path.join(root, 'docs', 'agent-api.md'), 'utf8'),
  'GET /api/library': async () => (await library()).about(),
  'GET /api/library/position': async (_, query) => (await library()).position(params(query)),
  'GET /api/library/openings': async (_, query) => (await library()).openings(params(query)),
  'GET /api/library/games': async (_, query) => (await library()).games(params(query)),
  'GET /api/library/puzzles': async (_, query) => (await library()).puzzles(params(query)),
  'GET /api/puzzle': async (_, query) => {
    const puzzle = (await library()).randomPuzzle({ ...params(query), rating: db().puzzleRuns().rating, known: db().knownPuzzles() });
    if (!puzzle) throw new RequestError('Задач на этот дебют пока нет', 404);
    return puzzle;
  },
  'GET /api/puzzle-runs': () => db().puzzleRuns(),
  'POST /api/puzzle-runs': (body) => db().savePuzzleRun(body),
  'POST /api/library/traps': async (body) => (await library()).traps(body),
  'POST /api/library/mine': async (body) => (await library()).mine(body),
  'POST /api/engine': (body) => analyse(body),
  'POST /api/engine/pages/:page': (_, __, { page }) => preparePage(page),
  'POST /api/engine/pages/:page/search': (body, _, { page }, ___, res) => searchForPage(page, body, res),
  'GET /api/courses': () => courses.list(),
  'GET /api/shelf': async () => ({ courses: await courses.outlines(), progress: db().courseProgress({}), removed: db().removedCourses() }),
  'POST /api/courses/validate': (body) => courses.validate(body),
  'GET /api/courses/:id': (_, __, { id }) => courses.get(id),
  'PUT /api/courses/:id': (body, _, { id }) => courses.save(id, body),
  'DELETE /api/courses/:id': (_, __, { id }) => courses.remove(id),
  'POST /api/courses/:id/check': (body, _, { id }) => courses.check(id, body),
  'PUT /api/courses/:id/sections/:section/lessons/:lesson': (body, _, { id, section, lesson }) => courses.saveLesson(id, section, lesson, body),
  'GET /api/course-progress': (_, query) => db().courseProgress(params(query)),
  'POST /api/course-progress': (body) => db().saveCourseProgress(body),
  'POST /api/course-progress/reset': (body) => db().resetCourseProgress(body),
  'POST /api/course-progress/restore': (body) => db().restoreCourseProgress(body),
  'GET /api/course-removed': () => db().removedCourses(),
  'POST /api/course-removed': (body) => db().saveRemovedCourses(body),
  'GET /api/course-categories': () => db().categories(),
  'POST /api/course-categories': (body) => db().saveCategories(body),
  'GET /api/bookmarks': () => db().bookmarks(),
  'POST /api/bookmarks': (body) => db().saveBookmark(body),
  'POST /api/bookmarks/remove': (body) => db().removeBookmark(body),
  'POST /api/pieces': (body) => db().savePieces(body),
  'POST /api/pieces/remove': (body) => db().removePieces(body),
  'GET /api/pieces/:id/:piece': (_, __, args, ___, res) => {
    const picture = db().piece(args);
    if (!picture) throw new RequestError('Такой фигуры нет', 404);
    res.writeHead(200, {
      'Content-Type': picture.type,
      'Cache-Control': 'private, max-age=31536000, immutable',
      // A drawing is a file from anywhere: opened by its address it must not run anything.
      'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'; sandbox",
      'X-Content-Type-Options': 'nosniff',
    }).end(picture.data);
  },
  'GET /api/state': () => db().state(),
  'PUT /api/state/:key': (body, _, { key }) => db().saveState(key, body),
  'POST /api/games': (body) => {
    const answer = db().addGame(body);
    if (answer.added) judgeMoves();
    return answer;
  },
  'POST /api/games/finish': (body) => db().finishGame(body),
  'GET /api/games': () => db().games(),
  'GET /api/game': (_, query) => db().gameMoves(query.get('id')),
  'GET /api/progress': () => db().progress(),
  'GET /api/stats': (_, query) => statistics.report(params(query)),
  'GET /api/moves': (_, query) => statistics.moves(params(query)),
  'GET /api/training': (_, query) => db().training({ kind: query.get('kind') }),
  'POST /api/training': (body) => db().saveTraining(body),
  'POST /api/answers': (body) => db().answers(body),
  'PUT /api/live/board': (body, _, __, req) => {
    const shown = live.show(body);
    if (body.talking) tutor.prepare(body.page, req.socket.localPort);
    return shown;
  },
  'DELETE /api/live/board/:page': (_, __, { page }) => live.hide(page),
  'GET /api/live/events': (_, query, ___, req, res) => live.listen(req, res, query.get('page'), { build, tutor: tutor.state() }),
  'POST /api/live/tools/:name': (body, _, { name }) => live.call(name, body),
  'POST /api/tutor/ask': (body, _, __, req) => tutor.ask(body, req.socket.localPort),
  'POST /api/tutor/stop': () => tutor.interrupt(),
  'POST /api/tutor/reset': () => tutor.reset(),
  'POST /api/mcp': async (body, query, _, req, res) => {
    onlyHere(req);
    // A message without an id is a notification and gets no answer.
    if (body.id === undefined) res.writeHead(202).end();
    else return live.mcp(body, query.get('who') ?? undefined);
  },
  'POST /api/fetch-games': (body) => fetchGames(body),
};

const table = Object.entries(routes).map(([route, handler]) => {
  const [method, pattern] = route.split(' ');
  return { method, parts: pattern.split('/'), handler };
});

function findRoute(method, pathname) {
  const parts = pathname.split('/').map((part) => {
    try {
      return decodeURIComponent(part);
    } catch {
      return part;
    }
  });
  for (const route of table) {
    if (route.method !== method || route.parts.length !== parts.length) continue;
    if (!route.parts.every((part, i) => part.startsWith(':') || part === parts[i])) continue;
    return { handler: route.handler, args: Object.fromEntries(route.parts.flatMap((part, i) => (part.startsWith(':') ? [[part.slice(1), parts[i]]] : []))) };
  }
  return null;
}

async function readJson(req) {
  const parts = [];
  let size = 0;
  for await (const part of req) {
    size += part.length;
    if (size > MAX_BODY) throw new Error('Слишком большой запрос');
    parts.push(part);
  }
  if (!size) return {};
  let body;
  try {
    body = JSON.parse(Buffer.concat(parts).toString('utf8'));
  } catch (error) {
    throw new Error(`Тело запроса не похоже на JSON: ${error.message}`);
  }
  if (body === null || typeof body !== 'object') throw new Error('Нужен объект JSON');
  return body;
}

/** Other websites open in the same browser must not reach the player's data. */
function fromThisApp(req) {
  const site = req.headers['sec-fetch-site'];
  if (site && site !== 'same-origin' && site !== 'none') return false;
  const { origin, host } = req.headers;
  // A page whose own domain name was pointed at this computer would pass the checks above and below.
  if (!/^(localhost|[\d.]+|\[[\da-f:]+\])(:\d+)?$/i.test(host ?? '')) return false;
  return !origin || new URL(origin).host === host;
}

/** Answers /api/ requests. Returns false when the request is not for the API. */
export async function handleApi(req, res) {
  const url = new URL(req.url ?? '/', 'http://localhost');
  if (!url.pathname.startsWith('/api/')) return false;
  const send = (status, body) => {
    const text = typeof body === 'string';
    const type = text ? 'text/markdown' : 'application/json';
    res.writeHead(status, { 'Content-Type': `${type}; charset=utf-8`, 'Cache-Control': 'no-store' }).end(text ? body : JSON.stringify(body));
  };
  const route = findRoute(req.method, url.pathname);
  if (!route) send(404, { error: 'Нет такого запроса. Список: GET /api/guide' });
  else if (!fromThisApp(req)) send(403, { error: 'Запрос с другого сайта' });
  else {
    try {
      const body = req.method === 'POST' || req.method === 'PUT' ? await readJson(req) : null;
      const answer = await route.handler(body, url.searchParams, route.args, req, res);
      if (!res.headersSent && !res.destroyed) send(200, answer);
    } catch (error) {
      if (!res.headersSent) send(error.status ?? 400, { error: error.message, details: error.details });
    }
  }
  return true;
}
