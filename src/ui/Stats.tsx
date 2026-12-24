import { ArrowLeft, Minus, SlidersHorizontal, Target, TrendingDown, TrendingUp } from 'lucide-react';
import { useEffect, useState } from 'react';
import { ENOUGH_GAMES, type Group, type MoveRow, type Pattern, type Report, type StatsQuery } from '../lib/report';
import { figurine } from '../lib/uci';
import { advice, details, isMistakeKind, phaseNames } from './advice';
import { api } from './api';
import { Choice, Empty, Meter, Popover, Row } from './kit';
import { MiniBoard } from './MiniBoard';
import { href } from './router';
import { useReport } from './useReport';

const views = [['', 'Ошибки'], ['dates', 'По датам'], ['games', 'По партиям'], ['openings', 'По дебютам']] as const;
const periods = [['all', 'Всё время'], ['30', '30 дней'], ['7', '7 дней']] as const;
const phases = [['all', 'Вся партия'], ['opening', 'Дебют'], ['middlegame', 'Середина'], ['endgame', 'Эндшпиль']] as const;
const colors = [['all', 'Оба цвета'], ['white', 'Белые'], ['black', 'Чёрные']] as const;
const sources = [['games', 'Партии'], ['tasks', 'Задачи']] as const;
const steps = [['day', 'Дни'], ['week', 'Недели'], ['month', 'Месяцы']] as const;
const COLUMNS = [['blunders', 'Зевки'], ['missed', 'Упущено'], ['tempo', 'Темпы'], ['position', 'Позиция']] as const;
const CHART = 30;

type Step = (typeof steps)[number][0];

const comma = (value: number) => value.toFixed(1).replace('.', ',');
/** A day of the player's clock, `ago` days back. */
const dayAgo = (ago: number) => {
  const date = new Date();
  date.setDate(date.getDate() - ago);
  return date.toLocaleDateString('sv');
};
const localDay = (key: string) => new Date(`${key}T12:00`);
const shortDay = (date: Date) => date.toLocaleDateString('ru', { day: 'numeric', month: 'short', year: date.getFullYear() === new Date().getFullYear() ? undefined : 'numeric' });

function nameOf(key: string, step: Step): string {
  if (step === 'month') return localDay(`${key}-01`).toLocaleDateString('ru', { month: 'long', year: 'numeric' });
  return step === 'week' ? `с ${shortDay(localDay(key))}` : shortDay(localDay(key));
}

/** The last day of a period. */
function endOf(key: string, step: Step): string {
  if (step === 'day') return key;
  const date = localDay(step === 'month' ? `${key}-01` : key);
  if (step === 'week') date.setDate(date.getDate() + 6);
  else date.setMonth(date.getMonth() + 1, 0);
  return date.toLocaleDateString('sv');
}

const movesOf = (query: StatsQuery) => `${href('stats', 'moves')}?${new URLSearchParams(query)}`;

export function Stats({ view = '', query }: { view?: string; query: URLSearchParams }) {
  if (view === 'moves') return <Moves key={query.toString()} query={Object.fromEntries(query)} />;
  if (isMistakeKind(view)) return <Moves key={view} query={{ kind: view }} />;
  return <Overview view={view} />;
}

