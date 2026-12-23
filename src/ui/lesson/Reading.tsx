import { ArrowUpDown, ChevronFirst, ChevronLast, ChevronLeft, ChevronRight } from 'lucide-react';
import { Chess } from 'chess.js';
import { useEffect, useMemo, useState } from 'react';
import type { CourseMove, LineStep, TextStep } from '../../lib/course';
import { START_FEN } from '../../lib/tree';
import { Board } from '../Board';
import { BoardScreen } from '../BoardScreen';
import { IconButton } from '../kit';
import { drawing, sound, squares, type Frame } from './frame';
import { Prose } from './Prose';
import { Transcript } from './Transcript';

const noMoves: CourseMove[] = [];

/** An article or an annotated line: the reader walks through the moves. */
export function Reading({ step, frame }: { step: TextStep | LineStep; frame: Frame }) {
  const start = step.fen ?? START_FEN;
  const main = step.type === 'line' ? step.moves : noMoves;
  const [path, setPath] = useState(main);
  const [at, setAt] = useState(0);
  const [orientation, setOrientation] = useState(step.orientation ?? 'white');
  const move = path[at - 1];
  const fen = move?.fen ?? start;
  const check = useMemo(() => new Chess(fen).isCheck(), [fen]);
  const { arrows, marks } = useMemo(() => drawing(move ? move.shapes : step.shapes), [move, step.shapes]);

  const show = (next: number, line = path) => {
    if (next < 0 || next > line.length) return;
    if (next === at + 1) sound(frame.settings, line[next - 1]);
    setPath(line);
    setAt(next);
  };
  const forward = () => (at === path.length && path !== main ? show(0, main) : show(at + 1));

  // An article counts as read when opened, a line when its last move has been seen.
  const read = at === main.length && path === main;
  const { save, progress } = frame;
  useEffect(() => {
    if (read && !progress?.done) void save(0);
    // Saving changes the progress, which must not start another save.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [read]);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.ctrlKey || event.metaKey || event.altKey || !main.length) return;
      if (event.key === 'ArrowRight') show(at + 1);
      else if (event.key === 'ArrowLeft') show(at - 1);
      else return;
      event.preventDefault();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  const game = step.type === 'line' ? step.game : undefined;
  const players = game && [game.white, game.black].filter(Boolean).join(' – ');
  const more = main.length > 0 && !(at === path.length && path === main);
  return (
    <BoardScreen
      score={null}
      orientation={orientation}
      board={<Board fen={fen} lastMove={move && squares(move.uci)} check={check} orientation={orientation} arrows={arrows} marks={marks} onMove={() => {}} locked />}
      toolbar={
        <>
          {main.length > 0 && (
            <>
              <IconButton icon={ChevronFirst} label="В начало" onClick={() => show(0, main)} disabled={!at} />
              <IconButton icon={ChevronLeft} label="Назад по ходам" onClick={() => show(at - 1)} disabled={!at} />
              <IconButton icon={ChevronRight} label="Вперёд по ходам" onClick={() => show(at + 1)} disabled={at === path.length} />
              <IconButton icon={ChevronLast} label="В конец" onClick={() => show(path.length)} disabled={at === path.length} />
            </>
          )}
          <span className="gap" />
          <IconButton icon={ArrowUpDown} label="Перевернуть доску" onClick={() => setOrientation(orientation === 'white' ? 'black' : 'white')} />
        </>
      }
      header={frame.header}
      footer={frame.footer(
        more ? (
          <button className="primary" onClick={forward}>
            {at === path.length ? 'К началу линии' : 'Следующий ход'}<ChevronRight size={18} />
          </button>
        ) : undefined,
      )}
    >
      {step.title && <h2>{step.title}</h2>}
      {game && (
        <p className="muted">
          {[players, game.event, game.year, game.result].filter(Boolean).join(', ')}
          {game.url && <> · <a href={game.url} target="_blank" rel="noreferrer">партия</a></>}
        </p>
      )}
      {step.text && <Prose text={step.text} />}
      {main.length > 0 && (
        <Transcript start={start} moves={main} current={move} onSelect={(line) => show(line.length, line.every((m, i) => m === main[i]) ? main : line)} />
      )}
    </BoardScreen>
  );
}
