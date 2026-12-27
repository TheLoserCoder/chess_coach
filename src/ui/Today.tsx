import { Check, ChessKnight, ChevronRight, Dices, GraduationCap, Lock, RotateCw } from 'lucide-react';
import { useMemo, useState, type CSSProperties } from 'react';
import type { Lesson } from '../lib/course';
import { allLessons, partsOf, shareDone, touched } from '../lib/lesson';
import { CONTROLS, nameOf, newMatch, paceOf, winFor, type Control } from '../lib/match';
import { RATINGS } from '../lib/maia';
import { createTree, currentNode } from '../lib/tree';
import { api, type PuzzleRuns, type StoredGame } from './api';
import { Bone, BoneRows, usualRows } from './bones';
import { GameRow } from './Games';
import { Choice, Meter, Row } from './kit';
import { Ring } from './Lessons';
import { Cover } from './lesson/Cover';
import { learntSides, summaryOf, useCourses, type OpenCourse } from './lesson/useCourse';
import type { SettingsProps } from './Play';
import { go, href } from './router';
import { loadMatch, loadPlaces, makeId, newGameId, save } from './storage';
import { useLoaded, useShape } from './useLoaded';
import { useReport } from './useReport';

const HISTORY = 5;
const sides = [['white', 'Белые'], ['random', 'Случайно'], ['black', 'Чёрные']] as const;
const day = (time: string | number) => new Date(time).toLocaleDateString('ru', { day: 'numeric', month: 'short' });

/** «1 урок», «2 урока», «5 уроков». */
const many = new Intl.PluralRules('ru');
const count = (n: number, one: string, few: string, lots: string) => `${n} ${{ one, few }[many.select(n) as 'one' | 'few'] ?? lots}`;

const isDone = (lesson: Lesson, { progress }: OpenCourse) => shareDone(lesson.steps, progress) === 1;

/** Lessons the player has opened, the latest first. */
function visited(courses: OpenCourse[]) {
  const places = loadPlaces();
  return courses
    .flatMap((open) =>
      allLessons(open.course).map((lesson) => ({
        open,
        lesson,
        at: Math.max(places[open.course.id]?.[lesson.id]?.time ?? 0, touched(lesson, open.progress)),
      })),
    )
    .filter((item) => item.at)
    .sort((a, b) => b.at - a.at);
}

/** The lesson to go on with. It is the one main thing of the screen, so only its button has the accent. */
function Continue({ courses }: { courses?: OpenCourse[] }) {
  const next = useMemo(() => {
    const all = courses?.map((open) => ({ ...open, ...summaryOf(open) }));
    return all?.find((open) => open.started && open.next) ?? all?.find((open) => open.next);
  }, [courses]);
  const part = next && partsOf(next.course).find(({ lessons }) => lessons.includes(next.next!));
  const done = next && part?.lessons.filter((lesson) => isDone(lesson, next)).length;
  const progress = part && `${part.core ? 'Основа' : 'Углубление'}: ${done} из ${part.lessons.length} уроков`;
  const shape = useShape('home-lesson', next && { module: next.course.title, lesson: next.next!.title, progress }, { module: 'Название модуля', lesson: 'Название урока', progress: 'Основа: 5 из 10 уроков' });
  if (courses && !next) return <section className="hero"><div className="hero-text"><h2>Все уроки пройдены</h2><a className="button action" href="#/lessons">К урокам</a></div></section>;
  return (
    <section className="hero" aria-label={next?.started ? 'Продолжить урок' : 'Первый урок'}>
      <div className="hero-board">{next ? <Cover course={next.course} /> : <i className="bone mini-place" />}</div>
      <div className="hero-text">
        <div className="hero-name">
          <span className="muted crop">{next?.course.title ?? <Bone text={shape.module} />}</span>
          <h2>{next?.next!.title ?? <Bone text={shape.lesson} />}</h2>
          <div className="hero-progress">
            {part ? <Meter share={done! / part.lessons.length} label="Пройдено" /> : <span className="meter" />}
            <span className="muted">{progress ?? <Bone text={shape.progress ?? ''} />}</span>
          </div>
        </div>
        <div className="hero-actions">
          {next ? (
            <>
              <a className="button action primary" href={href('lessons', next.course.id, next.next!.id)}>{next.started ? 'Продолжить' : 'Начать'}</a>
              <a className="button" href={href('lessons', next.course.id)}>Все уроки</a>
            </>
          ) : <i className="bone button action" />}
        </div>
      </div>
    </section>
  );
}

