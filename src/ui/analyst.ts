import { Engine } from '../lib/engine';
import { finalScore } from '../lib/review';
import type { Analysis } from '../lib/uci';

const DEPTH = 14;

/** A second, light engine for quick questions of the page: is this answer good enough. */
class Analyst {
  private engine: Promise<Engine> | null = null;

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
}

export const analyst = new Analyst();
