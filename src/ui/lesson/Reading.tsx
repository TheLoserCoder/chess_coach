import { ArrowUpDown, RotateCcw, Undo2, ChevronFirst, ChevronLast, ChevronLeft, ChevronRight } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import type { CourseMove, LineStep, TextStep } from '../../lib/course';
import { pathsOf } from '../../lib/lesson';
import { matching, ucis, wayOf, type ReadingSpot } from '../../lib/place';
import { START_FEN, type MoveInput } from '../../lib/tree';
import { BoardScreen } from '../BoardScreen';
import { IconButton } from '../kit';
import { AsidePanel, HelpButton } from './AsidePanel';
import { drawing, sound, squares, type Frame } from './frame';
import { MoveText } from './MoveText';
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
  const [left] = useState(() => {
    const spot = frame.spot as ReadingSpot | undefined;
    if (!spot) return { path: main, at: 0 };
    const same = matching(main, spot.path);
    if (same === spot.path.length) return { path: main, at: Math.min(spot.at, main.length) };
    const way = wayOf(pathsOf(main), spot.path);
    return way ? { path: way, at: Math.min(spot.at, way.length) } : { path: main, at: Math.min(spot.at, same) };
  });
  const [path, setPath] = useState(left.path);
  const [at, setAt] = useState(left.at);
  const [seen, setSeen] = useState(left.at);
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
    setSeen(Math.max(seen, next));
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
  const forward = () => (at === path.length && path !== main ? show(0, main) : show(at + 1));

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
  return (
    <BoardScreen
      orientation={orientation}
      staged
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
      header={frame.header}
      footer={frame.footer(
        away ? (
          <button className="primary" onClick={aside.leave}><Undo2 size={18} />К уроку</button>
        ) : more ? (
          <button className="primary" onClick={forward}>
            {at === path.length ? 'К началу линии' : 'Следующий ход'}<ChevronRight size={18} />
          </button>
        ) : onRepeat && (
          <button className="primary" onClick={onRepeat}><RotateCcw size={18} />Повторить самому</button>
        ),
      )}
    >
      <AsidePanel aside={aside} frame={frame}>
        {onRepeat && step.type === 'line'
          ? <StepTitle title={step.title ?? 'Линия'} reader={story.reader()} runs={{ clean: Math.min(repeat, progress?.streak ?? 0), of: repeat }} />
          : step.title && <h2><MoveText text={step.title} reader={story.reader()} /></h2>}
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
          <Transcript start={start} moves={onRepeat ? main.slice(0, seen) : main} current={away ? undefined : move} readerAt={(line) => story.reader(line, line.length)} onSelect={(line) => show(line.length, line.every((m, i) => m === main[i]) ? main : line)} />
        )}
      </AsidePanel>
    </BoardScreen>
  );
}
