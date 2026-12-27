import { randomUUID } from 'node:crypto';
import { existsSync, mkdirSync } from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { RequestError } from './chess.mjs';
import { INACCURACY, RULES } from './judge.mjs';

const DAY = 86_400_000;
/** Days until a solved position comes back. */
const intervals = [1, 3, 7, 21, 60];

/** The player's puzzle rating before the first puzzle, if the settings name none. */
const FIRST_RATING = 1100;

const STATE_KEYS = ['tree', 'game', 'sandbox', 'settings', 'nick', 'places', 'match', 'network', 'branches'];

const schema = `
  PRAGMA journal_mode = WAL;
  PRAGMA foreign_keys = ON;
  CREATE TABLE IF NOT EXISTS games (
    id TEXT PRIMARY KEY, source TEXT NOT NULL, playedAt TEXT NOT NULL,
    side TEXT NOT NULL, opponent TEXT NOT NULL, result TEXT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS moves (
    id INTEGER PRIMARY KEY, gameId TEXT NOT NULL REFERENCES games(id) ON DELETE CASCADE,
    key TEXT NOT NULL, fen TEXT NOT NULL, uci TEXT NOT NULL, san TEXT NOT NULL, after TEXT NOT NULL,
    assisted INTEGER NOT NULL, loss REAL, kind TEXT, phase TEXT, best TEXT, bestLine TEXT, replyLine TEXT,
    solved INTEGER NOT NULL DEFAULT 0, due INTEGER,
    UNIQUE (gameId, fen)
  );
  CREATE TABLE IF NOT EXISTS course_progress (
    course TEXT NOT NULL, lesson TEXT NOT NULL, step TEXT NOT NULL,
    done INTEGER NOT NULL DEFAULT 0, tries INTEGER NOT NULL DEFAULT 0, mistakes INTEGER NOT NULL DEFAULT 0,
    streak INTEGER NOT NULL DEFAULT 0, at INTEGER NOT NULL, due INTEGER NOT NULL,
    failed INTEGER NOT NULL DEFAULT 0,
    PRIMARY KEY (course, step)
  );
  CREATE TABLE IF NOT EXISTS course_categories (course TEXT PRIMARY KEY, names TEXT NOT NULL);
  CREATE TABLE IF NOT EXISTS course_removed (
    course TEXT NOT NULL, lesson TEXT NOT NULL DEFAULT '', at INTEGER NOT NULL, PRIMARY KEY (course, lesson)
  );
  CREATE TABLE IF NOT EXISTS bookmarks (
    id TEXT PRIMARY KEY, title TEXT NOT NULL, fen TEXT NOT NULL, side TEXT NOT NULL, at INTEGER NOT NULL, place TEXT,
    tags TEXT NOT NULL DEFAULT '[]'
  );
  CREATE TABLE IF NOT EXISTS puzzle_runs (
    id INTEGER PRIMARY KEY, puzzle TEXT NOT NULL, rating INTEGER, opening TEXT, solved INTEGER NOT NULL, at INTEGER NOT NULL
  );
  CREATE TABLE IF NOT EXISTS chat (id INTEGER PRIMARY KEY, message TEXT NOT NULL);
  CREATE TABLE IF NOT EXISTS own_pieces (id TEXT NOT NULL, piece TEXT NOT NULL, type TEXT NOT NULL, data BLOB NOT NULL, PRIMARY KEY (id, piece));
  CREATE TABLE IF NOT EXISTS state (key TEXT PRIMARY KEY, value TEXT NOT NULL, version INTEGER NOT NULL);
  CREATE INDEX IF NOT EXISTS moves_key ON moves (key);
`;

/** Columns added after the first version. Older databases get them here and keep everything they have. */
const added = {
  bookmarks: { tags: "TEXT NOT NULL DEFAULT '[]'" },
  course_progress: { failed: 'INTEGER NOT NULL DEFAULT 0' },
  games: { clock: 'TEXT', opening: 'TEXT' },
  moves: {
    at: 'TEXT', chanceBefore: 'REAL', chanceAfter: 'REAL', gift: 'REAL', detail: 'TEXT',
    book: 'INTEGER NOT NULL DEFAULT 0', rules: 'INTEGER NOT NULL DEFAULT 0',
  },
};

