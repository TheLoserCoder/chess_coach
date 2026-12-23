import { useEffect, useRef, useState } from 'react';
import { encodePositions, readPrediction, type Prediction } from '../lib/maia';
import type { MaiaReply, MaiaRequest } from '../lib/maia-worker';
import { finalScore } from '../lib/review';

export type MaiaStatus = { state: 'off' | 'loading' | 'ready' } | { state: 'error'; message: string };

/** Asks Maia what people of the given rating play. `fens` is the game so far, current position last. */
export function useMaia(enabled: boolean, fens: string[], rating: number): { status: MaiaStatus; prediction?: Prediction } {
  const worker = useRef<Worker | null>(null);
  const lastId = useRef(0);
  const asked = useRef<{ id: number; fen: string; rating: number } | null>(null);
  const [status, setStatus] = useState<MaiaStatus>({ state: 'off' });
  const [prediction, setPrediction] = useState<Prediction>();

  useEffect(() => {
    if (!enabled) return;
    setStatus({ state: 'loading' });
    const started = new Worker(new URL('../lib/maia-worker.ts', import.meta.url), { type: 'module' });
    worker.current = started;
    started.onmessage = ({ data }: MessageEvent<MaiaReply>) => {
      if (data.type === 'ready') setStatus({ state: 'ready' });
      else if (data.type === 'answer') {
        const question = asked.current;
        if (question?.id === data.id) setPrediction(readPrediction(question.fen, question.rating, data.policy, data.value));
      } else setStatus({ state: 'error', message: data.message });
    };
    started.onerror = (event) => setStatus({ state: 'error', message: event.message || 'не удалось загрузить' });
    return () => {
      started.terminate();
      worker.current = null;
      setStatus({ state: 'off' });
    };
  }, [enabled]);

  const fen = fens[fens.length - 1];
  const game = fens.join('|');
  useEffect(() => {
    setPrediction(undefined);
    if (!enabled || finalScore(fen)) {
      asked.current = null;
      return;
    }
    asked.current = { id: ++lastId.current, fen, rating };
    worker.current?.postMessage({ id: asked.current.id, tokens: encodePositions(game.split('|')), rating } satisfies MaiaRequest);
  }, [enabled, fen, game, rating]);

  // The effect clears an old answer only after the first render, so check it here too.
  const fresh = prediction?.fen === fen && prediction.rating === rating;
  return { status, prediction: fresh ? prediction : undefined };
}
