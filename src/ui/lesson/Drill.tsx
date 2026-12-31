import { Chess } from 'chess.js';
import { ArrowUpDown, BookOpen, ChevronLeft, ChevronRight, CircleQuestionMark, Lightbulb, MoveUpRight, RotateCcw, Undo2 } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import type { CourseMove, LineStep, PuzzleStep, StepProgress } from '../../lib/course';
import { pathsOf, puzzleMoves, sideOf } from '../../lib/lesson';
import { matching, ucis, wayOf, type DrillSpot } from '../../lib/place';
import { lossOf } from '../../lib/mistakes';
import { createTree, currentNode, playMove, type MoveInput } from '../../lib/tree';
import { numbered, pvToSan } from '../../lib/uci';
import { analyst } from '../analyst';
import { BoardScreen } from '../BoardScreen';
import { IconButton } from '../kit';
import { recordAttempt } from '../record';
import { ANSWER_AFTER, play } from '../sound';
import { AsidePanel, AsideTitle, HelpButton } from './AsidePanel';
import { drawing, sound, squares, type Frame } from './frame';
import { Outcome } from './Outcome';
import { inline, Prose } from './Prose';
import { StageBoard, useWalking } from './Stage';
import { StepTitle } from './StepTitle';
import { StoryLine } from './StoryLine';
import { Transcript } from './Transcript';
import { same, useAside, useKeep, useStory } from './useAside';

/** The opponent waits this long, so that the player sees the own move land. */
const REPLY_AFTER = 400;
/** A move that loses less is good, only not the one being learnt. */
const GOOD_ENOUGH = 4;
const none: CourseMove[] = [];

interface Wrong {
  fen: string;
  uci: string;
  text: string;
  tone: 'bad' | 'muted';
  checking: boolean;
}

