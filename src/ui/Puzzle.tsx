import { Chess } from 'chess.js';
import { ArrowRight, Check, Eye, Lightbulb, Swords, Undo2 } from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { puzzleStep, type DayState, type PartState } from '../lib/day';
import type { PuzzleStep, Side } from '../lib/course';
import { puzzleMoves, type ProgressMap } from '../lib/lesson';
import { createReader } from '../lib/notation';
import { createTree, currentNode, playMove, type MoveInput } from '../lib/tree';
import { numbered } from '../lib/uci';
import { api, type LibraryPuzzle, type PuzzleRuns } from './api';
import { Board } from './Board';
import { BoardScreen } from './BoardScreen';
import { BoneBoard } from './bones';
import { DaySide, useDayPart } from './days';
import { Empty } from './kit';
import { sound, squares } from './lesson/frame';
import { MoveText, PointerContext } from './lesson/MoveText';
import { learntSides, saveDay, useCourses } from './lesson/useCourse';
import { recordAttempt } from './record';
import { ANSWER_AFTER, play } from './sound';
import { useScreen } from './tutor/store';
import { useTextMoves } from './useTextMoves';
import { recall, remember } from './visits';

const REPLY_AFTER = 400;
/** The wrong move stays in sight for a moment and goes back by itself. */
const BACK_AFTER = 700;

interface Task {
  puzzle: LibraryPuzzle;
  /** The course whose opening it is from. */
  course?: string;
  opening?: string;
  /** The step of the climb it was given at. */
  level?: number;
}

/** The last step of the climb; the server knows how hard each of them is. */
const TOP = 12;
const stepOf = (ladder: string) => Number(localStorage.getItem(ladder)) || 0;

/** How a puzzle was finished. */
interface Solved { clean: boolean; shown: boolean }
interface Kept { task: Task; solved?: Solved }

/** The puzzles as a part of a daily lesson. */
interface Lead {
  state: DayState;
  part: PartState;
  /** The next part, or the start screen. */
  onward: string;
  last: boolean;
}

/** Puzzles from the library one after another: any, only from the openings already learnt, from those of one module, or on the theme of a day. `hard` ones are long and above the player's rating, `climb` goes from middling to hard ones step by step. */
export function Puzzle({ visit, from, side, day, theme = '', hard = false, climb = false }: { visit: string; from?: string; side?: string; day: string | null; theme?: string; hard?: boolean; climb?: boolean }) {
  const [rows, setRows] = useState<ProgressMap>();
  const plan = useDayPart(day, theme, { rows });
  const lead = plan.state && plan.part && { state: plan.state, part: plan.part, onward: plan.next ?? '#/', last: !plan.next };
  const learnt = !!from;
  const { courses, error } = useCourses(learnt);
  /** The way back from the sandbox leads to the same puzzle, also to a solved one. */
  const [kept] = useState(() => recall<Kept>(visit, 'puzzle'));
  const [task, setTask] = useState(kept?.task);
  const [problem, setProblem] = useState('');
  const openings = useMemo(
    // Any other puzzle does not wait for the courses, and must not change when they arrive.
    () => (learnt ? courses : undefined)?.flatMap((open) => (from === 'openings' ? learntSides(open) : open.course.id === from ? [(side ?? 'both') as Side | 'both'] : []).flatMap((side) => open.course.openings.map((opening) => ({ opening, side, title: open.course.title })))),
    [learnt, from, side, courses],
  );

  const ladder = `climb-${from ?? 'any'}`;
  const next = useCallback(async () => {
    const at = climb ? stepOf(ladder) : undefined;
    const level: Record<string, string> = hard ? { hard: '1' } : at !== undefined ? { level: String(at) } : {};
    try {
      const show = (next: Task) => {
        remember(visit, 'puzzle', { task: next } satisfies Kept);
        setTask(next);
      };
      if (!learnt) return show({ puzzle: await api.puzzle({ ...(theme && { theme }), ...level }), level: at });
      if (!openings) return;
      const one = openings[Math.floor(Math.random() * openings.length)];
      if (!one) return setProblem('Здесь будут задачи на дебюты, в которых вы прошли основы модуля.');
      const { side, title } = one;
      const puzzle = await api.puzzle({ opening: one.opening, ...(side !== 'both' && { side }), ...level });
      show({ puzzle, course: title, opening: one.opening, level: at });
    } catch (reason) {
      setProblem((reason as Error).message);
    }
  }, [visit, learnt, openings, theme, hard, climb, ladder]);
  // Only once: the courses may arrive again, and the puzzle on the board must stay.
  const begun = useRef(!!kept);
  useEffect(() => {
    if (begun.current || (learnt && !openings)) return;
    begun.current = true;
    void next();
  }, [learnt, openings, next]);

  /** One more puzzle of the day, however it was solved. */
  const count = async (clean: boolean) => {
    if (climb) localStorage.setItem(ladder, String(Math.min(TOP, Math.max(0, stepOf(ladder) + (clean ? 1 : -1)))));
    if (!day || !plan.part) return;
    const { have, need } = plan.part;
    if (have < need) setRows(await saveDay(day, puzzleStep(day, theme), have + 1 >= need, clean));
  };

  if (problem || plan.error || (learnt && error)) {
    return <main className="page"><Empty text={problem || plan.error || error} action={<a className="button primary" href="#/lessons">К урокам</a>} /></main>;
  }
  return task && (!day || plan.state) ? <Solve key={task.puzzle.id} task={task} title={climb ? 'Задачи по нарастанию' : hard ? 'Сложная задача' : 'Случайная задача'} before={task === kept?.task ? kept.solved : undefined} keep={(solved) => remember(visit, 'puzzle', { task, solved } satisfies Kept)} next={next} lead={lead} count={count} /> : <BoneBoard />;
}

