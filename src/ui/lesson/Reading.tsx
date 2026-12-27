import { ArrowUpDown, RotateCcw, Undo2, ChevronFirst, ChevronLast, ChevronLeft, ChevronRight } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import type { CourseMove, LineStep, TextStep } from '../../lib/course';
import { branchAt, readingAt, ucis, type ReadingSpot } from '../../lib/place';
import { START_FEN, type MoveInput } from '../../lib/tree';
import { BoardScreen } from '../BoardScreen';
import { IconButton } from '../kit';
import { AsidePanel, AsideTitle, HelpButton } from './AsidePanel';
import { drawing, sound, squares, type Frame } from './frame';
import { Prose } from './Prose';
import { StageBoard } from './Stage';
import { Transcript } from './Transcript';
import { StepTitle } from './StepTitle';
import { StoryLine } from './StoryLine';
import { same, useAside, useKeep, useStory } from './useAside';

const noMoves: CourseMove[] = [];

/** An article or an annotated line: the reader walks through the moves. With `onRepeat` the line is shown to be repeated next: its moves appear one by one. */
export function Reading({ step, frame, onRepeat }: { step: TextStep | LineStep; frame: Frame; onRepeat?: () => void }) {
  const start = step.fen ?? START_FEN;
  const main = step.type === 'line' ? step.moves : noMoves;
  const [left] = useState(() => readingAt(main, frame.spot as ReadingSpot | undefined));
  const [path, setPath] = useState(left.path);
  const [at, setAt] = useState(left.at);
  /** How many moves of the main line have been shown. In a side line it is the move that the side line replaces. */
  const [seen, setSeen] = useState(() => (left.path === main ? left.at : branchAt(main, left.path)));
  const [orientation, setOrientation] = useState((step.type === 'line' && step.play) || step.orientation || 'white');
  useKeep(frame, { path: ucis(path), at } satisfies ReadingSpot);
  const move = path[at - 1];
  const fen = move?.fen ?? start;
  const story = useStory(frame, start, main);
  const { arrows, marks } = useMemo(() => drawing(move ? move.shapes : step.shapes), [move, step.shapes]);

  const show = (next: number, line = path) => {
    if (next < 0 || next > line.length) return;
    if (next === at + 1) sound(line[next - 1]);
    setPath(line);
    setAt(next);
    if (line === main) setSeen(Math.max(seen, next));
  };
  const aside = useAside(frame, fen, (target) => {
    const index = [start, ...main.map((item) => item.fen)].findIndex((item) => same(item, target));
    if (index < 0) return false;
    setPath(main);
    setAt(index);
    setSeen(Math.max(seen, index));
    return true;
  });
  const { away } = aside;
  const onMove = (input: MoveInput) => {
    const next = path[at];
    // The next move of the line carries on with the lesson.
    if (!away && next && next.uci.slice(0, 4) === input.from + input.to) show(at + 1);
    else aside.onMove(input);
  };
  const forward = () => (at === path.length && path !== main ? show(branchAt(main, path), main) : show(at + 1));

  // An article counts as read when opened, a line when its last move has been seen.
  const read = at === main.length && path === main;
  const { save, progress } = frame;
  useEffect(() => {
    if (read && !onRepeat && !progress?.done) void save(0);
    // Saving changes the progress, which must not start another save.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [read]);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.ctrlKey || event.metaKey || event.altKey || (!main.length && !away)) return;
      const by = { ArrowRight: 1, ArrowLeft: -1 }[event.key];
      if (by && away) aside.step(by);
      else if (by) show(at + by);
      else return;
      event.preventDefault();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  const repeat = step.type === 'line' ? step.repeat ?? 3 : 0;
  const game = step.type === 'line' ? step.game : undefined;
  const players = game && [game.white, game.black].filter(Boolean).join(' – ');
  const more = main.length > 0 && !(at === path.length && path === main);
  const learning = !!onRepeat && step.type === 'line';
  const name = (step.title || learning) && (
    <StepTitle title={step.title ?? 'Линия'} reader={story.reader()} runs={learning ? { clean: Math.min(repeat, progress?.streak ?? 0), of: repeat } : undefined} />
  );
  return (
    <BoardScreen
      orientation={orientation}
      staged
      game={() => story.game(path.slice(0, at), aside.line)}
      board={
        <StageBoard
          scene={frame.scene}
          fen={aside.fen}
          lastMove={away ? aside.lastMove : squares((move ?? story.last)?.uci)}
          orientation={orientation}
          arrows={away ? aside.arrows : [...arrows, ...aside.arrows]}
          marks={away ? aside.marks : [...marks, ...aside.marks]}
          helpFrom={aside.helpFrom}
          onMove={onMove}
        />
      }
      tools={[
        // While a line is learnt the button stands where the repeating has it.
        onRepeat ? null : frame.barButton,
        away ? (
          <>
            <IconButton icon={ChevronLeft} label="Назад по ходам" onClick={() => aside.step(-1)} />
            <IconButton icon={ChevronRight} label="Вперёд по ходам" onClick={() => aside.step(1)} disabled={away.at === away.moves.length} />
          </>
        ) : main.length > 0 && (
            <>
              <IconButton icon={ChevronFirst} label="В начало" onClick={() => show(0, main)} disabled={!at} />
              <IconButton icon={ChevronLeft} label="Назад по ходам" onClick={() => show(at - 1)} disabled={!at} />
              <IconButton icon={ChevronRight} label="Вперёд по ходам" onClick={() => show(at + 1)} disabled={at === path.length} />
              <IconButton icon={ChevronLast} label="В конец" onClick={() => show(path.length)} disabled={at === path.length} />
            </>
        ),
        <>
          {away?.own && <HelpButton frame={frame} />}
          {onRepeat && frame.barButton}
          <IconButton icon={ArrowUpDown} label="Перевернуть доску" onClick={() => setOrientation(orientation === 'white' ? 'black' : 'white')} />
        </>,
      ]}
      header={frame.header(name && <AsideTitle aside={aside}>{name}</AsideTitle>)}
      exit={frame.exit}
      footer={frame.footer(
        away ? (
          <button className="primary" onClick={aside.leave}><Undo2 size={18} />К уроку</button>
        ) : more ? (
          <button className="primary" onClick={forward}>
            {at === path.length ? 'К основной линии' : 'Следующий ход'}<ChevronRight size={18} />
          </button>
        ) : onRepeat && (
          <button className="primary" onClick={onRepeat}><RotateCcw size={18} />Повторить самому</button>
        ),
      )}
    >
      <AsidePanel aside={aside} frame={frame}>
        {!frame.titled && name}
        {onRepeat && (
          <div className="task">
            <p role="status">{read ? 'Теперь повторите эти ходы сами.' : 'Сначала посмотрите ходы с объяснениями, потом повторите их сами.'}</p>
            {!!progress?.tries && !read && <button onClick={onRepeat}><RotateCcw size={18} />Повторить самому</button>}
          </div>
        )}
        {game && (
          <p className="muted">
            {[players, game.event, game.year, game.result].filter(Boolean).join(', ')}
            {game.url && <> · <a href={game.url} target="_blank" rel="noreferrer">партия</a></>}
          </p>
        )}
        <StoryLine story={story} />
        {step.text && <Prose text={step.text} reader={story.reader()} />}
        {main.length > 0 && (
          <Transcript folded={!!onRepeat} start={start} moves={onRepeat ? main.slice(0, seen) : main} current={away ? undefined : move} readerAt={(line) => story.reader(line, line.length)} onSelect={(line, rest) => show(line.length, line.every((m, i) => m === main[i]) ? main : [...line, ...rest])} />
        )}
      </AsidePanel>
    </BoardScreen>
  );
}
