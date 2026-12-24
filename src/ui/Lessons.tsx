import { ArrowLeft, Bomb, Brain, Check, ClipboardCheck, Dices, FileText, Flag, ListChecks, Map as MapIcon, Pencil, Play, Plus, Puzzle as PuzzleIcon, RotateCw, Swords, Tags, Trophy, type LucideIcon } from 'lucide-react';
import { useEffect, useMemo, useState, type FormEvent } from 'react';
import type { Course, Lesson, StepProgress } from '../lib/course';
import { allLessons, dueItems, shareDone, type ProgressMap } from '../lib/lesson';
import { awardsOf, countOf, findLesson, moduleOf, toPass, type AwardId, type Category, type CategoryId, type ModuleSide } from '../lib/module';
import { START_FEN } from '../lib/tree';
import { api } from './api';
import type { SettingsProps } from './Play';
import { Choice, Empty, IconButton, Meter, Popover, Row } from './kit';
import { Exam } from './lesson/Exam';
import { LessonPlayer } from './lesson/LessonPlayer';
import { Stage } from './lesson/Stage';
import { summaryOf, useCourse, useCourses, type OpenCourse } from './lesson/useCourse';
import { MiniBoard } from './MiniBoard';
import { go, href } from './router';

const REVIEW = '~review';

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
      {courses?.length === 0 && <Empty text="Модулей пока нет." />}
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
              <Popover label={`Категории модуля «${open.course.title}»`} className="icon-button" trigger={<Tags size={20} strokeWidth={1.75} />}>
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

const about: Record<CategoryId, [LucideIcon, string, string]> = {
  basics: [ListChecks, 'Основы', 'Идея и главные ходы. Этого хватит, чтобы играть.'],
  traps: [Bomb, 'Ловушки', 'Куда заманить соперника и как не попасться самому. Часть линий знакома по основам.'],
  puzzles: [PuzzleIcon, 'Задачи', 'Найдите удар в позициях этого дебюта.'],
  deeper: [MapIcon, 'Углубление', 'Редкие ходы и планы на партию. По желанию, в любом порядке.'],
  games: [FileText, 'Разборы', 'Партии с пояснениями.'],
  exam: [ClipboardCheck, 'Проверка', 'Линии вразброс, без стрелок и подсказок. Каждый раз новые.'],
  rivals: [Swords, 'Соперники', 'Партии с Maia: она ошибается как человек с таким рейтингом.'],
  awards: [Trophy, 'Достижения', 'Считаются сами по урокам, проверкам и партиям, у каждой стороны свои.'],
};

const awardIcons: Record<AwardId, LucideIcon> = {
  first: Flag, basics: ListChecks, traps: Bomb, puzzles: PuzzleIcon, memory: Brain, exam: ClipboardCheck, rivals: Swords, all: Trophy,
};

const addressOf = (course: string, side: string, part: string) => `${href('lessons', course)}?side=${side}&part=${part}`;

function LessonRow({ course, lesson, progress, current, due, text }: { course: Course; lesson: Lesson; progress: ProgressMap; current?: boolean; due?: boolean; text?: string }) {
  const share = shareDone(lesson.steps, progress);
  return (
    <Row
      href={href('lessons', course.id, lesson.id)}
      current={current}
      media={due
        ? <RotateCw size={20} strokeWidth={1.75} aria-label="Пора повторить" />
        : share === 1 ? <Check className="good" size={20} aria-label="Пройден" /> : <Ring share={share} />}
      title={lesson.title}
      text={text ?? lesson.summary}
      aside={lesson.steps.length > 1 && <span className="muted count-text">{lesson.steps.length}</span>}
    />
  );
}

/** How the last try went. */
function tried(row: StepProgress | undefined, good: string, bad: string, never: string) {
  return !row ? never : row.done ? good : bad;
}

function CategoryView({ open, module, category, due, next }: { open: OpenCourse; module: ModuleSide; category: Category; due: Set<string>; next?: Lesson }) {
  const { course, progress } = open;
  const { id, sections } = category;
  const lists = sections.map((section) => {
    const list = (
      <ul className="rows lessons">
        {section.lessons.map((lesson) => (
          <LessonRow key={lesson.id} course={course} lesson={lesson} progress={progress} current={lesson === next} due={due.has(lesson.id)} />
        ))}
      </ul>
    );
    // One section needs no heading of its own under that of the category.
    return sections.length + (id === 'rivals' ? 1 : 0) > 1 ? <section key={section.id}><h3>{id === 'rivals' ? 'Позиции из уроков' : section.title}</h3>{list}</section> : <section key={section.id}>{list}</section>;
  });
  if (id === 'exam') {
    return (
      <ul className="rows lessons">
        {module.exams.map(({ lesson, size }) => {
          const row = progress[lesson.id];
          return (
            <Row
              key={lesson.id}
              href={href('lessons', course.id, lesson.id)}
              media={row?.done ? <Check className="good" size={20} aria-label="Сдана" /> : <Ring share={0} />}
              title={lesson.title}
              text={`${size === 5 ? '5 линий' : '10 линий и задач'}, без ошибок нужно ${toPass(size)}. ${tried(row, 'Сдана', 'Последний раз не сдана', 'Ещё не пробовали')}`}
            />
          );
        })}
      </ul>
    );
  }
  if (id === 'rivals') {
    return (
      <>
        <section>
          <h3>Партия от начала дебюта</h3>
          <ul className="rows lessons">
            {module.rivals.map((lesson) => (
              <LessonRow key={lesson.id} course={course} lesson={lesson} progress={progress} text={tried(progress[lesson.id], 'Побеждён', 'Пока не побеждён', 'Ещё не играли')} />
            ))}
          </ul>
        </section>
        {lists}
      </>
    );
  }
  if (id === 'awards') {
    return (
      <ul className="tiles awards">
        {awardsOf(module, progress).map(({ id: award, title, text, have, need }) => {
          const Icon = awardIcons[award];
          return (
            <li key={award} className={`tile award${have >= need ? ' got' : ''}`}>
              <Icon size={24} strokeWidth={1.75} />
              <span><strong>{title}</strong><span className="muted">{text}</span></span>
              {have >= need ? <Check className="good" size={20} aria-label="Получено" /> : <span className="muted num">{have} / {need}</span>}
              <Meter share={have / need} label={`${have} из ${need}`} />
            </li>
          );
        })}
      </ul>
    );
  }
  return (
    <>
      {lists}
      {id === 'puzzles' && (
        <ul className="rows">
          <Row
            media={<Dices size={24} strokeWidth={1.75} />}
            title="Ещё задачи на этот дебют"
            text="Из базы Lichess, под ваш рейтинг"
            action={<a className="button action" href={`${href('puzzle', course.id)}?side=${module.side}`}>Решать</a>}
          />
        </ul>
      )}
    </>
  );
}

