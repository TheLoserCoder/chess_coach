import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { SYSTEM, THEMES } from '../src/ui/themes';

const css = readFileSync('src/themes.css', 'utf8');
const blocks = new Map([...css.matchAll(/\[data-theme='(\w+)'\] \{([^}]*)\}/g)].map(([, id, body]) => [id, body]));
const tokens = (id: string) => Object.fromEntries([...blocks.get(id)!.matchAll(/--([\w-]+): ([^;]+);/g)].map(([, name, value]) => [name, value]));

const light = (hex: string) => {
  const [r, g, b] = [1, 3, 5].map((at) => parseInt(hex.slice(at, at + 2), 16) / 255).map((c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const contrast = (a: string, b: string) => {
  const [low, high] = [light(a), light(b)].sort((x, y) => x - y);
  return (high + 0.05) / (low + 0.05);
};

describe('themes', () => {
  it('are the same in the list and in the styles', () => {
    expect([...blocks.keys()]).toEqual(THEMES.map(([id]) => id));
    for (const [id, , kind] of THEMES) expect(blocks.get(id)).toContain(`color-scheme: ${kind};`);
    // The first drawing of the page knows the two themes of the system as well.
    expect(readFileSync('index.html', 'utf8')).toContain(`? '${SYSTEM.light}' : '${SYSTEM.dark}'`);
  });

  it.each(THEMES.map(([id]) => id))('%s has every colour and can be read', (id) => {
    const colors = tokens(id);
    expect(Object.keys(colors)).toEqual(Object.keys(tokens('warm')));
    const backs = ['bg', 'panel', 'raised'];
    for (const back of backs) {
      for (const text of ['ink', 'muted', 'good', 'warn', 'bad', 'text-move', 'opinion']) expect(contrast(colors[text], colors[back]), `${text} on ${back}`).toBeGreaterThanOrEqual(4.5);
      expect(contrast(colors.accent, colors[back]), `accent on ${back}`).toBeGreaterThanOrEqual(3);
    }
    expect(contrast(colors['on-accent'], colors.accent)).toBeGreaterThanOrEqual(4.5);
    for (const pace of ['bullet', 'blitz', 'rapid', 'classic', 'free']) expect(contrast(colors[`pace-${pace}`], colors.panel), pace).toBeGreaterThanOrEqual(3);
  });
});
