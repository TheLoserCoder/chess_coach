import { describe, expect, it } from 'vitest';
import { readHex, toHex, toHsv } from '../src/lib/color';
import { BOARDS } from '../src/ui/look';
import { readPresets, writePresets, type Preset } from '../src/ui/presets';

const presets: Preset[] = [
  { id: 'a', name: 'Клуб', kind: 'board', board: BOARDS[1][1], pieces: 'merida' },
  { id: 'b', name: 'Тихо', kind: 'sound', sound: { soundSet: 'felt', sounds: { illegal: 'off', check: 'glass' }, volume: 40 } },
];

describe('presets', () => {
  it('come back from a file as they were, under new ids', () => {
    const read = readPresets(writePresets(presets));
    expect(read.map(({ id: _, ...rest }) => rest)).toEqual(presets.map(({ id: _, ...rest }) => rest));
    expect(read[0].id).not.toBe('a');
  });

  it('leaves out what is broken', () => {
    const file = JSON.parse(writePresets(presets));
    file.presets[0].board.light = 'red; background: url(x)';
    file.presets[1].sound.sounds.move = 'horn';
    expect(readPresets(JSON.stringify(file))).toMatchObject([{ name: 'Тихо', sound: { sounds: { illegal: 'off', check: 'glass' } } }]);
    for (const text of ['', '[]', 'null', '{"presets":[]}', '{"format":"chess-coach-presets","presets":{}}']) expect(readPresets(text)).toEqual([]);
  });
});

describe('a board with loaded pieces', () => {
  const file = writePresets([{ id: 'a', name: 'Моя', kind: 'board', board: BOARDS[0][1], pieces: 'own-1' }]);
  it('keeps them where they are loaded and takes the usual ones elsewhere', () => {
    expect(readPresets(file, [{ id: 'own-1', name: 'Мои' }])).toMatchObject([{ pieces: 'own-1' }]);
    expect(readPresets(file)).toMatchObject([{ name: 'Моя', pieces: 'classic' }]);
  });
});

describe('colours', () => {
  it('survive the way to hue and back', () => {
    for (const hex of ['#000000', '#ffffff', '#a9704f', '#769656', '#0a8f9c', '#ff00aa']) expect(toHex(toHsv(hex))).toBe(hex);
  });
  it('are read as people type them', () => {
    expect(readHex(' A9704F ')).toBe('#a9704f');
    expect(readHex('#fa0')).toBe('#ffaa00');
    expect(readHex('#12345')).toBeNull();
  });
});
