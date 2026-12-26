import { ChevronDown, Download, Save, Trash2, Upload } from 'lucide-react';
import { useRef, useState, type ReactNode } from 'react';
import { IconButton, Popover } from './kit';
import type { OwnPieces } from './look';
import { cleanName, readPresets, writePresets, type Preset } from './presets';

export function saveFile(name: string, presets: Preset[]) {
  const link = document.createElement('a');
  link.href = URL.createObjectURL(new Blob([writePresets(presets)], { type: 'application/json' }));
  link.download = `${name.replace(/[\\/:*?"<>|]/g, ' ').trim() || 'preset'}.json`;
  link.click();
  // The browser reads the address after the click, so it is freed a little later.
  setTimeout(() => URL.revokeObjectURL(link.href), 10_000);
}

interface ToolsProps {
  /** Loaded sets of pieces that a board from a file may use. */
  pieces?: OwnPieces[];
  /** The player's own presets of this kind. */
  presets: Preset[];
  fileName: string;
  /** Saves what is chosen now under a name; the same name is written over. */
  save: (name: string) => void;
  add: (presets: Preset[]) => void;
}

function PresetTools({ pieces, presets, fileName, save, add }: ToolsProps) {
  const [name, setName] = useState<string | null>(null);
  const [message, setMessage] = useState('');
  const file = useRef<HTMLInputElement>(null);
  const load = async (chosen?: File) => {
    if (!chosen) return;
    const read = readPresets(await chosen.text(), pieces);
    add(read);
    setMessage(read.length ? `Загружено: ${read.map((preset) => preset.name).join(', ')}` : 'В этом файле нет пресетов тренажёра.');
  };
  return (
    <div className="preset-tools">
      {name === null ? (
        <button aria-label="Сохранить как пресет" title="Сохранить как пресет" onClick={() => { setName(''); setMessage(''); }}><Save size={18} strokeWidth={1.75} />Сохранить</button>
      ) : (
        <form
          className="inline-form"
          onSubmit={(event) => {
            event.preventDefault();
            if (!cleanName(name)) return;
            save(cleanName(name));
            setName(null);
          }}
        >
          <input autoFocus aria-label="Название пресета" placeholder="Название" maxLength={40} value={name} onChange={(event) => setName(event.target.value)} />
          <button className="primary" disabled={!cleanName(name)}>Сохранить</button>
        </form>
      )}
      <IconButton icon={Upload} label="Загрузить пресеты из файла" onClick={() => file.current?.click()} />
      <IconButton icon={Download} label="Выгрузить свои пресеты в файл" disabled={!presets.length} onClick={() => saveFile(fileName, presets)} />
      <input ref={file} type="file" accept=".json,application/json" hidden onChange={(event) => { void load(event.target.files?.[0]); event.target.value = ''; }} />
      {message && <p className="muted" role="status">{message}</p>}
    </div>
  );
}

export interface PickProps {
  /** Needed where two lines can have one name. */
  id?: string;
  media?: ReactNode;
  name: string;
  text?: string;
  chosen: boolean;
  onChoose: () => void;
  /** Set for the player's own presets. */
  preset?: Preset;
  remove?: () => void;
  action?: ReactNode;
}

/** One line of a list to choose from. */
export function PickLine({ media, name, text, chosen, onChoose, preset, remove, action }: PickProps) {
  return (
    <li className="pick">
      <button aria-pressed={chosen} onClick={onChoose}>
        {media}
        <span className="text"><strong>{name}</strong>{text && <span className="muted">{text}</span>}</span>
      </button>
      {(action || preset || remove) && (
        <span className="pick-tools">
          {action}
          {preset && <IconButton icon={Download} label={`Выгрузить «${name}»`} onClick={() => saveFile(name, [preset])} />}
          {remove && <IconButton icon={Trash2} label={`Удалить «${name}»`} onClick={remove} />}
        </span>
      )}
    </li>
  );
}

interface PickListProps {
  label: string;
  /** What is chosen now: shown while the list is closed. */
  now: Pick<PickProps, 'media' | 'name' | 'text'>;
  own: PickProps[];
  ready: PickProps[];
}

/** Brings the open list into the view first, then the chosen line to its middle. */
const showChosen = (list: HTMLElement | null) => {
  const view = list?.closest('.popover-window');
  if (!list || !view) return;
  view.scrollIntoView({ block: 'nearest' });
  const line = list.querySelector('[aria-pressed="true"]')?.getBoundingClientRect();
  const frame = view.getBoundingClientRect();
  if (line) view.scrollTop += line.top + line.height / 2 - frame.top - frame.height / 2;
};

/** A drop-down list with pictures: the player's own lines first, then the ready ones. */
export function PickList({ label, now, own, ready }: PickListProps) {
  const face = <>{now.media}<span className="text"><strong>{now.name}</strong>{now.text && <span className="muted">{now.text}</span>}</span><ChevronDown size={20} strokeWidth={1.75} /></>;
  return (
    <Popover label={`${label}: ${now.name}`} trigger={face} className="presets-now">
      {(close) => {
        const line = (item: PickProps) => <PickLine key={item.id ?? item.name} {...item} onChoose={() => { item.onChoose(); close(); }} />;
        return (
          <ul ref={showChosen} className="picks" role="group" aria-label={label}>
            {own.length > 0 && <li className="picks-title">Мои</li>}
            {own.map(line)}
            {own.length > 0 && <li className="picks-title">Готовые</li>}
            {ready.map(line)}
          </ul>
        );
      }}
    </Popover>
  );
}

/** Presets as a drop-down list, with saving and files next to it. */
export function Presets({ label, now, own, ready, ...tools }: PickListProps & ToolsProps) {
  return (
    <div className="presets">
      <PickList label={label} now={now} own={own} ready={ready} />
      <PresetTools {...tools} />
    </div>
  );
}
