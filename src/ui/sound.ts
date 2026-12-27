import type { Outcome } from '../lib/tree';

export type SoundSet = 'wood' | 'felt' | 'click' | 'drops' | 'glass' | 'marimba';
export type Sound = 'move' | 'capture' | 'castle' | 'promote' | 'check' | 'illegal' | 'correct' | 'wrong' | 'start' | 'victory' | 'defeat' | 'draw';

export interface SoundLook {
  soundSet: SoundSet;
  /** Sounds taken from another set, or switched off. */
  sounds: Partial<Record<Sound, SoundSet | 'off'>>;
  /** In percent. */
  volume: number;
}

export const SOUND_SETS: [SoundSet, string, string][] = [
  ['wood', 'Дерево', 'Фигура на деревянной доске'],
  ['felt', 'Сукно', 'Глухо и тихо, как по мягкой подложке'],
  ['click', 'Щелчок', 'Короткий и сухой'],
  ['drops', 'Капли', 'Округлые, похожи на воду'],
  ['glass', 'Стекло', 'Светлый приглушённый звон'],
  ['marimba', 'Маримба', 'Мягкие ноты, у каждого хода своя'],
];

export const SOUNDS: [Sound, string][] = [
  ['move', 'Ход'],
  ['capture', 'Взятие'],
  ['castle', 'Рокировка'],
  ['promote', 'Превращение пешки'],
  ['check', 'Шах'],
  ['illegal', 'Запрещённый ход'],
  ['correct', 'Верный ответ'],
  ['wrong', 'Неверный ответ'],
  ['start', 'Новая партия'],
  ['victory', 'Победа'],
  ['defeat', 'Поражение'],
  ['draw', 'Ничья'],
];

/** Sounds that come one after another have several recordings, or a fast line sounds like a machine. */
const variants = (set: SoundSet, sound: Sound) =>
  sound === 'move' && set === 'wood' ? 4 : sound === 'move' || sound === 'capture' || sound === 'check' ? 3 : 1;
/** The answer to a move sounds this much later than the move, in milliseconds. */
export const ANSWER_AFTER = 350;
/** A new sound silences the one before it, in seconds. */
const FADE = 0.04;

let last = 0;
let playing: GainNode | null = null;
let context: AudioContext | null = null;
let tuned: SoundLook & { muted: boolean } = { soundSet: 'wood', sounds: {}, volume: 100, muted: false };
const loaded = new Map<string, Promise<AudioBuffer>>();

/** Every screen plays through the same settings. */
export function tuneSound(settings: SoundLook & { muted: boolean }): void {
  tuned = settings;
}

function load(audio: AudioContext, url: string): Promise<AudioBuffer> {
  let buffer = loaded.get(url);
  if (!buffer) {
    buffer = fetch(url)
      .then((response) => response.arrayBuffer())
      .then((data) => audio.decodeAudioData(data));
    buffer.catch(() => loaded.delete(url));
    loaded.set(url, buffer);
  }
  return buffer;
}

/** Which sound fits a move. `lost` tells whether the mate was given to the player. */
export function soundOf(san: string, end: Outcome, lost: boolean): Sound {
  if (end === 'checkmate') return lost ? 'defeat' : 'victory';
  if (end) return 'draw';
  if (san.includes('+')) return 'check';
  if (san.includes('=')) return 'promote';
  if (san.startsWith('O-O')) return 'castle';
  return san.includes('x') ? 'capture' : 'move';
}

const known = (set: string | undefined): set is SoundSet => SOUND_SETS.some(([id]) => id === set);

/** Opening the sound card takes up to half a second, so it happens while nobody waits and not at the first move. */
export function prepareSound(): void {
  const open = () => {
    if (tuned.muted) return;
    try {
      context ??= new AudioContext();
    } catch {
      // No sound here: `hear` keeps quiet about it too.
    }
  };
  if ('requestIdleCallback' in window) window.requestIdleCallback(open, { timeout: 3000 });
  else setTimeout(open, 1500);
}

/** Plays a sound from the settings even when the trainer is muted: that is how they are tried on. */
export async function hear(sound: Sound, { soundSet, sounds, volume }: SoundLook = tuned): Promise<void> {
  const own = sounds[sound];
  if (own === 'off') return;
  // Sets of earlier versions may still be in the settings.
  const set = known(own) ? own : known(soundSet) ? soundSet : 'wood';
  try {
    context ??= new AudioContext();
    if (context.state === 'suspended') void context.resume();
    const source = context.createBufferSource();
    // Never the same recording twice in a row.
    const count = variants(set, sound);
    last = count === 1 ? 0 : (last + 1 + Math.floor(Math.random() * (count - 1))) % count;
    source.buffer = await load(context, `/sounds/${set}/${sound}-${last + 1}.mp3`);
    playing?.gain.setTargetAtTime(0, context.currentTime, FADE / 3);
    playing = context.createGain();
    playing.gain.value = volume / 100;
    source.connect(playing).connect(context.destination);
    source.start();
  } catch {
    // A missing sound must never get in the way of a move.
  }
}

/** `after` in milliseconds lets the sound of the move before it be heard. */
export function play(sound: Sound, after = 0): void {
  window.setTimeout(() => {
    if (!tuned.muted) void hear(sound);
  }, after);
}
