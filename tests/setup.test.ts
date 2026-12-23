import { expect, test } from 'vitest';
import { EMPTY_BOARD, readSetup, setupFen, setupProblem, START_SETUP } from '../src/lib/setup';
import { START_FEN } from '../src/lib/tree';

test('the starting setup gives the starting position', () => {
  expect(setupFen(START_SETUP)).toBe(START_FEN);
  expect(setupProblem(START_SETUP)).toBeNull();
});

test('castling needs the king and the rook at home', () => {
  expect(setupFen({ pieces: 'r3k2r/8/8/8/8/8/8/R4K1R', turn: 'b', castling: 'KQkq' })).toBe('r3k2r/8/8/8/8/8/8/R4K1R b kq - 0 1');
});

test.each([
  [EMPTY_BOARD, 'w', 'белого короля'],
  ['4k3/8/8/8/8/8/8/3KK3', 'w', 'больше одного'],
  ['4k2P/8/8/8/8/8/8/4K3', 'w', 'Пешки'],
  ['4k3/8/8/8/8/8/8/4RK2', 'w', 'под шахом'],
] as const)('explains why %s is impossible', (pieces, turn, text) => {
  expect(setupProblem({ pieces, turn, castling: '' })).toContain(text);
});

test('reads a FEN and refuses other text', () => {
  expect(readSetup(START_FEN)).toEqual(START_SETUP);
  expect(readSetup('4k3/8/8/8/8/8/8/4K3')).toEqual({ pieces: '4k3/8/8/8/8/8/8/4K3', turn: 'w', castling: '-' });
  expect(readSetup('4k3/9/8/8/8/8/8/4K3')).toBeNull();
  expect(readSetup('1. e4 e5')).toBeNull();
});
