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

export const useRoute = (): Route => useSyncExternalStore(subscribe, current);
export const href = (...path: string[]) => `#/${path.map(encodeURIComponent).join('/')}`;
export const go = (address: string) => {
  location.hash = address;
};
