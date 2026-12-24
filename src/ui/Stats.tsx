import { ArrowLeft, Minus, SlidersHorizontal, Target, TrendingDown, TrendingUp } from 'lucide-react';
import { useState } from 'react';
import { ENOUGH_GAMES, type Group, type MoveRow, type Pattern, type Report, type StatsQuery } from '../lib/report';
import { figurine } from '../lib/uci';
import { advice, details, isMistakeKind, phaseNames } from './advice';
import { api } from './api';
import { Bone, BoneEmpty, BoneExamples, BoneNumbers, BoneRows, usualRows, type RowShape } from './bones';
import { Choice, Empty, Meter, Popover, Row } from './kit';
import { MiniBoard } from './MiniBoard';
import { href } from './router';
import { useLoaded, useShape } from './useLoaded';
import { useReport } from './useReport';

const views = [['', 'Ошибки'], ['dates', 'По датам'], ['games', 'По партиям'], ['openings', 'По дебютам']] as const;
const periods = [['all', 'Всё время'], ['30', '30 дней'], ['7', '7 дней']] as const;
const phases = [['all', 'Вся партия'], ['opening', 'Дебют'], ['middlegame', 'Середина'], ['endgame', 'Эндшпиль']] as const;
const colors = [['all', 'Оба цвета'], ['white', 'Белые'], ['black', 'Чёрные']] as const;
const sources = [['games', 'Партии'], ['tasks', 'Задачи']] as const;
const steps = [['day', 'Дни'], ['week', 'Недели'], ['month', 'Месяцы']] as const;
const COLUMNS = [['blunders', 'Зевки'], ['missed', 'Упущено'], ['tempo', 'Темпы'], ['position', 'Позиция']] as const;
const CHART = 30;

type NumberShape = [name: string, value: string];

interface Nothing {
  text: string;
  action?: [name: string, address: string];
}

/** What the page of mistakes looked like the last time. */
interface Shape {
  /** What it said when there was nothing to show. */
  empty: Nothing | null;
  numbers: NumberShape[];
  rows: RowShape[];
  /** The note that there are not enough games yet. */
  few: boolean;
  habits: number;
  phases: NumberShape[];
}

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

const numbersOf = ({ total }: Report): NumberShape[] => [
  ['Партий', `${total.games}`],
  ['Своих ходов', `${total.moves}`],
  ['Ошибок на 100 ходов', comma(total.rate)],
  ...COLUMNS.map(([key, name]): NumberShape => [name, `${total[key]}`]),
];
const phasesOf = ({ phases: parts }: Report): NumberShape[] =>
  (['opening', 'middlegame', 'endgame'] as const).flatMap((key) => parts.filter((part) => part.key === key)).map((part) => [phaseNames[part.key], comma(part.rate)]);

/** What to say when no move fits, or null when there are some. */
function nothingOf({ total, assisted }: Report, waiting: number): Nothing | null {
  if (total.moves) return null;
  if (waiting) return { text: 'Разбираю ходы. Окно можно закрыть, работа идёт в фоне.' };
  if (assisted) return { text: `Здесь только ходы с подсказками: ${assisted}. Выключите под доской стрелки, и ваши собственные ходы попадут в статистику.`, action: ['Играть', '#/play'] };
  return { text: 'Здесь появятся ошибки из ваших партий.', action: ['Добавить партии', '#/games'] };
}

const shapeOf = (report: Report, waiting: number): Shape => ({
  empty: nothingOf(report, waiting),
  // The last number may have a link next to it.
  numbers: [...numbersOf(report), ...(report.total.chances ? [['Использовано ошибок соперника', `${report.total.chancesUsed} из ${report.total.chances}`] as NumberShape] : [])],
  rows: report.patterns.map((pattern) => ({ title: advice[pattern.kind].title, text: advice[pattern.kind].what, aside: `${pattern.count}` })),
  few: report.total.games < ENOUGH_GAMES,
  habits: report.habits.length,
  phases: phasesOf(report),
});
const usualShape: Shape = {
  empty: null,
  numbers: ['Партий', 'Своих ходов', 'Ошибок на 100 ходов', ...COLUMNS.map(([, name]) => name)].map((name) => [name, '00']),
  rows: usualRows(5, 'Что именно идёт не так'),
  few: false,
  habits: 0,
  phases: Object.values(phaseNames).map((name) => [name, '0,0']),
};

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
  const { report, waiting, stale, error } = useReport(by ? { ...filter, by } : filter);

  if (error) return <main className="page"><p className="error" role="alert">{error}</p></main>;
  // Groups of the filter before do not fit the table of this one.
  const groups = stale ? undefined : report?.groups;
  const shape = useShape('stats', report && !stale ? shapeOf(report, waiting) : undefined, usualShape);
  const nothing = report ? nothingOf(report, waiting) : shape.empty;
  const count = useShape(`stats-${by}`, groups && Math.min(groups.length, 50), 8);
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
      {nothing ? (
        report
          ? <Empty text={nothing.text} action={nothing.action && <a className="button primary" href={nothing.action[1]}>{nothing.action[0]}</a>} />
          : <BoneEmpty text={nothing.text} action={!!nothing.action} />
      ) : (
        <>
          {report ? <Numbers report={report} filter={filter} /> : <BoneNumbers numbers={shape.numbers} />}
          {view === 'dates' ? <Dates groups={groups} count={count} step={step} setStep={setStep} filter={filter} />
            : view === 'games' ? (
              <Table name="Партия" groups={groups} count={count} filter={(group) => ({ ...filter, game: group.key })} title={(group) => (
                <><i className={`side ${group.side}`} role="img" aria-label={group.side === 'white' ? 'Белыми' : 'Чёрными'} /> {group.opponent} <span className="muted">{shortDay(new Date(group.at))}</span></>
              )} />
            )
            : view === 'openings' ? <Table name="Дебют" groups={groups} count={count} filter={(group) => ({ ...filter, opening: group.key })} title={(group) => group.key || 'Без названия'} />
            : report ? <Kinds report={report} /> : <KindBones shape={shape} />}
          {!!report?.assisted && <p className="muted">Ещё ходов с подсказками: {report.assisted}. Они хранятся отдельно и в эти числа не входят.</p>}
        </>
      )}
    </main>
  );
}

