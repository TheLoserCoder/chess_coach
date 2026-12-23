import { Fragment, type ReactNode } from 'react';
import { figurine } from '../../lib/uci';

const inline = (text: string): ReactNode[] =>
  figurine(text).split(/(\*\*[^*]+\*\*|\*[^*]+\*)/).map((part, i) => {
    if (part.startsWith('**')) return <b key={i}>{part.slice(2, -2)}</b>;
    if (part.startsWith('*') && part.length > 2) return <i key={i}>{part.slice(1, -1)}</i>;
    return <Fragment key={i}>{part}</Fragment>;
  });

/** The part of Markdown that lessons use: paragraphs, headings, lists, bold and italic. */
export function Prose({ text }: { text: string }) {
  return (
    <div className="prose">
      {text.trim().split(/\n\s*\n/).map((block, i) => {
        const heading = block.match(/^#{1,4} (.*)$/);
        if (heading) return <h3 key={i}>{inline(heading[1])}</h3>;
        const lines = block.split('\n');
        if (lines.every((line) => /^[-*] /.test(line))) {
          return <ul key={i}>{lines.map((line, k) => <li key={k}>{inline(line.slice(2))}</li>)}</ul>;
        }
        if (lines.every((line) => /^\d+\. /.test(line))) {
          return <ol key={i}>{lines.map((line, k) => <li key={k}>{inline(line.replace(/^\d+\. /, ''))}</li>)}</ol>;
        }
        return <p key={i}>{inline(lines.join(' '))}</p>;
      })}
    </div>
  );
}
