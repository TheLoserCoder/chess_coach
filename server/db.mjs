import { mkdirSync } from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { RequestError } from './chess.mjs';

const DAY = 86_400_000;
/** Days until a solved position comes back. */
const intervals = [1, 3, 7, 21, 60];

/** The player's puzzle rating before the first puzzle, if the settings name none. */
const FIRST_RATING = 1100;

const STATE_KEYS = ['tree', 'game', 'sandbox', 'settings', 'nick', 'places', 'match', 'network'];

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
    PRIMARY KEY (course, step)
  );
  CREATE TABLE IF NOT EXISTS course_categories (course TEXT PRIMARY KEY, names TEXT NOT NULL);
  CREATE TABLE IF NOT EXISTS puzzle_runs (
    id INTEGER PRIMARY KEY, puzzle TEXT NOT NULL, rating INTEGER, opening TEXT, solved INTEGER NOT NULL, at INTEGER NOT NULL
  );
  CREATE TABLE IF NOT EXISTS state (key TEXT PRIMARY KEY, value TEXT NOT NULL, version INTEGER NOT NULL);
  CREATE INDEX IF NOT EXISTS moves_key ON moves (key);
  CREATE INDEX IF NOT EXISTS moves_pending ON moves (id) WHERE loss IS NULL;
`;

export function openDatabase(file) {
  if (file !== ':memory:') mkdirSync(path.dirname(file), { recursive: true });
  const db = new DatabaseSync(file);
  db.exec(schema);
  const all = (sql, ...args) => db.prepare(sql).all(...args);
  const run = (sql, ...args) => db.prepare(sql).run(...args);
  // Columns that came later: a database made earlier gets them here.
  if (!all('PRAGMA table_info(games)').some(({ name }) => name === 'clock')) db.exec('ALTER TABLE games ADD COLUMN clock TEXT');

  return {
    close: () => db.close(),

    /** Adds a game or new moves of a known one. The first answer in a position counts, not a replay. */
    addGame({ game, moves }) {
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
              'INSERT OR IGNORE INTO moves (gameId, key, fen, uci, san, after, assisted) VALUES (?, ?, ?, ?, ?, ?, ?)',
              game.id, key, move.fen, move.uci, move.san, move.after, move.assisted ? 1 : 0,
            ).changes,
          );
        }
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
           FROM games g JOIN moves m ON m.gameId = g.id GROUP BY g.id ORDER BY g.playedAt DESC`),

    gameMoves: (id) => all('SELECT fen, uci FROM moves WHERE gameId = ? ORDER BY id', id),

    progress: () => all('SELECT count(*) AS total, count(loss) AS done FROM moves')[0],

    /** Fresh games first: they matter more to the player. */
    pending: () =>
      all(`SELECT m.id, m.fen, m.uci, m.after FROM moves m JOIN games g ON g.id = m.gameId
           WHERE m.loss IS NULL ORDER BY g.playedAt DESC, m.id LIMIT 20`),

    saveVerdict({ id, loss, kind, phase, best, bestLine, replyLine }, now = Date.now()) {
      run(
        'UPDATE moves SET loss = ?, kind = ?, phase = ?, best = ?, bestLine = ?, replyLine = ?, due = ? WHERE id = ? AND loss IS NULL',
        loss, kind, phase, best, bestLine, replyLine, kind ? now : null, id,
      );
      return {};
    },

    moves: () =>
      all(`SELECT m.id, m.gameId, g.playedAt, m.fen, m.uci, m.san, m.loss, m.kind, m.phase, m.best, m.bestLine, m.replyLine, m.solved
           FROM moves m JOIN games g ON g.id = m.gameId WHERE m.loss IS NOT NULL ORDER BY g.playedAt, m.id`),

    /** Next own mistake to solve, the most costly first. */
    training: ({ kind }, now = Date.now()) => {
      const filter = kind ? 'AND kind = ?' : '';
      const args = kind ? [now, kind] : [now];
      return {
        left: all(`SELECT count(DISTINCT key) AS n FROM moves WHERE due <= ? ${filter}`, ...args)[0].n,
        move:
          all(
            `SELECT id, fen, uci, san, loss, kind, best, bestLine, replyLine FROM moves WHERE due <= ? ${filter} ORDER BY loss DESC, id LIMIT 1`,
            ...args,
          )[0] ?? null,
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
        `INSERT INTO course_progress VALUES (?, ?, ?, ?, 1, ?, ?, ?, ?) ON CONFLICT (course, step) DO UPDATE SET
           lesson = excluded.lesson, done = excluded.done, tries = tries + 1, mistakes = excluded.mistakes,
           streak = excluded.streak, at = excluded.at, due = excluded.due`,
        course, lesson, step, complete, mistakes, streak, now, due,
      );
      return all('SELECT * FROM course_progress WHERE course = ? AND step = ?', course, step)[0];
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
