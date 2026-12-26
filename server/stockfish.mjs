// Stockfish for agents: they have no browser, so the server runs the engine in its own process.
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import { createInterface } from 'node:readline';
import { Chess } from 'chess.js';
import { readFen, toSan } from './chess.mjs';
import { nativeEngine } from './native.mjs';

const require = createRequire(import.meta.url);
const file = path.join(path.dirname(require.resolve('stockfish/package.json')), 'bin', 'stockfish-19.js');
const IDLE = 60_000;
const MAX_TIME = 30_000;
const CACHE = 5000;

/** White's winning chances in percent, the same formula as in src/lib/uci.ts. */
export function winPercent(score) {
  if ('mate' in score) return score.mate > 0 ? 100 : 0;
  return 50 + 50 * (2 / (1 + Math.exp(-0.00368208 * score.cp)) - 1);
}

const whole = (value, low, high, otherwise) => Math.min(high, Math.max(low, Math.trunc(Number(value)) || otherwise));

/** A running Stockfish: the ordinary program if it is there, otherwise the build for browsers. `ready` fails if it does not start. */
export function startEngine({ threads, background = false }) {
  const program = nativeEngine();
  const child = spawn(program ?? process.execPath, program ? [] : [file], { stdio: ['pipe', 'pipe', 'ignore'], windowsHide: true });
  const self = { child, listener: null, fail: null, ready: null, gone: null };
  if (background) {
    try {
      os.setPriority(child.pid, os.constants.priority.PRIORITY_LOW);
    } catch {
      // It works at the usual priority too.
    }
  }
  self.ready = new Promise((resolve, reject) => {
    createInterface({ input: child.stdout }).on('line', (line) => (line === 'readyok' ? resolve() : self.listener?.(line)));
    const stopped = () => {
      self.gone = new Error('Движок остановился');
      reject(self.gone);
      self.fail?.(self.gone);
    };
    child.on('error', stopped).on('exit', stopped);
  });
  self.ready.catch(() => {});
  child.stdin.on('error', () => {});
  child.stdin.write(`uci\nsetoption name Threads value ${threads}\nsetoption name Hash value 128\nisready\n`);
  return self;
}

/** One Stockfish process that starts when needed and stops when idle. A background one gives way to everything else. */
function createEngine({ threads, background = false }) {
  let engine = null;
  let idle;
  let queue = Promise.resolve();
  let waiting = 0;

  function start() {
    const self = startEngine({ threads, background });
    const gone = () => {
      if (engine === self) engine = null;
    };
    self.child.on('error', gone).on('exit', gone);
    return self;
  }

  function stop() {
    clearTimeout(idle);
    engine?.child.kill();
    engine = null;
  }

  function search(fen, depth, lines, only) {
    clearTimeout(idle);
    engine ??= start();
    const self = engine;
    return new Promise((resolve, reject) => {
      const sign = fen.split(' ')[1] === 'w' ? 1 : -1;
      const found = new Map();
      const timer = setTimeout(() => {
        self.child.kill();
        if (engine === self) engine = null;
        finish(reject, new Error('Движок не отвечает'));
      }, MAX_TIME * 2);
      const finish = (done, value) => {
        clearTimeout(timer);
        self.listener = self.fail = null;
        idle = setTimeout(stop, IDLE);
        idle.unref();
        done(value);
      };
      self.fail = (error) => finish(reject, error);
      self.listener = (line) => {
        if (line.startsWith('bestmove')) {
          // When time runs out in the middle of a depth, a move can stand in two places; the deeper one counts.
          const best = new Map();
          for (const item of [...found.values()].sort((a, b) => b.depth - a.depth || a.rank - b.rank)) if (!best.has(item.pv[0])) best.set(item.pv[0], item);
          return finish(resolve, [...best.values()].sort((a, b) => a.rank - b.rank));
        }
        const info = /^info depth (\d+) .*?multipv (\d+) score (cp|mate) (-?\d+) (?!lowerbound|upperbound).*? pv (.+)$/.exec(line);
        if (!info) return;
        const value = Number(info[4]) * sign;
        found.set(info[2], { rank: Number(info[2]), depth: Number(info[1]), score: { [info[3]]: value }, pv: info[5].trim().split(' ') });
      };
      const moves = only.length ? ` searchmoves ${only.join(' ')}` : '';
      self.child.stdin.write(`setoption name MultiPV value ${lines}\nposition fen ${fen}\ngo depth ${depth} movetime ${MAX_TIME}${moves}\n`);
    });
  }

  return {
    stop,
    /** Searches that are running or stand in line. */
    waiting: () => waiting,
    search(...what) {
      waiting++;
      const run = queue.then(() => search(...what)).finally(() => waiting--);
      queue = run.catch(() => {});
      return run;
    },
  };
}

/** Several engines side by side: checking one answer takes many separate searches. */
function createPool({ count, ...options }) {
  const engines = Array.from({ length: count }, () => createEngine(options));
  /** Answers by position, also those still being searched, so that nothing is searched twice. */
  const cache = new Map();

  /** Best lines in a position. `moves` (SAN) limits the search to these moves. Scores are always from White's side. */
  async function analyse({ fen, depth, lines, moves = [] }) {
    const chess = readFen(fen);
    const position = chess.fen();
    if (chess.isGameOver()) {
      const score = chess.isCheckmate() ? { mate: chess.turn() === 'w' ? -1 : 1 } : { cp: 0 };
      return { fen: position, over: true, depth: 0, lines: [{ san: [], uci: null, score, win: winPercent(score) }] };
    }
    const only = moves.map((san) => {
      try {
        return new Chess(position).move(san).lan;
      } catch {
        throw new Error(`Ход ${san} невозможен в этой позиции`);
      }
    });
    const limits = [whole(depth, 6, 24, 16), only.length || whole(lines, 1, 8, 1)];
    const key = JSON.stringify([position, ...limits, only]);
    const known = cache.get(key);
    if (known) return known;
    const engine = engines.reduce((best, other) => (other.waiting() < best.waiting() ? other : best));
    const answer = engine.search(position, ...limits, only).then((result) => {
      if (!result.length) throw new Error('Движок не дал ответа');
      return {
        fen: position,
        depth: result[0].depth,
        lines: result.map(({ score, pv }) => ({ san: toSan(position, pv.slice(0, 10)), uci: pv[0], score, win: Math.round(winPercent(score) * 10) / 10 })),
      };
    });
    if (cache.size >= CACHE) cache.delete(cache.keys().next().value);
    cache.set(key, answer);
    answer.catch(() => cache.delete(key));
    return answer;
  }

  return { analyse, stop: () => engines.forEach((engine) => engine.stop()) };
}

const cores = os.availableParallelism();
const limit = Number(process.env.COACH_THREADS) || Infinity;
// Leave cores for the player's own engine.
const main = createPool({ count: Math.min(3, Math.max(1, Math.floor(cores / 6))), threads: Math.min(limit, 4, Math.max(1, Math.floor(cores / 3))) });
export const { analyse, stop: stopEngine } = main;
/** For judging the player's moves, apart from the engine that agents and Claude wait for. */
export const { analyse: analyseQuietly, stop: stopQuietEngine } = createPool({ count: 1, threads: Math.min(limit, 2, Math.max(1, Math.floor(cores / 4))), background: true });
