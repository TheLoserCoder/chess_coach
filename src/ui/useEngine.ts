import { useCallback, useEffect, useState } from 'react';
import type { EngineKind } from '../lib/engine';
import { finalScore } from '../lib/review';
import type { Analysis } from '../lib/uci';
import { discardEngine, forgetFailure, releaseEngine, takeEngine, type EngineChoice, type SharedEngine } from './shared-engine';

export const REVIEW_DEPTH = 14;
const LINES = 3;
const TARGET_DEPTH: Record<EngineKind, number> = { native: 22, full: 22, lite: 20 };
/** The first plies flicker and say nothing useful. */
const SHOWN_DEPTH = 6;
const CACHE_LIMIT = 500;
/** Lines and arrows change at most this often, in milliseconds, or they flicker. */
const REDRAW_EVERY = 250;

export type EngineStatus = { state: 'loading' } | { state: 'ready'; kind: EngineKind; threads: number } | { state: 'error'; message: string };

/** Without a `choice` the engine is off. Analyses the shown position, if there is one to analyse: a quick look at it first, then the same at the earlier ones that the review of a move needs, then the shown one in depth. */
export function useEngine(choice: EngineChoice | null, fen: string | null, reviewFens: string[]) {
  const [shared, setShared] = useState<SharedEngine | null>(null);
  const [status, setStatus] = useState<EngineStatus>({ state: 'loading' });
  const [attempt, setAttempt] = useState(0);
  const [, redraw] = useState(0);

  useEffect(() => {
    if (!choice) return;
    let cancelled = false;
    setStatus({ state: 'loading' });
    setShared(null);
    takeEngine(choice).then(
      (current) => {
        if (cancelled) return;
        setShared(current);
        setStatus({ state: 'ready', kind: current.engine.kind, threads: current.engine.threads });
      },
      (error) => !cancelled && setStatus({ state: 'error', message: error instanceof Error ? error.message : String(error) }),
    );
    return () => {
      cancelled = true;
      releaseEngine();
    };
  }, [choice, attempt]);

  const needed = reviewFens.join('|');
  useEffect(() => {
    if (!shared) return;
    const { engine, known: cache } = shared;
    const abort = new AbortController();
    let drawn = 0;
    const store = (analysis: Analysis | null, final = false) => {
      if (!analysis || analysis.depth < SHOWN_DEPTH) return;
      const known = cache.get(analysis.fen);
      if (known && known.depth > analysis.depth) return;
      cache.delete(analysis.fen);
      cache.set(analysis.fen, analysis);
      if (cache.size > CACHE_LIMIT) cache.delete(cache.keys().next().value!);
      const now = performance.now();
      if (!final && known && now - drawn < REDRAW_EVERY) return;
      drawn = now;
      redraw((n) => n + 1);
    };
    const ensure = async (position: string, depth: number) => {
      if (abort.signal.aborted || finalScore(position)) return;
      if ((cache.get(position)?.depth ?? 0) >= depth) return;
      store(await engine.analyse(position, { depth, lines: LINES }, abort.signal, (update) => store(update)), true);
    };
    (async () => {
      try {
        if (fen) await ensure(fen, REVIEW_DEPTH);
        for (const position of needed.split('|').filter(Boolean)) await ensure(position, REVIEW_DEPTH);
        if (fen) await ensure(fen, TARGET_DEPTH[engine.kind]);
      } catch (error) {
        if (abort.signal.aborted) return;
        if (discardEngine(shared)) setAttempt((n) => n + 1);
        else setStatus({ state: 'error', message: error instanceof Error ? error.message : String(error) });
      }
    })();
    return () => abort.abort();
  }, [shared, fen, needed]);

  return {
    status,
    retry: useCallback(() => {
      forgetFailure();
      setAttempt((n) => n + 1);
    }, []),
    find: (position: string) => shared?.known.get(position),
  };
}
