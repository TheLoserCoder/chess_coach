import { useLayoutEffect, useRef, useState, type ReactNode } from 'react';

/** Free place the list needs besides its own width: at the edge of the window and before the board, in pixels. */
const MARGIN = 40;

/**
 * The free place between the left edge of the window and the board. The list of steps stands in it at the edge while it is `roomy`.
 * `wanted` is false where a lesson has no list.
 */
export function useStepSide(wanted: boolean): [roomy: boolean, side: (children?: ReactNode) => ReactNode] {
  const ref = useRef<HTMLElement>(null);
  const [fits, setFits] = useState(false);
  useLayoutEffect(() => {
    const element = ref.current;
    if (!element) return;
    const measure = () => setFits(element.offsetWidth - parseFloat(getComputedStyle(element).getPropertyValue('--list')) >= MARGIN - 0.5);
    measure();
    const resized = new ResizeObserver(measure);
    resized.observe(element);
    return () => resized.disconnect();
  }, []);
  const roomy = wanted && fits;
  return [roomy, (children) => <aside className={`lesson-side${roomy ? ' listed' : ''}`} ref={ref} aria-label="Разделы урока">{roomy && children}</aside>];
}
