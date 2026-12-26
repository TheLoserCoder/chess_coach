import { Plus } from 'lucide-react';
import { useState, type FormEvent, type ReactNode } from 'react';
import { IconButton } from './kit';

/** A field for a new tag. A name that differs only in case is the tag that is there already. */
export function NewTag({ all, onAdd }: { all: string[]; onAdd: (name: string) => void }) {
  const [name, setName] = useState('');
  const add = (event: FormEvent) => {
    event.preventDefault();
    const clean = name.trim();
    if (clean) onAdd(all.find((item) => item.toLowerCase() === clean.toLowerCase()) ?? clean);
    setName('');
  };
  return (
    <form className="inline-form" onSubmit={add}>
      <input aria-label="Новый тег" placeholder="Новый тег" value={name} maxLength={40} onChange={(e) => setName(e.target.value)} />
      <IconButton icon={Plus} label="Добавить тег" type="submit" />
    </form>
  );
}

/** Which tags a module has, with a field for a new one. */
export function TagPicker({ chosen, all, onToggle }: { chosen: string[]; all: string[]; onToggle: (name: string, on: boolean) => void }) {
  return (
    <div className="tag-window">
      <NewTag all={all} onAdd={(name) => onToggle(name, true)} />
      <div className="filters">
        {all.map((item) => (
          <button key={item} className="chip" aria-pressed={chosen.includes(item)} onClick={() => onToggle(item, !chosen.includes(item))}>{item}</button>
        ))}
      </div>
    </div>
  );
}

interface ChipsProps {
  label: string;
  options: (readonly [string, string])[];
  chosen: string[];
  /** Whether anything would be left with this option on. */
  possible: (key: string) => boolean;
  onToggle: (key: string) => void;
  extra?: ReactNode;
}

export function Chips({ label, options, chosen, possible, onToggle, extra }: ChipsProps) {
  return (
    <section>
      <header><h2>{label}</h2>{extra}</header>
      <div className="filters" role="group" aria-label={label}>
        {options.map(([key, name]) => (
          <button key={key} className="chip" aria-pressed={chosen.includes(key)} disabled={!chosen.includes(key) && !possible(key)} onClick={() => onToggle(key)}>{name}</button>
        ))}
      </div>
    </section>
  );
}