function Overview({ view }: { view: string }) {
  const [period, setPeriod] = useState<(typeof periods)[number][0]>('all');
  const [phase, setPhase] = useState<(typeof phases)[number][0]>('all');
  const [color, setColor] = useState<(typeof colors)[number][0]>('all');
  const [source, setSource] = useState<(typeof sources)[number][0]>('games');
  const [step, setStep] = useState<Step>('day');
  const filter: StatsQuery = { source, phase, color, ...(period === 'all' ? {} : { from: dayAgo(Number(period) - 1) }) };
  const by = { dates: step, games: 'game', openings: 'opening' }[view];
  const { report, waiting, error } = useReport(by ? { ...filter, by } : filter);

  if (error) return <main className="page"><p className="error" role="alert">{error}</p></main>;
  if (!report) return <main className="page" />;
  const { total, groups } = report;
  const name = (options: readonly (readonly [string, string])[], value: string) => options.find(([key]) => key === value)![1];
  const chosen = [name(sources, source), phase !== 'all' && name(phases, phase), color !== 'all' && name(colors, color)].filter(Boolean).join(', ').toLowerCase();
  return (
    <main className="page">
      <header className="page-header">
        <h1>Статистика ошибок</h1>
        {waiting > 0 && <p className="muted" role="status">Разбираю ещё {waiting}</p>}
      </header>
      <nav className="tabs page-tabs" aria-label="Вид статистики">
        {views.map(([key, name]) => <a key={key} href={key ? href('stats', key) : '#/stats'} aria-current={view === key ? 'page' : undefined}>{name}</a>)}
      </nav>
      <div className="filters">
        <Choice label="Период" value={period} options={periods} onChange={setPeriod} />
        <Popover label="Что считать" className="chip" trigger={<><SlidersHorizontal size={16} strokeWidth={1.75} />Ходы: {chosen}</>}>
          {() => (
            <div className="stack">
              <Choice label="Откуда ходы" value={source} options={sources} onChange={setSource} />
              <Choice label="Часть партии" value={phase} options={phases} onChange={setPhase} />
              <Choice label="Цвет" value={color} options={colors} onChange={setColor} />
            </div>
          )}
        </Popover>
      </div>
      {total.moves === 0 ? <Nothing report={report} waiting={waiting} /> : (
        <>
          <Numbers report={report} filter={filter} />
          {view === 'dates' && groups ? <Dates groups={groups} step={step} setStep={setStep} filter={filter} />
            : view === 'games' && groups ? (
              <Table name="Партия" groups={groups} filter={(group) => ({ ...filter, game: group.key })} title={(group) => (
                <><i className={`side ${group.side}`} role="img" aria-label={group.side === 'white' ? 'Белыми' : 'Чёрными'} /> {group.opponent} <span className="muted">{shortDay(new Date(group.at))}</span></>
              )} />
            )
            : view === 'openings' && groups ? <Table name="Дебют" groups={groups} filter={(group) => ({ ...filter, opening: group.key })} title={(group) => group.key || 'Без названия'} />
            : <Kinds report={report} />}
          {report.assisted > 0 && <p className="muted">Ещё ходов с подсказками: {report.assisted}. Они хранятся отдельно и в эти числа не входят.</p>}
        </>
      )}
    </main>
  );
}

function Nothing({ report, waiting }: { report: Report; waiting: number }) {
  if (waiting) return <Empty text="Разбираю ходы. Окно можно закрыть, работа идёт в фоне." />;
  if (report.assisted) return <Empty text={`Здесь только ходы с подсказками: ${report.assisted}. Выключите под доской стрелки, и ваши собственные ходы попадут в статистику.`} action={<a className="button primary" href="#/play">Играть</a>} />;
  return <Empty text="Здесь появятся ошибки из ваших партий." action={<a className="button primary" href="#/games">Добавить партии</a>} />;
}

function Numbers({ report: { total }, filter }: { report: Report; filter: StatsQuery }) {
  const wasted = total.chances - total.chancesUsed;
  return (
    <dl className="numbers">
      <div><dt>Партий</dt><dd>{total.games}</dd></div>
      <div><dt>Своих ходов</dt><dd>{total.moves}</dd></div>
      <div><dt>Ошибок на 100 ходов</dt><dd>{comma(total.rate)}</dd></div>
      {COLUMNS.map(([key, name]) => <div key={key}><dt>{name}</dt><dd>{total[key]}</dd></div>)}
      {total.chances > 0 && (
        <div>
          <dt>Использовано ошибок соперника</dt>
          <dd>{total.chancesUsed} из {total.chances}{wasted > 0 && <a className="aside-link" href={movesOf({ ...filter, kind: 'chance' })}>упущенные</a>}</dd>
        </div>
      )}
    </dl>
  );
}

