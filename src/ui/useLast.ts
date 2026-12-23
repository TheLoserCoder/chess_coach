import { useRef } from 'react';

/** Keeps the last value while the next one is being computed, so that nothing on the page collapses. */
export function useLast<T>(value: T | undefined, scope: unknown): T | undefined {
  const last = useRef<{ value?: T; scope: unknown }>({ scope });
  if (last.current.scope !== scope) last.current = { scope };
  if (value !== undefined) last.current.value = value;
  return last.current.value;
}
