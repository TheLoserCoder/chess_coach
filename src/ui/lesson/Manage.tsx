import { ArrowLeft, BookX, Ellipsis, ListRestart, Trash2, type LucideIcon } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import type { Course, Lesson } from '../../lib/course';
import { allLessons } from '../../lib/lesson';
import { progressIds } from '../../lib/module';
import { withoutCourse } from '../../lib/place';
import { api } from '../api';
import { BoneEmpty, BoneRows, type RowShape } from '../bones';
import { Empty, Popover, Row, useToast } from '../kit';
import { href } from '../router';
import { forgetPlace, loadPlace, loadPlaces, save } from '../storage';
import { useShape } from '../useLoaded';
import { Cover } from './Cover';
import { reloadCourses, useCourses, type OpenCourse, type RemovedItem } from './useCourse';

/** Address of the page with everything removed; no course can have such an id. */
export const REMOVED = '~removed';

export interface MenuAction {
  icon: LucideIcon;
  name: string;
  /** Asked before anything happens. Without it the action needs no consent. */
  question?: string;
  /** The button that does it. */
  confirm?: string;
  run: () => void;
  disabled?: boolean;
}

function ActionList({ actions, close }: { actions: MenuAction[]; close: () => void }) {
  const [asked, setAsked] = useState<MenuAction>();
  const root = useRef<HTMLDivElement>(null);
  // The menu of the last row opens below the edge of the page. The chosen button is gone, so the focus moves too.
  useEffect(() => {
    root.current?.parentElement?.scrollIntoView({ block: 'nearest' });
    root.current?.querySelector('button')?.focus({ preventScroll: true });
  }, [asked]);
  if (asked) {
    return (
      <div className="stack" ref={root}>
        <p>{asked.question}</p>
        <div className="filters">
          <button onClick={() => setAsked(undefined)}>Отмена</button>
          <button className="danger" onClick={() => { close(); asked.run(); }}>{asked.confirm}</button>
        </div>
      </div>
    );
  }
  return (
    <div className="menu-list" ref={root}>
      {actions.map((action) => (
        <button key={action.name} disabled={action.disabled} onClick={() => { if (action.question) setAsked(action); else { close(); action.run(); } }}><action.icon size={20} strokeWidth={1.75} />{action.name}</button>
      ))}
    </div>
  );
}

/** The button with three dots. */
export function ManageMenu({ label, actions }: { label: string; actions: MenuAction[] }) {
  return (
    <Popover label={label} className="icon-button" trigger={<Ellipsis size={20} strokeWidth={1.75} />}>
      {(close) => <ActionList actions={actions} close={close} />}
    </Popover>
  );
}

const STAYS = 'Партии, решённые случайные задачи и статистика ошибок останутся.';
const UNDO_TIME = 10_000;

