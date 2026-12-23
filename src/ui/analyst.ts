import { Engine } from '../lib/engine';
import { judgeMove } from '../lib/mistakes';
import { finalScore } from '../lib/review';
import type { Analysis } from '../lib/uci';
import { api } from './api';

const DEPTH = 14;

/**
 * A second, light engine that judges stored moves in the background, so that a move
 * counts even if the player did not wait for its review on the board.
 */
class Analyst {
  private engine: Promise<Engine> | null = null;
  private running = false;
  private again = false;
  private listeners = new Set<() => void>();

  private start(): Promise<Engine> {
    this.engine ??= Engine.start('lite', 2).catch((error) => {
      this.engine = null;
      throw error;
    });
    return this.engine;
  }

  async analyse(fen: string, lines = 1, depth = DEPTH): Promise<Analysis | null> {
    if (finalScore(fen)) return null;
    return (await this.start()).analyse(fen, { depth, lines }, new AbortController().signal);
  }

  /** Called after every batch of new verdicts. */
  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  /** Judges everything that waits. Unfinished work continues at the next start. */
  async wake(): Promise<void> {
    this.again = true;
    if (this.running) return;
    this.running = true;
    try {
      while (this.again) {
        this.again = false;
        for (let batch = await api.pending(); batch.length; batch = await api.pending()) {
          for (const move of batch) {
            const before = await this.analyse(move.fen);
            const after = await this.analyse(move.after);
            const verdict = before && judgeMove(before, move.uci, move.after, after ?? undefined);
            if (!verdict) throw new Error('Движок не дал оценку');
            await api.saveVerdict(move.id, verdict);
          }
          this.listeners.forEach((listener) => listener());
        }
      }
    } catch (error) {
      console.warn('Analyst paused:', error);
    } finally {
      this.running = false;
    }
  }
}

export const analyst = new Analyst();
