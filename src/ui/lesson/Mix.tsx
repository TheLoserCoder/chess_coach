import { ArrowRight, Check, Shuffle, Thermometer, X } from 'lucide-react';
import { Chess } from 'chess.js';
import { useEffect, useRef, useState } from 'react';
import type { Course, PuzzleStep, StepProgress } from '../../lib/course';
import { comeBack, GAMES, itemOf, keyOf, repeatOf, type MixItem, type Pick } from '../../lib/mix';
import { expand } from '../../lib/module';
import { figurine, numbered } from '../../lib/uci';
import { advice } from '../advice';
import { api, type TrainingMove } from '../api';
import { StepBookmark } from '../BookmarkButtons';
import { BoneBoard } from '../bones';
import { Empty, IconButton, Row, useToast } from '../kit';
import { href } from '../router';
import { forgetPlace, loadPlace, savePlace, type Settings } from '../storage';
import { describe } from '../tutor/describe';
import { useScreen } from '../tutor/store';
import { Drill } from './Drill';
import type { Frame } from './frame';
import { Learn } from './Learn';
import { nameOf } from './Manage';
import { Stage } from './Stage';
import { lastSeen } from './useCourse';

/** What to repeat, in order; the mistakes from games come with their positions. */
export interface MixSet {
  queue: Pick[];
  moves?: TrainingMove[];
}
/** A repetition that was left before its end. */
interface MixSpot extends MixSet {
  index: number;
  /** Mistakes in every finished run. */
  results: number[];
  run?: unknown;
}

/** After a day a repetition that was left is no longer waited for: another one is drawn. */
const FRESH = 86_400_000;
type MixPlace = readonly [course: string, name: string];

/** The repetition left under this name. */
export function leftIn(place: MixPlace): MixSpot | undefined {
  const left = loadPlace(...place);
  const spot = left?.spot as MixSpot | undefined;
  return left && spot?.queue && Date.now() - left.time < FRESH ? spot : undefined;
}

const games = { id: GAMES, title: 'Ошибка из вашей партии', summary: '', side: 'both', tags: [], openings: [], sections: [] } satisfies Course;

/** A mistake from a game as a puzzle: find a better move than the one played. */
function puzzleOf(move: TrainingMove): MixItem {
  const { san } = new Chess(move.fen).move({ from: move.best!.slice(0, 2), to: move.best!.slice(2, 4), promotion: move.best![4] });
  // With its number a pawn move is read as a move and not as a square.
  const inGame = numbered(move.fen, [move.san]);
  const step: PuzzleStep = {
    id: String(move.id),
    type: 'puzzle',
    title: 'Найдите ход сильнее',
    text: `В партии вы сыграли ${inGame}.`,
    fen: move.fen,
    solution: [san],
    hints: move.kind ? [advice[move.kind].tip] : [],
    wrong: { [move.san]: 'так было в партии. Поищите другой ход.' },
    explain: `Сильнее ${move.bestLine}.${move.replyLine ? ` На ${inGame} соперник ответил бы ${move.replyLine}.` : ''}`,
  };
  return { course: games, lesson: { id: GAMES, title: games.title, steps: [step] }, step };
}

/** Everything the tasks need, by their keys. A task that is not in its course any more is left out. */
async function itemsOf({ queue, moves = [] }: MixSet, here?: Course): Promise<Map<string, MixItem>> {
  const ids = [...new Set(queue.map(({ course }) => course))].filter((id) => id !== GAMES);
  const courses = new Map(await Promise.all(ids.map(async (id) => [id, id === here?.id ? here : expand(await api.course(id))] as const)));
  return new Map(queue.flatMap((pick) => {
    const move = pick.course === GAMES ? moves.find(({ id }) => String(id) === pick.step) : undefined;
    const item = move ? move.best && puzzleOf(move) : courses.has(pick.course) && itemOf(courses.get(pick.course)!, pick.step);
    return item ? [[keyOf(pick), item] as const] : [];
  }));
}

interface Props {
  title: string;
  /** Its place is remembered under these names. */
  place: MixPlace;
  /** Another random set. */
  draw: () => MixSet | Promise<MixSet>;
  /** Every line comes until it is learnt; otherwise once, and again after a mistake. */
  learn?: boolean;
  /** The course that is open already. */
  course?: Course;
  save: (item: MixItem, mistakes: number, repeat: number) => Promise<StepProgress | undefined>;
  settings: Settings;
  change: (part: Partial<Settings>) => void;
  /** Where the cross leads. */
  home: string;
  /** The main button at the end. */
  onward: { to: string; name: string };
  finish?: () => void;
}

