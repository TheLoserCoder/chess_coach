import { Upload } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { nameOfPiece, type PieceKey } from '../lib/piece-files';
import { api } from './api';
import { PIECES, type OwnPieces } from './look';
import { findPieces, savePieces } from './own-pieces';
import type { SettingsProps } from './Play';
import { PickList, type PickProps } from './PresetTools';
import { cleanName } from './presets';
import { Thumb } from './Thumb';

/** `base`, or `base 2` when there is one already. */
function freeName(base: string, taken: OwnPieces[]): string {
  let name = base;
  for (let i = 2; taken.some((set) => set.name === name); i++) name = `${base} ${i}`;
  return name;
}

/** The set of pieces: ready ones and those the player loads from pictures. */
export function PieceSettings({ settings, change }: SettingsProps) {
  const [found, setFound] = useState<{ name: string; files: Partial<Record<PieceKey, Blob>> } | null>(null);
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const file = useRef<HTMLInputElement>(null);
  // Loading takes a moment, and the settings can change meanwhile.
  const latest = useRef(settings);
  useEffect(() => void (latest.current = settings));

  const attempt = async (work: () => Promise<void>) => {
    setBusy(true);
    setMessage('');
    try {
      await work();
    } catch (error) {
      setMessage((error as Error).message);
    }
    setBusy(false);
  };
  const add = async (sets: { name: string; files: Partial<Record<PieceKey, Blob>> }[]) => {
    for (const { name, files } of sets) {
      const set = await savePieces(files, freeName(cleanName(name) || 'Мои фигуры', latest.current.ownPieces));
      const { ownPieces, look } = latest.current;
      const next = { ownPieces: [...ownPieces, set], look: { ...look, pieces: set.id } };
      latest.current = { ...latest.current, ...next };
      change(next);
    }
  };
  const load = (chosen: File[]) =>
    attempt(async () => {
      setFound(null);
      const sets = await findPieces(chosen);
      const full = sets.filter((set) => !set.missing.length);
      if (full.length > 1) {
        await add(full);
        setMessage(`Добавлено наборов: ${full.length}`);
      } else if (full.length) setFound({ name: full[0].name || 'Мои фигуры', files: full[0].files });
      else if (sets.length) setMessage(`Не хватает: ${sets[0].missing.map(nameOfPiece).join(', ')}.`);
      else setMessage('Фигур здесь не нашлось. Назовите картинки по цвету и фигуре: wK.png, black_queen.svg.');
    });
  const remove = ({ id }: OwnPieces) =>
    attempt(async () => {
      await api.removePieces(id);
      const { ownPieces, look, presets } = latest.current;
      change({
        ownPieces: ownPieces.filter((set) => set.id !== id),
        look: look.pieces === id ? { ...look, pieces: 'classic' } : look,
        presets: presets.map((preset) => (preset.kind === 'board' && preset.pieces === id ? { ...preset, pieces: 'classic' as const } : preset)),
      });
    });

  const { look, ownPieces } = settings;
  const choose = (pieces: typeof look.pieces) => () => change({ look: { ...look, pieces } });
  const own: PickProps[] = ownPieces.map((set) => ({
    id: set.id, name: set.name, media: <Thumb pieces={set.id} />, chosen: look.pieces === set.id, onChoose: choose(set.id), remove: () => void remove(set),
  }));
  const ready: PickProps[] = PIECES.map(([id, name]) => ({ id, name, media: <Thumb pieces={id} />, chosen: look.pieces === id, onChoose: choose(id) }));
  const now = [...own, ...ready].find((line) => line.chosen) ?? ready[0];
  return (
    <div className="presets">
      <PickList label="Фигуры" now={now} own={own} ready={ready} />
      <div className="preset-tools">
        {found ? (
          <form
            className="inline-form"
            onSubmit={(event) => {
              event.preventDefault();
              void attempt(async () => {
                await add([found]);
                setFound(null);
              });
            }}
          >
            <input autoFocus aria-label="Название набора фигур" maxLength={40} value={found.name} onChange={(event) => setFound({ ...found, name: event.target.value })} />
            <button className="primary" disabled={busy || !cleanName(found.name)}>Добавить</button>
          </form>
        ) : (
          <button disabled={busy} onClick={() => file.current?.click()}><Upload size={18} strokeWidth={1.75} />Загрузить свои</button>
        )}
        <input ref={file} type="file" aria-label="Файлы с фигурами" accept=".zip,.svg,.png,.webp,.jpg,.jpeg,.gif,.avif" multiple hidden onChange={(event) => { void load([...(event.target.files ?? [])]); event.target.value = ''; }} />
        {message ? <p className="muted" role="status">{message}</p> : <p className="muted">12 картинок (wK.svg, black_queen.png) или архив ZIP с ними</p>}
      </div>
    </div>
  );
}
