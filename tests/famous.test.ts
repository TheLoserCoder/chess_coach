import { Chess } from 'chess.js';
import { expect, test } from 'vitest';
import games from '../content/famous.json';

test('every famous game can be played through, and a mate matches the result', () => {
  for (const game of games) {
    const chess = new Chess();
    for (const san of game.moves.split(' ')) chess.move(san);
    if (chess.isCheckmate()) expect(game.result, game.white).toBe(chess.turn() === 'w' ? '0-1' : '1-0');
  }
});
