import { Chess } from 'chess.js';
import { ArrowRight, Eye, Lightbulb, Swords } from 'lucide-react';
import { useCallback, useEffect, useMemo, useState } from 'react';
import type { PuzzleStep, Side } from '../lib/course';
import { puzzleMoves } from '../lib/lesson';
import { createTree, currentNode, playMove, type MoveInput } from '../lib/tree';
import { figurine, numbered } from '../lib/uci';
import { api, type LibraryPuzzle, type PuzzleRuns } from './api';
import { Board } from './Board';
import { BoardScreen } from './BoardScreen';
import { BoneBoard } from './bones';
import { Empty } from './kit';
import { sound, squares } from './lesson/frame';
import { learntSides, useCourses } from './lesson/useCourse';
import { recordAttempt } from './record';
import { ANSWER_AFTER, play } from './sound';
import { useScreen } from './tutor/store';

const REPLY_AFTER = 400;
/** The wrong move stays in sight for a moment and goes back by itself. */
const BACK_AFTER = 700;

interface Task {
  puzzle: LibraryPuzzle;
  /** The course whose opening it is from. */
  course?: string;
  opening?: string;
}

/** Puzzles from the library one after another: any, only from the openings already learnt, or from those of one module. */
export function Puzzle({ from, side }: { from?: string; side?: string }) {
  const learnt = !!from;
  const { courses, error } = useCourses(learnt);
  const [task, setTask] = useState<Task>();
  const [problem, setProblem] = useState('');
  const openings = useMemo(
    // Any other puzzle does not wait for the courses, and must not change when they arrive.
    () => (learnt ? courses : undefined)?.flatMap((open) => (from === 'openings' ? learntSides(open) : open.course.id === from ? [(side ?? 'both') as Side | 'both'] : []).flatMap((side) => open.course.openings.map((opening) => ({ opening, side, title: open.course.title })))),
    [learnt, from, side, courses],
  );

  const next = useCallback(async () => {
    try {
      if (!learnt) return setTask({ puzzle: await api.puzzle({}) });
      if (!openings) return;
      const one = openings[Math.floor(Math.random() * openings.length)];
      if (!one) return setProblem('Здесь будут задачи на дебюты, в которых вы прошли основы модуля.');
      const { side, title } = one;
      const puzzle = await api.puzzle({ opening: one.opening, ...(side !== 'both' && { side }) });
      setTask({ puzzle, course: title, opening: one.opening });
    } catch (reason) {
      setProblem((reason as Error).message);
    }
  }, [learnt, openings]);
  useEffect(() => void next(), [next]);

  if (problem || (learnt && error)) {
    return <main className="page"><Empty text={problem || error} action={<a className="button primary" href="#/lessons">К урокам</a>} /></main>;
  }
  return task ? <Solve key={task.puzzle.id} task={task} next={next} /> : <BoneBoard />;
}

function Solve({ task: { puzzle, course, opening }, next }: { task: Task; next: () => void }) {
  const moves = useMemo(() => puzzleMoves(puzzle as unknown as PuzzleStep), [puzzle]);
  const [at, setAt] = useState(0);
  const [wrong, setWrong] = useState<{ fen: string; uci: string; san: string } | null>(null);
  /** A mate other than the one in the solution, after `at` of its moves. */
  const [mate, setMate] = useState<{ fen: string; uci: string; at: number } | null>(null);
  const [message, setMessage] = useState('');
  const [hint, setHint] = useState(false);
  /** Solved without mistakes and hints so far. */
  const [clean, setClean] = useState(true);
  const [shown, setShown] = useState(false);
  const [runs, setRuns] = useState<PuzzleRuns>();

  const fen = moves[at - 1]?.fen ?? puzzle.fen;
  const expected = moves[at];
  const done = !expected;
  const mine = !done && at % 2 === 0 && !shown;
  const board = wrong ?? mate ?? { fen, uci: moves[at - 1]?.uci };
  const extra = wrong ?? mate;
  const made = [...moves.slice(0, mate?.at ?? at).map((move) => move.uci), ...(extra ? [extra.uci] : [])];
  const line = numbered(puzzle.fen, puzzle.solution);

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
    if (!done) return;
    // A mate has a sound of its own.
    if (!shown && !new Chess(board.fen).isCheckmate()) play('correct', ANSWER_AFTER);
    api.savePuzzleRun({ puzzle: puzzle.id, rating: puzzle.rating, opening, solved: clean }).then(setRuns, (reason) => setMessage(`Не сохранено: ${reason.message}`));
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
    setMessage(`${san} не решает. Ищите дальше.`);
  };
  const help = () => {
    setHint(true);
    setClean(false);
  };
  const show = () => {
    setShown(true);
    setClean(false);
    setWrong(null);
    setMessage('');
  };

  const verdict = done && !message ? (clean ? 'Решено.' : shown ? 'Решение показано.' : 'Решено не с первого раза.') : message;
  return (
    <BoardScreen
      game={() => ({ start: puzzle.fen, moves: made, at: made.length })}
      orientation={puzzle.side}
      board={
        <Board
          fen={board.fen}
          lastMove={squares(board.uci)}
          check={new Chess(board.fen).isCheck()}
          orientation={puzzle.side}
          marked={hint && mine && !wrong ? expected.uci.slice(0, 2) : undefined}
          onMove={answer}
          locked={!mine || !!wrong}
        />
      }
      tools={[
        null,
        <>
          <button onClick={help} disabled={!mine || hint}><Lightbulb size={18} strokeWidth={1.75} />Подсказка</button>
          <button onClick={show} disabled={done || shown}><Eye size={18} strokeWidth={1.75} />Показать решение</button>
        </>,
        null,
      ]}
      header={<><h2 className="crop">{course ?? 'Случайная задача'}</h2>{done && puzzle.rating && <span className="muted count-text">{puzzle.rating}</span>}</>}
      footer={
        <>
          <a className="button" href={`#/play?fen=${encodeURIComponent(puzzle.fen)}`}><Swords size={18} strokeWidth={1.75} />Играть отсюда</a>
          <span className="gap" />
          {done && <button className="primary" onClick={next}>Дальше<ArrowRight size={18} /></button>}
        </>
      }
    >
      <p>{puzzle.side === 'white' ? 'Ход белых' : 'Ход чёрных'}. Найдите лучший ход.</p>
      <div className="task" role="status"><p className={done ? (clean ? 'good' : 'muted') : wrong || message ? 'bad' : 'muted'}>{verdict ? figurine(verdict) : 'Сделайте ход на доске.'}</p></div>
      {done && <p>{figurine(line)}</p>}
      {runs && <p className="muted">Ваш рейтинг в задачах: {runs.rating}. Решено {runs.solved} из {runs.total}.</p>}
      {done && <p><a className="muted" href={puzzle.url} target="_blank" rel="noreferrer">Откуда позиция</a></p>}
    </BoardScreen>
  );
}
