import type { Outcome } from '../lib/tree';

export type SoundSet = 'wood' | 'drops';
type Sound = 'move' | 'capture' | 'check' | 'victory' | 'defeat' | 'draw';

/** Sounds that come one after another have several recordings, or a fast line sounds like a machine. */
const VARIANTS: Record<SoundSet, Record<Sound, number>> = {
  wood: { move: 4, capture: 3, check: 3, victory: 1, defeat: 1, draw: 1 },
  drops: { move: 3, capture: 3, check: 3, victory: 1, defeat: 1, draw: 1 },
};
/** A new sound silences the one before it, in seconds. */
const FADE = 0.04;

let last = 0;
let playing: GainNode | null = null;
let context: AudioContext | null = null;
const loaded = new Map<string, Promise<AudioBuffer>>();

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
  return san.includes('x') ? 'capture' : 'move';
}

export async function playSound(set: SoundSet, sound: Sound): Promise<void> {
  try {
    context ??= new AudioContext();
    if (context.state === 'suspended') void context.resume();
    const source = context.createBufferSource();
    // Sets of earlier versions may still be in the settings.
    const name = set in VARIANTS ? set : 'wood';
    // Never the same recording twice in a row.
    const count = VARIANTS[name][sound];
    last = count === 1 ? 0 : (last + 1 + Math.floor(Math.random() * (count - 1))) % count;
    source.buffer = await load(context, `/sounds/${name}/${sound}-${last + 1}.mp3`);
    playing?.gain.setTargetAtTime(0, context.currentTime, FADE / 3);
    playing = context.createGain();
    source.connect(playing).connect(context.destination);
    source.start();
  } catch {
    // A missing sound must never get in the way of a move.
  }
}
