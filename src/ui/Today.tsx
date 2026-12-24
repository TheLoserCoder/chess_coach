import { Check, ChessKnight, Dices, GraduationCap, RotateCw } from 'lucide-react';
import { useEffect, useMemo, useState, type ReactNode } from 'react';
import type { Lesson } from '../lib/course';
import { allLessons, partsOf, shareDone } from '../lib/lesson';
import { CONTROLS, nameOf, newMatch, paceOf, winFor, type Control } from '../lib/match';
import { RATINGS } from '../lib/maia';
import { buildReport } from '../lib/report';
import { currentNode } from '../lib/tree';
import { api, type PuzzleRuns, type StoredGame } from './api';
import { GameRow } from './Games';
import { Choice, Row } from './kit';
import { LessonRows, Ring } from './Lessons';
import { learntSides, useCourses, type OpenCourse } from './lesson/useCourse';
import type { SettingsProps } from './Play';
import { go, href } from './router';
import { loadMatch, loadPlaces, makeId, save } from './storage';
import { useMoves } from './useReport';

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
        at: Math.max(places[open.course.id]?.[lesson.id]?.time ?? 0, ...lesson.steps.map((step) => open.progress[step.id]?.at ?? 0)),
      })),
    )
    .filter((item) => item.at)
    .sort((a, b) => b.at - a.at);
}

function Figure({ to, name, value, text }: { to: string; name: string; value: ReactNode; text: string }) {
  return (
    <a className="tile" href={to}>
      <span className="muted">{name}</span>
      <strong className="figure">{value}</strong>
      <span className="muted crop">{text}</span>
    </a>
  );
}

function Figures({ games, courses, puzzles }: { games?: StoredGame[]; courses?: OpenCourse[]; puzzles?: PuzzleRuns }) {
  const { rows } = useMoves();
  const report = useMemo(() => rows && buildReport(rows), [rows]);
  const finished = games?.filter((game) => game.result !== '*') ?? [];
  const won = finished.filter((game) => game.result === winFor(game.side)).length;
  const drawn = finished.filter((game) => game.result === '1/2-1/2').length;
  const lessons = courses?.flatMap((open) => allLessons(open.course).map((lesson) => isDone(lesson, open))) ?? [];
  return (
    <div className="tiles figures">
      <Figure to="#/games" name="Партии" value={games ? finished.length : '–'} text={finished.length ? `${count(won, 'победа', 'победы', 'побед')}, ${count(drawn, 'ничья', 'ничьи', 'ничьих')}` : 'Пока нет'} />
      <Figure to="#/lessons" name="Уроки" value={courses ? lessons.filter(Boolean).length : '–'} text={courses ? `из ${lessons.length}` : ''} />
      <Figure to="#/puzzle" name="Рейтинг в задачах" value={puzzles?.total ? puzzles.rating : '–'} text={puzzles?.total ? `решено ${puzzles.solved} из ${puzzles.total}` : 'Пока нет'} />
      <Figure
        to="#/stats"
        name="Ошибки"
        value={report?.moves ? ((100 * report.mistakes) / report.moves).toFixed(1).replace('.', ',') : '–'}
        text={report?.moves ? 'на 100 ходов' : 'Пока нет ходов'}
      />
    </div>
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
          <button key={nameOf(control)} className="tile" onClick={() => start(control)}>
            <strong className="figure">{nameOf(control)}</strong>
            <span className="muted">{paceOf(control)}</span>
          </button>
        ))}
        <button className="tile" onClick={() => start(null)}>
          <strong className="figure">∞</strong>
          <span className="muted">Без часов</span>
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

function Tasks({ courses, due }: { courses?: OpenCourse[]; due: number }) {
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
        <span className="muted crop">{learnt.length ? learnt.join(', ') : Number.isFinite(left) ? `Откроется через ${count(left, 'урок', 'урока', 'уроков')}` : 'После основы курса'}</span>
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
        {due > 0
          ? <a className="tile" href="#/train"><RotateCw size={24} strokeWidth={1.75} /><span><strong>Мои ошибки</strong><span className="muted">Ждут: {due}</span></span></a>
          : <span className="tile off" aria-disabled="true"><RotateCw size={24} strokeWidth={1.75} /><span><strong>Мои ошибки</strong><span className="muted">Сейчас ничего не ждёт</span></span></span>}
      </div>
    </section>
  );
}

/** The start screen: how things stand, the lesson to go on with, a game or a puzzle at one click, and what was done lately. */
export function Today(props: SettingsProps) {
  const { courses, error } = useCourses();
  const [games, setGames] = useState<StoredGame[]>();
  const [puzzles, setPuzzles] = useState<PuzzleRuns>();
  const [due, setDue] = useState(0);
  const [problem, setProblem] = useState('');
  useEffect(() => {
    const failed = (reason: Error) => setProblem(reason.message);
    api.games().then(setGames, failed);
    api.puzzleRuns().then(setPuzzles, failed);
    api.training().then((task) => setDue(task.left), failed);
  }, []);
  const lessons = useMemo(() => visited(courses ?? []).slice(0, HISTORY), [courses]);

  return (
    <main className="page home">
      <h1>Главная</h1>
      {(error || problem) && <p className="error" role="alert">{error || problem}</p>}
      <Figures games={games} courses={courses} puzzles={puzzles} />
      <section>
        <h2>{lessons.length ? 'Последний урок' : 'Первый урок'}</h2>
        <ul className="rows"><LessonRows courses={courses} /></ul>
      </section>
      <NewGame {...props} />
      <Tasks courses={courses} due={due} />
      <div className="history">
        <section>
          <header className="page-header"><h2>История партий</h2><a className="muted" href="#/games">Все</a></header>
          {games?.length === 0 && <p className="muted">Сыграйте с Maia или <a href="#/games">загрузите свои партии</a>.</p>}
          {!!games?.length && <ul className="rows small">{games.slice(0, HISTORY).map((game) => <GameRow key={game.id} game={game} date={day(game.playedAt)} />)}</ul>}
        </section>
        <section>
          <header className="page-header"><h2>История уроков</h2><a className="muted" href="#/lessons">Все</a></header>
          {courses && !lessons.length && <p className="muted">Здесь появятся уроки, которые вы открывали.</p>}
          {lessons.length > 0 && (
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
