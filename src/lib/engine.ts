import { Chess } from 'chess.js';
import { parseInfo, type Analysis, type Line } from './uci';

/** `native` is the ordinary program on the computer, the other two run in the browser. */
export type EngineKind = 'native' | 'full' | 'lite';

export interface Limits {
  depth: number;
  lines: number;
}

/** Where an engine runs makes no difference to those who ask it. */
export interface Searcher {
  readonly kind: EngineKind;
  readonly threads: number;
  /** Resolves with the deepest result; when aborted, with whatever was found, or null. */
  analyse(fen: string, limits: Limits, signal: AbortSignal, onUpdate?: (analysis: Analysis) => void): Promise<Analysis | null>;
  close(): void;
}

const START_TIMEOUT = 60_000;

/** Puts the engine's lines together. A depth counts only as a whole: halfway through, two ranks can hold the same move. */
export function collector(fen: string, lines: number, onUpdate: (analysis: Analysis) => void) {
  const white = fen.split(' ')[1] === 'w';
  const expected = Math.min(lines, new Chess(fen).moves().length);
  let incoming = new Map<number, Line>();
  const collected = {
    complete: null as Analysis | null,
    read(text: string) {
      const line = parseInfo(text, white);
      if (!line) return;
      if (line.depth !== incoming.values().next().value?.depth) incoming = new Map();
      incoming.set(line.rank, line);
      if (incoming.size < expected) return;
      collected.complete = { fen, depth: line.depth, lines: [...incoming.values()].sort((a, b) => a.rank - b.rank) };
      onUpdate(collected.complete);
    },
  };
  return collected;
}

/** Stockfish in a Web Worker. Searches run one at a time; a new one waits for the old to stop. */
export class Engine implements Searcher {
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

  static async start(kind: Exclude<EngineKind, 'native'>, maxThreads = 8): Promise<Engine> {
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

  analyse(fen: string, limits: Limits, signal: AbortSignal, onUpdate?: (analysis: Analysis) => void): Promise<Analysis | null> {
    const run = this.queue.then(() => (signal.aborted ? null : this.search(fen, limits, signal, onUpdate)));
    this.queue = run.catch(() => undefined);
    return run;
  }

  private search(fen: string, limits: Limits, signal: AbortSignal, onUpdate?: (analysis: Analysis) => void) {
    return new Promise<Analysis | null>((resolve, reject) => {
      if (this.failure) return reject(this.failure);
      const found = collector(fen, limits.lines, (analysis) => !signal.aborted && onUpdate?.(analysis));
      const stop = () => this.send('stop');
      const cleanUp = () => {
        signal.removeEventListener('abort', stop);
        this.listener = null;
        this.onFailure = null;
      };
      this.listener = (text) => {
        if (text.startsWith('bestmove')) {
          cleanUp();
          resolve(found.complete);
          return;
        }
        found.read(text);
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

/** The Stockfish program on the computer where the trainer runs, reached through its server. */
export class NativeEngine implements Searcher {
  readonly kind = 'native';

  private constructor(
    private address: string,
    readonly threads: number,
  ) {}

  static async start(): Promise<NativeEngine> {
    const id = Array.from(crypto.getRandomValues(new Uint8Array(8)), (byte) => byte.toString(16).padStart(2, '0')).join('');
    const address = `/api/engine/pages/${id}`;
    const response = await fetch(address, { method: 'POST', signal: AbortSignal.timeout(START_TIMEOUT) });
    if (!response.ok) throw new Error('Движок на компьютере не запустился');
    return new NativeEngine(address, (await response.json()).threads);
  }

  async analyse(fen: string, limits: Limits, signal: AbortSignal, onUpdate?: (analysis: Analysis) => void): Promise<Analysis | null> {
    const found = collector(fen, limits.lines, (analysis) => !signal.aborted && onUpdate?.(analysis));
    try {
      const response = await fetch(`${this.address}/search`, { method: 'POST', body: JSON.stringify({ fen, ...limits }), signal });
      if (!response.ok || !response.body) throw new Error('Движок на компьютере не отвечает');
      const reader = response.body.pipeThrough(new TextDecoderStream()).getReader();
      let rest = '';
      for (;;) {
        const { done, value } = await reader.read();
        if (done) throw new Error('Движок на компьютере остановился');
        const texts = (rest + value).split('\n');
        rest = texts.pop()!;
        for (const text of texts) {
          if (text.startsWith('bestmove')) return found.complete;
          found.read(text);
        }
      }
    } catch (error) {
      if (signal.aborted) return found.complete;
      throw error;
    }
  }

  /** The server stops an engine that nobody asks. */
  close(): void {}
}
