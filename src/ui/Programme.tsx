import { ArrowLeft, Check } from 'lucide-react';
import { partAfter, partDone, type DayState } from '../lib/day';
import { Bone, BoneRows, usualRows } from './bones';
import { addressOfPart, todayHere, usePlan } from './days';
import { Empty, Row } from './kit';
import { Ring } from './Lessons';
import { useShape } from './useLoaded';

/** The days under the names of their stages. */
function stagesOf(plan: DayState[]) {
  const stages: { title: string; days: DayState[] }[] = [];
  for (const state of plan) {
    if (stages.at(-1)?.title !== state.day.stage) stages.push({ title: state.day.stage, days: [] });
    stages.at(-1)!.days.push(state);
  }
  return stages;
}

const usual = [{ title: 'Первая ступень', rows: usualRows(8, 'Одна строка о том, чему учит этот день') }];

/** All the daily lessons in their order. Any of them can be opened, the start screen offers them one after another. */
export function Programme() {
  const { plan, error } = usePlan();
  const stages = plan && stagesOf(plan.filter(({ parts }) => parts.length));
  const today = plan && todayHere(plan).state;
  const shape = useShape('programme', stages?.map(({ title, days }) => ({ title, rows: days.map(({ day, number, parts }) => ({ title: `${number}. ${day.title}`, text: day.text, aside: `${parts.length} / ${parts.length}` })) })), usual);
  return (
    <main className="page programme">
      <a className="back" href="#/"><ArrowLeft size={18} />Главная</a>
      <h1>Программа</h1>
      {error && <Empty text={error} />}
      {!stages && !error && shape.map(({ title, rows }, i) => <section key={i}><h2><Bone text={title} /></h2><BoneRows className="lessons" rows={rows} /></section>)}
      {stages?.map(({ title, days }, i) => (
        <section key={i}>
          <h2>{title}</h2>
          <ul className="rows lessons">
            {days.map((state) => {
              const { day, number, parts, done } = state;
              const have = parts.filter(partDone).length;
              return (
                <Row
                  key={day.id}
                  href={addressOfPart(state, partAfter(state) ?? parts[0])}
                  current={state === today}
                  media={done ? <Check className="good" size={20} aria-label="Пройден" /> : <Ring share={have / parts.length} />}
                  title={`${number}. ${day.title}`}
                  text={day.text}
                  aside={<span className="muted count-text">{have} / {parts.length}</span>}
                />
              );
            })}
          </ul>
        </section>
      ))}
    </main>
  );
}
