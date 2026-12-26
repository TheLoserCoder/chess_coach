import { Engine, NativeEngine, type EngineKind, type Searcher } from '../lib/engine';
import type { Analysis } from '../lib/uci';

export type EngineChoice = Exclude<EngineKind, 'native'> | 'auto';

/** One engine for all screens, with everything it has found so far. */
export interface SharedEngine {
  engine: Searcher;
  known: Map<string, Analysis>;
}

/** An engine nobody looks at still holds over 100 MB in the browser. */
const KEEP = 5 * 60_000;

let shared: { choice: EngineChoice; running: Promise<SharedEngine>; engine?: Searcher } | null = null;
let users = 0;
let timer: ReturnType<typeof setTimeout> | undefined;
/** The program on the computer let the page down, so the browser's engine takes over until the next try. */
let nativeFailed = false;

async function start(choice: EngineChoice): Promise<Searcher> {
  const phone = matchMedia('(pointer: coarse)').matches;
  if (choice === 'lite' || (choice === 'auto' && phone)) return Engine.start('lite');
  if (!nativeFailed) {
    try {
      return await NativeEngine.start();
    } catch {
      // Not downloaded yet, or this system has none.
    }
  }
  if (choice === 'auto' && !globalThis.crossOriginIsolated) return Engine.start('lite');
  return Engine.start('full').catch(() => Engine.start('lite'));
}

function drop() {
  const old = shared;
  shared = null;
  old?.running.then(({ engine }) => engine.close(), () => {});
}

/** Takes the engine for a screen. Every call needs its own `releaseEngine`. */
export function takeEngine(choice: EngineChoice): Promise<SharedEngine> {
  users++;
  clearTimeout(timer);
  if (shared?.choice !== choice) {
    drop();
    const running = start(choice).then((engine) => ({ engine, known: new Map() }));
    const mine: NonNullable<typeof shared> = (shared = { choice, running });
    running.then(({ engine }) => (mine.engine = engine), () => {
      if (shared === mine) shared = null;
    });
  }
  return shared!.running;
}

export function releaseEngine(): void {
  if (--users === 0) timer = setTimeout(drop, KEEP);
}

/** After a failure the next `takeEngine` starts a new one. Returns whether there is another kind to try. */
export function discardEngine({ engine }: SharedEngine): boolean {
  if (engine.kind === 'native') nativeFailed = true;
  if (shared?.engine === engine) drop();
  return engine.kind === 'native';
}

/** The player asked to try again, so the program on the computer gets another chance too. */
export function forgetFailure(): void {
  nativeFailed = false;
}