/** Moves to find or to learn by heart: the player makes one side's moves, the opponent answers. */
export function Drill({ step, frame, onShow }: { step: LineStep | PuzzleStep; frame: Frame; onShow?: () => void }) {
  const line = step.type === 'line';
  /** Another good move that solved the puzzle. */
  const [found, setFound] = useState<CourseMove>();
  const moves = useMemo(() => (found ? [found] : step.type === 'line' ? step.moves : puzzleMoves(step)), [step, found]);
  const player = step.type === 'line' ? step.play! : sideOf(step.fen);
  const repeat = step.type === 'line' ? step.repeat ?? 3 : 1;
  const { save, settings, exam = false, aids } = frame;

  const [orientation, setOrientation] = useState(player);
  const [left] = useState(() => frame.spot as DrillSpot | undefined);
  const [at, setAt] = useState(() => matching(moves, left?.moves));
  const [help, setHelp] = useState(left?.help ?? 0);
  const [mistakes, setMistakes] = useState(left?.mistakes ?? 0);
  const [wrong, setWrong] = useState<Wrong | null>(null);
  /** Grows with every new start: what the engine says about an earlier one comes too late. */
  const start = useRef(0);
  const [saved, setSaved] = useState<StepProgress>();
  /** One finished run is saved once, also when the window is closed on it and opened again. */
  const [counted, setCounted] = useState(!!left?.counted && at === moves.length);

  const fen = moves[at - 1]?.fen ?? step.fen;
  const last = moves[at - 1];
  const expected = moves[at];
  const done = !expected;
  const mine = !done && sideOf(fen) === player;
  const walking = useWalking();
  const story = useStory(frame, step.fen, moves);
  // Once the line is over, the player walks through the tree of ideas that grows from its last move.
  const ways = useMemo(() => pathsOf(step.next ?? []), [step.next]);
  const [walked, setWalked] = useState(() => wayOf(ways, left?.walked) ?? none);
  useKeep(frame, { moves: ucis(moves.slice(0, at)), help, mistakes, counted, walked: ucis(walked) } satisfies DrillSpot);
  const idea = done ? walked.at(-1) : undefined;
  const ahead = done ? ways.filter((way) => way.length === walked.length + 1 && walked.every((move, i) => move === way[i])) : [];
  const board = wrong ?? idea ?? { fen, uci: (last ?? story.last)?.uci };
  const aside = useAside(frame, board.fen, (target) => {
    if (!done) return false;
    const way = same(target, fen) ? none : ways.find((moves) => same(moves[moves.length - 1].fen, target));
    if (way) setWalked(way);
    return !!way;
  });
  const { away } = aside;

  const texts = exam && !aids?.hints ? [] : step.type === 'puzzle' ? (at === 0 ? step.hints : []) : expected?.hint ? [expected.hint] : [];
  // Hints go from words to the piece and then to the move itself.
  // What is turned on in an exam gives as much on every move without asking.
  const level = Math.max(help, aids?.arrows ? texts.length + 2 : aids?.hints ? texts.length || 1 : 0);
  const marked = mine && level === texts.length + 1;
  const shown = mine && level >= texts.length + 2;
  const given = exam && (marked || shown);
  useEffect(() => {
    if (given) setMistakes((n) => n || 1);
  }, [given]);

  useEffect(() => {
    if (done || mine || walking || away) return;
    const timer = setTimeout(() => {
      sound(expected, false);
      setAt(at + 1);
    }, at ? REPLY_AFTER : REPLY_AFTER / 2);
    return () => clearTimeout(timer);
  }, [at, done, mine, expected, settings, walking, away]);

  useEffect(() => {
    if (!done || counted) return;
    let current = true;
    setCounted(true);
    // A mate has a sound of its own.
    if (!last?.san.endsWith('#')) play('correct', ANSWER_AFTER);
    void save(mistakes, repeat).then((result) => current && setSaved(result));
    return () => {
      current = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [done]);

  const { leave } = aside;
  const walk = (way?: CourseMove[]) => {
    if (!way) return;
    leave();
    if (way.length > walked.length) sound(way[way.length - 1]);
    setWalked(way);
  };
  const stepBy = (by: number) => {
    if (away) aside.step(by);
    else walk(by > 0 ? ahead[0] : walked.length ? walked.slice(0, -1) : undefined);
  };
  const explore = (input: MoveInput) => {
    const way = ahead.find((moves) => moves[moves.length - 1].uci.slice(0, 4) === input.from + input.to);
    if (way && !away) walk(way);
    else aside.onMove(input);
  };
  useEffect(() => {
    if (!done || !ways.length) return;
    const onKey = (event: KeyboardEvent) => {
      const by = { ArrowRight: 1, ArrowLeft: -1 }[event.key];
      if (!by || event.ctrlKey || event.metaKey || event.altKey) return;
      stepBy(by);
      event.preventDefault();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });
  const ideas = useMemo(() => {
    if (idea?.shapes) return drawing(idea.shapes);
    return { arrows: ahead.map((way, i) => ({ uci: way[way.length - 1].uci, tone: 'other' as const, main: i === 0 })), marks: [] };
    // `ahead` follows from the other two.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [idea, ways, done]);

  const restart = () => {
    start.current++;
    leave();
    setWalked(none);
    setAt(0);
    setHelp(0);
    setMistakes(0);
    setFound(undefined);
    setWrong(null);
    setSaved(undefined);
    setCounted(false);
  };

  const advance = () => {
    setAt(at + 1);
    setHelp(0);
    setWrong(null);
  };

  const onMove = async (input: MoveInput) => {
    const played = playMove(createTree(fen), input);
    if (!played || !expected) return;
    const node = currentNode(played);
    const { san, uci } = node.move!;
    sound({ san, fen: node.fen });
    if (!line) recordAttempt(frame.anyGood ? 'task' : 'puzzle', fen, node, level > 0);
    if (uci === expected.uci || (!line && at === moves.length - 1 && new Chess(node.fen).isCheckmate())) return advance();

    const tried = { fen: node.fen, uci };
    const why = expected.wrong?.[san];
    if (expected.accept?.includes(san)) {
      return setWrong({ ...tried, text: `${san} тоже хороший ход, но здесь учим другой.`, tone: 'muted', checking: false });
    }
    if (why) {
      setMistakes((n) => n + 1);
      play('wrong', ANSWER_AFTER);
      return setWrong({ ...tried, text: `${san}: ${why}`, tone: 'bad', checking: false });
    }
    setWrong({ ...tried, text: 'Проверяю…', tone: 'muted', checking: true });
    const asked = start.current;
    let text = `${san} не тот ход.`;
    let tone: Wrong['tone'] = 'bad';
    try {
      const [before, after] = [await analyst.analyse(fen), await analyst.analyse(node.fen)];
      const loss = before && lossOf(before, uci, node.fen, after ?? undefined);
      if (loss !== null && loss < GOOD_ENOUGH && frame.anyGood && start.current === asked) {
        setFound({ san, uci, fen: node.fen });
        return advance();
      }
      if (loss !== null && loss < GOOD_ENOUGH) {
        tone = 'muted';
        text = `${san} движок тоже одобряет, но здесь учим другой ход.`;
      } else if (loss !== null && after?.lines[0]) {
        text = `${san} слабее: соперник ответит ${numbered(node.fen, pvToSan(node.fen, after.lines[0].pv, 3))}.`;
      }
    } catch {
      // Without the engine the move is simply not the one from the lesson.
    }
    if (start.current !== asked) return;
    if (tone === 'bad') {
      setMistakes((n) => n + 1);
      play('wrong');
    }
    // The move may be taken back already.
    setWrong((now) => (now?.checking && now.fen === tried.fen ? { ...tried, text, tone, checking: false } : now));
  };

  const back = () => setWrong(null);
  const hint = () => {
    // Words are free; showing the piece or the move means the run is not from memory.
    if (level === texts.length) setMistakes((n) => n + 1);
    setHelp(exam && !aids?.hints ? 2 : level + 1);
  };

  const streak = Math.min(repeat, (saved ?? frame.progress)?.streak ?? 0);
  const result = saved ?? (counted ? frame.progress : undefined);
  const learnt = !!result && result.streak >= repeat;
  const color = player === 'white' ? 'белых' : 'чёрных';
  const status = () => {
    if (wrong) return <p className={wrong.tone}>{inline(wrong.text, story.reader([...moves.slice(0, at), wrong], at + 1))}</p>;
    if (done && exam) return <p className={mistakes ? 'bad' : 'good'}>{!mistakes ? 'Верно, без ошибок.' : aids?.hints || aids?.arrows ? 'Пройдено с подсказками, в зачёт не идёт.' : 'Были ошибки.'}</p>;
    if (done && step.type === 'puzzle') return <p className="good">{mistakes ? 'Решено, но с помощью. Задача вернётся.' : 'Решено.'}</p>;
    if (done) {
      if (mistakes) return <p className="bad">{frame.mixed ? 'Не по памяти: были ошибка или подсказка. Линия вернётся чуть позже.' : 'Были ошибки, счёт начинается заново.'}</p>;
      return <p className="good">{learnt ? 'Линия выучена. Напомню о ней позже.' : frame.mixed ? 'Чисто.' : frame.spread ? 'Чисто. Закрепим её вразброс с другими в конце урока.' : 'Чисто. Ещё раз для закрепления.'}</p>;
    }
    if (!mine) return <p className="muted">Ход соперника…</p>;
    const words = texts.slice(0, level);
    // The arrow comes with its reason, so that the move is understood before it is made.
    if (shown && expected.comment) return <><p>Сделайте ход по стрелке.</p><p>{inline(expected.comment, story.reader(moves.slice(0, at + 1), at + 1))}</p></>;
    if (words.length) return words.map((text, i) => <p key={i}>{inline(text, story.reader(moves, at))}</p>);
    return <p>{shown ? 'Сделайте ход по стрелке.' : step.type === 'puzzle' ? `Ход ${color}. Найдите лучший ход.` : `Повторите сами: ваш ход за ${color}.`}</p>;
  };

  const action = away
    ? <button className="primary" onClick={leave}><Undo2 size={18} />К уроку</button>
    : wrong
    ? <button className="primary" onClick={back} disabled={wrong.checking}><RotateCcw size={18} />Вернуть</button>
    : done && !exam && !learnt && !frame.mixed && !(frame.spread && line && !mistakes)
      ? <button className="primary" onClick={restart}><RotateCcw size={18} />Ещё раз</button>
      : undefined;
  const name = (step.title || line) && !exam && (
    <StepTitle title={step.title ?? 'Линия'} reader={story.reader()} runs={line ? { clean: streak, of: repeat } : undefined} />
  );
  return (
    <BoardScreen
      orientation={orientation}
      staged
      alone={exam}
      game={() => story.game([...moves.slice(0, at), ...(wrong ? [wrong] : done ? walked : [])], aside.line)}
      board={
        <StageBoard
          scene={frame.scene}
          fen={aside.fen}
          lastMove={away ? aside.lastMove : squares(board.uci)}
          orientation={orientation}
          arrows={[...(shown && !wrong && !away ? [{ uci: expected.uci, tone: 'good' as const, main: true }] : []), ...(away ? [] : ideas.arrows), ...aside.arrows]}
          marks={[...(away ? [] : ideas.marks), ...aside.marks]}
          marked={marked && !wrong && !away ? expected.uci.slice(0, 2) : undefined}
          helpFrom={aside.helpFrom}
          onMove={done ? explore : away ? aside.onMove : onMove}
          locked={!away && !done && (!mine || !!wrong)}
        />
      }
      tools={[
        exam ? null : <IconButton icon={RotateCcw} label="Начать заново" onClick={restart} disabled={at === 0 && !wrong && !away} />,
        done && !exam && ways.length > 0 ? (
          <>
            <IconButton icon={ChevronLeft} label="Назад по ходам" onClick={() => stepBy(-1)} disabled={!away && !walked.length} />
            <IconButton icon={ChevronRight} label="Вперёд по ходам" onClick={() => stepBy(1)} disabled={away ? away.at === away.moves.length : !ahead.length} />
          </>
        ) : (
          <IconButton icon={Lightbulb} label={exam && !aids?.hints ? 'Показать ход' : 'Подсказка'} onClick={hint} disabled={!mine || shown || !!wrong || !!away} />
        ),
        <>
          {away?.own && <HelpButton frame={frame} />}
          {frame.barButton}
          {aids && <IconButton icon={CircleQuestionMark} label="Подсказки к ходам" pressed={aids.hints} onClick={() => aids.toggle('hints')} />}
          {aids && <IconButton icon={MoveUpRight} label="Стрелка верного хода" pressed={aids.arrows} onClick={() => aids.toggle('arrows')} />}
          <IconButton icon={ArrowUpDown} label="Перевернуть доску" onClick={() => setOrientation(orientation === 'white' ? 'black' : 'white')} />
        </>,
      ]}
      header={frame.header(name && <AsideTitle aside={aside}>{name}</AsideTitle>)}
      exit={frame.exit}
      footer={frame.footer(action)}
    >
      <AsidePanel aside={aside} frame={frame}>
        {frame.from && <p className="muted">{frame.from}</p>}
        {!frame.titled && name}
        <div className="task"><div role="status">{status()}</div>{onShow && !wrong && !away && <button onClick={onShow}><BookOpen size={18} />Показать с объяснениями</button>}</div>
        {at === 0 && <StoryLine story={story} />}
        {step.text && !exam && at === 0 && <Prose text={step.text} reader={story.reader()} />}
        {line && at > 0 && <Transcript start={step.fen} moves={moves.slice(0, at)} current={idea ? undefined : last} readerAt={(path) => story.reader(path, path.length)} />}
        {done && step.type === 'puzzle' && step.explain && <Prose text={step.explain} reader={story.reader()} />}
        {done && step.type === 'line' && <Outcome text={step.outcome} reader={story.reader(moves, moves.length)} />}
        {done && !exam && step.next && (
          <section className="ahead">
            <h3>Что дальше</h3>
            <Transcript
              start={fen}
              moves={step.next}
              current={idea}
              readerAt={(way) => story.reader([...moves, ...way], moves.length + way.length)}
              onSelect={walk}
            />
          </section>
        )}
        {done && step.type === 'puzzle' && step.source && <p><a className="muted" href={step.source} target="_blank" rel="noreferrer">Откуда позиция</a></p>}
      </AsidePanel>
    </BoardScreen>
  );
}
