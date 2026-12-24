import { Check, ChessKnight, Dices, GraduationCap, RotateCw } from 'lucide-react';
import { useMemo, useState, type CSSProperties, type ReactNode } from 'react';
import type { Lesson } from '../lib/course';
import { allLessons, partsOf, shareDone, touched } from '../lib/lesson';
import { CONTROLS, nameOf, newMatch, paceOf, winFor, type Control } from '../lib/match';
import { RATINGS } from '../lib/maia';
import { currentNode } from '../lib/tree';
import { api, type PuzzleRuns, type StoredGame } from './api';
import { Bone, BoneRows, usualRows } from './bones';
import { GameRow } from './Games';
import { Choice, Row } from './kit';
import { LessonRows, Ring } from './Lessons';
import { learntSides, useCourses, type OpenCourse } from './lesson/useCourse';
import type { SettingsProps } from './Play';
import { go, href } from './router';
import { loadMatch, loadPlaces, makeId, save } from './storage';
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

function Figure({ to, name, value, text }: { to: string; name: string; value: ReactNode; text?: string }) {
  return (
    <a className="tile" href={to}>
      <span className="muted">{name}</span>
      <strong className="figure">{value ?? <Bone text="00" />}</strong>
      <span className="muted crop">{text ?? <Bone text="из 100" />}</span>
    </a>
  );
}

function Figures({ games, courses, puzzles }: { games?: StoredGame[]; courses?: OpenCourse[]; puzzles?: PuzzleRuns }) {
  const total = useReport().report?.total;
  const finished = games?.filter((game) => game.result !== '*') ?? [];
  const won = finished.filter((game) => game.result === winFor(game.side)).length;
  const drawn = finished.filter((game) => game.result === '1/2-1/2').length;
  const lessons = courses?.flatMap((open) => allLessons(open.course).map((lesson) => isDone(lesson, open))) ?? [];
  return (
    <div className="tiles figures">
      <Figure to="#/games" name="Партии" value={games && finished.length} text={games && (finished.length ? `${count(won, 'победа', 'победы', 'побед')}, ${count(drawn, 'ничья', 'ничьи', 'ничьих')}` : 'Пока нет')} />
      <Figure to="#/lessons" name="Уроки" value={courses && lessons.filter(Boolean).length} text={courses && `из ${lessons.length}`} />
      <Figure to="#/puzzle" name="Рейтинг в задачах" value={puzzles && (puzzles.total ? puzzles.rating : '–')} text={puzzles && (puzzles.total ? `решено ${puzzles.solved} из ${puzzles.total}` : 'Пока нет')} />
      <Figure
        to="#/stats"
        name="Ошибки"
        value={total && (total.moves ? total.rate.toFixed(1).replace('.', ',') : '–')}
        text={total && (total.moves ? 'на 100 ходов' : 'Пока нет ходов')}
      />
    </div>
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
  const [open] = useState(loadMatch);
  const start = (control: Control | null) => {
    const own = side === 'random' ? (Math.random() < 0.5 ? 'white' : 'black') : side;
    save('match', newMatch(makeId(), control, own, settings.rating));
    go('#/match');
  };
  const played = open && !open.end && open.tree.root !== open.tree.current;
  return (
    <section>
      <header className="page-header wrap">
        <h2>Партия с Maia</h2>
        <div className="filters">
          <Choice label="Ваш цвет" value={side} options={sides} onChange={setSide} />
          <select aria-label="Рейтинг Maia" value={settings.rating} onChange={(event) => change({ rating: Number(event.target.value) })}>
            {RATINGS.map((value) => <option key={value}>{value}</option>)}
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
      {played && (
        <ul className="rows">
          <Row
            media={<ChessKnight size={24} strokeWidth={1.75} />}
            title="Партия не закончена"
            text={`Maia ${open.rating}, ${open.control ? nameOf(open.control) : 'без часов'}, ход ${currentNode(open.tree).fen.split(' ')[5]}`}
            action={<a className="button action" href="#/match">Вернуться</a>}
          />
        </ul>
      )}
    </section>
  );
}

function Tasks({ courses, due }: { courses?: OpenCourse[]; due?: number }) {
  const learnt = courses?.filter((open) => learntSides(open).length).map(({ course }) => course.title) ?? [];
  /** Lessons to the end of the main part, in the course that is closest to it. */
  const left = Math.min(
    ...(courses ?? []).flatMap((open) => partsOf(open.course).filter((part) => part.core).map((part) => part.lessons.filter((lesson) => !isDone(lesson, open)).length)),
  );
  const opening = (
    <>
      <GraduationCap size={24} strokeWidth={1.75} />
      <span>
        <strong>Пройденный дебют</strong>
        <span className="muted crop">{!courses ? <Bone text="Откроется через 3 урока" /> : learnt.length ? learnt.join(', ') : Number.isFinite(left) ? `Откроется через ${count(left, 'урок', 'урока', 'уроков')}` : 'После основ модуля'}</span>
      </span>
    </>
  );
  return (
    <section>
      <h2>Задача</h2>
      <div className="tiles tasks">
        <a className="tile" href="#/puzzle">
          <Dices size={24} strokeWidth={1.75} />
          <span><strong>Случайная</strong><span className="muted">Под ваш рейтинг</span></span>
        </a>
        {learnt.length ? <a className="tile" href="#/puzzle/openings">{opening}</a> : <span className="tile off" aria-disabled="true">{opening}</span>}
        {due
          ? <a className="tile" href="#/train"><RotateCw size={24} strokeWidth={1.75} /><span><strong>Мои ошибки</strong><span className="muted">Ждут: {due}</span></span></a>
          : <span className="tile off" aria-disabled="true"><RotateCw size={24} strokeWidth={1.75} /><span><strong>Мои ошибки</strong><span className="muted">{due === undefined ? <Bone text="Сейчас ничего не ждёт" /> : 'Сейчас ничего не ждёт'}</span></span></span>}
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
      <header className="page-header"><h1>Главная</h1></header>
      {problem && <p className="error" role="alert">{problem}</p>}
      <Figures games={games} courses={courses} puzzles={puzzles} />
      <section>
        <h2>{lessonCount ? 'Последний урок' : 'Первый урок'}</h2>
        <LessonRows courses={courses} />
      </section>
      <NewGame {...props} />
      <Tasks courses={courses} due={training?.left} />
      <div className="history">
        <section>
          <header className="page-header"><h2>История партий</h2><a className="muted" href="#/games">Все</a></header>
          {!games && (gameCount ? <BoneRows className="small" rows={usualRows(gameCount)} /> : <p><Bone text="Сыграйте с Maia" /></p>)}
          {games?.length === 0 && <p className="muted">Сыграйте с Maia или <a href="#/games">загрузите свои партии</a>.</p>}
          {!!games?.length && <ul className="rows small">{games.slice(0, HISTORY).map((game) => <GameRow key={game.id} game={game} date={day(game.playedAt)} />)}</ul>}
        </section>
        <section>
          <header className="page-header"><h2>История уроков</h2><a className="muted" href="#/lessons">Все</a></header>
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
      </div>
    </main>
  );
}
