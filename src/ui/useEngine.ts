import { useCallback, useEffect, useRef, useState } from 'react';
import { Engine, type EngineKind } from '../lib/engine';
import { finalScore } from '../lib/review';
import type { Analysis } from '../lib/uci';

export const REVIEW_DEPTH = 14;
const LINES = 3;
const TARGET_DEPTH: Record<EngineKind, number> = { full: 22, lite: 20 };
/** The first plies flicker and say nothing useful. */
const SHOWN_DEPTH = 6;
const CACHE_LIMIT = 500;
/** Lines and arrows change at most this often, in milliseconds, or they flicker. */
const REDRAW_EVERY = 250;

export type EngineStatus = { state: 'loading' } | { state: 'ready'; kind: EngineKind; threads: number } | { state: 'error'; message: string };

function pickKind(choice: EngineKind | 'auto'): EngineKind {
  if (choice !== 'auto') return choice;
  const phone = matchMedia('(pointer: coarse)').matches;
  return globalThis.crossOriginIsolated && !phone ? 'full' : 'lite';
}

/** Without a `choice` the engine is off. Analyses the shown position, if there is one to analyse; first, more briefly, the earlier ones that the review of a move needs. */
export function useEngine(choice: EngineKind | 'auto' | null, fen: string | null, reviewFens: string[]) {
  const [engine, setEngine] = useState<Engine | null>(null);
  const [status, setStatus] = useState<EngineStatus>({ state: 'loading' });
  const [attempt, setAttempt] = useState(0);
  const cache = useRef(new Map<string, Analysis>());
  const [, redraw] = useState(0);

  useEffect(() => {
    if (!choice) return;
    let current: Engine | null = null;
    let cancelled = false;
    setStatus({ state: 'loading' });
    setEngine(null);
    const kind = pickKind(choice);
    (async () => {
      try {
        current = await Engine.start(kind).catch((error) => {
          if (kind === 'lite' || cancelled) throw error;
          return Engine.start('lite');
        });
        if (cancelled) return current.close();
        cache.current.clear();
        setEngine(current);
        setStatus({ state: 'ready', kind: current.kind, threads: current.threads });
      } catch (error) {
        if (!cancelled) setStatus({ state: 'error', message: error instanceof Error ? error.message : String(error) });
      }
    })();
    return () => {
      cancelled = true;
      current?.close();
    };
  }, [choice, attempt]);

  const needed = reviewFens.join('|');
  useEffect(() => {
    if (!engine) return;
    const abort = new AbortController();
    let drawn = 0;
    const store = (analysis: Analysis | null, final = false) => {
      if (!analysis || analysis.depth < SHOWN_DEPTH) return;
      const known = cache.current.get(analysis.fen);
      if (known && known.depth > analysis.depth) return;
      cache.current.delete(analysis.fen);
      cache.current.set(analysis.fen, analysis);
      if (cache.current.size > CACHE_LIMIT) cache.current.delete(cache.current.keys().next().value!);
      const now = performance.now();
      if (!final && known && now - drawn < REDRAW_EVERY) return;
      drawn = now;
      redraw((n) => n + 1);
    };
    const ensure = async (position: string, depth: number) => {
      if (abort.signal.aborted || finalScore(position)) return;
      if ((cache.current.get(position)?.depth ?? 0) >= depth) return;
      store(await engine.analyse(position, { depth, lines: LINES }, abort.signal, (update) => store(update)), true);
    };
    (async () => {
      try {
        for (const position of needed.split('|').filter(Boolean)) await ensure(position, REVIEW_DEPTH);
        if (fen) await ensure(fen, TARGET_DEPTH[engine.kind]);
      } catch (error) {
        if (!abort.signal.aborted) setStatus({ state: 'error', message: error instanceof Error ? error.message : String(error) });
      }
    })();
    return () => abort.abort();
  }, [engine, fen, needed]);

  return {
    status,
    retry: useCallback(() => setAttempt((n) => n + 1), []),
    find: (position: string) => cache.current.get(position),
  };
}
