import { Chess } from 'chess.js';

/** Always from White's side. */
export type Score = { cp: number } | { mate: number };

export interface Line {
  rank: number;
  depth: number;
  score: Score;
  pv: string[];
}

export interface Analysis {
  fen: string;
  depth: number;
  lines: Line[];
}

/** Parses a UCI `info` line. Bounds and lines without a variation are skipped. */
export function parseInfo(text: string, whiteToMove: boolean): Line | null {
  if (!text.startsWith('info ') || /\b(lower|upper)bound\b/.test(text)) return null;
  const depth = /\bdepth (\d+)/.exec(text);
  const score = /\bscore (cp|mate) (-?\d+)/.exec(text);
  const pv = /\bpv (.+)$/.exec(text);
  if (!depth || !score || !pv) return null;
  const value = Number(score[2]) * (whiteToMove ? 1 : -1);
  return {
    rank: Number(/\bmultipv (\d+)/.exec(text)?.[1] ?? 1),
    depth: Number(depth[1]),
    score: score[1] === 'cp' ? { cp: value } : { mate: value },
    pv: pv[1].trim().split(/\s+/),
  };
}

/** White's winning chances in percent (the formula Lichess publishes for its accuracy metric). */
export function winPercent(score: Score): number {
  if ('mate' in score) return score.mate > 0 ? 100 : 0;
  return 50 + 50 * (2 / (1 + Math.exp(-0.00368208 * score.cp)) - 1);
}

export function formatScore(score: Score): string {
  if ('mate' in score) return `${score.mate > 0 ? '+' : '−'}М${Math.abs(score.mate)}`;
  const pawns = Math.abs(score.cp / 100).toFixed(1).replace('.', ',');
  if (pawns === '0,0') return '0,0';
  return (score.cp > 0 ? '+' : '−') + pawns;
}

export function pvToSan(fen: string, pv: string[], limit = 8): string[] {
  const chess = new Chess(fen);
  const result: string[] = [];
  for (const uci of pv.slice(0, limit)) {
    try {
      const move = chess.move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] });
      result.push(move.san);
    } catch {
      break;
    }
  }
  return result;
}

/** Adds move numbers to a list of SAN moves that starts from `fen`. */
export function numbered(fen: string, sans: string[]): string {
  const fields = fen.split(' ');
  let white = fields[1] === 'w';
  let number = Number(fields[5]);
  return sans
    .map((san, i) => {
      const text = white ? `${number}.${san}` : i === 0 ? `${number}...${san}` : san;
      if (!white) number++;
      white = !white;
      return text;
    })
    .join(' ');
}

const figures: Record<string, string> = { K: '♔', Q: '♕', R: '♖', B: '♗', N: '♘' };
export const figurine = (san: string): string => san.replace(/[KQRBN]/g, (letter) => figures[letter]);
