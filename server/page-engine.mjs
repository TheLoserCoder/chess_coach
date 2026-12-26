// Stockfish for the pages of the trainer: the page sends a position and reads the engine's own lines as they come.
import os from 'node:os';
import { readFen, RequestError } from './chess.mjs';
import { nativeEngine } from './native.mjs';
import { startEngine } from './stockfish.mjs';

/** Long enough to think over a move without a new start of the engine. */
const IDLE = 10 * 60_000;
/** Windows and devices that may each have a process of their own. */
const PAGES = 3;
// More than eight threads bring almost nothing, and the interface and Maia need cores too.
const threads = Math.min(Number(process.env.COACH_THREADS) || Infinity, 8, Math.max(1, Math.floor(os.availableParallelism() / 2)));

/** The latest used page is the last one. */
const pages = new Map();

function close(id) {
  const page = pages.get(id);
  if (!page) return;
  pages.delete(id);
  clearTimeout(page.idle);
  page.engine.child.kill();
}

function open(id) {
  let page = pages.get(id);
  if (!page) {
    const program = nativeEngine();
    if (!program) throw new RequestError('Программы Stockfish на компьютере ещё нет', 404);
    const engine = startEngine({ threads });
    page = { engine, queue: Promise.resolve(), waiting: 0, idle: undefined };
    const gone = () => pages.get(id) === page && close(id);
    engine.child.on('error', gone).on('exit', gone);
  }
  pages.delete(id);
  pages.set(id, page);
  for (const [other, { waiting }] of pages) if (pages.size > PAGES && other !== id && !waiting) close(other);
  clearTimeout(page.idle);
  page.idle = setTimeout(() => !page.waiting && close(id), IDLE);
  page.idle.unref();
  return page;
}

/** Starts the engine of a page ahead of the first question. */
export async function preparePage(id) {
  const { engine } = open(id);
  await engine.ready;
  return { threads };
}

const whole = (value, low, high) => Math.min(high, Math.max(low, Math.trunc(Number(value)) || low));

/** Searches until the depth is reached or the page hangs up. One search of a page at a time. */
export async function searchForPage(id, { fen, depth, lines }, res) {
  const position = readFen(fen).fen();
  const limits = [whole(lines, 1, 20), whole(depth, 1, 40)];
  const page = open(id);
  const { engine } = page;
  let left = false;
  let hangUp = () => {};
  res.on('close', () => {
    left = true;
    hangUp();
  });
  page.waiting++;
  const run = page.queue.then(() => {
    if (engine.gone) throw engine.gone;
    if (left) return;
    return new Promise((resolve, reject) => {
      engine.fail = reject;
      engine.listener = (line) => {
        if (line.startsWith('bestmove')) return resolve();
        if (left || !/ pv /.test(line)) return;
        if (!res.headersSent) res.writeHead(200, { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' });
        res.write(`${line}\n`);
      };
      hangUp = () => engine.child.stdin.write('stop\n');
      engine.child.stdin.write(`setoption name MultiPV value ${limits[0]}\nposition fen ${position}\ngo depth ${limits[1]}\n`);
    }).finally(() => {
      hangUp = () => {};
      engine.listener = engine.fail = null;
    });
  });
  page.queue = run.catch(() => {});
  try {
    await run;
    // The last line tells a whole answer from one that broke off.
    if (!left) res.end('bestmove\n');
  } catch (error) {
    if (!res.headersSent) throw error;
    res.destroy();
  } finally {
    page.waiting--;
  }
}
