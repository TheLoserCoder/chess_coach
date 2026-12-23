import { ArrowLeft, Minus, Target, TrendingDown, TrendingUp } from 'lucide-react';
import { useMemo, useState } from 'react';
import type { Phase } from '../lib/mistakes';
import { buildReport, ENOUGH_GAMES, type MoveRow, type Pattern } from '../lib/report';
import { figurine } from '../lib/uci';
import { advice, isMistakeKind, phaseNames } from './advice';
import { Choice, Empty } from './kit';
import { MiniBoard } from './MiniBoard';
import { href } from './router';
import { useMoves } from './useReport';

const phases = [['all', 'Вся партия'], ['opening', 'Дебют'], ['middlegame', 'Середина'], ['endgame', 'Эндшпиль']] as const;
const colors = [['all', 'Оба цвета'], ['w', 'Белые'], ['b', 'Чёрные']] as const;
const day = (iso: string) => new Date(iso).toLocaleDateString('ru', { day: 'numeric', month: 'short' });

export function Stats({ kind }: { kind?: string }) {
  const { rows, progress, error } = useMoves();
  const [phase, setPhase] = useState<Phase | 'all'>('all');
  const [color, setColor] = useState<'all' | 'w' | 'b'>('all');
  const report = useMemo(
    () =>
      rows &&
      buildReport(rows.filter((row) => (phase === 'all' || row.phase === phase) && (color === 'all' || row.fen.split(' ')[1] === color))),
    [rows, phase, color],
  );

  if (error) return <main className="page"><p className="error" role="alert">{error}</p></main>;
  if (!rows || !report) return <main className="page" />;
  if (isMistakeKind(kind)) return <Detail rows={rows.filter((row) => row.kind === kind)} kind={kind} />;

  return (
    <main className="page">
      <header className="page-header">
        <h1>Типовые ошибки</h1>
        <p className="muted">
          {report.games} партий, {report.moves} ходов
          {progress.done < progress.total && `, разбираю ещё ${progress.total - progress.done}`}
        </p>
      </header>
      {rows.length === 0 ? (
        <Empty
          text={progress.total ? 'Разбираю первые ходы. Держите тренажёр открытым.' : 'Здесь появятся ошибки из ваших партий.'}
          action={progress.total ? undefined : <a className="button primary" href="#/games">Добавить партии</a>}
        />
      ) : (
        <>
          <div className="filters">
            <Choice label="Часть партии" value={phase} options={phases} onChange={setPhase} />
            <Choice label="Цвет" value={color} options={colors} onChange={setColor} />
          </div>
          {report.patterns.length === 0 && <p>Таких ошибок нет.</p>}
          <ul className="mistakes">
            {report.patterns.map((pattern, i) => (
              <Row key={pattern.kind} pattern={pattern} first={i === 0} trend={report.games >= ENOUGH_GAMES} />
            ))}
          </ul>
          {report.games < ENOUGH_GAMES && <p className="muted">Выводы станут надёжнее примерно с {ENOUGH_GAMES} партий.</p>}
          {report.habits.length > 0 && (
            <section>
              <h2>Повторяете один и тот же ход</h2>
              <div className="examples">
                {report.habits.map((habit) => (
                  <Example key={habit.example.id} row={habit.example} note={`${habit.count} раза`} />
                ))}
              </div>
            </section>
          )}
          <section>
            <h2>Ошибок на 100 ходов</h2>
            <dl className="numbers">
              {report.phases.filter((row) => row.moves > 0).map((row) => (
                <div key={row.phase}>
                  <dt>{phaseNames[row.phase]}</dt>
                  <dd>{row.rate.toFixed(1).replace('.', ',')}</dd>
                </div>
              ))}
            </dl>
          </section>
        </>
      )}
    </main>
  );
}

function Row({ pattern, first, trend }: { pattern: Pattern; first: boolean; trend: boolean }) {
  const { title, what } = advice[pattern.kind];
  const example = pattern.examples[0];
  const change = pattern.now - pattern.before;
  const [Icon, tone, label] = Math.abs(change) < 0.5
    ? [Minus, 'muted', 'Так же часто, как раньше'] as const
    : change < 0 ? [TrendingDown, 'good', 'Реже, чем раньше'] as const : [TrendingUp, 'bad', 'Чаще, чем раньше'] as const;
  return (
    <li>
      <a href={href('stats', pattern.kind)}>
        <MiniBoard fen={example.fen} orientation={example.fen.split(' ')[1] === 'w' ? 'white' : 'black'} />
        <span className="name">
          <strong>{title}</strong>
          <span className="muted">{what}</span>
        </span>
        <span className="count">
          {pattern.count}
          {trend && <Icon className={tone} size={18} role="img" aria-label={label} />}
        </span>
        <span className="mastery" role="img" aria-label={`Решено ${pattern.solved} из ${pattern.count}`} title={`Решено ${pattern.solved} из ${pattern.count}`}>
          <i style={{ width: `${(pattern.solved / pattern.count) * 100}%` }} />
        </span>
      </a>
      <a className={`button${first ? ' primary' : ''}`} href={href('train', pattern.kind)}>
        <Target size={18} strokeWidth={1.75} />
        Тренировать
      </a>
    </li>
  );
}

function Detail({ rows, kind }: { rows: MoveRow[]; kind: keyof typeof advice }) {
  const { title, what, tip } = advice[kind];
  const [shown, setShown] = useState(12);
  const recent = [...rows].reverse();
  return (
    <main className="page">
      <a className="back" href="#/stats"><ArrowLeft size={18} /> Все ошибки</a>
      <header className="page-header">
        <h1>{title}</h1>
        <a className="button primary" href={href('train', kind)}>
          <Target size={18} strokeWidth={1.75} />
          Тренировать
        </a>
      </header>
      <p>{what}. {tip}</p>
      <div className="examples">
        {recent.slice(0, shown).map((row) => (
          <Example key={row.id} row={row} note={day(row.playedAt)} />
        ))}
      </div>
      {rows.length > shown && <button onClick={() => setShown((n) => n + 24)}>Показать ещё</button>}
    </main>
  );
}

function Example({ row, note }: { row: MoveRow; note: string }) {
  return (
    <a className="example" href={`#/play?fen=${encodeURIComponent(row.fen)}`} title="Открыть на доске">
      <MiniBoard
        fen={row.fen}
        orientation={row.fen.split(' ')[1] === 'w' ? 'white' : 'black'}
        arrows={[{ uci: row.uci, tone: 'bad' }, { uci: row.best, tone: 'good', main: true }]}
      />
      <span><b className="bad">{figurine(row.san)}</b> → <b className="good">{figurine(row.bestLine.replace(/^\d+\.+/, '').split(' ')[0])}</b></span>
      <span className="muted">{note}</span>
    </a>
  );
}
