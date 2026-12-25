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
      // A section whose name is written next to its icon needs no plate.
      const name = target.querySelector('span');
      if (target.closest('.top') && name?.offsetWidth) return;
      box.textContent = target.dataset.tip;
      box.showPopover();
      const place = target.getBoundingClientRect();
      const { width, height } = box.getBoundingClientRect();
      const left = place.left + (place.width - width) / 2;
      const top = place.top - height - GAP;
      const x = Math.max(GAP, Math.min(left, innerWidth - width - GAP));
      const below = top < GAP;
      box.className = `tip-name ${below ? 'below' : 'above'}`;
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
