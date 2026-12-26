/**
 * What the player left open is kept twice: in the browser, to be there at once, and in the trainer's
 * database, so that a phone or another browser goes on from the same place.
 */
const KEYS = ['tree', 'game', 'sandbox', 'settings', 'nick', 'places', 'match', 'branches'] as const;
export type StateKey = (typeof KEYS)[number];

/** Which version from the database this browser has, and whether it holds changes that are not there yet. */
type Marks = Partial<Record<StateKey, { version: number; dirty: boolean }>>;
/** These depend on the device, not on the player. */
const OWN_SETTINGS = ['engine', 'muted'];

export function read(key: string): unknown {
  try {
    return JSON.parse(localStorage.getItem(key) ?? 'null');
  } catch {
    return null;
  }
}

/** Keeps a value in this browser only; what other devices need goes through `store`. */
export function write(key: string, value: unknown): void {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // The game still works without saving, for example in a private window.
  }
}

const marks = (): Marks => (read('sync') as Marks | null) ?? {};
const mark = (key: StateKey, version: number, dirty: boolean) => write('sync', { ...marks(), [key]: { version, dirty } });

function shared(key: StateKey, value: unknown): unknown {
  if (key !== 'settings') return value;
  return Object.fromEntries(Object.entries(value as object).filter(([name]) => !OWN_SETTINGS.includes(name)));
}

const timers: Partial<Record<StateKey, number>> = {};

async function push(key: StateKey): Promise<void> {
  window.clearTimeout(timers[key]);
  delete timers[key];
  const text = localStorage.getItem(key);
  if (text === null) return;
  const body = JSON.stringify({ value: shared(key, JSON.parse(text)) });
  try {
    const response = await fetch(`/api/state/${key}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body,
      // Lets the request finish when the page closes. Browsers allow it for short ones only.
      keepalive: body.length < 20_000,
    });
    if (!response.ok) return;
    const { version } = await response.json();
    mark(key, version, localStorage.getItem(key) !== text);
  } catch {
    // It stays marked and goes out the next time.
  }
}

export function store(key: StateKey, value: unknown): void {
  const text = JSON.stringify(value);
  if (localStorage.getItem(key) === text) return;
  // A screen that opens saves its starting state. That is not a change to send to other devices.
  const first = localStorage.getItem(key) === null && !marks()[key];
  write(key, value);
  if (first && !['nick', 'places', 'match', 'branches'].includes(key)) {
    mark(key, 0, false);
    return;
  }
  mark(key, marks()[key]?.version ?? 0, true);
  window.clearTimeout(timers[key]);
  timers[key] = window.setTimeout(() => void push(key), 400);
}

/** Takes over what changed on other devices. Returns the keys that did. */
export async function pull(): Promise<StateKey[]> {
  let state: Partial<Record<StateKey, { value: unknown; version: number }>>;
  try {
    const response = await fetch('/api/state', { signal: AbortSignal.timeout(2000) });
    if (!response.ok) return [];
    state = await response.json();
  } catch {
    return [];
  }
  const changed: StateKey[] = [];
  for (const key of KEYS) {
    const theirs = state[key];
    const mine = marks()[key];
    const known = localStorage.getItem(key) !== null;
    if (mine?.dirty || (!theirs && known && !mine)) {
      void push(key);
    } else if (theirs && theirs.version !== mine?.version) {
      write(key, key === 'settings' ? { ...(read(key) as object | null), ...(theirs.value as object) } : theirs.value);
      mark(key, theirs.version, false);
      changed.push(key);
    }
  }
  return changed;
}

/** Keeps this page up to date while it is open on several devices. */
export function watch(): void {
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') {
      for (const key of Object.keys(timers) as StateKey[]) void push(key);
      return;
    }
    void pull().then((changed) => {
      const section = location.hash.split(/[/?]/)[1];
      const open: Partial<Record<string, StateKey>> = { play: 'tree', sandbox: 'sandbox', lessons: 'places', match: 'match' };
      const shown = open[section ?? ''];
      if (changed.includes('settings') || (shown && changed.includes(shown))) location.reload();
    });
  });
  void refresh();
}

/** After an update of the trainer an open window takes the new version when the player comes back to it. */
async function refresh(): Promise<void> {
  const build = async () => {
    try {
      const response = await fetch('/api/app', { signal: AbortSignal.timeout(2000) });
      return response.ok ? ((await response.json()).build as string | null) : null;
    } catch {
      return null;
    }
  };
  const first = await build();
  if (!first) return;
  window.addEventListener('focus', () => {
    // A game with a clock is not interrupted.
    if (location.hash.startsWith('#/match')) return;
    void build().then((now) => {
      if (now && now !== first) location.reload();
    });
  });
}
