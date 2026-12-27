import { useSyncExternalStore } from 'react';

export interface Route {
  /** Parts of the address: `#/stats/plan` is ['stats', 'plan']; the start screen is []. */
  path: string[];
  query: URLSearchParams;
}

function parse(hash: string): Route {
  const [path, query] = hash.replace(/^#\/?/, '').split('?');
  return {
    path: path.split('/').filter(Boolean).map((part) => {
      try {
        return decodeURIComponent(part);
      } catch {
        return part;
      }
    }),
    query: new URLSearchParams(query),
  };
}

/** What the browser keeps with every step of the history. */
interface Entry {
  /** Number of the step, from 0. */
  at: number;
  /** Tells apart two visits of the same address. */
  key: string;
  /** The settings are open over the screen: opening them is a step too. */
  settings?: boolean;
}

/** How far the player can go back and on. The browser itself does not tell. */
export interface Travel { back: boolean; forward: boolean }

const LAST = 'last-step';
const makeKey = () => Math.random().toString(36).slice(2, 10);
const stored = (): Entry | null => (typeof history.state?.at === 'number' ? history.state : null);
const listeners = new Set<() => void>();
const tell = () => listeners.forEach((listener) => listener());

let entry: Entry = stored() ?? { at: 0, key: makeKey() };
/** The last step there is: a reload keeps the steps ahead. */
let last = stored() ? Math.max(entry.at, Number(sessionStorage.getItem(LAST)) || 0) : entry.at;
let travel: Travel = { back: false, forward: false };

let closing = false;
function arrive(next: Entry, newest = false) {
  closing = false;
  entry = next;
  last = newest ? next.at : Math.max(last, next.at);
  sessionStorage.setItem(LAST, String(last));
  travel = { back: entry.at > 0, forward: entry.at < last };
}
history.replaceState(entry, '');
arrive(entry);

/** A link or a typed address makes a step without a number, and everything ahead of it is gone. */
function settle() {
  const known = stored();
  if (known) arrive(known);
  else {
    arrive({ at: entry.at + 1, key: makeKey() }, true);
    history.replaceState(entry, '');
  }
  tell();
}
// Both come after a click on a link, in this order. After the first the step has its number, and the second changes nothing.
window.addEventListener('popstate', settle);
window.addEventListener('hashchange', settle);

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => void listeners.delete(listener);
};

let read = { hash: '', route: parse('') };
function current(): Route {
  if (read.hash !== location.hash) read = { hash: location.hash, route: parse(location.hash) };
  return read.route;
}

/** A new window opens where the last one was closed. Each device has its own last screen. */
export function reopen(): void {
  try {
    const address = localStorage.getItem('address');
    if (!location.hash && address) history.replaceState(history.state, '', address);
    const keep = () => localStorage.setItem('address', location.hash);
    window.addEventListener('hashchange', keep);
    keep();
  } catch {
    // Without storage the trainer opens on its start screen.
  }
}

export const useRoute = (): Route => useSyncExternalStore(subscribe, current);
export const useTravel = (): Travel => useSyncExternalStore(subscribe, () => travel);
/** The same outside of a component. */
export const visitNow = (): string => entry.key;
/** Changes with every visit of a screen, also of the same address. Coming back to a visit brings its key back. */
export const useVisit = (): string => useSyncExternalStore(subscribe, () => entry.key);
export const useSettingsOpen = (): boolean => useSyncExternalStore(subscribe, () => !!entry.settings);

export const goBack = () => history.back();
export const goForward = () => history.forward();
export function openSettings(): void {
  if (entry.settings) return;
  // The screen underneath stays the same visit.
  arrive({ at: entry.at + 1, key: entry.key, settings: true }, true);
  history.pushState(entry, '');
  tell();
}
/** Back to the screen under the settings; «forward» opens them again. */
export function closeSettings(): void {
  // The browser answers a moment later; a second press by then would leave the screen itself.
  if (!entry.settings || closing) return;
  closing = true;
  history.back();
}
export const href = (...path: string[]) => `#/${path.map(encodeURIComponent).join('/')}`;
/** Changes the address without a new step in the history: for filters and search. */
export const replace = (address: string) => {
  history.replaceState(history.state, '', address);
  window.dispatchEvent(new HashChangeEvent('hashchange'));
};
export const go = (address: string) => {
  location.hash = address;
};
