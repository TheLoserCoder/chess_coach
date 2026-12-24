import { useCallback, useEffect, useRef, useState } from 'react';

/** Answers of the server as they were last seen: a page that was open before is drawn from them at once. */
const kept = new Map<string, unknown>();

interface State<T> {
  key: string;
  data?: T;
  error: string;
}

/**
 * Data of a page under a key. Comes from memory first and is always asked for again.
 * After a change of the key the old data stays as `stale` until the new one is there, so that the page does not collapse.
 */
export function useLoaded<T>(key: string, load: () => Promise<T>) {
  const [state, setState] = useState<State<T>>({ key, data: kept.get(key) as T | undefined, error: '' });
  const now = useRef(key);
  const loader = useRef(load);
  loader.current = load;
  const refresh = useCallback(async () => {
    try {
      const data = await loader.current();
      kept.set(key, data);
      if (now.current === key) setState({ key, data, error: '' });
    } catch (reason) {
      if (now.current === key) setState((old) => ({ ...old, error: (reason as Error).message }));
    }
  }, [key]);
  useEffect(() => {
    now.current = key;
    void refresh();
    return () => {
      now.current = '';
    };
  }, [key, refresh]);
  const own = state.key === key ? state.data : (kept.get(key) as T | undefined);
  return { data: own ?? state.data, stale: own === undefined && state.data !== undefined, error: state.error, refresh };
}

const NAME = 'shapes';
function shapes(): Record<string, unknown> {
  try {
    return JSON.parse(localStorage.getItem(NAME) ?? '{}');
  } catch {
    return {};
  }
}

/**
 * What a block looked like last time: how many rows, how long the titles. A newly opened window draws the placeholder
 * of the same size, and nothing moves when the data comes.
 */
export function useShape<T>(key: string, actual: T | undefined, usual: T): T {
  const [last] = useState(() => (shapes()[key] as T | undefined) ?? usual);
  const text = actual === undefined ? undefined : JSON.stringify(actual);
  useEffect(() => {
    if (text === undefined) return;
    try {
      localStorage.setItem(NAME, JSON.stringify({ ...shapes(), [key]: JSON.parse(text) }));
    } catch {
      // Then the usual size is taken.
    }
  }, [key, text]);
  return actual ?? last;
}
