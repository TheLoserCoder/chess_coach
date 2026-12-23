import { useCallback, useEffect, useState } from 'react';
import type { MoveRow } from '../lib/report';
import { analyst } from './analyst';
import { api } from './api';

/** The player's judged moves and how much of the queue is done; follows the analyst while it works. */
export function useMoves() {
  const [rows, setRows] = useState<MoveRow[] | null>(null);
  const [progress, setProgress] = useState({ total: 0, done: 0 });
  const [error, setError] = useState('');
  const refresh = useCallback(async () => {
    try {
      const [moves, state] = await Promise.all([api.moves(), api.progress()]);
      setRows(moves);
      setProgress(state);
      setError('');
    } catch (reason) {
      setError((reason as Error).message);
    }
  }, []);
  useEffect(() => {
    void refresh();
    return analyst.subscribe(() => void refresh());
  }, [refresh]);
  return { rows, progress, error, refresh };
}
