/// <reference lib="webworker" />
import * as ort from 'onnxruntime-web/wasm';

export interface MaiaRequest {
  id: number;
  tokens: Float32Array;
  rating: number;
}

export type MaiaReply =
  | { type: 'ready' }
  | { type: 'failed'; message: string }
  | { type: 'answer'; id: number; policy: Float32Array; value: Float32Array }
  | { type: 'error'; id: number; message: string };

const post = (reply: MaiaReply) => self.postMessage(reply);

// One thread is enough for this small network and leaves the cores to Stockfish.
ort.env.wasm.numThreads = 1;

async function load(url: string): Promise<Uint8Array> {
  const response = await fetch(url);
  if (response.status === 404) throw new Error('веса Maia ещё не скачаны, перезапустите тренажёр с интернетом');
  if (!response.ok) throw new Error(`сервер ответил ${response.status}`);
  return new Uint8Array(await response.arrayBuffer());
}

const session = (async () => {
  const [graph, weights] = await Promise.all([load('/maia3-5m.onnx'), load('/maia/maia3-5m.pt')]);
  return ort.InferenceSession.create(graph, {
    executionProviders: ['wasm'],
    externalData: [{ path: 'maia3-5m.pt', data: weights }],
  });
})();

session.then(
  () => post({ type: 'ready' }),
  (error) => post({ type: 'failed', message: error instanceof Error ? error.message : String(error) }),
);

let queue: Promise<unknown> = Promise.resolve();

self.onmessage = ({ data }: MessageEvent<MaiaRequest>) => {
  queue = queue.then(async () => {
    try {
      const model = await session;
      const rating = () => new ort.Tensor('float32', [data.rating], [1]);
      const output = await model.run({
        tokens: new ort.Tensor('float32', data.tokens, [1, 64, data.tokens.length / 64]),
        self_elo: rating(),
        oppo_elo: rating(),
      });
      post({ type: 'answer', id: data.id, policy: output.policy.data as Float32Array, value: output.value.data as Float32Array });
    } catch (error) {
      post({ type: 'error', id: data.id, message: error instanceof Error ? error.message : String(error) });
    }
  });
};
