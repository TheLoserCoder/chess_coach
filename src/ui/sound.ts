import type { Outcome } from '../lib/tree';

export type SoundSet = 'wood' | 'piano' | 'off';
type Sound = 'move' | 'capture' | 'check' | 'victory' | 'defeat' | 'draw';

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
  if (set === 'off') return;
  try {
    context ??= new AudioContext();
    if (context.state === 'suspended') void context.resume();
    const source = context.createBufferSource();
    source.buffer = await load(context, `/sounds/${set}/${sound}.mp3`);
    source.connect(context.destination);
    source.start();
  } catch {
    // A missing sound must never get in the way of a move.
  }
}