const DUE = 4;

/** When the nearest line comes back: «сегодня», «завтра» or a date. */
function nextDue(courses?: OpenCourse[]): string | undefined {
  const now = Date.now();
  const at = Math.min(...(courses ?? []).flatMap(({ progress }) => Object.values(progress).filter((row) => row.done && row.due > now).map((row) => row.due)));
  if (!Number.isFinite(at)) return undefined;
  const days = Math.round((new Date(at).setHours(0, 0, 0, 0) - new Date(now).setHours(0, 0, 0, 0)) / 86_400_000);
  return days === 0 ? 'сегодня' : days === 1 ? 'завтра' : day(at);
}

/** What waits for the player: a game that was left, own mistakes and lines of the openings, in one list. */
function Due({ courses, mistakes }: { courses?: OpenCourse[]; mistakes?: number }) {
  const [match] = useState(loadMatch);
  const left = match && !match.end && match.tree.root !== match.tree.current ? match : undefined;
  const rows = useMemo(() => courses && mistakes !== undefined ? [
    ...(left ? [{ key: 'match', to: '#/match', title: 'Партия не закончена', unit: `${left.control ? nameOf(left.control) : 'без часов'}, ход ${currentNode(left.tree).fen.split(' ')[5]}` }] : []),
    ...(mistakes ? [{ key: 'mistakes', to: '#/train', title: 'Мои ошибки', count: mistakes, unit: count(mistakes, 'позиция', 'позиции', 'позиций') }] : []),
    ...courses.map((open) => ({ key: open.course.id, to: href('lessons', open.course.id, '~review'), title: open.course.title, count: summaryOf(open).due })).filter((row) => row.count).map((row) => ({ ...row, unit: count(row.count, 'линия', 'линии', 'линий') })),
  ] : undefined, [courses, mistakes, left]);
  const next = useMemo(() => nextDue(courses), [courses]);
  const shape = useShape('home-due', rows && Math.min(rows.length, DUE), 0);
  const words = useShape('home-due-next', courses && (next ? `Следующее повторение ${next}.` : 'Пройденные линии появятся здесь в свой срок.'), 'Следующее повторение завтра.');
  const waiting = rows ? rows.length : shape;
  return (
    <section className={`due${waiting ? '' : ' none'}`}>
      <h2>{waiting ? (left ? 'Ждут вас' : 'Пора повторить') : 'Повторение'}</h2>
      {!rows && (shape ? <BoneRows className="small" rows={usualRows(shape)} /> : <p><Bone text={words} /></p>)}
      {rows?.length === 0 && <p className="muted">{words}</p>}
      {!!rows?.length && (
        <ul className="rows small">
          {rows.slice(0, DUE).map((row) => (
            <Row key={row.key} href={row.to} media={row.key === 'match' ? <ChessKnight size={20} strokeWidth={1.75} /> : <RotateCw size={20} strokeWidth={1.75} />} title={row.title} aside={<><span className="muted num">{row.unit}</span><ChevronRight className="muted" size={16} /></>} />
          ))}
        </ul>
      )}
    </section>
  );
}

