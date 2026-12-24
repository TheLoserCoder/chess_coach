import { useLayoutEffect, useRef, useState, type ReactNode } from 'react';

/** The least margin to the left and right of the list, the board and the panel together, in pixels. */
const MARGIN = 32;

/**
 * The column to the left of the board. While `roomy` is set the board and its panel move to the right of it,
 * so that all three stand in the middle. `wanted` is false where a lesson has no list.
 */
export function useStepSide(wanted: boolean): [roomy: boolean, side: (children?: ReactNode) => ReactNode] {
  const ref = useRef<HTMLElement>(null);
  const [fits, setFits] = useState(false);
  useLayoutEffect(() => {
    const element = ref.current;
    if (!element) return;
    // The column goes from the sections to the board, the list takes its right part.
    const measure = () => setFits(element.offsetWidth - parseFloat(getComputedStyle(element).getPropertyValue('--list')) >= MARGIN);
    measure();
    const resized = new ResizeObserver(measure);
    resized.observe(element);
    return () => resized.disconnect();
  }, []);
  const roomy = wanted && fits;
  return [roomy, (children) => <aside className={`lesson-side${roomy ? ' listed' : ''}`} ref={ref} aria-label="Разделы урока">{roomy && children}</aside>];
}
