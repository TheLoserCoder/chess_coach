import { ArrowUpDown, RotateCcw, Undo2, ChevronFirst, ChevronLast, ChevronLeft, ChevronRight } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import type { CourseMove, LineStep, TextStep } from '../../lib/course';
import { pathsOf } from '../../lib/lesson';
import { readingAt, ucis, type ReadingSpot } from '../../lib/place';
import { START_FEN, type MoveInput } from '../../lib/tree';
import { BoardScreen } from '../BoardScreen';
import { IconButton } from '../kit';
import { AsidePanel, AsideTitle, HelpButton } from './AsidePanel';
import { drawing, sound, squares, type Frame } from './frame';
import { Outcome } from './Outcome';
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
  /** The tree of ideas after the last move. */
  const next = (step.type === 'line' && step.next) || noMoves;
  const ways = useMemo(() => pathsOf(next, main), [next, main]);
  const [left] = useState(() => readingAt(main, frame.spot as ReadingSpot | undefined, next));
  const [path, setPath] = useState(left.path);
  const [at, setAt] = useState(left.at);
  const [seen, setSeen] = useState(Math.min(left.at, main.length));
  const [orientation, setOrientation] = useState((step.type === 'line' && step.play) || step.orientation || 'white');
  useKeep(frame, { path: ucis(path), at } satisfies ReadingSpot);
  const move = path[at - 1];
  const fen = move?.fen ?? start;
  const story = useStory(frame, start, main);
  const { arrows, marks } = useMemo(() => drawing(move ? move.shapes : step.shapes), [move, step.shapes]);

  /** The path goes on after the end of the line. */
  const further = path.length > main.length && main.every((item, i) => path[i] === item);
  const show = (target: number, line = path) => {
    if (target < 0 || target > line.length) return;
    if (target === at + 1) sound(line[target - 1]);
    // Back from the tree to the line itself.
    setPath(target <= main.length && main.every((item, i) => line[i] === item) ? main : line);
    setAt(target);
    setSeen(Math.max(seen, Math.min(target, main.length)));
  };
  /** At the end of a line comes the tree of ideas, if there is one. */
  const onward = at === path.length && path === main && ways.length ? [...main, ...next] : path;
  const aside = useAside(frame, fen, (target) => {
    const index = [start, ...main.map((item) => item.fen)].findIndex((item) => same(item, target));
    if (index < 0) {
      const way = read ? ways.find((moves) => same(moves[moves.length - 1].fen, target)) : undefined;
      if (way) show(way.length, way);
      return !!way;
    }
    setPath(main);
    setAt(index);
    setSeen(Math.max(seen, index));
    return true;
  });
  const { away } = aside;
  const onMove = (input: MoveInput) => {
    const made = (item?: CourseMove) => item?.uci.slice(0, 4) === input.from + input.to;
    const way = read ? ways.find((moves) => moves.length === at + 1 && made(moves[at]) && path.slice(0, at).every((item, i) => item === moves[i])) : undefined;
    // The next move of the line carries on with the lesson.
    if (!away && made(path[at])) show(at + 1);
    else if (!away && way) show(at + 1, way);
    else aside.onMove(input);
  };
  const forward = () => (at === path.length && path !== main ? show(0, main) : show(at + 1));

  // An article counts as read when opened, a line when its last move has been seen.
  const read = (at === main.length && path === main) || further;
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
      else if (by) show(at + by, by > 0 ? onward : path);
      else return;
      event.preventDefault();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  const repeat = step.type === 'line' ? step.repeat ?? 3 : 0;
  const game = step.type === 'line' ? step.game : undefined;
  const players = game && [game.white, game.black].filter(Boolean).join(' – ');
  const more = main.length > 0 && !read;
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
        null,
        away ? (
          <>
            <IconButton icon={ChevronLeft} label="Назад по ходам" onClick={() => aside.step(-1)} />
            <IconButton icon={ChevronRight} label="Вперёд по ходам" onClick={() => aside.step(1)} disabled={away.at === away.moves.length} />
          </>
        ) : main.length > 0 && (
            <>
              <IconButton icon={ChevronFirst} label="В начало" onClick={() => show(0, main)} disabled={!at} />
              <IconButton icon={ChevronLeft} label="Назад по ходам" onClick={() => show(at - 1)} disabled={!at} />
              <IconButton icon={ChevronRight} label="Вперёд по ходам" onClick={() => show(at + 1, onward)} disabled={at === onward.length} />
              <IconButton icon={ChevronLast} label="В конец" onClick={() => show(path.length)} disabled={at === path.length} />
            </>
        ),
        <>
          {away?.own && <HelpButton frame={frame} />}
          {frame.barButton}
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
            {at === path.length ? 'К началу линии' : 'Следующий ход'}<ChevronRight size={18} />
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
          <Transcript start={start} moves={onRepeat ? main.slice(0, seen) : main} current={away || (further && at > main.length) ? undefined : move} readerAt={(line) => story.reader(line, line.length)} onSelect={(line) => show(line.length, line.every((m, i) => m === main[i]) ? main : line)} />
        )}
        {read && step.type === 'line' && <Outcome text={step.outcome} reader={story.reader(main, main.length)} />}
        {read && next.length > 0 && (
          <section className="ahead">
            <h3>Что дальше</h3>
            <Transcript
              start={main[main.length - 1].fen}
              moves={next}
              current={away || at <= main.length ? undefined : move}
              readerAt={(way) => story.reader([...main, ...way], main.length + way.length)}
              onSelect={(way) => show(main.length + way.length, [...main, ...way])}
            />
          </section>
        )}
      </AsidePanel>
    </BoardScreen>
  );
}
