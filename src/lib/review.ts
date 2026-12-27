import { outcome } from './tree';
import { formatScore, numbered, pvToSan, winPercent, type Analysis, type Score } from './uci';

export type Verdict = 'best' | 'good' | 'inaccuracy' | 'mistake' | 'blunder';

export interface Review {
  verdict: Verdict;
  title: string;
  text: string;
  /** Best alternative, as UCI, when the played move was not it. */
  better?: string;
  /** How the opponent punishes the move, as UCI. */
  reply?: string;
}

export const titles: Record<Verdict, string> = {
  best: 'Лучший ход',
  good: 'Хороший ход',
  inaccuracy: 'Неточность',
  mistake: 'Ошибка',
  blunder: 'Грубая ошибка',
};

/** The name of a move that gave away `loss` percent of the chances. */
export const verdictOf = (loss: number, best: boolean): Verdict =>
  best ? 'best' : loss >= 15 ? 'blunder' : loss >= 10 ? 'mistake' : loss >= 5 ? 'inaccuracy' : 'good';

/** Score of a finished position, or null when the game goes on. */
export function finalScore(fen: string): Score | null {
  const end = outcome(fen);
  if (!end) return null;
  if (end !== 'checkmate') return { cp: 0 };
  return { mate: fen.split(' ')[1] === 'w' ? -1 : 1 };
}

/**
 * Explains a move from engine data alone, with no AI. Every number and move in
 * the text comes from the two analyses.
 */
export function reviewMove(before: Analysis, playedUci: string, afterFen: string, after?: Analysis): Review | null {
  const best = before.lines[0];
  if (!best) return null;
  const end = outcome(afterFen);
  if (end === 'checkmate') return { verdict: 'best', title: 'Мат', text: 'Партия закончена.' };
  const score = finalScore(afterFen) ?? after?.lines[0]?.score;
  if (!score) return null;

  const white = before.fen.split(' ')[1] === 'w';
  const side = (value: Score) => (white ? winPercent(value) : 100 - winPercent(value));
  const loss = side(best.score) - side(score);
  const verdict = verdictOf(loss, best.pv[0] === playedUci);

  if (verdict === 'best' || verdict === 'good') {
    const text =
      end !== null
        ? 'Ничья.'
        : verdict === 'best'
          ? `Первый выбор движка. Оценка ${formatScore(score)}.`
          : `Почти не уступает лучшему. Оценка ${formatScore(score)}.`;
    return { verdict, title: titles[verdict], text };
  }

  const bestSans = pvToSan(before.fen, best.pv, 5);
  const parts = [`Оценка изменилась с ${formatScore(best.score)} на ${formatScore(score)}.`];
  if (bestSans.length) parts.push(`Сильнее было ${numbered(before.fen, bestSans)}.`);
  const replyLine = after?.lines[0];
  if (end !== null) parts.push('Теперь ничья.');
  else if (replyLine) parts.push(`Ответ соперника: ${numbered(afterFen, pvToSan(afterFen, replyLine.pv, 5))}.`);
  return {
    verdict,
    title: titles[verdict],
    text: parts.join(' '),
    better: best.pv[0],
    reply: end === null ? replyLine?.pv[0] : undefined,
  };
}
