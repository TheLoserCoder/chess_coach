import { ArrowLeft, Check, FileText, ListChecks, Map, Play, Puzzle, RotateCw, Shuffle, Swords, Trophy, type LucideIcon } from 'lucide-react';
import { useMemo } from 'react';
import type { Course, Section } from '../lib/course';
import { allLessons, dueItems, shareDone } from '../lib/lesson';
import type { SettingsProps } from './Play';
import { Empty } from './kit';
import { LessonPlayer } from './lesson/LessonPlayer';
import { summaryOf, useCourse, useCourses, type OpenCourse } from './lesson/useCourse';
import { MiniBoard } from './MiniBoard';
import { href } from './router';

const REVIEW = '~review';

const kinds: Record<Section['kind'], LucideIcon> = {
  article: FileText,
  opening: ListChecks,
  puzzles: Puzzle,
  offbeat: Shuffle,
  plans: Map,
  games: Trophy,
  practice: Swords,
};

/** The first drawn position of the course is its picture. */
function Cover({ course }: { course: Course }) {
  const step = allLessons(course).flatMap((lesson) => lesson.steps).find((item) => item.fen);
  return <MiniBoard fen={step?.fen ?? 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1'} orientation={course.side === 'black' ? 'black' : 'white'} />;
}

function Ring({ share }: { share: number }) {
  const length = 2 * Math.PI * 8;
  return (
    <svg className="ring" viewBox="0 0 20 20" role="img" aria-label={`Пройдено ${Math.round(share * 100)}%`}>
      <circle cx="10" cy="10" r="8" />
      {share > 0 && <circle className="on" cx="10" cy="10" r="8" strokeDasharray={`${share * length} ${length}`} />}
    </svg>
  );
}

const reviewButton = (id: string, due: number) => (
  <a className="button" href={href('lessons', id, REVIEW)}><RotateCw size={18} strokeWidth={1.75} />Повторить: {due}</a>
);

/** Cards for the start screen: the next lesson and what is time to repeat. */
export function NextLesson() {
  const { courses } = useCourses();
  if (!courses?.length) return null;
  const all = courses.map((open) => ({ ...open, ...summaryOf(open) }));
  const next = all.find((open) => open.started && open.next) ?? all.find((open) => open.next);
  return (
    <>
      {next && (
        <article className="card">
          <Cover course={next.course} />
          <div>
            <h2>{next.next!.title}</h2>
            <p className="muted">{next.course.title}</p>
          </div>
          <a className="button primary" href={href('lessons', next.course.id, next.next!.id)}><Play size={18} strokeWidth={1.75} />{next.started ? 'Продолжить' : 'Начать'}</a>
        </article>
      )}
      {all.filter((open) => open.due).map((open) => (
        <article className="card" key={open.course.id}>
          <RotateCw className="card-icon" strokeWidth={1.5} />
          <div>
            <h2>Вспомнить линии</h2>
            <p className="muted">{open.course.title}</p>
          </div>
          {reviewButton(open.course.id, open.due)}
        </article>
      ))}
    </>
  );
}

function Library() {
  const { courses, error } = useCourses();
  return (
    <main className="page">
      <h1>Уроки</h1>
      {error && <p className="error" role="alert">{error}</p>}
      {courses?.length === 0 && <Empty text="Курсов пока нет." />}
      <div className="courses">
        {courses?.map((open) => (
          <a className="course" key={open.course.id} href={href('lessons', open.course.id)}>
            <Cover course={open.course} />
            <span className="course-title"><h2>{open.course.title}</h2><Ring share={summaryOf(open).share} /></span>
            <span className="muted">{open.course.summary}</span>
          </a>
        ))}
      </div>
    </main>
  );
}

function Contents(open: OpenCourse) {
  const { course, progress } = open;
  const { next, due, started } = summaryOf(open);
  const now = Date.now();
  const dueLessons = new Set(dueItems(course, progress, now).map((item) => item.lesson.id));
  return (
    <main className="page">
      <a className="back" href="#/lessons"><ArrowLeft size={18} />Уроки</a>
      <header className="course-header">
        <Cover course={course} />
        <div>
          <h1>{course.title}</h1>
          <p className="muted">{course.summary}</p>
          <div className="filters">
            {next && <a className="button primary" href={href('lessons', course.id, next.id)}><Play size={18} strokeWidth={1.75} />{started ? 'Продолжить' : 'Начать'}</a>}
            {due > 0 && reviewButton(course.id, due)}
          </div>
        </div>
      </header>
      {course.sections.map((section) => {
        const Icon = kinds[section.kind];
        return (
          <section key={section.id}>
            <h2 className="with-icon"><Icon size={20} strokeWidth={1.75} />{section.title}</h2>
            <ul className="lessons">
              {section.lessons.map((lesson) => {
                const share = shareDone(lesson.steps, progress);
                return (
                  <li key={lesson.id}>
                    <a href={href('lessons', course.id, lesson.id)} aria-current={lesson === next ? 'step' : undefined}>
                      {share === 1 && !dueLessons.has(lesson.id) ? <Check className="good" size={20} aria-label="Пройден" /> : dueLessons.has(lesson.id) ? <RotateCw size={20} strokeWidth={1.75} aria-label="Пора повторить" /> : <Ring share={share} />}
                      <span className="name"><span>{lesson.title}</span>{lesson.summary && <span className="muted">{lesson.summary}</span>}</span>
                      <span className="muted">{lesson.steps.length}</span>
                    </a>
                  </li>
                );
              })}
            </ul>
          </section>
        );
      })}
    </main>
  );
}

function CourseView({ id, lessonId, settings }: { id: string; lessonId?: string } & SettingsProps) {
  const { course, progress, error, save } = useCourse(id);
  const lessons = useMemo(() => (course ? allLessons(course) : []), [course]);
  if (!course || !progress) {
    return <main className="page">{error && <Empty text={error} action={<a className="button" href="#/lessons">К урокам</a>} />}</main>;
  }
  if (!lessonId) return <Contents course={course} progress={progress} />;
  const review = lessonId === REVIEW;
  const at = lessons.findIndex((lesson) => lesson.id === lessonId);
  const lesson = lessons[at];
  if (!lesson && !review) return <main className="page"><Empty text="Такого урока нет." action={<a className="button" href={href('lessons', id)}>К курсу</a>} /></main>;
  const following = review ? undefined : lessons[at + 1];
  return (
    <>
      <LessonPlayer
        key={lessonId}
        course={course}
        title={review ? 'Повторение' : lesson.title}
        items={review ? dueItems(course, progress) : lesson.steps.map((step) => ({ lesson, step }))}
        progress={progress}
        save={save}
        settings={settings}
        next={following && href('lessons', id, following.id)}
      />
      {error && <p className="toast floating" role="alert">{error}</p>}
    </>
  );
}

export function Lessons({ path: [id, lessonId], ...props }: SettingsProps & { path: string[] }) {
  return id ? <CourseView key={id} id={id} lessonId={lessonId} {...props} /> : <Library />;
}