/** Actions for the menus of lessons, modules and the whole page, with the message that takes the last one back. */
export function useManage() {
  const [toast, say] = useToast();
  const attempt = async (work: () => Promise<void>) => {
    try {
      await work();
    } catch (reason) {
      say((reason as Error).message);
    }
  };

  const remove = (items: { course: string; lesson?: string }[], done: string, after?: () => void) =>
    attempt(async () => {
      await api.saveRemoved(items, true);
      after?.();
      await reloadCourses();
      say(done, () => void attempt(async () => {
        await api.saveRemoved(items, false);
        await reloadCourses();
      }), UNDO_TIME);
    });

  const reset = (items: Parameters<typeof api.resetCourseProgress>[0], forget: () => void) =>
    attempt(async () => {
      const { rows } = await api.resetCourseProgress(items);
      const places = loadPlaces();
      forget();
      await reloadCourses();
      say('Прогресс обнулён', () => void attempt(async () => {
        await api.restoreCourseProgress(rows);
        save('places', places);
        await reloadCourses();
      }), UNDO_TIME);
    });

  return {
    toast,

    lessonActions({ course, progress }: OpenCourse, lesson: Lesson): MenuAction[] {
      const ids = progressIds(lesson);
      const lessons = allLessons(course);
      const shared = lessons.some((other) => other.id !== lesson.id && other.steps.some((step) => ids.includes(step.id)));
      const actions: MenuAction[] = [{
        icon: ListRestart,
        name: 'Обнулить прогресс',
        question: `Обнулить прогресс урока «${lesson.title}»?${shared ? ' Часть шагов есть и в других уроках, там они тоже станут непройденными.' : ''}`,
        confirm: 'Обнулить',
        run: () => void reset([{ course: course.id, steps: ids }], () => forgetPlace(course.id, lesson.id)),
        disabled: !ids.some((id) => progress[id]) && !loadPlace(course.id, lesson.id),
      }];
      // Tests and rivals are made by the trainer itself.
      if (lessons.some(({ id }) => id === lesson.id)) {
        actions.push({
          icon: Trash2,
          name: 'Удалить урок',
          question: `Удалить урок «${lesson.title}»? Его можно вернуть на странице «Уроки» в разделе «Удалённые», прогресс сохранится.`,
          confirm: 'Удалить',
          run: () => void remove([{ course: course.id, lesson: lesson.id }], 'Урок удалён'),
        });
      }
      return actions;
    },

    /** For one course, or for all the variants on one card. `after` runs once they are removed. */
    moduleActions(title: string, courses: (OpenCourse & { started: boolean })[], after?: () => void): MenuAction[] {
      const what = courses.length > 1 ? `«${title}» со всеми вариантами` : `«${title}»`;
      const ids = courses.map(({ course }) => course.id);
      return [
        {
          icon: ListRestart,
          name: 'Обнулить прогресс',
          question: `Обнулить прогресс модуля ${what}? Уроки, проверки и достижения начнутся заново. ${STAYS}`,
          confirm: 'Обнулить',
          run: () => void reset(ids.map((course) => ({ course })), () => save('places', ids.reduce(withoutCourse, loadPlaces()))),
          disabled: !courses.some(({ started }) => started),
        },
        {
          icon: Trash2,
          name: 'Удалить модуль',
          question: `Удалить модуль ${what}? Его можно вернуть в разделе «Удалённые», прогресс сохранится.`,
          confirm: 'Удалить',
          run: () => void remove(ids.map((course) => ({ course })), 'Модуль удалён', after),
        },
      ];
    },

    allActions: (started: boolean): MenuAction[] => [{
      icon: ListRestart,
      name: 'Обнулить весь прогресс',
      question: `Обнулить прогресс всех модулей, в том числе удалённых? Уроки, проверки и достижения начнутся заново. ${STAYS}`,
      confirm: 'Обнулить всё',
      run: () => void reset(undefined, () => save('places', {})),
      disabled: !started,
    }],

    restore: ({ course, lesson }: RemovedItem) =>
      attempt(async () => {
        await api.saveRemoved([{ course: course.id, lesson: lesson?.id }], false);
        await reloadCourses();
        say(lesson ? 'Урок возвращён' : 'Модуль возвращён');
      }),
  };
}

export const nameOf = ({ title, family, variant }: Course) => (family ? `${family}: ${variant}` : title);

const titleOf = ({ course, lesson }: RemovedItem) => lesson?.title ?? nameOf(course);
const textOf = ({ course, lesson }: RemovedItem) => (lesson ? `Урок модуля «${nameOf(course)}»` : 'Модуль');
const NOTHING = 'Здесь появятся удалённые модули и уроки.';

/** Everything removed, each with a button that brings it back. */
export function RemovedPage({ back }: { back: string }) {
  const { removed, error } = useCourses();
  const { toast, restore } = useManage();
  const shape = useShape<RowShape[]>('removed', removed?.map((item) => ({ title: titleOf(item), text: textOf(item) })), []);
  return (
    <main className="page">
      <a className="back" href={back}><ArrowLeft size={18} />Уроки</a>
      <h1>Удалённые</h1>
      {error && <p className="error" role="alert">{error}</p>}
      {!removed && !error && (shape.length ? <BoneRows rows={shape} action /> : <BoneEmpty text={NOTHING} action />)}
      {removed?.length === 0 && <Empty text={NOTHING} action={<a className="button" href={href('lessons')}>К урокам</a>} />}
      {!!removed?.length && (
        <ul className="rows">
          {removed.map((item) => (
            <Row
              key={`${item.course.id} ${item.lesson?.id ?? ''}`}
              media={item.lesson ? <BookX size={24} strokeWidth={1.75} /> : <Cover course={item.course} />}
              title={titleOf(item)}
              text={textOf(item)}
              action={<button className="action" onClick={() => void restore(item)}>Вернуть</button>}
            />
          ))}
        </ul>
      )}
      {toast}
    </main>
  );
}