function Kinds({ report }: { report: Report }) {
  const { patterns, habits, phases: parts, total } = report;
  return (
    <>
      {patterns.length === 0 && <p>Таких ошибок нет.</p>}
      <ul className="rows">
        {patterns.map((pattern, i) => <PatternRow key={pattern.kind} pattern={pattern} first={i === 0} trend={total.games >= ENOUGH_GAMES} />)}
      </ul>
      {total.games < ENOUGH_GAMES && <p className="muted">Выводы станут надёжнее примерно с {ENOUGH_GAMES} партий.</p>}
      {habits.length > 0 && (
        <section>
          <h2>Повторяете один и тот же ход</h2>
          <div className="examples">
            {habits.map(({ count, example }) => <Example key={example.id} row={example} note={`${count} раза`} />)}
          </div>
        </section>
      )}
      <section>
        <h2>Ошибок на 100 ходов</h2>
        <dl className="numbers">
          {(['opening', 'middlegame', 'endgame'] as const).flatMap((key) => parts.filter((part) => part.key === key)).map((part) => (
            <div key={part.key}><dt>{phaseNames[part.key]}</dt><dd>{comma(part.rate)}</dd></div>
          ))}
        </dl>
      </section>
    </>
  );
}

function PatternRow({ pattern, first, trend }: { pattern: Pattern; first: boolean; trend: boolean }) {
  const { title, what } = advice[pattern.kind];
  const example = pattern.examples[0];
  const change = pattern.now - pattern.before;
  const [Icon, tone, label] = Math.abs(change) < 0.5
    ? [Minus, 'muted', 'Так же часто, как раньше'] as const
    : change < 0 ? [TrendingDown, 'good', 'Реже, чем раньше'] as const : [TrendingUp, 'bad', 'Чаще, чем раньше'] as const;
  return (
    <Row
      href={href('stats', pattern.kind)}
      media={<MiniBoard fen={example.fen} orientation={example.fen.split(' ')[1] === 'w' ? 'white' : 'black'} />}
      title={title}
      text={what}
      aside={
        <>
          <span className="count">
            {trend && <Icon className={tone} size={18} role="img" aria-label={label} />}
            {pattern.count}
          </span>
          <Meter share={pattern.solved / pattern.count} label={`Решено ${pattern.solved} из ${pattern.count}`} />
        </>
      }
      action={
        <a className={`button action${first ? ' primary' : ''}`} href={href('train', pattern.kind)}>
          <Target size={18} strokeWidth={1.75} />
          Тренировать
        </a>
      }
    />
  );
}

function Dates({ groups, step, setStep, filter }: { groups: Group[]; step: Step; setStep: (step: Step) => void; filter: StatsQuery }) {
  const shown = groups.slice(0, CHART).reverse();
  const top = Math.max(...shown.map((group) => group.rate), 1);
  const within = (group: Group): StatsQuery => {
    const from = step === 'month' ? `${group.key}-01` : group.key;
    // The first week or month may begin before the chosen period.
    return { ...filter, from: filter.from && filter.from > from ? filter.from : from, to: endOf(group.key, step) };
  };
  return (
    <>
      <section>
        <div className="page-header">
          <h2>Ошибок на 100 ходов</h2>
          <Choice label="Шаг" value={step} options={steps} onChange={setStep} />
        </div>
        {shown.length > 1 && (
          <div className="chart">
            <span className="chart-top muted">{comma(top)}</span>
            {shown.map((group) => (
              <a key={group.key} href={movesOf({ ...within(group), kind: 'mistake' })} aria-label={`${nameOf(group.key, step)}: ${comma(group.rate)} ошибок на 100 ходов`}>
                <i style={{ height: `${(group.rate / top) * 100}%` }} />
                <span className="tip"><b>{comma(group.rate)}</b>{nameOf(group.key, step)}, ходов: {group.moves}</span>
              </a>
            ))}
          </div>
        )}
        {shown.length > 1 && <div className="chart-ends muted"><span>{nameOf(shown[0].key, step)}</span><span>{nameOf(shown.at(-1)!.key, step)}</span></div>}
      </section>
      <Table name="Когда" groups={groups} filter={within} title={(group) => nameOf(group.key, step)} />
    </>
  );
}

