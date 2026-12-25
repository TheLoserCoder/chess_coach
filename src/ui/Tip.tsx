import { useEffect, useRef } from 'react';

const DELAY = 150;
const GAP = 8;

/** Names of the buttons that are only an icon (`data-tip`). They come sooner than the browser's own, for the keyboard too, and nothing cuts them off. */
export function Tip() {
  const tip = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const box = tip.current!;
    let timer = 0;
    let over: Element | null = null;
    const hide = () => {
      clearTimeout(timer);
      over = null;
      if (box.matches(':popover-open')) box.hidePopover();
    };
    const show = (target: HTMLElement) => {
      if (!target.isConnected || !target.dataset.tip) return;
      box.textContent = target.dataset.tip;
      box.showPopover();
      const place = target.getBoundingClientRect();
      const { width, height } = box.getBoundingClientRect();
      const beside = !!target.closest('.app > nav');
      const left = beside ? place.right + GAP : place.left + (place.width - width) / 2;
      const top = beside ? place.top + (place.height - height) / 2 : place.top - height - GAP;
      const x = Math.max(GAP, Math.min(left, innerWidth - width - GAP));
      const below = !beside && top < GAP;
      box.className = `tip-name ${beside ? 'beside' : below ? 'below' : 'above'}`;
      box.style.left = `${x}px`;
      box.style.top = `${below ? place.bottom + GAP : top}px`;
      // The corner stays at the button also where the edge of the window has pushed the plate aside.
      box.style.setProperty('--corner', `${place.left + place.width / 2 - x}px`);
    };
    const enter = (event: Event) => {
      const target = (event.target as Element).closest<HTMLElement>('[data-tip]');
      if (target === over) return;
      hide();
      if (!target || (event instanceof PointerEvent ? event.pointerType !== 'mouse' : !target.matches(':focus-visible'))) return;
      over = target;
      timer = window.setTimeout(() => show(target), DELAY);
    };
    const events = [['pointerover', enter], ['focusin', enter], ['focusout', hide], ['pointerdown', hide], ['keydown', hide], ['scroll', hide]] as const;
    for (const [name, action] of events) document.addEventListener(name, action, true);
    document.documentElement.addEventListener('pointerleave', hide);
    return () => {
      hide();
      for (const [name, action] of events) document.removeEventListener(name, action, true);
      document.documentElement.removeEventListener('pointerleave', hide);
    };
  }, []);
  return <div ref={tip} className="tip-name" popover="manual" aria-hidden="true" />;
}