/** Only numbers that are known: a row comes with its first game, puzzle or counted move. */
function Figures({ games, courses, puzzles }: { games?: StoredGame[]; courses?: OpenCourse[]; puzzles?: PuzzleRuns }) {
  const total = useReport().report?.total;
  const rows = useMemo(() => {
    if (!games || !courses || !puzzles || !total) return undefined;
    const finished = games.filter((game) => game.result !== '*');
    const won = finished.filter((game) => game.result === winFor(game.side)).length;
    const lessons = courses.flatMap((open) => allLessons(open.course).filter((lesson) => isDone(lesson, open))).length;
    return [
      { to: '#/lessons', name: 'Пройдено уроков', value: String(lessons) },
      ...(finished.length ? [{ to: '#/games', name: 'Побед в партиях', value: `${won} из ${finished.length}` }] : []),
      ...(puzzles.total ? [{ to: '#/puzzle', name: 'Рейтинг в задачах', value: String(puzzles.rating) }] : []),
      ...(total.moves ? [{ to: '#/stats', name: 'Ошибок на 100 ходов', value: total.rate.toFixed(1).replace('.', ',') }] : []),
    ];
  }, [games, courses, puzzles, total]);
  const shape = useShape('home-figures', rows?.length, 1);
  return (
    <section className="figures">
      <header className="page-header"><h2>Статистика</h2><a className="more" href="#/stats">Подробно</a></header>
      {!rows && <BoneRows className="small" rows={usualRows(shape)} />}
      {rows && <ul className="rows small">{rows.map(({ to, name, value }) => <Row key={to} href={to} media={null} title={name} aside={<span className="num">{value}</span>} />)}</ul>}
    </section>
  );
}

const paceTones: Record<string, string> = { Пуля: 'bullet', Блиц: 'blitz', Рапид: 'rapid', Классика: 'classic' };

/** A clock face with the minutes of a game filled in; without a control the whole face is. */
function Dial({ minutes = 60 }: { minutes?: number }) {
  return (
    <svg className="dial" viewBox="0 0 64 64" aria-hidden="true">
      <circle className="dial-face" cx="32" cy="32" r="30" />
      <circle className="dial-time" cx="32" cy="32" r="11" pathLength="60" strokeDasharray={`${minutes} 60`} />
      <circle className="dial-ticks" cx="32" cy="32" r="26" pathLength="60" />
      {minutes < 60 && <path className="dial-hand" d="M32 32V12" style={{ '--turn': `${minutes * 6}deg` } as CSSProperties} />}
      <circle className="dial-hub" cx="32" cy="32" r="2.5" />
    </svg>
  );
}

function NewGame({ settings, change }: SettingsProps) {
  const [side, setSide] = useState<(typeof sides)[number][0]>('random');
  const start = (control: Control | null) => {
    const own = side === 'random' ? (Math.random() < 0.5 ? 'white' : 'black') : side;
    save('match', newMatch(makeId(), control, own, settings.rating));
    go('#/match');
  };
  /** An untimed game in which the coach explains the moves of both sides. */
  const train = () => {
    const own = side === 'random' ? (Math.random() < 0.5 ? 'white' : 'black') : side;
    newGameId();
    save('tree', createTree());
    change({ coach: true, opponent: own === 'white' ? 'black' : 'white', orientation: own });
    go('#/play');
  };
  return (
    <section>
      <header className="page-header wrap">
        <h2>Новая партия</h2>
        <div className="filters">
          <button className="with-coach" onClick={train} aria-label="Учебная партия с тренером" data-tip="Без часов, тренер объясняет ходы обеих сторон"><GraduationCap size={18} strokeWidth={1.75} /><span>С тренером</span></button>
          <Choice label="Ваш цвет" value={side} options={sides} onChange={setSide} />
          <select aria-label="Рейтинг Maia" value={settings.rating} onChange={(event) => change({ rating: Number(event.target.value) })}>
            {RATINGS.map((value) => <option key={value} value={value}>Maia {value}</option>)}
          </select>
        </div>
      </header>
      <div className="tiles paces">
        {CONTROLS.map((control) => (
          <button key={nameOf(control)} className={`tile ${paceTones[paceOf(control)]}`} onClick={() => start(control)}>
            <Dial minutes={control.minutes} />
            <span className="pace">
              <strong className="figure">{control.minutes}<span>+{control.increment}</span></strong>
              <span className="muted">{paceOf(control)}</span>
            </span>
          </button>
        ))}
        <button className="tile free" onClick={() => start(null)}>
          <Dial />
          <span className="pace">
            <strong className="figure">∞</strong>
            <span className="muted">Без часов</span>
          </span>
        </button>
      </div>
    </section>
  );
}

