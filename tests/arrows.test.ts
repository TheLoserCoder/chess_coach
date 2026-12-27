import { pathToFileURL } from 'node:url';
import { readdirSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
// @ts-expect-error plain JS module
import { lostArrows } from '../server/arrows.mjs';
import type { Shape } from '../src/lib/course';
import { coursesDir } from './lessons';

const dir = pathToFileURL(`${coursesDir}/`);

/** Every picture of a course with the position it is drawn on. */
function pictures(node: unknown, path = '', fen = ''): string[] {
  if (Array.isArray(node)) return node.flatMap((item, i) => pictures(item, `${path}/${item?.id ?? i}`, fen));
  if (!node || typeof node !== 'object') return [];
  const part = node as Record<string, unknown> & { fen?: string; uci?: string; shapes?: Shape[] };
  const here = part.fen ?? fen;
  const lost = part.shapes ? lostArrows(here, part.shapes, part.uci) : [];
  return [
    ...(lost.length ? [`${path}: ${lost.join(' ')}`] : []),
    ...Object.entries(part).flatMap(([key, value]) => (key === 'shapes' ? [] : pictures(value, `${path}/${key}`, here))),
  ];
}

describe('arrows of the lessons', () => {
  const afterQxf3 = 'rn1qkb1r/ppp2ppp/5n2/4p3/2B1P3/5Q2/PPP2PPP/RNB1K2R w KQkq - 2 7';

  it('start from a piece that can make the move', () => {
    expect(lostArrows(afterQxf3, [{ from: 'd1', to: 'b3' }, { from: 'b3', to: 'b7' }])).toEqual(['d1b3', 'b3b7']);
    expect(lostArrows(afterQxf3, [{ from: 'f3', to: 'b3' }, { from: 'b3', to: 'b7' }, { from: 'b3', to: 'f7' }])).toEqual([]);
    expect(lostArrows(afterQxf3, [{ from: 'e1', to: 'g1' }, { from: 'f1', to: 'd1' }])).toEqual([]);
  });

  it.each(readdirSync(dir).filter((name) => name.endsWith('.json')))('%s', (name) => {
    expect(pictures(JSON.parse(readFileSync(new URL(name, dir), 'utf8')))).toEqual([]);
  });
});
