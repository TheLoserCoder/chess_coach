import { Check, Shuffle } from 'lucide-react';
import { useEffect, useRef } from 'react';
import type { Item, ProgressMap } from '../../lib/lesson';
import { figurine } from '../../lib/uci';

interface Props {
  items: Item[];
  index: number;
  progress: ProgressMap;
  open: (index: number) => void;
  /** Address of the random repetition of this lesson. */
  mix?: string;
}

/** The steps of a lesson by name: what is done, where the player is, and a way to any of them. */
export function StepList({ items, index, progress, open, mix }: Props) {
  const list = useRef<HTMLOListElement>(null);
  useEffect(() => {
    list.current!.children[index]?.scrollIntoView({ block: 'nearest' });
  }, [index]);
  return (
    <ol className="step-list" ref={list}>
      {items.map(({ step }, i) => (
        <li key={step.id}>
          <button aria-current={i === index ? 'step' : undefined} onClick={() => open(i)}>
            <span className="step-mark num">{progress[step.id]?.done ? <Check className="good" size={18} aria-label="Пройден" /> : i + 1}</span>
            <span>{figurine(step.title ?? 'Линия')}</span>
          </button>
        </li>
      ))}
      {mix && <li><a href={mix}><span className="step-mark"><Shuffle size={18} strokeWidth={1.75} /></span><span>Повторить вразброс</span></a></li>}
    </ol>
  );
}