function Numbers({ report, filter }: { report: Report; filter: StatsQuery }) {
  const { total } = report;
  const wasted = total.chances - total.chancesUsed;
  return (
    <dl className="numbers">
      {numbersOf(report).map(([name, value]) => <div key={name}><dt>{name}</dt><dd>{value}</dd></div>)}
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
  const { patterns, habits, total } = report;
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
          {phasesOf(report).map(([name, value]) => <div key={name}><dt>{name}</dt><dd>{value}</dd></div>)}
        </dl>
      </section>
    </>
  );
}

function KindBones({ shape: { rows, few, habits, phases: parts } }: { shape: Shape }) {
  return (
    <>
      <BoneRows rows={rows} action asideClass="count" />
      {few && <p><Bone text="Выводы станут надёжнее" /></p>}
      {habits > 0 && <section><h2>Повторяете один и тот же ход</h2><BoneExamples abouts={Array(habits).fill('')} /></section>}
      <section><h2>Ошибок на 100 ходов</h2><BoneNumbers numbers={parts} /></section>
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

function Dates({ groups, count, step, setStep, filter }: { groups?: Group[]; count: number; step: Step; setStep: (step: Step) => void; filter: StatsQuery }) {
  const shown = groups?.slice(0, CHART).reverse() ?? [];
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
        {!groups && count > 1 && <div className="chart" />}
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
        {!groups && count > 1 && <div className="chart-ends"><Bone text="1 дек." /></div>}
        {shown.length > 1 && <div className="chart-ends muted"><span>{nameOf(shown[0].key, step)}</span><span>{nameOf(shown.at(-1)!.key, step)}</span></div>}
      </section>
      <Table name="Когда" groups={groups} count={count} filter={within} title={(group) => nameOf(group.key, step)} />
    </>
  );
}

/** Without groups it draws `count` empty rows. */
function Table({ name, groups, count, title, filter }: { name: string; groups?: Group[]; count: number; title: (group: Group) => React.ReactNode; filter: (group: Group) => StatsQuery }) {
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
          {!groups && Array.from({ length: count }, (_, i) => (
            <tr key={i} aria-hidden="true"><th><Bone text="Одна строка" /></th><td /><td /><td />{COLUMNS.map(([key]) => <td key={key} className="part" />)}</tr>
          ))}
          {groups?.slice(0, shown).map((group) => (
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
      {groups && groups.length > shown && <button onClick={() => setShown((n) => n + 50)}>Показать ещё</button>}
    </>
  );
}

/** Single moves behind any number of the statistics. */
function Moves({ query }: { query: StatsQuery }) {
  const kind = isMistakeKind(query.kind) ? query.kind : null;
  const [limit, setLimit] = useState(24);
  const key = new URLSearchParams(query).toString();
  const { data: found, error } = useLoaded(`moves ${key} ${limit}`, () => api.moves({ ...query, limit: String(limit) }));
  const aboutOf = (move: MoveRow) => (move.detail && details[move.detail]) || (!kind && move.kind ? advice[move.kind].title : undefined);
  const abouts = useShape('moves', found?.moves.slice(0, 24).map((move) => aboutOf(move) ?? ''), Array(8).fill(''));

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
      {!found && <BoneExamples abouts={abouts} />}
      {found && <div className="examples">
        {found.moves.map((move) => (
          <Example key={move.id} row={move} note={shortDay(new Date(move.at))} about={aboutOf(move)} />
        ))}
      </div>}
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
