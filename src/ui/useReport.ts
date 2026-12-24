import { useEffect, useState } from 'react';
import type { Report, StatsQuery } from '../lib/report';
import { api } from './api';

const AGAIN_IN = 3000;

/** The statistics for a filter and how many moves still wait for the engine; follows the work while it goes on. */
export function useReport(query: StatsQuery = {}) {
  const [report, setReport] = useState<Report | null>(null);
  const [waiting, setWaiting] = useState(0);
  const [error, setError] = useState('');
  const key = JSON.stringify(query);
  useEffect(() => {
    let timer: number;
    let closed = false;
    const load = async () => {
      try {
        const [answer, { total, done }] = await Promise.all([api.stats(JSON.parse(key)), api.progress()]);
        if (closed) return;
        setReport(answer);
        setWaiting(total - done);
        setError('');
        if (done < total) timer = window.setTimeout(load, AGAIN_IN);
      } catch (reason) {
        if (!closed) setError((reason as Error).message);
      }
    };
    void load();
    return () => {
      closed = true;
      window.clearTimeout(timer);
    };
  }, [key]);
  return { report, waiting, error };
}
