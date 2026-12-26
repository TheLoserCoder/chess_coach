import { PIECES, TEXTURES, type BoardLook, type OwnPieces, type PieceSet } from './look';
import { SOUND_SETS, SOUNDS, type SoundLook } from './sound';

export type BoardPreset = { id: string; name: string; kind: 'board'; board: BoardLook; pieces: PieceSet };
export type SoundPreset = { id: string; name: string; kind: 'sound'; sound: SoundLook };
/** What the player saved under a name. */
export type Preset = BoardPreset | SoundPreset;

const FORMAT = 'chess-coach-presets';
const MAX_NAME = 40;

export const presetId = () => `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
export const cleanName = (name: string) => name.trim().slice(0, MAX_NAME);

export const writePresets = (presets: Preset[]): string =>
  JSON.stringify({ format: FORMAT, presets: presets.map(({ id: _, ...preset }) => preset) }, null, 2);

const listed = <T extends string>(list: readonly (readonly [T, ...unknown[]])[], value: unknown): value is T => list.some(([id]) => id === value);
const color = (value: unknown): value is string => typeof value === 'string' && /^#[0-9a-f]{6}$/i.test(value);
const object = (value: unknown): Record<string, unknown> => (value && typeof value === 'object' ? (value as Record<string, unknown>) : {});

function readPreset(value: unknown, own: OwnPieces[]): Preset | null {
  const { name: title, kind, board: rawBoard, pieces, sound: rawSound } = object(value);
  const name = typeof title === 'string' ? cleanName(title) : '';
  if (!name) return null;
  if (kind === 'board') {
    const { light, dark, last, texture } = object(rawBoard);
    if (!color(light) || !color(dark) || !color(last) || !listed(TEXTURES, texture)) return null;
    // Loaded pieces stay in the trainer they were loaded into; elsewhere the board comes with the usual ones.
    const set: PieceSet = listed(PIECES, pieces) ? pieces : (own.find(({ id }) => id === pieces)?.id ?? 'classic');
    return { id: presetId(), name, kind, board: { light, dark, last, texture }, pieces: set };
  }
  if (kind === 'sound') {
    const { soundSet, sounds, volume } = object(rawSound);
    if (!listed(SOUND_SETS, soundSet) || typeof volume !== 'number' || !(volume >= 0 && volume <= 100)) return null;
    const known = Object.entries(object(sounds)).filter(([key, set]) => listed(SOUNDS, key) && (set === 'off' || listed(SOUND_SETS, set)));
    return { id: presetId(), name, kind, sound: { soundSet, sounds: Object.fromEntries(known), volume } };
  }
  return null;
}

/** Reads a file with presets. Entries that make no sense are left out; an unknown file gives an empty list. */
export function readPresets(text: string, own: OwnPieces[] = []): Preset[] {
  try {
    const { format, presets } = object(JSON.parse(text));
    return format === FORMAT && Array.isArray(presets) ? presets.flatMap((preset) => readPreset(preset, own) ?? []) : [];
  } catch {
    return [];
  }
}
