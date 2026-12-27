// Counts the statistics in a thread of its own: with thousands of games it takes seconds, and meanwhile the
// server must go on answering. The counting itself is in stats.mjs.
import { DatabaseSync } from 'node:sqlite';
import { isMainThread, parentPort, Worker, workerData } from 'node:worker_threads';
import { RequestError } from './chess.mjs';
import { judgedMoves } from './db.mjs';
import { moves, report } from './stats.mjs';

/** All moves of a player take much memory, so they are let go when nobody asks. */
const FORGET_AFTER = 30_000;

if (!isMainThread && workerData?.statistics) {
  const db = new DatabaseSync(workerData.statistics, { readOnly: true });
  const count = { report, moves };
  let version;
  let rows;
  let answers = new Map();
  let timer;
  parentPort.on('message', ({ id, what, query }) => {
    clearTimeout(timer);
    try {
      // It changes with every write of another connection, and the server writes through another one.
      const now = db.prepare('PRAGMA data_version').get().data_version;
      if (now !== version) {
        version = now;
        rows = undefined;
        answers = new Map();
      }
      const key = JSON.stringify([what, query]);
      if (!answers.has(key)) answers.set(key, count[what](rows ??= judgedMoves(db), query));
      parentPort.postMessage({ id, answer: answers.get(key) });
    } catch (error) {
      parentPort.postMessage({ id, error: { message: error.message, status: error.status, details: error.details } });
    }
    timer = setTimeout(() => {
      rows = undefined;
      answers = new Map();
    }, FORGET_AFTER);
  });
}

/** `report` and `moves` of stats.mjs for the database in `file`. The file must exist. */
export function openStatistics(file) {
  let worker;
  let last = 0;
  const waiting = new Map();
  const start = () => {
    const own = new Worker(new URL(import.meta.url), { workerData: { statistics: file } });
    own.unref();
    own.on('message', ({ id, answer, error }) => {
      const { resolve, reject } = waiting.get(id);
      waiting.delete(id);
      if (!waiting.size) own.unref();
      if (error) reject(new RequestError(error.message, error.status, error.details));
      else resolve(answer);
    });
    // The next question starts a new one.
    own.on('error', (error) => {
      worker = undefined;
      for (const { reject } of waiting.values()) reject(error);
      waiting.clear();
    });
    return own;
  };
  const ask = (what) => (query = {}) => new Promise((resolve, reject) => {
    worker ??= start();
    worker.ref();
    const id = last++;
    waiting.set(id, { resolve, reject });
    worker.postMessage({ id, what, query });
  });
  return { report: ask('report'), moves: ask('moves'), close: () => worker?.terminate() };
}