function Tasks({ courses }: { courses?: OpenCourse[] }) {
  const learnt = courses?.filter((open) => learntSides(open).length).map(({ course }) => course.title) ?? [];
  /** The course that is closest to the end of its main part, and how many lessons are left there. */
  const nearest = (courses ?? [])
    .flatMap((open) => partsOf(open.course).filter((part) => part.core).map((part) => ({ id: open.course.id, title: open.course.title, left: part.lessons.filter((lesson) => !isDone(lesson, open)).length })))
    .sort((a, b) => a.left - b.left)[0];
  return (
    <section className="puzzles">
      <header className="page-header"><h2>Задачи</h2></header>
      <div className="tiles tasks">
        <a className="tile" href="#/puzzle">
          <Dices size={24} strokeWidth={1.75} />
          <span><strong>Случайная</strong><span className="muted crop">Под ваш рейтинг</span></span>
        </a>
        <a className="tile" href={learnt.length || !nearest ? '#/puzzle/openings' : href('lessons', nearest.id)}>
          {!courses || learnt.length ? <GraduationCap size={24} strokeWidth={1.75} /> : <Lock size={24} strokeWidth={1.75} />}
          <span>
            <strong>Пройденный дебют</strong>
            <span className="muted crop">{!courses ? <Bone text="Ещё 3 урока: название" /> : learnt.length ? learnt.join(', ') : nearest ? `Ещё ${count(nearest.left, 'урок', 'урока', 'уроков')}: ${nearest.title}` : 'После основы модуля'}</span>
          </span>
        </a>
      </div>
    </section>
  );
}

/** The start screen: how things stand, the lesson to go on with, a game or a puzzle at one click, and what was done lately. */
export function Today(props: SettingsProps) {
  const { courses, error } = useCourses();
  const { data: games, error: noGames } = useLoaded('games', api.games);
  const { data: puzzles, error: noPuzzles } = useLoaded('puzzle-runs', api.puzzleRuns);
  const { data: training, error: noTraining } = useLoaded('training', () => api.training());
  const problem = error || noGames || noPuzzles || noTraining;
  const lessons = useMemo(() => courses && visited(courses).slice(0, HISTORY), [courses]);
  const gameCount = useShape('home-games', games && Math.min(games.length, HISTORY), HISTORY);
  const lessonCount = useShape('home-lessons', lessons?.length, HISTORY);

  return (
    <main className="page home">
      {problem && <p className="error" role="alert">{problem}</p>}
      <div className="home-grid">
        <h1 className="unseen">Главная</h1>
        <Continue courses={courses} />
        <Due courses={courses} mistakes={training?.left} />
        <NewGame {...props} />
        <Tasks courses={courses} />
        <div className="history">
          <section>
            <header className="page-header"><h2>История уроков</h2>{!!lessons?.length && <a className="more" href="#/lessons">Все</a>}</header>
            {!lessons && (lessonCount ? <BoneRows className="small" rows={usualRows(lessonCount)} /> : <p><Bone text="Здесь появятся уроки" /></p>)}
            {lessons?.length === 0 && <p className="muted">Здесь появятся уроки, которые вы открывали.</p>}
            {!!lessons?.length && (
              <ul className="rows small">
                {lessons.map(({ open, lesson, at }) => (
                  <Row
                    key={open.course.id + lesson.id}
                    href={href('lessons', open.course.id, lesson.id)}
                    media={isDone(lesson, open) ? <Check className="good" size={20} aria-label="Пройден" /> : <Ring share={shareDone(lesson.steps, open.progress)} />}
                    title={lesson.title}
                    aside={<span className="muted date">{day(at)}</span>}
                  />
                ))}
              </ul>
            )}
          </section>
          <section>
            <header className="page-header"><h2>История партий</h2>{!!games?.length && <a className="more" href="#/games">Все</a>}</header>
            {!games && (gameCount ? <BoneRows className="small" rows={usualRows(gameCount)} /> : <p><Bone text="Сыграйте с Maia" /></p>)}
            {games?.length === 0 && <p className="muted">Сыграйте с Maia или <a href="#/games">загрузите свои партии</a>.</p>}
            {!!games?.length && <ul className="rows small">{games.slice(0, HISTORY).map((game) => <GameRow key={game.id} game={game} date={day(game.playedAt)} />)}</ul>}
          </section>
        </div>
        <Figures games={games} courses={courses} puzzles={puzzles} />
      </div>
    </main>
  );
}
