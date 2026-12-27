import { useLayoutEffect, type RefObject } from 'react';
import { recall, remember } from './visits';

/** The data of a page may come a little later than the page itself. */
const WAIT = 3000;

/** Going back to a page finds it scrolled as it was left. The page is the `.page` inside `view`. */
export function useScrollBack(view: RefObject<HTMLElement | null>, visit: string): void {
  useLayoutEffect(() => {
    const root = view.current!;
    const page = () => root.querySelector<HTMLElement>(':scope > .page');
    const wanted = recall<number>(visit, 'scroll') ?? 0;
    let frame = 0;
    const stop = () => {
      cancelAnimationFrame(frame);
      frame = 0;
    };
    const until = performance.now() + WAIT;
    const restore = () => {
      const now = page();
      if (now) now.scrollTop = wanted;
      frame = (now && Math.abs(now.scrollTop - wanted) < 2) || performance.now() > until ? 0 : requestAnimationFrame(restore);
    };
    if (wanted) restore();

    const keep = (event: Event) => {
      // Until the page is long enough again its place is not where the player left it.
      if (!frame && event.target === page()) remember(visit, 'scroll', (event.target as HTMLElement).scrollTop);
    };
    const own = ['wheel', 'touchstart', 'pointerdown', 'keydown'];
    root.addEventListener('scroll', keep, true);
    own.forEach((name) => root.addEventListener(name, stop, { passive: true }));
    return () => {
      stop();
      root.removeEventListener('scroll', keep, true);
      own.forEach((name) => root.removeEventListener(name, stop));
    };
  }, [view, visit]);
}