function upgrade(db, file) {
  const missing = Object.entries(added).flatMap(([table, columns]) => {
    const known = new Set(db.prepare(`PRAGMA table_info(${table})`).all().map(({ name }) => name));
    return Object.entries(columns).filter(([name]) => !known.has(name)).map(([name, type]) => `ALTER TABLE ${table} ADD COLUMN ${name} ${type}`);
  });
  if (!missing.length) return;
  // The history cannot be made again, so a copy stays next to it.
  const copy = `${file}.before-statistics`;
  if (file !== ':memory:' && db.prepare('SELECT 1 FROM moves LIMIT 1').get() && !existsSync(copy)) db.prepare('VACUUM INTO ?').run(copy);
  db.exec(`BEGIN; ${missing.join('; ')}; UPDATE moves SET at = (SELECT playedAt FROM games WHERE id = gameId) WHERE at IS NULL; COMMIT`);
}

const PIECES = [...'wb'].flatMap((color) => [...'KQRBNP'].map((role) => color + role));

/** Only mistakes from games come back as tasks: the others are tasks already. */
const FROM_GAMES = "('maia', 'import')";

/** All judged moves with their games, the oldest first; stats.mjs counts them. */
export const judgedMoves = (db) =>
  db.prepare(`SELECT m.id, m.gameId, g.source, g.side, g.opponent, g.result, g.opening, m.at, m.assisted, m.fen, m.uci, m.san, m.after,
             m.loss, m.kind, m.detail, m.book, m.phase, m.chanceBefore, m.chanceAfter, m.gift, m.best, m.bestLine, m.replyLine, m.solved
           FROM moves m JOIN games g ON g.id = m.gameId WHERE m.loss IS NOT NULL ORDER BY m.at, m.id`).all();

