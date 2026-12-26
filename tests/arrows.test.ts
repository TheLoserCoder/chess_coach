import { readdirSync, readFileSync } from 'node:fs';
import { Chess, type PieceSymbol, type Square } from 'chess.js';
import { describe, expect, it } from 'vitest';
import type { Shape } from '../src/lib/course';

const dir = new URL('../content/courses/', import.meta.url);

type Man = { type: PieceSymbol; color: 'w' | 'b' };

/** Can this piece go there on an empty board? What stands in between is left out: an arrow may show an aim or a pin. */
function reaches({ type, color }: Man, from: string, to: string) {
  const across = Math.abs(to.charCodeAt(0) - from.charCodeAt(0));
  const up = (Number(to[1]) - Number(from[1])) * (color === 'w' ? 1 : -1);
  const far = Math.abs(up);
  if (type === 'n') return across * far === 2;
  if (type === 'k') return Math.max(across, far) === 1 || castles({ type, color }, from, to);
  if (type === 'p') return (up === 1 && across <= 1) || (up === 2 && across === 0 && from[1] === (color === 'w' ? '2' : '7'));
  return (type !== 'r' && across === far) || (type !== 'b' && (across === 0 || far === 0));
}

const castles = ({ type, color }: Man, from: string, to: string) =>
  type === 'k' && from === (color === 'w' ? 'e1' : 'e8') && to[1] === from[1] && (to[0] === 'g' || to[0] === 'c');

/**
 * Arrows that no piece can follow. A piece starts from its own square or from the end of another arrow of the same
 * picture, so a plan of several moves needs all of them drawn. After castling the rook starts from its new square.
 */
export function lostArrows(fen: string, shapes: Shape[], played?: string) {
  const board = new Chess(fen, { skipValidation: true });
  const men = new Map<string, Man[]>();
  const put = (square: string, man: Man) => {
    const there = men.get(square) ?? [];
    if (there.some((one) => one.type === man.type && one.color === man.color)) return false;
    men.set(square, [...there, man]);
    return true;
  };
  for (const square of board.board().flat()) if (square) put(square.square as Square, square);
  const arrows = shapes.filter((shape) => shape.to && shape.from + shape.to !== played?.slice(0, 4)) as Required<Shape>[];
  for (let moved = true; moved; ) {
    moved = false;
    for (const { from, to } of arrows)
      for (const man of men.get(from) ?? []) {
        if (!reaches(man, from, to)) continue;
        if (put(to, man)) moved = true;
        if (castles(man, from, to) && put((to[0] === 'g' ? 'f' : 'd') + to[1], { type: 'r', color: man.color })) moved = true;
      }
  }
  return arrows.filter(({ from, to }) => !(men.get(from) ?? []).some((man) => reaches(man, from, to))).map(({ from, to }) => from + to);
}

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
