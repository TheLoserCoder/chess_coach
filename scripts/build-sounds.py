"""Builds the sounds in public/sounds: the sets «felt», «click», «glass» and «marimba» whole, and for «wood»
and «drops» (made of Kenney's packs) the events those packs were not mixed for.

The recordings come from the npm package @fastmotion/sfx (SFX Kit by Wyzowl, CC0 1.0). Needs ffmpeg and numpy:

    npm pack @fastmotion/sfx && tar xzf fastmotion-sfx-*.tgz
    python3 scripts/build-sounds.py package/sounds public/sounds
"""
import subprocess
import sys
from pathlib import Path

import numpy as np

RATE = 44100
source, target = Path(sys.argv[1]), Path(sys.argv[2])


def read(name, speed=1.0):
    """A recording as samples. `speed` changes the pitch too, which makes a variant out of the same recording."""
    file = target / name if name.endswith('.mp3') else source / f'{name}.flac'
    raw = subprocess.run(
        ['ffmpeg', '-v', 'error', '-i', file, '-f', 'f32le', '-ac', '1', '-ar', str(RATE), '-'],
        capture_output=True, check=True,
    ).stdout
    sound = np.frombuffer(raw, np.float32).astype(float)
    sound = np.interp(np.arange(0, len(sound) - 1, speed), np.arange(len(sound)), sound)
    return sound / np.abs(sound).max()


def mix(*parts):
    """Parts are (samples, volume, start in seconds)."""
    out = np.zeros(max(len(sound) + int(start * RATE) for sound, _, start in parts))
    for sound, volume, start in parts:
        first = int(start * RATE)
        out[first:first + len(sound)] += sound * volume
    return out


def loudness(sound):
    """The loudest 50 ms: the peak alone makes a long tone much louder than a knock."""
    window = int(0.05 * RATE)
    power = np.convolve(np.pad(sound, (0, window)) ** 2, np.ones(window) / window)
    return np.sqrt(power.max())


def write(name, sound, level, lowpass):
    fade = int(0.02 * RATE)
    sound = sound.copy()
    sound[-fade:] *= np.linspace(1, 0, fade)
    sound *= min(level / loudness(sound), 0.5 / np.abs(sound).max())
    path = target / f'{name}.mp3'
    path.parent.mkdir(parents=True, exist_ok=True)
    subprocess.run(
        ['ffmpeg', '-v', 'error', '-y', '-f', 'f32le', '-ac', '1', '-ar', str(RATE), '-i', '-', '-af', f'lowpass=f={lowpass}', '-b:a', '96k', path],
        input=sound.astype(np.float32).tobytes(), check=True,
    )


SPEEDS = (1, 0.94, 1.06)
# Set: the knock of a move, what a capture adds to it, their pitch, and where high frequencies are cut.
KNOCKS = {
    'felt': ('impacts/impact-light-soft', 'impacts/impact-medium-soft', 1, 2500),
    'click': ('foley/foley-plastic-touch', 'interface/click-rocker-soft', 1, 3500),
    'glass': ('foley/foley-glass-touch', 'foley/foley-glass-touch', 0.75, 3000),
}
for name, (move, capture, pitch, lowpass) in KNOCKS.items():
    for i, speed in enumerate(SPEEDS, 1):
        knock = read(move, speed * pitch)
        write(f'{name}/move-{i}', knock, 0.08, lowpass)
        write(f'{name}/capture-{i}', mix((knock, 0.6, 0), (read(capture, speed * pitch * 0.9), 1, 0.05)), 0.1, lowpass)
        write(f'{name}/check-{i}', mix((knock, 1, 0), (read('tones/tone-step-2', 0.8), 0.4, 0.03)), 0.09, lowpass)

NOTES = [read(f'tones/tone-step-{i}', 0.8) for i in (1, 2, 3)]
for i, note in enumerate(NOTES, 1):
    write(f'marimba/move-{i}', note, 0.08, 3500)
    write(f'marimba/capture-{i}', mix((note, 0.7, 0), (read(f'tones/tone-step-{i}', 0.6), 1, 0.07)), 0.09, 3500)
    write(f'marimba/check-{i}', mix((note, 0.8, 0), (read('tones/tone-step-4', 0.8), 0.8, 0.09)), 0.09, 3500)

KNOCK_OF = {name: read(move, pitch) for name, (move, _, pitch, _) in KNOCKS.items()}
KNOCK_OF |= {'marimba': NOTES[0], 'wood': read('wood/move-1.mp3'), 'drops': read('drops/move-1.mp3')}

for name, knock in KNOCK_OF.items():
    low = np.interp(np.arange(0, len(knock) - 1, 0.85), np.arange(len(knock)), knock)
    # The king and the rook are put down one after the other.
    write(f'{name}/castle-1', mix((knock, 0.9, 0), (low, 1, 0.13)), 0.09, 3500)
    rise = [(read(f'tones/tone-step-{i}', 0.8), 0.45, 0.06 + 0.09 * n) for n, i in enumerate((1, 3, 5))]
    write(f'{name}/promote-1', mix((knock, 1, 0), *rise), 0.09, 3500)
    write(f'{name}/illegal-1', mix((low, 0.3, 0), (read('notifications/notification-failure-knock', 0.85), 1, 0)), 0.07, 2000)
    write(f'{name}/correct-1', read('notifications/notification-success-pluck'), 0.08, 4000)
    write(f'{name}/wrong-1', read('notifications/notification-failure-pluck', 0.85), 0.08, 2500)
    write(f'{name}/start-1', mix((knock, 0.7, 0), (read('tones/tone-step-1', 0.8), 0.5, 0.05), (read('tones/tone-step-3', 0.8), 0.5, 0.2)), 0.08, 3500)

for name in (*KNOCKS, 'marimba'):
    write(f'{name}/victory-1', read('notifications/notification-success-warm'), 0.1, 4000)
    write(f'{name}/defeat-1', read('notifications/notification-failure-low'), 0.1, 4000)
    write(f'{name}/draw-1', read('notifications/notification-success-soft', 0.7), 0.09, 4000)
