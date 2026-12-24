import { useEffect, useState, useSyncExternalStore } from 'react';
import { figurine } from '../lib/uci';
import type { HumanMove, Prediction } from '../lib/maia';
import { api, type PositionStats } from './api';
import { useLast } from './useLast';

const ROWS = 6;
/** With fewer games the shares say nothing, so Maia's guess is shown instead. */
export const ENOUGH_GAMES = 10;
const bands = [['', 'Все'], ['0', 'до 1300'], ['1', '1300–1700'], ['2', '1700–2100'], ['3', 'от 2100']] as const;
const count = new Intl.NumberFormat('ru');

type Band = (typeof bands)[number][0];

/** Whose games count: a range of ratings or everybody. The same on every screen, remembered on this device. */
const listeners = new Set<() => void>();
let chosen: Band = bands.find(([value]) => value === localStorage.getItem('band'))?.[0] ?? '';
function chooseBand(band: Band) {
  chosen = band;
  try {
    localStorage.setItem('band', band);
  } catch {
    // It still works until the page closes.
  }
  listeners.forEach((listener) => listener());
}
const useBand = () => useSyncExternalStore((listener) => {
  listeners.add(listener);
  return () => void listeners.delete(listener);
}, () => chosen);

interface Answer {
  key: string;
  /** Null when the library could not be read. */
  stats: PositionStats | null;
}

/** What people played in a position. `undefined` while the answer is on its way. */
export function useStats(fen: string | null): PositionStats | null | undefined {
  const band = useBand();
  const [answer, setAnswer] = useState<Answer | null>(null);
  const key = `${band} ${fen}`;
  useEffect(() => {
    if (!fen) return;
    let current = true;
    api.position(fen, band).catch(() => null).then((stats) => current && setAnswer({ key, stats }));
    return () => {
      current = false;
    };
  }, [fen, band, key]);
  return answer?.key === key ? answer.stats : undefined;
}

export const isRare = (stats: PositionStats | null | undefined) => stats !== undefined && (stats?.games ?? 0) < ENOUGH_GAMES;

interface Props {
  stats: PositionStats | null | undefined;
  /** Maia's guess, for positions that are rare in the library. */
  prediction?: Prediction;
  /** The rating Maia guesses for. */
  rating: number;
  onPlay: (uci: string) => void;
}

interface Shown {
  title: string;
  about: string;
  moves: { san: string; uci: string; share: number; games?: number; white?: number; draws?: number; black?: number }[];
}

/** The moves people make in a position. It keeps its height, so that nothing jumps during a game. */
export function Popular({ stats, prediction, rating, onPlay }: Props) {
  const band = useBand();
  const rare = isRare(stats);
  let now: Shown | undefined;
  if (stats && !rare) {
    now = { title: `Партий: ${count.format(stats.games)}`, about: stats.opening?.name ?? 'Партии Lichess', moves: stats.moves.map((move) => ({ ...move, share: move.share / 100 })) };
  } else if (rare && prediction) {
    now = { title: 'Прогноз Maia', about: `Позиция редкая, поэтому это прогноз для рейтинга ${rating}`, moves: prediction.moves.filter((move: HumanMove) => move.share >= 0.005) };
  }
  const shown = useLast(now, 'popular');
  return (
    <section className={`people${now ? '' : ' stale'}`} aria-label="Ходы людей">
      <div className="people-head">
        <h2>{shown?.title ?? 'Ходы людей'}</h2>
        <select aria-label="Рейтинг людей" value={band} onChange={(event) => chooseBand(event.target.value as Band)}>
          {bands.map(([value, name]) => <option key={value} value={value}>{name}</option>)}
        </select>
      </div>
      {Array.from({ length: ROWS }, (_, i) => {
        const move = shown?.moves[i];
        const share = (part = 0) => `${Math.round((100 * part) / (move?.games || 1))}%`;
        const results = move?.games ? `Белые выиграли ${share(move.white)}, ничьих ${share(move.draws)}, чёрные выиграли ${share(move.black)}` : undefined;
        return (
          <button key={i} disabled={!move || !now} onClick={() => move && onPlay(move.uci)} title={results}>
            <span>{move && figurine(move.san)}</span>
            <strong>{move && (move.share < 0.01 ? '<1%' : `${Math.round(move.share * 100)}%`)}</strong>
            {move?.games ? (
              <span className="results" role="img" aria-label={results}>
                <i className="won" style={{ flexGrow: move.white }} /><i className="drawn" style={{ flexGrow: move.draws }} /><i className="lost" style={{ flexGrow: move.black }} />
              </span>
            ) : <span className="share"><i style={{ width: `${(move?.share ?? 0) * 100}%` }} /></span>}
            <span className="muted num">{move?.games ? count.format(move.games) : ''}</span>
          </button>
        );
      })}
      <p className="muted crop" title={shown?.about}>{shown?.about}</p>
    </section>
  );
}
