import { useLayoutEffect, useRef, useState, type ReactNode } from 'react';

/**
 * The card with the steps of a lesson to the left of the board; it stands there while it is `roomy`.
 * `wanted` is false where a lesson has no list.
 */
export function useStepSide(wanted: boolean): [roomy: boolean, side: (children?: ReactNode) => ReactNode] {
  const ref = useRef<HTMLElement>(null);
  const [fits, setFits] = useState(false);
  useLayoutEffect(() => {
    const element = ref.current;
    if (!element) return;
    const measure = () => setFits(element.offsetWidth >= parseFloat(getComputedStyle(element).getPropertyValue('--list')));
    measure();
    const resized = new ResizeObserver(measure);
    resized.observe(element);
    return () => resized.disconnect();
  }, []);
  const roomy = wanted && fits;
  return [roomy, (children) => <aside className={`lesson-side${roomy ? ' listed' : ''}`} ref={ref} aria-label="Разделы урока">{roomy && children && <div className="lesson-list">{children}</div>}</aside>];
}
