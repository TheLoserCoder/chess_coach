import { ArrowLeft, Bomb, Brain, Check, ClipboardCheck, Dices, FileText, Flag, ListChecks, Map as MapIcon, Mountain, Play, Puzzle as PuzzleIcon, RotateCw, Shuffle, Swords, TrendingUp, Trophy, type LucideIcon } from 'lucide-react';
import { useMemo } from 'react';
import type { Course, Lesson, StepProgress } from '../lib/course';
import { dueItems, shareDone, type ProgressMap } from '../lib/lesson';
import { choose, FEWEST, MIX, MIXED, mixedOf, roundsOf, shuffle, triedIn } from '../lib/mix';
import { awardsOf, countOf, findLesson, moduleOf, toPass, type AwardId, type Category, type CategoryId, type ModuleSide } from '../lib/module';
import type { SettingsProps } from './Play';
import { Choice, Empty, Meter, Row } from './kit';
import { lessonKey, stepsOf } from '../lib/day';
import { DaySide, useDayPart } from './days';
import { Bone, BoneBoard, BoneRows, usualRows, type RowShape } from './bones';
import { Cover } from './lesson/Cover';
import { Exam } from './lesson/Exam';
import { LoadButton } from './lesson/Load';
import { LessonPlayer } from './lesson/LessonPlayer';
import { Library, libraryAddress } from './lesson/Library';
import { Mix } from './lesson/Mix';
import { ManageMenu, nameOf, REMOVED, RemovedPage, useManage, type MenuAction } from './lesson/Manage';
import { Stage } from './lesson/Stage';
import { useStepSide } from './lesson/StepSide';
import { summaryOf, useCourse, useCourses, useFamily, lastSeen, type OpenCourse } from './lesson/useCourse';
import { go, href } from './router';
import { forgetPlace } from './storage';
import { useShape } from './useLoaded';

const REVIEW = '~review';
/** The module with the lessons Claude makes: server/courses.mjs. */
const PERSONAL = 'coach';
/** Repetitions, tests and games with a rival have no steps to choose from. */
const hasList = (lesson: string) => !lesson.startsWith('~');

export function Ring({ share }: { share: number }) {
  const length = 2 * Math.PI * 8;
  return (
    <svg className="ring" viewBox="0 0 20 20" role="img" aria-label={`Пройдено ${Math.round(share * 100)}%`}>
      <circle cx="10" cy="10" r="8" />
      {share > 0 && <circle className="on" cx="10" cy="10" r="8" strokeDasharray={`${share * length} ${length}`} />}
    </svg>
  );
}

const sideNames = { white: 'За белых', black: 'За чёрных', both: 'За обе стороны' };

const about: Record<CategoryId, [LucideIcon, string, string]> = {
  basics: [ListChecks, 'Основы', 'Идея и главные ходы. Этого хватит, чтобы играть.'],
  traps: [Bomb, 'Ловушки', 'Как поймать соперника и не попасться самому. Часть линий есть в основах.'],
  puzzles: [PuzzleIcon, 'Задачи', 'Найдите удар в позициях этого дебюта.'],
  deeper: [MapIcon, 'Углубление', 'Редкие ходы и планы на партию. По желанию, в любом порядке.'],
  games: [FileText, 'Разборы', 'Партии с пояснениями.'],
  exam: [ClipboardCheck, 'Проверка', 'Линии вразброс, без стрелок и подсказок. Каждый раз новые.'],
  rivals: [Swords, 'Соперники', 'Партии с Maia: она ошибается как человек с таким рейтингом.'],
  awards: [Trophy, 'Достижения', 'Считаются сами, у каждой стороны свои.'],
};

const awardIcons: Record<AwardId, LucideIcon> = {
  first: Flag, basics: ListChecks, traps: Bomb, puzzles: PuzzleIcon, memory: Brain, exam: ClipboardCheck, rivals: Swords, all: Trophy,
};

const addressOf = (course: string, side: string, part: string) => `${href('lessons', course)}?side=${side}&part=${part}`;

function LessonRow({ course, lesson, progress, current, due, text, actions }: { course: Course; lesson: Lesson; progress: ProgressMap; current?: boolean; due?: boolean; text?: string; actions: MenuAction[] }) {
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
      menu={<ManageMenu label={`Действия: ${lesson.title}`} actions={actions} />}
    />
  );
}