function Table({ name, groups, title, filter }: { name: string; groups: Group[]; title: (group: Group) => React.ReactNode; filter: (group: Group) => StatsQuery }) {
  const [shown, setShown] = useState(50);
  return (
    <>
      <table className="table">
        <thead>
          <tr>
            <th>{name}</th>
            <th className="num">Ходов</th>
            {COLUMNS.map(([key, label]) => <th key={key} className="num part">{label}</th>)}
            <th className="num">Ошибок</th>
            <th className="num">На 100</th>
          </tr>
        </thead>
        <tbody>
          {groups.slice(0, shown).map((group) => (
            <tr key={group.key}>
              <th scope="row">{group.mistakes ? <a href={movesOf({ ...filter(group), kind: 'mistake' })}>{title(group)}</a> : title(group)}</th>
              <td className="num">{group.moves}</td>
              {COLUMNS.map(([key]) => <td key={key} className={`num part${group[key] ? '' : ' muted'}`}>{group[key]}</td>)}
              <td className={`num${group.mistakes ? '' : ' muted'}`}>{group.mistakes}</td>
              <td className="num">{comma(group.rate)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      {groups.length > shown && <button onClick={() => setShown((n) => n + 50)}>Показать ещё</button>}
    </>
  );
}

/** Single moves behind any number of the statistics. */
function Moves({ query }: { query: StatsQuery }) {
  const [found, setFound] = useState<{ total: number; moves: MoveRow[] } | null>(null);
  const [limit, setLimit] = useState(24);
  const [error, setError] = useState('');
  const key = JSON.stringify(query);
  useEffect(() => {
    api.moves({ ...JSON.parse(key), limit: String(limit) }).then(setFound, (reason) => setError(reason.message));
  }, [key, limit]);

  const kind = isMistakeKind(query.kind) ? query.kind : null;
  const [row] = found?.moves ?? [];
  const title = kind ? advice[kind].title
    : query.kind === 'chance' ? 'Не наказали ошибку соперника'
    : query.game ? `Партия: ${row?.opponent ?? ''}`
    : query.opening ?? (query.from ? `Ошибки: ${shortDay(localDay(query.from))}${query.to && query.to !== query.from ? ` – ${shortDay(localDay(query.to))}` : ''}` : 'Ошибки');
  return (
    <main className="page">
      <button className="back" onClick={() => history.back()}><ArrowLeft size={18} /> Назад</button>
      <header className="page-header">
        <h1>{title}</h1>
        {kind && (
          <a className="button primary" href={href('train', kind)}>
            <Target size={18} strokeWidth={1.75} />
            Тренировать
          </a>
        )}
      </header>
      {error && <p className="error" role="alert">{error}</p>}
      {kind && <p>{advice[kind].what}. {advice[kind].tip}</p>}
      {query.kind === 'chance' && <p>Соперник только что ошибся, а ваш ответ отдал часть выигрыша обратно. Когда ход соперника кажется странным, остановитесь и поищите, чем он плох.</p>}
      {found?.total === 0 && <p>Таких ходов нет.</p>}
      <div className="examples">
        {found?.moves.map((move) => (
          <Example key={move.id} row={move} note={shortDay(new Date(move.at))} about={(move.detail && details[move.detail]) || (!kind && move.kind ? advice[move.kind].title : undefined)} />
        ))}
      </div>
      {found && found.total > found.moves.length && <button onClick={() => setLimit((n) => n + 48)}>Показать ещё</button>}
    </main>
  );
}

function Example({ row, note, about }: { row: MoveRow; note: string; about?: string }) {
  return (
    <a className="example" href={`#/play?fen=${encodeURIComponent(row.fen)}`} title="Открыть на доске">
      <MiniBoard
        fen={row.fen}
        orientation={row.fen.split(' ')[1] === 'w' ? 'white' : 'black'}
        arrows={[{ uci: row.uci, tone: 'bad' }, { uci: row.best, tone: 'good', main: true }]}
      />
      <span><b className="bad">{figurine(row.san)}</b> → <b className="good">{figurine(row.bestLine.replace(/^\d+\.+/, '').split(' ')[0])}</b></span>
      <span className="muted">{note}</span>
      {about && <span className="about">{about}</span>}
    </a>
  );
}
