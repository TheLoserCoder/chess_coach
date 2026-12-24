import { ArrowLeft, Check, FileText, ListChecks, Map as MapIcon, Pencil, Play, Plus, Puzzle, RotateCw, Shuffle, Swords, Tags, Trophy, type LucideIcon } from 'lucide-react';
import { useEffect, useMemo, useState, type FormEvent } from 'react';
import type { Course, Section } from '../lib/course';
import { allLessons, dueItems, partsOf, shareDone } from '../lib/lesson';
import { START_FEN } from '../lib/tree';
import { api } from './api';
import type { SettingsProps } from './Play';
import { Choice, Empty, IconButton, Meter, Popover, Row } from './kit';
import { LessonPlayer } from './lesson/LessonPlayer';
import { Stage } from './lesson/Stage';
import { summaryOf, useCourse, useCourses, type OpenCourse } from './lesson/useCourse';
import { MiniBoard } from './MiniBoard';
import { href } from './router';

const REVIEW = '~review';

const kinds: Record<Section['kind'], LucideIcon> = {
  article: FileText,
  opening: ListChecks,
  puzzles: Puzzle,
  offbeat: Shuffle,
  plans: MapIcon,
  games: Trophy,
  practice: Swords,
};

/** The first drawn position of the course is its picture. */
function Cover({ course }: { course: Course }) {
  const step = allLessons(course).flatMap((lesson) => lesson.steps).find((item) => item.fen && item.fen !== START_FEN);
  return <MiniBoard fen={step?.fen ?? START_FEN} orientation={course.side === 'black' ? 'black' : 'white'} />;
}

export function Ring({ share }: { share: number }) {
  const length = 2 * Math.PI * 8;
  return (
    <svg className="ring" viewBox="0 0 20 20" role="img" aria-label={`Пройдено ${Math.round(share * 100)}%`}>
      <circle cx="10" cy="10" r="8" />
      {share > 0 && <circle className="on" cx="10" cy="10" r="8" strokeDasharray={`${share * length} ${length}`} />}
    </svg>
  );
}

/** Rows for the start screen: the next lesson and what is time to repeat. */
export function LessonRows({ courses }: { courses?: OpenCourse[] }) {
  if (!courses?.length) return null;
  const all = courses.map((open) => ({ ...open, ...summaryOf(open) }));
  const next = all.find((open) => open.started && open.next) ?? all.find((open) => open.next);
  return (
    <>
      {next && (
        <Row
          media={<Cover course={next.course} />}
          title={next.next!.title}
          text={next.course.title}
          action={<a className="button action primary" href={href('lessons', next.course.id, next.next!.id)}>{next.started ? 'Продолжить' : 'Начать'}</a>}
        />
      )}
      {all.filter((open) => open.due).map((open) => (
        <Row
          key={open.course.id}
          media={<RotateCw size={24} strokeWidth={1.75} />}
          title="Вспомнить линии"
          text={`${open.course.title}, ждут: ${open.due}`}
          action={<a className="button action" href={href('lessons', open.course.id, REVIEW)}>Повторить</a>}
        />
      ))}
    </>
  );
}

type Categories = Record<string, string[]>;

/** Which categories a course belongs to, with a field for a new one. */
function CategoryPicker({ chosen, all, onChange }: { chosen: string[]; all: string[]; onChange: (names: string[]) => void }) {
  const [name, setName] = useState('');
  const add = (event: FormEvent) => {
    event.preventDefault();
    const clean = name.trim();
    if (clean && !chosen.includes(clean)) onChange([...chosen, clean]);
    setName('');
  };
  return (
    <form onSubmit={add}>
      <div className="filters">
        {all.map((item) => (
          <button type="button" key={item} className="chip" aria-pressed={chosen.includes(item)} onClick={() => onChange(chosen.includes(item) ? chosen.filter((x) => x !== item) : [...chosen, item])}>
            {item}
          </button>
        ))}
      </div>
      <div className="inline-form">
        <input aria-label="Новая категория" placeholder="Новая категория" value={name} maxLength={40} onChange={(e) => setName(e.target.value)} />
        <IconButton icon={Plus} label="Добавить категорию" type="submit" />
      </div>
    </form>
  );
}