/** How the last try went. */
function tried(row: StepProgress | undefined, good: string, bad: string, never: string) {
  return !row ? never : row.done ? good : bad;
}

function CategoryView({ open, module, category, due, next, actionsOf }: { open: OpenCourse; module: ModuleSide; category: Category; due: Set<string>; next?: Lesson; actionsOf: (lesson: Lesson) => MenuAction[] }) {
  const { course, progress } = open;
  const { id, sections } = category;
  const lists = sections.map((section) => {
    const list = (
      <ul className="rows lessons">
        {section.lessons.map((lesson) => (
          <LessonRow key={lesson.id} course={course} lesson={lesson} progress={progress} current={lesson === next} due={due.has(lesson.id)} actions={actionsOf(lesson)} />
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
              text={`${lesson.id.startsWith('~exam-hard') ? '5 длинных линий и задач' : size === 5 ? '5 линий' : '10 линий и задач'}, без ошибок нужно ${toPass(size)}. ${tried(row, 'Сдана', 'Последний раз не сдана', 'Ещё не пробовали')}`}
              menu={<ManageMenu label={`Действия: ${lesson.title}`} actions={actionsOf(lesson)} />}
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
              <LessonRow key={lesson.id} course={course} lesson={lesson} progress={progress} text={tried(progress[lesson.id], 'Побеждён', 'Пока не побеждён', 'Ещё не играли')} actions={actionsOf(lesson)} />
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
        <ul className="rows lessons">
          <Row
            media={<Dices size={20} strokeWidth={1.75} />}
            title="Ещё задачи на этот дебют"
            text="Из базы Lichess, под ваш рейтинг"
            action={<a className="button action" href={`${href('puzzle', course.id)}?side=${module.side}`}>Решать</a>}
          />
          <Row
            media={<TrendingUp size={20} strokeWidth={1.75} />}
            title="Задачи по нарастанию"
            text="От средних к сложным: решили чисто, следующая труднее"
            action={<a className="button action" href={`${href('puzzle', course.id)}?side=${module.side}&climb`}>Решать</a>}
          />
          <Row
            media={<Mountain size={20} strokeWidth={1.75} />}
            title="Сложные задачи на этот дебют"
            text="От четырёх своих ходов, труднее вашего рейтинга"
            action={<a className="button action" href={`${href('puzzle', course.id)}?side=${module.side}&hard`}>Решать</a>}
          />
        </ul>
      )}
    </>
  );
}

interface ContentsShape {
  id: string;
  title: string;
  summary: string;
  variants: boolean;
  sides: boolean;
  parts: number;
  category: CategoryId;
  /** The lists of the category that was open, each with its heading if it has one. */
  lists: { title?: string; rows: RowShape[] }[];
}
const usualModule: ContentsShape = { id: '', title: 'Название модуля', summary: 'Одна строка о том, чему учит модуль', variants: false, sides: true, parts: 8, category: 'basics', lists: [{ rows: usualRows(5, 'Одна строка об уроке') }] };

/** A module the window opens on: the same places, without data. */
function ContentsBones({ id }: { id: string }) {
  const last = useShape<ContentsShape>('module', undefined, usualModule);
  const { title, summary, variants, sides, parts, category, lists } = last.id === id ? last : usualModule;
  return (
    <main className="page" aria-busy="true">
      <a className="back" href={libraryAddress()}><ArrowLeft size={18} />Уроки</a>
      <header className="course-header">
        <i className="bone mini-place" />
        <div>
          <h1><Bone text={title} /></h1>
          <p><Bone text={summary} /></p>
          <div className="filters"><i className="bone button action" /><i className="bone button icon-button" /></div>
        </div>
      </header>
      {variants && <i className="bone button choice" />}
      <div className="module">
        <div className="module-side">
          {sides && <i className="bone button choice" />}
          <ul className="parts">{Array.from({ length: parts }, (_, i) => <li key={i}><a><Bone text="Категория" /></a></li>)}</ul>
        </div>
        <section className="module-part">
          <header><h2><Bone text={about[category][1]} /></h2><p><Bone text={about[category][2]} /></p></header>
          {lists.map(({ title: name, rows }, i) => <section key={i}>{name && <h3><Bone text={name} /></h3>}<BoneRows className="lessons" rows={rows} menu /></section>)}
        </section>
      </div>
    </main>
  );
}

/** A module: the side to learn, its categories, and the lessons of one of them. */
function Contents({ open, query }: { open: OpenCourse; query: URLSearchParams }) {
  const { course, progress } = open;
  const { next, due, started } = summaryOf(open);
  const family = useFamily(course);
  const { toast, lessonActions, moduleActions } = useManage();
  const sides = useMemo(() => moduleOf(course), [course]);
  // The module opens on the side and category the player is learning now.
  const place = next && findLesson(sides, next.id);
  const module = sides.find(({ side }) => side === query.get('side')) ?? sides.find(({ side }) => side === place?.side) ?? sides[0];
  const { side, categories } = module;
  const wanted = query.get('part') ?? (place?.side === side ? place.category : '');
  const category = categories.find(({ id }) => id === wanted) ?? categories[0];
  const tried = triedIn(course, progress).length;
  const dueLessons = new Set(dueItems(course, progress).map((item) => item.lesson.id));
  const [, title, text] = about[category.id];
  useShape<ContentsShape>('module', {
    id: course.id,
    title: course.family ?? course.title,
    summary: course.summary,
    variants: !!course.family,
    sides: sides.length > 1,
    parts: categories.length,
    category: category.id,
    lists: category.sections.map((section) => ({
      title: category.sections.length > 1 ? section.title : undefined,
      rows: section.lessons.map((lesson) => ({ title: lesson.title, text: lesson.summary, aside: lesson.steps.length > 1 ? `${lesson.steps.length}` : undefined })),
    })),
  }, usualModule);
  return (
    <main className="page">
      <a className="back" href={libraryAddress()}><ArrowLeft size={18} />Уроки</a>
      <header className="course-header">
        <Cover course={course} />
        <div>
          <h1>{course.family ?? course.title}</h1>
          <p className="muted">{course.summary}</p>
          <div className="filters">
            {next && <a className="button action primary" href={href('lessons', course.id, next.id)}><Play size={18} strokeWidth={1.75} />{started ? 'Продолжить' : 'Начать'}</a>}
            {(due > 0 || tried >= FEWEST) && <a className="button action" href={href('lessons', course.id, REVIEW)}><Shuffle size={18} strokeWidth={1.75} />Повторить{due > 0 && ` ${due}`}</a>}
            <ManageMenu label="Действия с модулем" actions={moduleActions(course.variant ?? course.title, [{ ...open, started }], () => go(libraryAddress()))} />
          </div>
        </div>
      </header>
      {!family && <i className="bone button choice" />}
      {family && family.length > 1 && (
        <Choice
          label="Вариант"
          value={course.id}
          options={family.map((item) => [item.id, item.variant!] as const)}
          onChange={(id) => go(addressOf(id, side, category.id))}
        />
      )}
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
          <CategoryView open={open} module={module} category={category} due={dueLessons} next={next} actionsOf={(lesson) => lessonActions(open, lesson)} />
        </section>
      </div>
      {toast}
    </main>
  );
}

/** The board of a lesson that is still loading stands where it will stay. */
function LessonBones({ list, bar }: { list: boolean; bar: boolean }) {
  const [, side] = useStepSide(list);
  return <>{side()}<BoneBoard bar={bar} /></>;
}

function CourseView({ id, lessonId, query, settings, change }: { id: string; lessonId?: string; query: URLSearchParams } & SettingsProps) {
  const { course, progress, error, save } = useCourse(id);
  const { missing } = useCourses(!!error && !course);
  const absent = course ? undefined : missing?.find((item) => item.course.id === id);
  const sides = useMemo(() => (course ? moduleOf(course) : []), [course]);
  const open = useMemo(() => (course && progress ? { course, progress } : undefined), [course, progress]);
  const dayId = lessonId ? query.get('day') : null;
  const day = useDayPart(dayId, lessonKey(id, lessonId ?? ''), { open });
  // The steps of a part are taken once, when the lesson opens.
  if (!course || !progress || (dayId && !day.state && !day.error)) {
    const early = lessonId ? undefined : lastSeen(id);
    if (early && !error) return <Contents open={early} query={query} />;
    if (error && absent) return <main className="page"><Empty text={`Модуль «${nameOf(absent.course)}» ещё не загружен.`} action={<LoadButton item={absent} />} /></main>;
    if (error) return <main className="page"><Empty text={error} action={<a className="button" href="#/lessons">К урокам</a>} /></main>;
    return lessonId ? <LessonBones list={hasList(lessonId)} bar={settings.assists.bar} /> : <ContentsBones id={id} />;
  }
  if (!lessonId) return <Contents open={{ course, progress }} query={query} />;
  const review = lessonId === REVIEW;
  // «Следующий урок» stays within its category: after the last one the module is open again.
  const found = review ? undefined : findLesson(sides, lessonId);
  if (!found && !review) return <main className="page"><Empty text="Такого урока нет." action={<a className="button" href={href('lessons', id)}>К модулю</a>} /></main>;
  // Every lesson Claude makes for the player is about a subject of its own.
  const alone = id === PERSONAL;
  // An address with a day that is not in the plan any more opens the plain lesson.
  const today = day.part?.open && day.state;
  const home = today ? '#/' : found ? addressOf(id, found.side, found.category) : href('lessons', id);
  const toast = error && <p className="toast floating" role="alert">{error}</p>;
  if (found?.exam) return <><Exam key={lessonId} course={course} exam={found.exam} progress={progress} save={save} settings={settings} change={change} home={home} />{toast}</>;
  if (review) {
    /** Everything that is due, or some of what was learnt while nothing is. */
    const draw = () => {
      const now = dueItems(course, progress).map(({ step }) => ({ course: id, step: step.id }));
      return { queue: shuffle(now.length ? now : choose('any', triedIn(course, progress), MIX)) };
    };
    return <><Mix key={lessonId} title="Повторение" place={[id, REVIEW]} draw={draw} course={course} save={({ lesson, step }, ...run) => save({ lesson: { ...lesson, id: MIXED }, step }, ...run)} settings={settings} change={change} home={home} onward={{ to: home, name: 'К модулю' }} />{toast}</>;
  }
  const items = stepsOf(found!.lesson, day.part?.open?.steps).map((step) => ({ lesson: found!.lesson, step }));
  const nextUp = today ? day.next : alone ? undefined : found!.next && href('lessons', id, found!.next.id);
  const own = `${href('lessons', id, lessonId)}${today ? `?day=${encodeURIComponent(dayId!)}` : ''}`;
  if (query.has('mix')) {
    const steps = items.map(({ step }) => step);
    const learnt = steps.every((step) => progress[step.id]?.done);
    return (
      <>
        <Mix
          key={`mix ${lessonId}`}
          title={`Вразброс: ${found!.lesson.title}`}
          place={[id, `${MIXED}-${lessonId}`]}
          draw={() => ({ queue: roundsOf(id, mixedOf(steps, progress), progress) })}
          learn
          course={course}
          save={save}
          settings={settings}
          change={change}
          home={own}
          onward={!learnt ? { to: own, name: 'К уроку' } : nextUp ? { to: nextUp, name: today ? 'Дальше по плану' : 'Следующий урок' } : { to: home, name: 'Готово' }}
          // A finished lesson opens from its start the next time.
          finish={() => learnt && forgetPlace(id, lessonId)}
        />
        {toast}
      </>
    );
  }
  const groups = sides.filter(({ side }) => side === found?.side).flatMap(({ categories }) => categories.filter(({ lessons }) => lessons.length).map(({ id: part, lessons }) => ({ title: about[part][1], lessons })));
  // A game with a rival is played without the evaluation bar.
  const quiet = found?.category === 'rivals' && lessonId.startsWith('~') ? { ...settings, assists: { ...settings.assists, bar: false } } : settings;
  return (
    <Stage course={course} settings={quiet}>
      <LessonPlayer
        key={lessonId}
        course={course}
        id={lessonId}
        title={found!.lesson.title}
        items={items}
        progress={progress}
        save={save}
        settings={settings}
        change={change}
        home={home}
        list={hasList(lessonId)}
        mix={`${own}${today ? '&' : '?'}mix`}
        groups={groups}
        day={today && <DaySide state={today} current={day.part!.key} />}
        next={nextUp}
        previous={alone || today ? undefined : found?.previous}
      />
      {toast}
    </Stage>
  );
}

export function Lessons({ path: [id, lessonId], query, ...props }: SettingsProps & { path: string[]; query: URLSearchParams }) {
  if (id === REMOVED) return <RemovedPage back={libraryAddress()} />;
  return id ? <CourseView key={id} id={id} lessonId={lessonId} query={query} {...props} /> : <Library query={query} />;
}
