// The player's permanent statistics: counts by kind, date, game and opening. Every number is a count of
// judged moves, so that whoever reads it can ask for the moves behind it.
import { BLUNDER, INACCURACY, KINDS, MISTAKE, positionKey } from './judge.mjs';
import { RequestError } from './chess.mjs';

export const SOURCES = { games: ['maia', 'import'], maia: ['maia'], import: ['import'], tasks: ['task', 'puzzle'] };
const pad = (value) => String(value).padStart(2, '0');
const dateOf = (date) => `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
/** Days are those of the player's own clock. */
export const dayOf = (iso) => dateOf(new Date(iso));

function weekOf(iso) {
  const date = new Date(iso);
  date.setDate(date.getDate() - ((date.getDay() + 6) % 7));
  return dateOf(date);
}

const GROUPS = {
  day: (row) => dayOf(row.at),
  week: (row) => weekOf(row.at),
  month: (row) => dayOf(row.at).slice(0, 7),
  game: (row) => row.gameId,
  opening: (row) => row.opening?.split(':')[0] || '',
  opponent: (row) => row.opponent,
  phase: (row) => row.phase,
  color: (row) => (row.fen.split(' ')[1] === 'w' ? 'white' : 'black'),
};

const oneOf = (value, allowed, name) => {
  if (value === undefined || value === '' || value === 'all') return undefined;
  if (!allowed.includes(value)) throw new RequestError(`${name}: допустимо all, ${allowed.join(', ')}`);
  return value;
};

/** Filters shared by all requests. By default only games and only moves made without hints count. */
export function select(rows, query = {}) {
  const source = oneOf(query.source ?? 'games', Object.keys(SOURCES), 'source');
  const help = oneOf(query.help ?? 'own', ['own', 'assisted'], 'help');
  const color = oneOf(query.color, ['white', 'black'], 'color');
  const phase = oneOf(query.phase, ['opening', 'middlegame', 'endgame'], 'phase');
  const kind = oneOf(query.kind, [...Object.keys(KINDS), 'mistake', 'chance'], 'kind');
  const { from, to, game, opening } = query;
  for (const day of [from, to]) if (day && !/^\d{4}-\d\d-\d\d$/.test(day)) throw new RequestError('from и to: дата вида 2026-12-24');
  return rows.filter((row) =>
    (!source || SOURCES[source].includes(row.source)) &&
    (!help || (help === 'assisted') === !!row.assisted) &&
    (!color || GROUPS.color(row) === color) &&
    (!phase || row.phase === phase) &&
    (!kind || (kind === 'mistake' ? row.kind : kind === 'chance' ? missedChance(row) : row.kind === kind)) &&
    (!from || dayOf(row.at) >= from) &&
    (!to || dayOf(row.at) <= to) &&
    (!game || row.gameId === game) &&
    (!opening || GROUPS.opening(row) === opening));
}

/** The opponent went wrong right before this move. */
const isChance = (row) => row.gift >= MISTAKE;
const missedChance = (row) => isChance(row) && !row.book && row.loss >= INACCURACY;
const rate = (count, total) => (total ? Math.round((count / total) * 1000) / 10 : 0);

export function summary(rows) {
  const mistakes = rows.filter((row) => row.kind);
  const groups = { blunders: 0, missed: 0, tempo: 0, position: 0 };
  for (const row of mistakes) groups[KINDS[row.kind]]++;
  const chances = rows.filter(isChance).length;
  return {
    games: new Set(rows.map((row) => row.gameId)).size,
    moves: rows.length,
    mistakes: mistakes.length,
    /** Mistakes per 100 moves. */
    rate: rate(mistakes.length, rows.length),
    ...groups,
    /** By cost alone, whatever the kind. */
    grave: rows.filter((row) => !row.book && row.loss >= BLUNDER).length,
    inaccuracies: rows.filter((row) => !row.book && row.loss >= INACCURACY && row.loss < MISTAKE).length,
    averageLoss: rows.length ? Math.round((rows.reduce((sum, row) => sum + (row.book ? 0 : row.loss), 0) / rows.length) * 10) / 10 : 0,
    /** How often the opponent went wrong and how often the player made use of it. */
    chances,
    chancesUsed: chances - rows.filter(missedChance).length,
  };
}

export function groupBy(rows, by) {
  const key = Object.hasOwn(GROUPS, by) ? GROUPS[by] : null;
  if (!key) throw new RequestError(`by: допустимо ${Object.keys(GROUPS).join(', ')}`);
  const groups = [...Map.groupBy(rows, key)].map(([name, list]) => {
    const [{ side, opponent, result, source, opening }] = list;
    const at = list.reduce((latest, row) => (row.at > latest ? row.at : latest), '');
    return { key: name, at, ...(by === 'game' ? { side, opponent, result, source, opening } : {}), ...summary(list) };
  });
  const dated = ['day', 'week', 'month', 'game'].includes(by);
  return groups.sort((a, b) => (dated ? b.at.localeCompare(a.at) : b.moves - a.moves));
}

/** Most costly kinds first, with the change between the older and the newer half of the games. */
function patterns(rows) {
  const started = new Map();
  for (const row of rows) if (!started.has(row.gameId) || row.at < started.get(row.gameId)) started.set(row.gameId, row.at);
  const games = [...started].sort((a, b) => a[1].localeCompare(b[1])).map(([id]) => id);
  const newer = new Set(games.slice(Math.floor(games.length / 2)));
  const newerMoves = rows.filter((row) => newer.has(row.gameId)).length;
  const cost = (list) => list.reduce((sum, row) => sum + row.loss, 0);
  return [...Map.groupBy(rows.filter((row) => row.kind), (row) => row.kind)]
    .sort((a, b) => cost(b[1]) - cost(a[1]))
    .map(([kind, list]) => {
      const recent = list.filter((row) => newer.has(row.gameId)).length;
      const worst = [...list].sort((a, b) => b.loss - a.loss);
      const examples = [...Map.groupBy(worst, (row) => positionKey(row.fen)).values()].map((same) => same[0]).slice(0, 3);
      return {
        kind,
        group: KINDS[kind],
        count: list.length,
        before: rate(list.length - recent, rows.length - newerMoves),
        now: rate(recent, newerMoves),
        solved: list.filter((row) => row.solved > 0).length,
        examples,
      };
    });
}

/** The same wrong move in the same position in more than one game. */
const habits = (rows) =>
  [...Map.groupBy(rows.filter((row) => row.kind), (row) => `${positionKey(row.fen)}|${row.uci}`).values()]
    .filter((list) => new Set(list.map((row) => row.gameId)).size > 1)
    .map((list) => ({ count: list.length, example: list[0] }))
    .sort((a, b) => b.count - a.count || b.example.loss - a.example.loss)
    .slice(0, 5);

export function report(all, { by, ...query } = {}) {
  const rows = select(all, query);
  return {
    total: summary(rows),
    /** Moves the same filter finds among those made with hints: they are kept but not counted. */
    assisted: (query.help ?? 'own') === 'own' ? select(all, { ...query, help: 'assisted' }).length : 0,
    patterns: patterns(rows),
    habits: habits(rows),
    phases: groupBy(rows, 'phase'),
    ...(by ? { by, groups: groupBy(rows, by) } : {}),
  };
}

/** Single moves, the latest first. */
export function moves(all, { limit, offset, ...query } = {}) {
  const from = Math.max(0, Math.trunc(Number(offset)) || 0);
  const count = Math.min(1000, Math.max(1, Math.trunc(Number(limit)) || 100));
  const rows = select(all, query);
  return { total: rows.length, moves: [...rows].reverse().slice(from, from + count) };
}
