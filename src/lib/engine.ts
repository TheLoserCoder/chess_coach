import { Chess } from 'chess.js';
import { parseInfo, type Analysis, type Line } from './uci';

export type EngineKind = 'full' | 'lite';

export interface Limits {
  depth: number;
  lines: number;
}

const START_TIMEOUT = 60_000;

/** Stockfish in a Web Worker. Searches run one at a time; a new one waits for the old to stop. */
export class Engine {
  private queue: Promise<unknown> = Promise.resolve();
  private listener: ((text: string) => void) | null = null;
  private failure: Error | null = null;
  private onFailure: ((error: Error) => void) | null = null;

  private constructor(
    private worker: Worker,
    readonly kind: EngineKind,
    readonly threads: number,
  ) {
    worker.onmessage = (event) => {
      for (const text of String(event.data).split('\n')) this.listener?.(text);
    };
    worker.onerror = (event) => {
      this.failure = new Error(event.message || 'Движок остановился');
      this.onFailure?.(this.failure);
    };
  }

  static async start(kind: EngineKind, maxThreads = 8): Promise<Engine> {
    const isolated = globalThis.crossOriginIsolated === true;
    const file = `stockfish-19${kind === 'lite' ? '-lite' : ''}${isolated ? '' : '-single'}.js`;
    // Leave cores free for the interface and, later, for Maia.
    const threads = isolated ? Math.min(maxThreads, Math.max(1, Math.floor((navigator.hardwareConcurrency || 2) / 2))) : 1;
    const engine = new Engine(new Worker(`/engine/${file}`), kind, threads);
    try {
      await engine.command('uci', 'uciok');
      if (threads > 1) engine.send(`setoption name Threads value ${threads}`);
      engine.send(`setoption name Hash value ${kind === 'full' ? 128 : 32}`);
      await engine.command('isready', 'readyok');
    } catch (error) {
      engine.close();
      throw error;
    }
    return engine;
  }

  close(): void {
    this.worker.terminate();
  }

  private send(text: string): void {
    this.worker.postMessage(text);
  }

  private command(text: string, reply: string): Promise<void> {
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => finish(new Error('Движок не отвечает')), START_TIMEOUT);
      const finish = (error?: Error) => {
        clearTimeout(timer);
        this.listener = null;
        this.onFailure = null;
        if (error) reject(error);
        else resolve();
      };
      this.listener = (line) => line.startsWith(reply) && finish();
      this.onFailure = finish;
      this.send(text);
    });
  }

  /** Resolves with the deepest result; when aborted, with whatever was found, or null. */
  analyse(fen: string, limits: Limits, signal: AbortSignal, onUpdate?: (analysis: Analysis) => void): Promise<Analysis | null> {
    const run = this.queue.then(() => (signal.aborted ? null : this.search(fen, limits, signal, onUpdate)));
    this.queue = run.catch(() => undefined);
    return run;
  }

  private search(fen: string, limits: Limits, signal: AbortSignal, onUpdate?: (analysis: Analysis) => void) {
    return new Promise<Analysis | null>((resolve, reject) => {
      if (this.failure) return reject(this.failure);
      const white = fen.split(' ')[1] === 'w';
      const expected = Math.min(limits.lines, new Chess(fen).moves().length);
      let incoming = new Map<number, Line>();
      let complete: Analysis | null = null;
      const stop = () => this.send('stop');
      const cleanUp = () => {
        signal.removeEventListener('abort', stop);
        this.listener = null;
        this.onFailure = null;
      };
      this.listener = (text) => {
        if (text.startsWith('bestmove')) {
          cleanUp();
          resolve(complete);
          return;
        }
        const line = parseInfo(text, white);
        if (!line) return;
        // A depth counts only as a whole: halfway through, two ranks can hold the same move.
        if (line.depth !== incoming.values().next().value?.depth) incoming = new Map();
        incoming.set(line.rank, line);
        if (incoming.size < expected) return;
        complete = { fen, depth: line.depth, lines: [...incoming.values()].sort((a, b) => a.rank - b.rank) };
        if (!signal.aborted) onUpdate?.(complete);
      };
      this.onFailure = (error) => {
        cleanUp();
        reject(error);
      };
      signal.addEventListener('abort', stop);
      this.send(`setoption name MultiPV value ${limits.lines}`);
      this.send(`position fen ${fen}`);
      this.send(`go depth ${limits.depth}`);
    });
  }
}
