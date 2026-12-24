import { Fragment } from 'react';
import { Bar } from './BoardScreen';

/** Text that is not there yet. It takes exactly the place of the given text and wraps like it. */
export function Bone({ text }: { text: string }) {
  return <span className="bone" aria-hidden="true">{text || ' '}</span>;
}

export interface RowShape {
  title: string;
  text?: string;
  /** The number at the end: it narrows the text, and on a phone the text then wraps earlier. */
  aside?: string;
}

export const usualRows = (count: number, text?: string): RowShape[] => Array.from({ length: count }, (_, i) => ({ title: 'Название строки'.repeat(1 + (i % 2)), text }));

interface RowsProps {
  rows: RowShape[];
  /** The classes of the real list. */
  className?: string;
  /** The rows end with a button. */
  action?: boolean;
  /** The rows end with the button of a menu. */
  menu?: boolean;
  /** The class of the number at the end. */
  asideClass?: string;
}

/** A list that is on its way: the same rows as in `Row`, without data. */
export function BoneRows({ rows, className = '', action = false, menu = false, asideClass = 'count-text' }: RowsProps) {
  return (
    <ul className={`rows ${className}`} aria-hidden="true">
      {rows.map(({ title, text, aside }, i) => {
        const body = (
          <>
            <span className="media"><i className="bone block" /></span>
            <span className="text"><strong><Bone text={title} /></strong>{text && <span><Bone text={text} /></span>}</span>
            {aside && <span className={asideClass}><Bone text={aside} /></span>}
          </>
        );
        return action
          ? <li key={i} className="row wrap">{body}<i className="bone button action" /></li>
          : <li key={i} className="row"><span className="row-link">{body}</span>{menu && <i className="bone button icon-button" />}</li>;
      })}
    </ul>
  );
}

/** The words on an empty page, with a button under them where there is one. */
export function BoneEmpty({ text, action = false }: { text: string; action?: boolean }) {
  return (
    <div className="empty" aria-hidden="true">
      <p><Bone text={text} /></p>
      {action && <i className="bone button action" />}
    </div>
  );
}

/** Small boards with two lines under each, and with a third one where there is something to say. */
export function BoneExamples({ abouts }: { abouts: string[] }) {
  return (
    <div className="examples" aria-hidden="true">
      {abouts.map((about, i) => (
        <span key={i} className="example"><i className="bone mini-place" /><span><Bone text="Кf3 → Кe5" /></span><span><Bone text="24 дек." /></span>{about && <span className="about"><Bone text={about} /></span>}</span>
      ))}
    </div>
  );
}

/** The numbers in a line, each under its name. */
export function BoneNumbers({ numbers }: { numbers: [name: string, value: string][] }) {
  return <dl className="numbers" aria-hidden="true">{numbers.map(([name, value]) => <div key={name}><dt>{name}</dt><dd><Bone text={value} /></dd></div>)}</dl>;
}

/** The screen with a board before the position is known: an empty board and an empty panel in their places. `bar` is given where the evaluation bar has a place. */
export function BoneBoard({ bar }: { bar?: boolean }) {
  return (
    <main className={`board-screen${bar === undefined ? ' no-bar' : ''}`} aria-busy="true">
      <section className="table">
        <div className="board-row">
          {bar !== undefined && <Bar score={bar ? undefined : null} orientation="white" />}
          <div className="board"><div className="mini" /></div>
        </div>
        <div className="toolbar" />
      </section>
      <aside className="panel">
        <header className="panel-header"><h2><Bone text="Название урока" /></h2></header>
        <div className="panel-body">
          <p>{['Первая строка объяснения и ещё немного', 'Вторая строка чуть короче', 'Третья строка'].map((text) => <Fragment key={text}><Bone text={text} /><br /></Fragment>)}</p>
        </div>
        <footer className="panel-footer" />
      </aside>
    </main>
  );
}