/** A module: the side to learn, its categories, and the lessons of one of them. */
function Contents({ open, query }: { open: OpenCourse; query: URLSearchParams }) {
  const { course, progress } = open;
  const { next, due, started } = summaryOf(open);
  const sides = useMemo(() => moduleOf(course), [course]);
  // The module opens on the side and category the player is learning now.
  const place = next && findLesson(sides, next.id);
  const module = sides.find(({ side }) => side === query.get('side')) ?? sides.find(({ side }) => side === place?.side) ?? sides[0];
  const { side, categories } = module;
  const wanted = query.get('part') ?? (place?.side === side ? place.category : '');
  const category = categories.find(({ id }) => id === wanted) ?? categories[0];
  const dueLessons = new Set(dueItems(course, progress).map((item) => item.lesson.id));
  const [, title, text] = about[category.id];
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
      <div className="module">
        <div className="module-side">
          {sides.length > 1 && <Choice label="Сторона" value={side} options={sides.map((item) => [item.side, sideNames[item.side]] as const)} onChange={(value) => go(addressOf(course.id, value, category.id))} />}
          <ul className="parts" aria-label="Категории модуля">
            {categories.map((item) => {
              const [Icon, name] = about[item.id];
              const [have, all] = countOf(module, item, progress);
              return (
                <li key={item.id}>
                  <a href={addressOf(course.id, side, item.id)} aria-current={item === category ? 'true' : undefined}>
                    <Icon size={20} strokeWidth={1.75} />
                    <span>{name}</span>
                    {have === all ? <Check className="good" size={18} aria-label="Пройдено" /> : <span className="muted num">{have}/{all}</span>}
                  </a>
                </li>
              );
            })}
          </ul>
        </div>
        <section className="module-part">
          <header>
            <h2>{title}</h2>
            <p className="muted">{text}</p>
          </header>
          <CategoryView open={open} module={module} category={category} due={dueLessons} next={next} />
        </section>
      </div>
    </main>
  );
}

function CourseView({ id, lessonId, query, settings, change }: { id: string; lessonId?: string; query: URLSearchParams } & SettingsProps) {
  const { course, progress, error, save } = useCourse(id);
  const sides = useMemo(() => (course ? moduleOf(course) : []), [course]);
  if (!course || !progress) {
    return <main className="page">{error && <Empty text={error} action={<a className="button" href="#/lessons">К урокам</a>} />}</main>;
  }
  if (!lessonId) return <Contents open={{ course, progress }} query={query} />;
  const review = lessonId === REVIEW;
  // «Следующий урок» stays within its category: after the last one the module is open again.
  const found = review ? undefined : findLesson(sides, lessonId);
  if (!found && !review) return <main className="page"><Empty text="Такого урока нет." action={<a className="button" href={href('lessons', id)}>К модулю</a>} /></main>;
  const home = found ? addressOf(id, found.side, found.category) : href('lessons', id);
  const toast = error && <p className="toast floating" role="alert">{error}</p>;
  if (found?.exam) return <><Exam key={lessonId} course={course} exam={found.exam} progress={progress} save={save} settings={settings} change={change} home={home} />{toast}</>;
  // A game with a rival is played without the evaluation bar.
  const quiet = found?.category === 'rivals' && lessonId.startsWith('~') ? { ...settings, assists: { ...settings.assists, bar: false } } : settings;
  return (
    <Stage course={course} settings={quiet}>
      <LessonPlayer
        key={lessonId}
        course={course}
        id={lessonId}
        title={found ? found.lesson.title : 'Повторение'}
        items={found ? found.lesson.steps.map((step) => ({ lesson: found.lesson, step })) : dueItems(course, progress)}
        progress={progress}
        save={save}
        settings={settings}
        change={change}
        home={home}
        next={found?.next && href('lessons', id, found.next.id)}
      />
      {toast}
    </Stage>
  );
}

export function Lessons({ path: [id, lessonId], query, ...props }: SettingsProps & { path: string[]; query: URLSearchParams }) {
  return id ? <CourseView key={id} id={id} lessonId={lessonId} query={query} {...props} /> : <Library />;
}