/** Renaming to an empty name removes the category from every course. */
function CategoryNames({ all, onRename }: { all: string[]; onRename: (from: string, to: string) => void }) {
  return (
    <form onSubmit={(event) => event.preventDefault()}>
      {all.map((name) => (
        <input
          key={name}
          aria-label={`Категория ${name}`}
          defaultValue={name}
          maxLength={40}
          onBlur={(e) => e.target.value.trim() !== name && onRename(name, e.target.value.trim())}
          onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()}
        />
      ))}
      <p className="muted">Измените название или сотрите его, чтобы убрать категорию.</p>
    </form>
  );
}

function Library() {
  const { courses, error } = useCourses();
  const [saved, setSaved] = useState<Categories>();
  const [filter, setFilter] = useState('');
  const [problem, setProblem] = useState('');
  useEffect(() => {
    api.categories().then(setSaved, (reason) => setProblem(reason.message));
  }, []);

  const of = (course: Course) => saved?.[course.id] ?? course.tags;
  const names = [...new Set((courses ?? []).flatMap(({ course }) => of(course)))].sort((a, b) => a.localeCompare(b, 'ru'));
  const active = names.includes(filter) ? filter : '';
  const assign = (id: string, list: string[]) => {
    setSaved((all) => ({ ...all, [id]: list }));
    api.saveCategories(id, list).catch((reason) => setProblem(reason.message));
  };
  const rename = (from: string, to: string) => {
    for (const { course } of courses ?? []) {
      const list = of(course);
      if (list.includes(from)) assign(course.id, [...new Set(list.map((name) => (name === from ? to : name)).filter(Boolean))]);
    }
    if (active === from) setFilter(to);
  };
  const shown = courses?.filter(({ course }) => !active || of(course).includes(active));

  return (
    <main className="page">
      <h1>Уроки</h1>
      {(error || problem) && <p className="error" role="alert">{error || problem}</p>}
      {courses?.length === 0 && <Empty text="Курсов пока нет." />}
      {courses && courses.length > 0 && saved && (
        <div className="filters" role="group" aria-label="Категории">
          <button className="chip" aria-pressed={!active} onClick={() => setFilter('')}>Все</button>
          {names.map((name) => (
            <button key={name} className="chip" aria-pressed={active === name} onClick={() => setFilter(name)}>{name}</button>
          ))}
          <Popover label="Изменить категории" className="icon-button" trigger={<Pencil size={20} strokeWidth={1.75} />}>
            {() => <CategoryNames key={names.join('|')} all={names} onRename={rename} />}
          </Popover>
        </div>
      )}
      <div className="cards">
        {saved && shown?.map((open) => (
          <article className="card" key={open.course.id}>
            <a href={href('lessons', open.course.id)}>
              <Cover course={open.course} />
              <h2>{open.course.title}</h2>
              <p className="muted">{open.course.summary}</p>
            </a>
            <div className="card-foot">
              <Meter share={summaryOf(open).share} label={`Пройдено ${Math.round(summaryOf(open).share * 100)}%`} />
              <Popover label={`Категории курса «${open.course.title}»`} className="icon-button" trigger={<Tags size={20} strokeWidth={1.75} />}>
                {() => <CategoryPicker chosen={of(open.course)} all={names} onChange={(list) => assign(open.course.id, list)} />}
              </Popover>
            </div>
          </article>
        ))}
      </div>
    </main>
  );
}

const sideNames = { white: 'За белых', black: 'За чёрных', both: 'За обе стороны' };

