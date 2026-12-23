import { existsSync, readFileSync } from 'node:fs';
import * as ort from 'onnxruntime-web/wasm';
import { describe, expect, it } from 'vitest';
import { encodePositions, moveIndex, pickHumanMove, readPrediction } from '../src/lib/maia';
import reference from './maia-reference.json';

const START = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';

describe('Maia input and output', () => {
  it('shows Black the board from its own side', () => {
    expect(encodePositions([START.replace(' w ', ' b ')])).toEqual(encodePositions([START]));
    expect(encodePositions([START]).reduce((a, b) => a + b)).toBe(32 * 8);
  });
  it('numbers moves like the original', () => {
    expect(moveIndex('a1b1', false)).toBe(1);
    expect(moveIndex('e7e5', true)).toBe(moveIndex('e2e4', false));
    expect(moveIndex('h7h8n', false)).toBe(64 * 64 + 255);
  });
  it('never picks a very rare move', () => {
    const moves = [['a', 0.7], ['b', 0.27], ['c', 0.03]].map(([uci, share]) => ({ uci, san: uci, share }) as never);
    expect(pickHumanMove(moves, 0)).toMatchObject({ uci: 'a' });
    expect(pickHumanMove(moves, 0.9999)).toMatchObject({ uci: 'b' });
  });
});

const weights = 'data/maia3-5m.pt';
describe.skipIf(!existsSync(weights))('Maia against the original PyTorch model', () => {
  it('gives the same answers', async () => {
    ort.env.wasm.numThreads = 1;
    const session = await ort.InferenceSession.create(new Uint8Array(readFileSync('public/maia3-5m.onnx')), {
      externalData: [{ path: 'maia3-5m.pt', data: new Uint8Array(readFileSync(weights)) }],
    });
    for (const game of reference) {
      const output = await session.run({
        tokens: new ort.Tensor('float32', encodePositions(game.fens), [1, 64, 96]),
        self_elo: new ort.Tensor('float32', [game.self], [1]),
        oppo_elo: new ort.Tensor('float32', [game.opponent], [1]),
      });
      const fen = game.fens.at(-1)!;
      const answer = readPrediction(fen, game.self, output.policy.data as Float32Array, output.value.data as Float32Array);
      game.top.forEach(([uci, share], i) => {
        expect(answer.moves[i].uci).toBe(uci);
        expect(answer.moves[i].share).toBeCloseTo(share as number, 3);
      });
      const black = fen.split(' ')[1] === 'b';
      expect(answer.result.white).toBeCloseTo(black ? game.result.loss : game.result.win, 3);
    }
  }, 60_000);
});
