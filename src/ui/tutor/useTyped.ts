import { useEffect, useRef, useState } from 'react';

/** Characters a second; a long text goes faster, so that it never falls far behind. */
const SPEED = 90;
const calm = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

/** The end of the last whole word before `at`. A move is never cut, and neither is a phrase in *italics*. */
export function wholeWords(text: string, at: number): number {
  if (at >= text.length) return text.length;
  const space = text.lastIndexOf(' ', at);
  const cut = Math.max(0, space);
  const paragraph = text.lastIndexOf('\n', cut) + 1;
  const stars = [...text.slice(paragraph, cut).matchAll(/\*+/g)];
  return stars.length % 2 ? paragraph + stars.at(-1)!.index : cut;
}

/** Writes a text that arrives in pieces word by word. A text that was there from the start is shown at once. */
export function useTyped(text: string, live: boolean): string {
  const [shown, setShown] = useState(live ? 0 : text.length);
  const typing = useRef(live);
  if (live) typing.current = true;
  const over = !typing.current || shown >= text.length;
  useEffect(() => {
    if (over) return;
    if (calm()) return setShown(text.length);
    let last = performance.now();
    let frame = requestAnimationFrame(function step(now) {
      const passed = Math.max(0, now - last) / 1000;
      last = now;
      setShown((count) => Math.min(text.length, count + passed * Math.max(SPEED, (text.length - count) / 2)));
      frame = requestAnimationFrame(step);
    });
    return () => cancelAnimationFrame(frame);
  }, [text, over]);
  return over ? text : text.slice(0, wholeWords(text, Math.floor(shown)));
}
