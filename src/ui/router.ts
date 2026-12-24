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

const subscribe = (listener: () => void) => {
  window.addEventListener('hashchange', listener);
  return () => window.removeEventListener('hashchange', listener);
};

let last = { hash: '', route: parse('') };
function current(): Route {
  if (last.hash !== location.hash) last = { hash: location.hash, route: parse(location.hash) };
  return last.route;
}

/** A new window opens where the last one was closed. Each device has its own last screen. */
export function reopen(): void {
  try {
    const last = localStorage.getItem('address');
    if (!location.hash && last) history.replaceState(null, '', last);
    const keep = () => localStorage.setItem('address', location.hash);
    window.addEventListener('hashchange', keep);
    keep();
  } catch {
    // Without storage the trainer opens on its start screen.
  }
}

export const useRoute = (): Route => useSyncExternalStore(subscribe, current);
export const href = (...path: string[]) => `#/${path.map(encodeURIComponent).join('/')}`;
/** Changes the address without a new step in the history: for filters and search. */
export const replace = (address: string) => {
  history.replaceState(null, '', address);
  window.dispatchEvent(new HashChangeEvent('hashchange'));
};
export const go = (address: string) => {
  location.hash = address;
};
