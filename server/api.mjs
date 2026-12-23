import path from 'node:path';
import { openDatabase } from './db.mjs';
import { fetchGames } from './fetch-games.mjs';
import { maiaDir } from './maia.mjs';

const MAX_BODY = 5_000_000;
let database;
const db = () => (database ??= openDatabase(process.env.COACH_DB ?? path.join(maiaDir, 'coach.db')));

const routes = {
  'POST /api/games': (body) => db().addGame(body),
  'GET /api/games': () => db().games(),
  'GET /api/game': (_, query) => db().gameMoves(query.get('id')),
  'GET /api/progress': () => db().progress(),
  'GET /api/pending': () => db().pending(),
  'POST /api/verdict': (body) => db().saveVerdict(body),
  'GET /api/moves': () => db().moves(),
  'GET /api/training': (_, query) => db().training({ kind: query.get('kind') }),
  'POST /api/training': (body) => db().saveTraining(body),
  'POST /api/answers': (body) => db().answers(body),
  'POST /api/fetch-games': (body) => fetchGames(body),
};

async function readJson(req) {
  const parts = [];
  let size = 0;
  for await (const part of req) {
    size += part.length;
    if (size > MAX_BODY) throw new Error('Слишком большой запрос');
    parts.push(part);
  }
  return JSON.parse(Buffer.concat(parts).toString('utf8'));
}

/** Other websites open in the same browser must not reach the player's data. */
function fromThisApp(req) {
  const site = req.headers['sec-fetch-site'];
  if (site && site !== 'same-origin' && site !== 'none') return false;
  const { origin, host } = req.headers;
  return !origin || new URL(origin).host === host;
}

/** Answers /api/ requests. Returns false when the request is not for the API. */
export async function handleApi(req, res) {
  const url = new URL(req.url ?? '/', 'http://localhost');
  if (!url.pathname.startsWith('/api/')) return false;
  const send = (status, body) =>
    res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' }).end(JSON.stringify(body));
  const route = routes[`${req.method} ${url.pathname}`];
  if (!route) send(404, { error: 'Нет такого запроса' });
  else if (!fromThisApp(req)) send(403, { error: 'Запрос с другого сайта' });
  else {
    try {
      const body = req.method === 'POST' ? await readJson(req) : null;
      send(200, await route(body, url.searchParams));
    } catch (error) {
      send(400, { error: error.message });
    }
  }
  return true;
}