function Solve({ task: { puzzle, course, opening, level }, title, before, keep, next, lead, count }: { task: Task; title: string; before?: Solved; keep: (solved: Solved) => void; next: () => void; lead?: Lead; count: (clean: boolean) => Promise<void> }) {
  const moves = useMemo(() => puzzleMoves(puzzle as unknown as PuzzleStep), [puzzle]);
  const [at, setAt] = useState(before ? moves.length : 0);
  const [wrong, setWrong] = useState<{ fen: string; uci: string; san: string } | null>(null);
  /** A mate other than the one in the solution, after `at` of its moves. */
  const [mate, setMate] = useState<{ fen: string; uci: string; at: number } | null>(null);
  const [message, setMessage] = useState('');
  const [hint, setHint] = useState(false);
  /** Solved without mistakes and hints so far. */
  const [clean, setClean] = useState(before?.clean ?? true);
  const [shown, setShown] = useState(before?.shown ?? false);
  const [runs, setRuns] = useState<PuzzleRuns>();

  const fen = moves[at - 1]?.fen ?? puzzle.fen;
  const expected = moves[at];
  const done = !expected;
  const mine = !done && at % 2 === 0 && !shown;
  const board = wrong ?? mate ?? { fen, uci: moves[at - 1]?.uci };
  const extra = wrong ?? mate;
  const made = [...moves.slice(0, mate?.at ?? at).map((move) => move.uci), ...(extra ? [extra.uci] : [])];
  const line = numbered(puzzle.fen, puzzle.solution);
  const { pointer, visit, leave, arrows, marks } = useTextMoves();
  const reader = useMemo(() => createReader([puzzle.fen, ...moves.map((move) => move.fen)], puzzle.fen), [puzzle, moves]);

  useScreen({ title: 'Задача из библиотеки', note: done ? undefined : `Ученик решает задачу, ответ ему не говорить. Решение: ${line}.` });

  // The opponent's replies, and the whole solution when the player asked for it.
  useEffect(() => {
    if (done || mine) return;
    const timer = setTimeout(() => {
      sound(expected, at % 2 === 0);
      setAt(at + 1);
    }, shown ? 2 * REPLY_AFTER : REPLY_AFTER);
    return () => clearTimeout(timer);
  }, [at, done, mine, shown, expected]);
  useEffect(() => {
    if (!wrong) return;
    const timer = setTimeout(() => setWrong(null), BACK_AFTER);
    return () => clearTimeout(timer);
  }, [wrong]);

  useEffect(() => {
    if (!done || before) return;
    keep({ clean, shown });
    // A mate has a sound of its own.
    if (!shown && !new Chess(board.fen).isCheckmate()) play('correct', ANSWER_AFTER);
    api.savePuzzleRun({ puzzle: puzzle.id, rating: puzzle.rating, opening, solved: clean }).then(setRuns, (reason) => setMessage(`Не сохранено: ${reason.message}`));
    count(clean).catch((reason) => setMessage(`Не сохранено: ${reason.message}`));
    // Once, when the last move is on the board.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [done]);

  const answer = (input: MoveInput) => {
    const played = playMove(createTree(fen), input);
    if (!played || !expected) return;
    const node = currentNode(played);
    const { san, uci } = node.move!;
    sound({ san, fen: node.fen });
    recordAttempt('puzzle', fen, node, hint);
    setHint(false);
    // Any mate is as good as the one in the solution.
    if (uci === expected.uci || new Chess(node.fen).isCheckmate()) {
      setMessage('');
      if (uci !== expected.uci) setMate({ fen: node.fen, uci, at });
      return setAt(uci === expected.uci ? at + 1 : moves.length);
    }
    setClean(false);
    play('wrong', ANSWER_AFTER);
    setWrong({ fen: node.fen, uci, san });
    setMessage(`${numbered(fen, [san])} не решает. Ищите дальше.`);
  };
  const help = () => {
    setHint(true);
    setClean(false);
  };
  const show = () => {
    leave();
    setShown(true);
    setClean(false);
    setWrong(null);
    setMessage('');
  };

  const verdict = done && !message ? (clean ? 'Решено.' : shown ? 'Решение показано.' : 'Решено не с первого раза.') : message;
  const enough = !!lead && lead.part.have >= lead.part.need;
  return (
    <BoardScreen
      game={() => {
        if (!visit) return { start: puzzle.fen, moves: made, at: made.length };
        const at = moves.findIndex((move) => move.fen === visit.fen) + 1;
        return at ? { start: puzzle.fen, moves: moves.slice(0, at).map((move) => move.uci), at } : { start: visit.before, moves: [visit.uci], at: 1 };
      }}
      orientation={puzzle.side}
      board={
        <Board
          fen={(visit ?? board).fen}
          lastMove={squares((visit ?? board).uci)}
          check={new Chess((visit ?? board).fen).isCheck()}
          arrows={arrows}
          marks={marks}
          orientation={puzzle.side}
          marked={hint && mine && !wrong && !visit ? expected.uci.slice(0, 2) : undefined}
          onMove={answer}
          locked={!mine || !!wrong || !!visit}
        />
      }
      tools={[
        null,
        <>
          <button onClick={help} disabled={!mine || hint || !!visit}><Lightbulb size={18} strokeWidth={1.75} />Подсказка</button>
          <button onClick={show} disabled={done || shown}><Eye size={18} strokeWidth={1.75} />Показать решение</button>
        </>,
        null,
      ]}
      header={<><h2 className="crop">{lead?.part.title ?? course ?? title}</h2>{lead ? <span className="muted count-text">{lead.part.have} / {lead.part.need}</span> : level !== undefined ? <span className="muted count-text">Ступень {level + 1} из {TOP + 1}</span> : done && puzzle.rating && <span className="muted count-text">{puzzle.rating}</span>}</>}
      footer={
        <>
          <a className="button" href={`#/play?fen=${encodeURIComponent(puzzle.fen)}`}><Swords size={18} strokeWidth={1.75} />Играть отсюда</a>
          <span className="gap" />
          {visit && <button className={done ? '' : 'primary'} onClick={leave}><Undo2 size={18} />К задаче</button>}
          {done && enough && <button onClick={next}>Ещё задача</button>}
          {done && enough && <a className="button primary" href={lead.onward}>{lead.last ? 'Готово' : 'Дальше по плану'}{lead.last ? <Check size={18} /> : <ArrowRight size={18} />}</a>}
          {done && !enough && <button className="primary" onClick={next}>Дальше<ArrowRight size={18} /></button>}
        </>
      }
    >
      <p>{puzzle.side === 'white' ? 'Ход белых' : 'Ход чёрных'}. Найдите лучший ход.</p>
      <PointerContext value={pointer}>
        <div className="task" role="status"><p className={done ? (clean ? 'good' : 'muted') : wrong || message ? 'bad' : 'muted'}>{verdict ? <MoveText text={verdict} reader={reader} /> : 'Сделайте ход на доске.'}</p></div>
        {done && <p><MoveText text={line} reader={reader} /></p>}
      </PointerContext>
      {runs && <p className="muted">Ваш рейтинг в задачах: {runs.rating}. Решено {runs.solved} из {runs.total}.</p>}
      {done && <p><a className="muted" href={puzzle.url} target="_blank" rel="noreferrer">Откуда позиция</a></p>}
      {lead && <DaySide state={lead.state} current={lead.part.key} />}
    </BoardScreen>
  );
}