export function openDatabase(file) {
  if (file !== ':memory:') mkdirSync(path.dirname(file), { recursive: true });
  const db = new DatabaseSync(file);
  db.exec(schema);
  upgrade(db, file);
  db.exec('CREATE INDEX IF NOT EXISTS moves_rules ON moves (rules); DROP INDEX IF EXISTS moves_pending');
  const all = (sql, ...args) => db.prepare(sql).all(...args);
  const run = (sql, ...args) => db.prepare(sql).run(...args);

  return {
    close: () => db.close(),

    /** Adds a game or new moves of a known one. The first answer in a position counts, not a replay. */
    addGame({ game, moves }, now = new Date().toISOString()) {
      db.exec('BEGIN');
      try {
        run(
          'INSERT OR IGNORE INTO games (id, source, playedAt, side, opponent, result, clock) VALUES (?, ?, ?, ?, ?, ?, ?)',
          game.id, game.source, game.playedAt, game.side, game.opponent, game.result, game.clock ?? null,
        );
        let added = 0;
        for (const move of moves) {
          const key = move.fen.split(' ').slice(0, 4).join(' ');
          added += Number(
            run(
              'INSERT OR IGNORE INTO moves (gameId, key, fen, uci, san, after, assisted, at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
              game.id, key, move.fen, move.uci, move.san, move.after, move.assisted ? 1 : 0, game.source === 'import' ? game.playedAt : now,
            ).changes,
          );
        }
        // The opening may have a longer name now.
        if (added) run('UPDATE games SET opening = NULL WHERE id = ?', game.id);
        db.exec('COMMIT');
        return { added };
      } catch (error) {
        db.exec('ROLLBACK');
        throw error;
      }
    },

    /** The result comes when the game is over; a known one stays. */
    finishGame({ id, result }) {
      if (!['1-0', '0-1', '1/2-1/2'].includes(result)) throw new RequestError('result: 1-0, 0-1 или 1/2-1/2');
      return { saved: Number(run("UPDATE games SET result = ? WHERE id = ? AND result = '*'", result, id).changes) };
    },

    games: () =>
      all(`SELECT g.id, g.playedAt, g.side, g.opponent, g.result, g.clock, count(m.kind) AS mistakes, sum(m.loss IS NULL) AS pending
           FROM games g JOIN moves m ON m.gameId = g.id
           WHERE g.source IN ${FROM_GAMES} GROUP BY g.id ORDER BY g.playedAt DESC`),

    gameMoves: (id) => all('SELECT fen, uci FROM moves WHERE gameId = ? ORDER BY id', id),

    /** One game with all that is known about the player's own moves in it. */
    storedGame(id) {
      const [game] = all('SELECT id, source, playedAt, side, opponent, result, clock FROM games WHERE id = ?', id);
      return game && { game, own: all('SELECT fen, uci, assisted, book, kind, detail FROM moves WHERE gameId = ? ORDER BY id', id) };
    },

    progress: () => all('SELECT count(*) AS total, coalesce(sum(rules >= ?), 0) AS done FROM moves', RULES)[0],

    /** The next move to judge. Those without any verdict come first, then those judged by older rules; fresh games before old ones. */
    nextPending: (except = []) =>
      all(
        `SELECT m.id, m.gameId, m.fen, m.uci, m.san, m.after FROM moves m JOIN games g ON g.id = m.gameId
         WHERE m.rules < ? AND m.id NOT IN (SELECT value FROM json_each(?))
         ORDER BY m.loss IS NOT NULL, g.playedAt DESC, m.gameId, m.id LIMIT 1`,
        RULES, JSON.stringify(except),
      )[0] ?? null,

    gamePath: (id) => all('SELECT id, fen, uci, after, chanceAfter FROM moves WHERE gameId = ? ORDER BY id', id),

    unnamedGames: () => all('SELECT id FROM games g WHERE opening IS NULL AND EXISTS (SELECT 1 FROM moves WHERE gameId = g.id)'),
    nameOpening: (id, name) => void run('UPDATE games SET opening = ? WHERE id = ?', name, id),

    saveVerdict({ id, loss, kind, detail = null, book = 0, phase, chanceBefore = null, chanceAfter = null, gift = null, best, bestLine, replyLine }, now = Date.now()) {
      run(
        `UPDATE moves SET loss = ?, kind = ?, detail = ?, book = ?, phase = ?, chanceBefore = ?, chanceAfter = ?, gift = ?,
           best = ?, bestLine = ?, replyLine = ?, rules = ?,
           due = CASE WHEN ? AND gameId IN (SELECT id FROM games WHERE source IN ${FROM_GAMES}) THEN coalesce(due, ?) END
         WHERE id = ?`,
        loss, kind, detail, book, phase, chanceBefore, chanceAfter, gift, best, bestLine, replyLine, RULES,
        // A cheaper slip has no clearly better move to look for.
        kind && loss >= INACCURACY ? 1 : 0, now, id,
      );
      return {};
    },

    /** The server itself asks statistics.mjs, which reads them in a thread of its own. */
    moves: () => judgedMoves(db),

    /** Next own mistake to solve, the most costly first. */
    /** `count` asks for that many different mistakes in random order, for a mixed repetition. */
    training: ({ kind, count }, now = Date.now()) => {
      const filter = kind ? 'AND kind = ?' : '';
      const args = kind ? [now, kind] : [now];
      return {
        left: all(`SELECT count(DISTINCT key) AS n FROM moves WHERE due <= ? ${filter}`, ...args)[0].n,
        move:
          all(
            `SELECT id, gameId, fen, uci, san, loss, kind, best, bestLine, replyLine FROM moves WHERE due <= ? ${filter} ORDER BY loss DESC, id LIMIT 1`,
            ...args,
          )[0] ?? null,
        ...(count > 0 && {
          moves: all(
            `SELECT id, gameId, fen, uci, san, loss, kind, best, bestLine, replyLine FROM moves WHERE due <= ? ${filter} GROUP BY key ORDER BY random() LIMIT ?`,
            ...args, Math.min(Math.floor(count), 50),
          ),
        }),
      };
    },

    /** The same mistake from several games is one task, so all its copies move together. */
    saveTraining({ id, solved }, now = Date.now()) {
      const move = all('SELECT key, solved FROM moves WHERE id = ?', id)[0];
      if (!move) return {};
      const streak = solved ? move.solved + 1 : 0;
      const due = now + (solved ? intervals[Math.min(streak, intervals.length) - 1] * DAY : 10 * 60_000);
      run('UPDATE moves SET solved = ?, due = ? WHERE key = ? AND due IS NOT NULL', streak, due, move.key);
      return {};
    },

    /** Library puzzles: what has been solved and the player's rating in them, counted like a chess rating. */
    puzzleRuns() {
      const start = all("SELECT value FROM state WHERE key = 'settings'")[0];
      let rating = (start && JSON.parse(start.value).rating) || FIRST_RATING;
      const runs = all('SELECT rating, solved FROM puzzle_runs ORDER BY id');
      runs.filter((row) => row.rating).forEach((row, i) => {
        const expected = 1 / (1 + 10 ** ((row.rating - rating) / 400));
        rating += (i < 20 ? 40 : 20) * (row.solved - expected);
      });
      return { total: runs.length, solved: runs.filter((row) => row.solved).length, rating: Math.round(rating) };
    },

    savePuzzleRun({ puzzle, rating, opening, solved }, now = Date.now()) {
      if (typeof puzzle !== 'string') throw new RequestError('Нужно поле puzzle');
      run('INSERT INTO puzzle_runs (puzzle, rating, opening, solved, at) VALUES (?, ?, ?, ?, ?)', puzzle, rating ?? null, opening ?? null, solved ? 1 : 0, now);
      return this.puzzleRuns();
    },

    /** Puzzles that need not come again: solved ones, and any from the last week. */
    knownPuzzles: (now = Date.now()) => new Set(all('SELECT puzzle FROM puzzle_runs WHERE solved = 1 OR at > ?', now - 7 * DAY).map((row) => row.puzzle)),

    courseProgress: ({ course }) =>
      all(`SELECT * FROM course_progress ${course ? 'WHERE course = ?' : ''} ORDER BY course, at`, ...(course ? [course] : [])),

    /**
     * One more run of a step. A step once done stays done. `repeat` is how many clean runs in a row the step needs:
     * until then it comes back at once, later after 1, 3, 7, 21 and 60 days.
     */
    saveCourseProgress({ course, lesson, step, done, mistakes = 0, repeat = 1 }, now = Date.now()) {
      const old = all('SELECT done, streak, due FROM course_progress WHERE course = ? AND step = ?', course, step)[0];
      const learnt = old ? old.streak - repeat : -1;
      // Extra runs before the time is up are welcome but do not push the next repetition further away.
      const early = learnt >= 0 && now < old.due;
      const streak = mistakes ? 0 : (old?.streak ?? 0) + (early ? 0 : 1);
      const level = streak - repeat;
      const due = early && !mistakes ? old.due : level < 0 ? now : now + intervals[Math.min(level, intervals.length - 1)] * DAY;
      const complete = (done ?? level >= 0) || old?.done ? 1 : 0;
      run(
        `INSERT INTO course_progress (course, lesson, step, done, tries, mistakes, streak, at, due, failed) VALUES (?, ?, ?, ?, 1, ?, ?, ?, ?, ?) ON CONFLICT (course, step) DO UPDATE SET
           lesson = excluded.lesson, done = excluded.done, tries = tries + 1, mistakes = excluded.mistakes,
           streak = excluded.streak, at = excluded.at, due = excluded.due, failed = failed + excluded.failed`,
        course, lesson, step, complete, mistakes, streak, now, due, mistakes ? 1 : 0,
      );
      return all('SELECT * FROM course_progress WHERE course = ? AND step = ?', course, step)[0];
    },

    /**
     * Forgets the runs of the given steps, of whole courses, or with `all` of every course. Games, puzzles and
     * the statistics of mistakes stay. The answer has the forgotten rows, so that the player can take it back.
     */
    resetCourseProgress({ items, all: everything }) {
      if (everything === true) return { rows: all('DELETE FROM course_progress RETURNING *') };
      if (!Array.isArray(items) || !items.every((item) => typeof item?.course === 'string' && (item.steps === undefined || Array.isArray(item.steps)))) {
        throw new RequestError('Нужно all: true или items: список {course, steps}');
      }
      return {
        rows: items.flatMap(({ course, steps }) => (steps
          ? all('DELETE FROM course_progress WHERE course = ? AND step IN (SELECT value FROM json_each(?)) RETURNING *', course, JSON.stringify(steps))
          : all('DELETE FROM course_progress WHERE course = ? RETURNING *', course))),
      };
    },

    restoreCourseProgress({ rows }) {
      const texts = ['course', 'lesson', 'step'];
      const numbers = ['done', 'tries', 'mistakes', 'streak', 'at', 'due', 'failed'];
      if (!Array.isArray(rows) || !rows.every((row) => texts.every((key) => typeof row?.[key] === 'string') && numbers.every((key) => Number.isInteger(row[key])))) {
        throw new RequestError('Нужно поле rows: строки из ответа на сброс');
      }
      run(
        `INSERT OR REPLACE INTO course_progress (${[...texts, ...numbers].join(', ')})
         SELECT ${[...texts, ...numbers].map((key) => `value ->> '${key}'`).join(', ')} FROM json_each(?)`,
        JSON.stringify(rows),
      );
      return {};
    },

    /** What the player removed: a course, or one lesson of it. The files stay, because built-in courses come back with every update. */
    removedCourses: () => all('SELECT * FROM course_removed ORDER BY at DESC, course, lesson'),
    saveRemovedCourses({ items, removed }, now = Date.now()) {
      if (typeof removed !== 'boolean' || !Array.isArray(items) || !items.every((item) => typeof item?.course === 'string' && ['string', 'undefined'].includes(typeof item.lesson))) {
        throw new RequestError('Нужны removed и items: список {course, lesson}');
      }
      for (const { course, lesson = '' } of items) {
        if (removed) run('INSERT OR IGNORE INTO course_removed VALUES (?, ?, ?)', course, lesson, now);
        else run('DELETE FROM course_removed WHERE course = ? AND lesson = ?', course, lesson);
      }
      return {};
    },

    /** The player's own categories; a course without a row keeps the tags it came with. */
    categories: () => Object.fromEntries(all('SELECT * FROM course_categories').map(({ course, names }) => [course, JSON.parse(names)])),
    saveCategories({ course, names }) {
      if (typeof course !== 'string' || !Array.isArray(names) || !names.every((name) => typeof name === 'string' && name.length <= 40)) {
        throw new RequestError('Нужны course и names: список названий до 40 символов');
      }
      run('INSERT INTO course_categories VALUES (?, ?) ON CONFLICT (course) DO UPDATE SET names = excluded.names', course, JSON.stringify([...new Set(names)]));
      return { names };
    },

    /** Positions and steps of lessons to come back to, the newest first. The format is in src/lib/bookmark.ts. */
    bookmarks: () => all('SELECT * FROM bookmarks ORDER BY at DESC, id').map(({ place, tags, ...row }) => ({ ...row, tags: JSON.parse(tags), ...(place && { place: JSON.parse(place) }) })),
    /** Adds a bookmark; of a known one the title and the tags change. */
    saveBookmark({ id, title, fen, side, at, place, tags = [] }) {
      const texts = [id, title, fen, ...(place ? [place.course, place.lesson, place.step] : [])];
      const tagged = Array.isArray(tags) && tags.every((tag) => typeof tag === 'string' && tag && tag.length <= 40);
      if (!tagged || !texts.every((text) => typeof text === 'string' && text) || title.length > 80 || !['white', 'black'].includes(side) || !Number.isInteger(at)) {
        throw new RequestError('Нужны id, title до 80 символов, fen, side: white или black, at, tags: список до 40 символов, а для раздела урока place: {course, lesson, step}');
      }
      run(
        'INSERT INTO bookmarks (id, title, fen, side, at, place, tags) VALUES (?, ?, ?, ?, ?, ?, ?) ON CONFLICT (id) DO UPDATE SET title = excluded.title, tags = excluded.tags',
        id, title, fen, side, at, place ? JSON.stringify(place) : null, JSON.stringify([...new Set(tags)]),
      );
      return {};
    },
    removeBookmark({ id }) {
      if (typeof id !== 'string') throw new RequestError('Нужно поле id');
      return { removed: Number(run('DELETE FROM bookmarks WHERE id = ?', id).changes) };
    },

    /** The conversation with Claude. Only the player clears it. */
    chat: {
      all: () => all('SELECT message FROM chat ORDER BY id').map(({ message }) => JSON.parse(message)),
      put: (message) => void run('INSERT INTO chat VALUES (?, ?) ON CONFLICT (id) DO UPDATE SET message = excluded.message', message.id, JSON.stringify(message)),
      /** Everything before this id. */
      forget: (id) => void run('DELETE FROM chat WHERE id < ?', id),
      drop: (id) => void run('DELETE FROM chat WHERE id = ?', id),
      clear: () => void run('DELETE FROM chat'),
    },

    /** A set of pieces the player loaded: twelve pictures as data addresses. */
    savePieces({ files }) {
      const rows = PIECES.map((piece) => {
        const [, type, data] = /^data:(image\/(?:svg\+xml|png|webp));base64,([\w+/=]+)$/.exec(files?.[piece] ?? '') ?? [];
        if (!data) throw new RequestError(`Нужна картинка ${piece}: SVG, PNG или WebP`);
        return [piece, type, Buffer.from(data, 'base64')];
      });
      const id = `own-${randomUUID()}`;
      db.exec('BEGIN');
      for (const row of rows) run('INSERT INTO own_pieces VALUES (?, ?, ?, ?)', id, ...row);
      db.exec('COMMIT');
      return { id };
    },
    piece: ({ id, piece }) => all('SELECT type, data FROM own_pieces WHERE id = ? AND piece = ?', id, piece)[0],
    removePieces({ id }) {
      if (typeof id !== 'string') throw new RequestError('Нужно поле id');
      return { removed: Number(run('DELETE FROM own_pieces WHERE id = ?', id).changes) };
    },

    /** What the player left open: the same game goes on from another device. */
    state: () => Object.fromEntries(all('SELECT * FROM state').map(({ key, value, version }) => [key, { value: JSON.parse(value), version }])),

    saveState(key, { value }) {
      if (!STATE_KEYS.includes(key)) throw new RequestError('Такое состояние не хранится');
      if (value === undefined) throw new RequestError('Нужно поле value');
      return all(
        `INSERT INTO state VALUES (?, ?, 1)
         ON CONFLICT (key) DO UPDATE SET value = excluded.value, version = version + 1 RETURNING version`,
        key, JSON.stringify(value),
      )[0];
    },

    /** How the player answered in the given positions without hints: the last five times. */
    answers({ keys }) {
      const result = {};
      for (const key of keys) {
        const [row] = all(
          `SELECT count(*) AS count, avg(loss) AS averageLoss FROM
           (SELECT loss FROM moves WHERE key = ? AND assisted = 0 AND loss IS NOT NULL ORDER BY id DESC LIMIT 5)`,
          key,
        );
        if (row.count) result[key] = { ...row };
      }
      return result;
    },
  };
}
