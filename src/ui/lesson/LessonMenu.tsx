import { Check, ChevronDown } from 'lucide-react';
import { useEffect, useRef } from 'react';
import type { Course, Lesson } from '../../lib/course';
import { shareDone, type ProgressMap } from '../../lib/lesson';
import { figurine } from '../../lib/uci';
import { Popover } from '../kit';
import { href } from '../router';

/** The lessons of one category: «Основы», «Ловушки». */
export interface LessonGroup {
  title: string;
  lessons: Lesson[];
}

interface Props {
  course: Course;
  /** The open lesson. */
  id: string;
  title: string;
  groups: LessonGroup[];
  progress: ProgressMap;
  /** Called before another lesson opens. */
  leave: () => void;
}

function Lessons({ course, id, groups, progress, leave, close }: Omit<Props, 'title'> & { close: () => void }) {
  const list = useRef<HTMLDivElement>(null);
  useEffect(() => {
    list.current!.querySelector('[aria-current]')?.scrollIntoView({ block: 'center' });
  }, []);
  return (
    <div className="lesson-menu" ref={list}>
      {groups.map(({ title, lessons }) => (
        <section key={title}>
          <h3>{title}</h3>
          <ol className="step-list">
            {lessons.map((lesson, i) => (
              <li key={lesson.id}>
                <a href={href('lessons', course.id, lesson.id)} aria-current={lesson.id === id ? 'page' : undefined} onClick={() => (lesson.id === id ? close() : leave())}>
                  <span className="step-mark num">{shareDone(lesson.steps, progress) === 1 ? <Check className="good" size={18} aria-label="Пройден" /> : i + 1}</span>
                  <span>{figurine(lesson.title)}</span>
                </a>
              </li>
            ))}
          </ol>
        </section>
      ))}
    </div>
  );
}

/** The name of the lesson; under it are the other lessons of this side of the module. */
export function LessonMenu({ title, ...props }: Props) {
  if (props.groups.reduce((sum, { lessons }) => sum + lessons.length, 0) < 2) return <h2 className="two-lines">{title}</h2>;
  return (
    <Popover label={`Сменить урок «${title}»`} className="lesson-name" trigger={<><h2 className="two-lines">{title}</h2><ChevronDown size={18} strokeWidth={1.75} /></>}>
      {(close) => <Lessons {...props} close={close} />}
    </Popover>
  );
}
