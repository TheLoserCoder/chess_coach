import path from 'node:path';
import { createAnalyst } from './analyst.mjs';
import { app, build, fromThisComputer, root } from './app.mjs';
import { openCourses, PERSONAL } from './courses.mjs';
import { RequestError } from './chess.mjs';
import { openDatabase } from './db.mjs';
import { fetchGames } from './fetch-games.mjs';
import { openLibrary, renewLibrary } from './library.mjs';
import { guide } from './guide.mjs';
import { createLive } from './live.mjs';
import { maiaDir } from './maia.mjs';
import { openPackages } from './packages.mjs';
import { preparePage, searchForPage } from './page-engine.mjs';
import { readGames } from './pgn.mjs';
import { createReview } from './review.mjs';
import { openStatistics } from './statistics.mjs';
import { analyse, analyseQuietly } from './stockfish.mjs';
import { createTutor } from './tutor.mjs';

const MAX_BODY = 5_000_000;
let database;
const databaseFile = path.resolve(process.env.COACH_DB ?? path.join(maiaDir, 'coach.db'));
const db = () => (database ??= openDatabase(databaseFile));

const packageDir = process.env.COACH_PACKAGES ? path.resolve(process.env.COACH_PACKAGES) : path.join(maiaDir, 'packages');
const library = () => openLibrary(maiaDir, packageDir);
export const packages = openPackages({
  folder: packageDir,
  seed: path.resolve(process.env.COACH_LESSONS ?? path.join(root, 'starter')),
  site: process.env.COACH_SITE,
  validate: async (input) => {
    const answer = await courses.validate(input);
    if (await courses.isOwn(answer.course.id)) throw new RequestError(`Модуль с id ${answer.course.id} уже создан в тренажёре. Удалите его или измените id в файле`, 409);
    return answer;
  },
  onChange: (kinds) => {
    if (kinds.has('db')) renewLibrary(maiaDir, packageDir).catch((error) => console.warn(`Новые партии и задачи не распакованы: ${error.message}`));
  },
});
const courses = openCourses({
  ready: path.join(packageDir, 'courses'),
  own: process.env.COACH_COURSES ? path.resolve(process.env.COACH_COURSES) : path.join(maiaDir, 'courses'),
  puzzles: async () => {
    const { puzzles } = await library();
    return (id) => puzzles({ id: String(id) })[0];
  },
});
const counted = openStatistics(databaseFile);
/** The first question may come before anything has made the database. */
const statistics = { report: (query) => (db(), counted.report(query)), moves: (query) => (db(), counted.moves(query)) };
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
const review = createReview({ analyse, library, stored: (id) => db().storedGame(id) });
const text = { type: 'string' };
const live = createLive({
  analyse, library, statistics,
  courses: { ...courses, savePersonal },
  chat: () => db().chat,
  more: {
    read_guide: {
      outside: true,
      description: 'Руководство для агентов. Читайте первым: без part подключение и правила, architecture устройство приложения, lessons как писать уроки, games как разбирать партии, board живая доска.',
      input: { part: { type: 'string', enum: guide.parts } },
      run: ({ part }) => guide.read(part),
    },
    review_game: {
      outside: true,
      description: 'Разобрать партию целиком: id партии ученика из GET /api/games или pgn любой партии. Возвращает потерю шансов, лучший ход и ответ на каждом ходу. Занимает до минуты.',
      input: { id: text, pgn: text, depth: { type: 'integer', minimum: 8, maximum: 20 } },
      run: (body) => review(body),
    },
    trainer_request: {
      outside: true,
      description: 'Любой запрос к API тренажёра из руководства: курсы, библиотека, партии, статистика, закладки. path вида /api/courses/london/outline.',
      input: { method: { type: 'string', enum: ['GET', 'POST', 'PUT', 'DELETE'] }, path: text, body: { type: 'object' } },
      required: ['path'],
      run: (request) => forAgent(request),
    },
  },
});
const tutor = createTutor({ live, folder: path.join(maiaDir, 'claude') });
let analyst;
/** Goes on judging the player's moves. The server calls it at its start, every new move calls it again. */
export function judgeMoves() {
  analyst ??= createAnalyst({ db: db(), analyse: analyseQuietly, courses, library });
  packages.ready().then(() => analyst.wake(), (error) => console.error(error));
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
  'GET /api/guide': () => guide.read(),
  'GET /api/guide/:part': (_, __, { part }, req) => (part === 'prompt' ? guide.prompt(`http://${req.headers.host}`, fromThisComputer(req)) : guide.read(part)),
  'GET /api/library': async () => (await library()).about(),
  'GET /api/library/position': async (_, query) => (await library()).position(params(query)),
  'GET /api/library/openings': async (_, query) => (await library()).openings(params(query)),
  'GET /api/library/games': async (_, query) => (await library()).games(params(query)),
  'GET /api/library/puzzles': async (_, query) => (await library()).puzzles(params(query)),
  'GET /api/puzzle': async (_, query) => {
    const puzzle = (await library()).randomPuzzle({ ...params(query), rating: db().puzzleRuns().rating, known: db().knownPuzzles() });
    if (!puzzle) throw new RequestError('Таких задач пока нет', 404);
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
  'GET /api/shelf': async () => {
    packages.refresh();
    const all = await courses.outlines();
    const here = new Set(all.map(({ id }) => id));
    return { courses: all, missing: packages.missing().filter(({ course }) => !here.has(course.id)), progress: db().courseProgress({}), removed: db().removedCourses() };
  },
  'GET /api/days': () => packages.days(),
  'GET /api/packages': () => packages.list(),
  'POST /api/packages/update': () => packages.update(),
  'POST /api/packages/import': (body) => packages.importCourse(body),
  'POST /api/packages/:name/install': (_, __, { name }) => packages.install(name),
  'POST /api/courses/validate': (body) => courses.validate(body),
  'GET /api/courses/:id': (_, __, { id }) => courses.get(id),
  'GET /api/courses/:id/outline': (_, __, { id }) => courses.outline(id),
  'GET /api/courses/:id/sections/:section/lessons/:lesson': (_, __, { id, section, lesson }) => courses.lesson(id, section, lesson),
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
  'POST /api/games/import': async ({ nick, pgn, site, max }) => {
    if (typeof nick !== 'string' || !nick.trim()) throw new RequestError('Нужно поле nick: по нему видно, чьи ходы разбирать');
    const { games, skipped } = readGames(pgn ?? (await fetchGames({ site, nick: nick.trim(), max })), nick);
    const added = games.filter((game) => db().addGame(game).added).length;
    if (added) judgeMoves();
    return { found: games.length, added, skipped, ids: games.map(({ game }) => game.id) };
  },
  'POST /api/games/review': (body) => review(body),
  'POST /api/games/finish': (body) => db().finishGame(body),
  'GET /api/games': () => db().games(),
  'GET /api/game': (_, query) => db().gameMoves(query.get('id')),
  'GET /api/progress': () => db().progress(),
  'GET /api/stats': (_, query) => statistics.report(params(query)),
  'GET /api/moves': (_, query) => statistics.moves(params(query)),
  'GET /api/training': (_, query) => db().training({ kind: query.get('kind'), count: Number(query.get('count')) }),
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
  'POST /api/tutor/explain': (body, _, __, req) => tutor.explain(body, req.socket.localPort),
  'POST /api/tutor/stop': () => tutor.interrupt(),
  'POST /api/tutor/reset': () => tutor.reset(),
  // Clients of MCP ask for a stream of events first; 405 tells them that there is none.
  'GET /api/mcp': () => {
    throw new RequestError('MCP отвечает только на POST', 405);
  },
  'POST /api/mcp': async (body, query, _, req, res) => {
    onlyHere(req);
    // A message without an id is a notification and gets no answer.
    if (body.id === undefined) res.writeHead(202).end();
    else return live.mcp(body, query.get('who') ?? undefined);
  },
};

/**
 * What the pages of the trainer send for themselves: open boards, answers of the player, settings. Agents have
 * no business there. Every other route must be described in docs/agent, tests/guide.test.ts checks it.
 */
export const pagesOnly = new Set([
  'POST /api/app/network', 'POST /api/app/stop', 'POST /api/engine/pages/:page', 'POST /api/engine/pages/:page/search', 'GET /api/shelf',
  'POST /api/puzzle-runs', 'POST /api/course-progress', 'POST /api/course-progress/reset', 'POST /api/course-progress/restore',
  'POST /api/course-removed', 'GET /api/course-categories', 'POST /api/course-categories', 'GET /api/state', 'PUT /api/state/:key',
  'POST /api/games', 'POST /api/games/finish', 'POST /api/training', 'POST /api/answers',
  'POST /api/pieces', 'POST /api/pieces/remove', 'GET /api/pieces/:id/:piece',
  'PUT /api/live/board', 'DELETE /api/live/board/:page', 'GET /api/live/events',
  'POST /api/tutor/ask', 'POST /api/tutor/explain', 'POST /api/tutor/stop', 'POST /api/tutor/reset',
]);
export const routeNames = Object.keys(routes);
export const toolNames = live.toolNames;

const table = Object.entries(routes).map(([route, handler]) => {
  const [method, pattern] = route.split(' ');
  return { name: route, method, parts: pattern.split('/'), handler };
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
    return { name: route.name, handler: route.handler, args: Object.fromEntries(route.parts.flatMap((part, i) => (part.startsWith(':') ? [[part.slice(1), parts[i]]] : []))) };
  }
  return null;
}

/** A request that came through MCP, which is open to this computer only. */
async function forAgent({ method = 'GET', path: address, body = {} }) {
  const url = new URL(String(address), 'http://localhost');
  const route = findRoute(method, url.pathname);
  if (!route) throw new RequestError('Нет такого запроса. Список: read_guide', 404);
  if (pagesOnly.has(route.name) || route.name.endsWith(' /api/mcp')) throw new RequestError('Этот запрос только для окна тренажёра', 403);
  return route.handler(body, url.searchParams, route.args, { headers: { host: url.host }, socket: { remoteAddress: '127.0.0.1' } });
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
      await packages.ready();
      const answer = await route.handler(body, url.searchParams, route.args, req, res);
      if (!res.headersSent && !res.destroyed) send(200, answer);
    } catch (error) {
      if (!res.headersSent) send(error.status ?? 400, { error: error.message, details: error.details });
    }
  }
  return true;
}