/** Tasks in random order, from memory. One with a mistake comes back a little later, between the others. */
export function Mix({ title, place, draw, learn = false, course: here, save, settings, change, home, onward, finish }: Props) {
  const [items, setItems] = useState<Map<string, MixItem>>();
  const [spot, setSpot] = useState<MixSpot>();
  const [error, setError] = useState('');
  const [toast, say] = useToast();
  const opened = useRef<unknown>(undefined);
  const alive = useRef(true);
  const [course, name] = place;

  const begin = async (left?: MixSpot) => {
    try {
      let next = left ?? { ...(await draw()), index: 0, results: [] };
      let found = await itemsOf(next, here);
      const whole = () => next.queue.every((pick) => found.has(keyOf(pick)));
      // A course may have changed since the repetition was left.
      if (left && !whole()) {
        next = { ...(await draw()), index: 0, results: [] };
        found = await itemsOf(next, here);
      }
      if (!whole()) next = { ...next, queue: next.queue.filter((pick) => found.has(keyOf(pick))) };
      if (!alive.current) return;
      opened.current = next.run;
      setItems(found);
      setSpot(next);
    } catch (reason) {
      if (alive.current) setError((reason as Error).message);
    }
  };
  useEffect(() => {
    alive.current = true;
    void begin(leftIn(place));
    return () => {
      alive.current = false;
    };
    // The set is drawn once, when the screen opens.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const over = !!spot && spot.index >= spot.queue.length;
  useEffect(() => {
    if (!spot) return;
    if (!over) return savePlace(course, name, name, spot);
    forgetPlace(course, name);
    if (spot.results.length) finish?.();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [course, name, spot, over]);

  const now = spot && items?.get(keyOf(spot.queue[spot.index] ?? { course: '', step: '' }));
  useScreen({ title, note: now && describe(now.course, now) });

  if (error) return <main className="page"><Empty text={error} action={<a className="button" href={home}>Назад</a>} /></main>;
  if (!spot || !items) return <BoneBoard bar={settings.assists.bar} />;
  if (!spot.queue.length) return <main className="page"><Empty text="Повторять пока нечего." action={<a className="button primary" href={home}>Назад</a>} /></main>;

  if (!now) {
    // The first run tells how well a task was remembered.
    const first = new Map<string, number>();
    spot.results.forEach((mistakes, i) => {
      const key = keyOf(spot.queue[i]);
      if (!first.has(key)) first.set(key, mistakes);
    });
    const clean = [...first.values()].filter((mistakes) => !mistakes).length;
    return (
      <main className="page">
        <header className="page-header"><h1>{title}</h1></header>
        <p role="status">С первого раза без ошибок: {clean} из {first.size}.</p>
        <ul className="rows lessons">
          {[...first].map(([key, mistakes]) => {
            const { course: from, lesson, step } = items.get(key)!;
            const own = from.id === GAMES;
            return (
              <Row
                key={key}
                href={own ? undefined : href('lessons', from.id, lesson.id)}
                media={mistakes ? <X className="bad" size={20} aria-label="С ошибками" /> : <Check className="good" size={20} aria-label="Без ошибок" />}
                title={own ? figurine(step.text!) : figurine(step.title ?? lesson.title)}
                text={own ? from.title : `${nameOf(from)}: ${lesson.title}`}
              />
            );
          })}
        </ul>
        <div className="filters">
          <a className="button primary" href={onward.to}>{onward.name}</a>
          <button onClick={() => { setSpot(undefined); void begin(); }}><Shuffle size={18} strokeWidth={1.75} />Ещё повторение</button>
        </div>
      </main>
    );
  }

  const { queue, index, results } = spot;
  const { step, lesson } = now;
  const own = now.course.id === GAMES;
  const done = results.length > index;
  const { assists } = settings;
  const progress = lastSeen(now.course.id)?.progress[step.id];
  const frame: Frame = {
    course: now.course,
    scene: `${index} ${step.id}`,
    barButton: <IconButton icon={Thermometer} label="Градусник" pressed={assists.bar} onClick={() => change({ assists: { ...assists, bar: !assists.bar } })} />,
    lesson,
    mixed: true,
    anyGood: own,
    from: own ? now.course.title : here ? lesson.title : `${nameOf(now.course)}: ${lesson.title}`,
    settings,
    change,
    progress,
    spot: opened.current,
    keep: (run) => setSpot((all) => all && all.index === index ? { ...all, run } : all),
    save: (mistakes) => {
      const repeat = repeatOf(step);
      const needed = !learn ? Number(mistakes > 0) : repeat - (mistakes ? 0 : (progress?.streak ?? 0) + 1);
      setSpot((all) => all && { ...all, results: [...all.results, mistakes], queue: comeBack(all.queue, index, needed) });
      return save(now, mistakes, repeat);
    },
    exit: <a className="button icon-button" href={home} aria-label="Закрыть повторение" data-tip="Закрыть повторение"><X size={20} strokeWidth={1.75} /></a>,
    header: () => (
      <>
        <h2 className="crop">{title}</h2>
        <span className="muted count-text">{index + 1} / {queue.length}</span>
        {!own && <StepBookmark course={now.course} item={now} spot={() => undefined} say={say} />}
        <span className="steps" aria-hidden="true">
          {queue.map((_, i) => <i key={i} className={i === index && !done ? 'now' : i < results.length ? (results[i] ? 'failed' : 'done') : ''} />)}
        </span>
      </>
    ),
    footer: (action) => (
      <>
        <span className="gap" />
        {action}
        {done && (
          <button
            className={action ? '' : 'primary'}
            onClick={() => {
              opened.current = undefined;
              setSpot({ ...spot, index: index + 1, run: undefined });
            }}
          >
            {index === queue.length - 1 ? 'Результат' : 'Дальше'}<ArrowRight size={18} />
          </button>
        )}
      </>
    ),
  };
  const key = `${index} ${step.id}`;
  return (
    <Stage course={now.course} settings={settings}>
      {step.type === 'line' ? <Learn key={key} step={step} frame={frame} /> : <Drill key={key} step={step} frame={frame} />}
      {toast && <div className="toast-place">{toast}</div>}
    </Stage>
  );
}
