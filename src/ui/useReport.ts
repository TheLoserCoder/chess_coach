import { useEffect } from 'react';
import type { StatsQuery } from '../lib/report';
import { api } from './api';
import { useLoaded } from './useLoaded';

const AGAIN_IN = 3000;
/** With thousands of games the counting takes seconds. Then it is asked for less often and most of the time is left for the engine. */
const PAUSE = 5;

/** The statistics for a filter and how many moves still wait for the engine; follows the work while it goes on. */
export function useReport(query: StatsQuery = {}) {
  const { data, stale, error, refresh } = useLoaded(`stats ${new URLSearchParams(query)}`, async () => {
    const start = performance.now();
    const [report, { total, done }] = await Promise.all([api.stats(query), api.progress()]);
    return { report, waiting: total - done, took: performance.now() - start };
  });
  useEffect(() => {
    if (!data?.waiting || stale) return;
    const timer = window.setTimeout(refresh, Math.max(AGAIN_IN, PAUSE * data.took));
    return () => window.clearTimeout(timer);
  }, [data, stale, refresh]);
  return { report: data?.report ?? null, waiting: data?.waiting ?? 0, stale, error };
}