function Contents(open: OpenCourse) {
  const { course, progress } = open;
  const { next, due, started } = summaryOf(open);
  const parts = partsOf(course);
  const sides = [...new Set(parts.map((part) => part.side))];
  // The list opens on the side the player is learning now.
  const [side, setSide] = useState(() => parts.find((part) => next && part.lessons.includes(next))?.side ?? sides[0]);
  const dueLessons = new Set(dueItems(course, progress).map((item) => item.lesson.id));
  return (
    <main className="page">
      <a className="back" href="#/lessons"><ArrowLeft size={18} />Уроки</a>
      <header className="course-header">
        <Cover course={course} />
        <div>
          <h1>{course.title}</h1>
          <p className="muted">{course.summary}</p>
          <div className="filters">
            {next && <a className="button action primary" href={href('lessons', course.id, next.id)}><Play size={18} strokeWidth={1.75} />{started ? 'Продолжить' : 'Начать'}</a>}
            {due > 0 && <a className="button action" href={href('lessons', course.id, REVIEW)}><RotateCw size={18} strokeWidth={1.75} />Повторить {due}</a>}
          </div>
        </div>
      </header>
      {sides.length > 1 && <Choice label="Сторона" value={side} options={sides.map((item) => [item, sideNames[item]] as const)} onChange={setSide} />}
      {parts.filter((part) => part.side === side).map(({ core, sections, lessons }) => (
        <section className="part" key={String(core)}>
          <header>
            <h2>{core ? 'Основа' : 'Углубление'}</h2>
            <p className="muted">
              {core ? 'Этого хватит, чтобы играть' : 'По желанию, в любом порядке'}
              {`, пройдено ${lessons.filter((lesson) => shareDone(lesson.steps, progress) === 1).length} из ${lessons.length}`}
            </p>
          </header>
          {sections.map((section) => {
            const Icon = kinds[section.kind];
            return (
              <section key={section.id}>
                <h3 className="with-icon"><Icon size={20} strokeWidth={1.75} />{section.title}</h3>
                <ul className="rows lessons">
                  {section.lessons.map((lesson) => {
                    const share = shareDone(lesson.steps, progress);
                    const state = dueLessons.has(lesson.id)
                      ? <RotateCw size={20} strokeWidth={1.75} aria-label="Пора повторить" />
                      : share === 1 ? <Check className="good" size={20} aria-label="Пройден" /> : <Ring share={share} />;
                    return (
                      <Row
                        key={lesson.id}
                        href={href('lessons', course.id, lesson.id)}
                        current={lesson === next}
                        media={state}
                        title={lesson.title}
                        text={lesson.summary}
                        aside={<span className="muted count-text">{lesson.steps.length}</span>}
                      />
                    );
                  })}
                </ul>
              </section>
            );
          })}
        </section>
      ))}
    </main>
  );
}

function CourseView({ id, lessonId, settings, change }: { id: string; lessonId?: string } & SettingsProps) {
  const { course, progress, error, save } = useCourse(id);
  const parts = useMemo(() => (course ? partsOf(course) : []), [course]);
  if (!course || !progress) {
    return <main className="page">{error && <Empty text={error} action={<a className="button" href="#/lessons">К урокам</a>} />}</main>;
  }
  if (!lessonId) return <Contents course={course} progress={progress} />;
  const review = lessonId === REVIEW;
  // «Следующий урок» stays within its part: after the main one the course is open again.
  const lessons = parts.find((part) => part.lessons.some((item) => item.id === lessonId))?.lessons ?? [];
  const at = lessons.findIndex((item) => item.id === lessonId);
  const lesson = lessons[at];
  if (!lesson && !review) return <main className="page"><Empty text="Такого урока нет." action={<a className="button" href={href('lessons', id)}>К курсу</a>} /></main>;
  const following = review ? undefined : lessons[at + 1];
  return (
    <Stage course={course} settings={settings}>
      <LessonPlayer
        key={lessonId}
        course={course}
        id={lessonId}
        title={review ? 'Повторение' : lesson.title}
        items={review ? dueItems(course, progress) : lesson.steps.map((step) => ({ lesson, step }))}
        progress={progress}
        save={save}
        settings={settings}
        change={change}
        next={following && href('lessons', id, following.id)}
      />
      {error && <p className="toast floating" role="alert">{error}</p>}
    </Stage>
  );
}

export function Lessons({ path: [id, lessonId], ...props }: SettingsProps & { path: string[] }) {
  return id ? <CourseView key={id} id={id} lessonId={lessonId} {...props} /> : <Library />;
}
