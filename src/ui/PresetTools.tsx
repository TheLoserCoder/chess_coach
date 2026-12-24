import { Download, Save, Trash2, Upload } from 'lucide-react';
import { useRef, useState, type ReactNode } from 'react';
import { IconButton } from './kit';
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
  /** The player's own presets of this kind. */
  presets: Preset[];
  fileName: string;
  /** Saves what is chosen now under a name; the same name is written over. */
  save: (name: string) => void;
  add: (presets: Preset[]) => void;
}

export function PresetTools({ presets, fileName, save, add }: ToolsProps) {
  const [name, setName] = useState<string | null>(null);
  const [message, setMessage] = useState('');
  const file = useRef<HTMLInputElement>(null);
  const load = async (chosen?: File) => {
    if (!chosen) return;
    const read = readPresets(await chosen.text());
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

interface PickProps {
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
export function Pick({ media, name, text, chosen, onChoose, preset, remove, action }: PickProps) {
  return (
    <li className="pick">
      <button aria-pressed={chosen} onClick={onChoose}>
        {media}
        <span className="text"><strong>{name}</strong>{text && <span className="muted">{text}</span>}</span>
      </button>
      {(action || preset) && (
        <span className="pick-tools">
          {action}
          {preset && <IconButton icon={Download} label={`Выгрузить «${name}»`} onClick={() => saveFile(name, [preset])} />}
          {preset && <IconButton icon={Trash2} label={`Удалить «${name}»`} onClick={remove} />}
        </span>
      )}
    </li>
  );
}
