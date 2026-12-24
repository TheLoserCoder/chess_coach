import type { ReactNode } from 'react';
import type { Reader } from '../../lib/notation';
import { MoveText } from './MoveText';

/** One line of a text with bold and italic. */
export const inline = (text: string, reader?: Reader): ReactNode[] =>
  text.split(/(\*\*[^*]+\*\*|\*[^*]+\*)/).map((part, i) => {
    if (part.startsWith('**')) return <b key={i}><MoveText text={part.slice(2, -2)} reader={reader} /></b>;
    if (part.startsWith('*') && part.length > 2) return <i key={i}><MoveText text={part.slice(1, -1)} reader={reader} /></i>;
    return <MoveText key={i} text={part} reader={reader} />;
  });

/** The part of Markdown that lessons use: paragraphs, headings, lists, bold and italic. */
export function Prose({ text, reader }: { text: string; reader?: Reader }) {
  return (
    <div className="prose">
      {text.trim().split(/\n\s*\n/).map((block, i) => {
        const heading = block.match(/^#{1,4} (.*)$/);
        if (heading) return <h3 key={i}>{inline(heading[1], reader)}</h3>;
        const lines = block.split('\n');
        if (lines.every((line) => /^[-*] /.test(line))) {
          return <ul key={i}>{lines.map((line, k) => <li key={k}>{inline(line.slice(2), reader)}</li>)}</ul>;
        }
        if (lines.every((line) => /^\d+\. /.test(line))) {
          return <ol key={i}>{lines.map((line, k) => <li key={k}>{inline(line.replace(/^\d+\. /, ''), reader)}</li>)}</ol>;
        }
        return <p key={i}>{inline(lines.join(' '), reader)}</p>;
      })}
    </div>
  );
}
