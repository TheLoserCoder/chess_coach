/**
 * What a screen looked like in one visit: the way back and a reload find it so. It is kept under the key of the
 * step in the history (`useVisit`) and only while the window is open.
 */
const KEPT = 60;
const LIST = 'visits';
const memory = new Map<string, unknown>();
const nameOf = (visit: string, what: string) => `visit ${visit} ${what}`;

export function recall<T>(visit: string, what: string): T | undefined {
  const name = nameOf(visit, what);
  if (memory.has(name)) return memory.get(name) as T;
  try {
    return JSON.parse(sessionStorage.getItem(name) ?? 'null') ?? undefined;
  } catch {
    return undefined;
  }
}

export function remember(visit: string, what: string, value: unknown): void {
  const name = nameOf(visit, what);
  memory.set(name, value);
  try {
    const list: string[] = JSON.parse(sessionStorage.getItem(LIST) ?? '[]');
    if (list.at(-1) !== name) {
      const next = [...list.filter((other) => other !== name), name];
      for (const old of next.splice(0, next.length - KEPT)) {
        sessionStorage.removeItem(old);
        memory.delete(old);
      }
      sessionStorage.setItem(LIST, JSON.stringify(next));
    }
    sessionStorage.setItem(name, JSON.stringify(value));
  } catch {
    // Without storage only a reload forgets it.
  }
}
