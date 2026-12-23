import { Chess } from 'chess.js';
import { ArrowUpDown, Lightbulb, RotateCcw } from 'lucide-react';
import { useCallback, useEffect, useMemo, useState } from 'react';
import type { LineStep, PuzzleStep, StepProgress } from '../../lib/course';
import { puzzleMoves, sideOf } from '../../lib/lesson';
import { judgeMove } from '../../lib/mistakes';
import { createTree, currentNode, playMove, type MoveInput } from '../../lib/tree';
import { figurine, numbered, pvToSan } from '../../lib/uci';
import { analyst } from '../analyst';
import { Board } from '../Board';
import { BoardScreen } from '../BoardScreen';
import { IconButton } from '../kit';
import { sound, squares, type Frame } from './frame';
import { Prose } from './Prose';
import { Transcript } from './Transcript';

/** The opponent waits this long, so that the player sees the own move land. */
const REPLY_AFTER = 550;
/** A move that loses less is good, only not the one being learnt. */
const GOOD_ENOUGH = 4;

interface Wrong {
  fen: string;
  uci: string;
  text: string;
  tone: 'bad' | 'muted';
  checking: boolean;
}

/** Moves to find or to learn by heart: the player makes one side's moves, the opponent answers. */
export function Drill({ step, frame }: { step: LineStep | PuzzleStep; frame: Frame }) {
  const line = step.type === 'line';
  const moves = useMemo(() => (step.type === 'line' ? step.moves : puzzleMoves(step)), [step]);
  const player = step.type === 'line' ? step.play! : sideOf(step.fen);
  const repeat = step.type === 'line' ? step.repeat ?? 3 : 1;
  const { save, settings } = frame;

  const [orientation, setOrientation] = useState(player);
  // The first run shows every move; the next ones are from memory.
  const [guided, setGuided] = useState(line && !frame.progress?.tries);
  const [at, setAt] = useState(0);
  const [help, setHelp] = useState(0);
  const [mistakes, setMistakes] = useState(0);
  const [wrong, setWrong] = useState<Wrong | null>(null);
  const [saved, setSaved] = useState<StepProgress>();

  const fen = moves[at - 1]?.fen ?? step.fen;
  const last = moves[at - 1];
  const expected = moves[at];
  const done = !expected;
  const mine = !done && sideOf(fen) === player;

  const texts = step.type === 'puzzle' ? (at === 0 ? step.hints : []) : expected?.hint ? [expected.hint] : [];
  // Hints go from words to the piece and then to the move itself.
  const marked = mine && help === texts.length + 1;
  const shown = mine && (guided || help >= texts.length + 2);

  useEffect(() => {
    if (done || mine) return;
    const timer = setTimeout(() => {
      sound(settings, expected, false);
      setAt(at + 1);
    }, REPLY_AFTER);
    return () => clearTimeout(timer);
  }, [at, done, mine, expected, settings]);

  useEffect(() => {
    if (!done || guided) return;
    let current = true;
    void save(mistakes, repeat).then((result) => current && setSaved(result));
    return () => {
      current = false;
    };
    // One finished run is saved once.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [done]);

  const restart = useCallback(() => {
    setGuided(false);
    setAt(0);
    setHelp(0);
    setMistakes(0);
    setWrong(null);
    setSaved(undefined);
  }, []);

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
    sound(settings, { san, fen: node.fen });
    if (uci === expected.uci || (!line && at === moves.length - 1 && new Chess(node.fen).isCheckmate())) return advance();

    const tried = { fen: node.fen, uci };
    const known = expected.wrong?.[san];
    if (expected.accept?.includes(san)) {
      return setWrong({ ...tried, text: `${san} тоже хороший ход, но здесь учим другой.`, tone: 'muted', checking: false });
    }
    if (known) {
      setMistakes((n) => n + 1);
      return setWrong({ ...tried, text: `${san}: ${known}`, tone: 'bad', checking: false });
    }
    setWrong({ ...tried, text: 'Проверяю…', tone: 'muted', checking: true });
    let text = `${san} не тот ход.`;
    let tone: Wrong['tone'] = 'bad';
    try {
      const [before, after] = [await analyst.analyse(fen), await analyst.analyse(node.fen)];
      const verdict = before && judgeMove(before, uci, node.fen, after ?? undefined);
      if (verdict && verdict.loss < GOOD_ENOUGH) {
        tone = 'muted';
        text = `${san} движок тоже одобряет, но здесь учим другой ход.`;
      } else if (verdict && after?.lines[0]) {
        text = `${san} слабее: соперник ответит ${numbered(node.fen, pvToSan(node.fen, after.lines[0].pv, 3))}.`;
      }
    } catch {
      // Without the engine the move is simply not the one from the lesson.
    }
    if (tone === 'bad') setMistakes((n) => n + 1);
    setWrong({ ...tried, text, tone, checking: false });
  };

  const back = () => setWrong(null);
  const hint = () => {
    // Words are free; showing the piece or the move means the run is not from memory.
    if (help === texts.length) setMistakes((n) => n + 1);
    setHelp(help + 1);
  };

  const streak = Math.min(repeat, (saved ?? frame.progress)?.streak ?? 0);
  const learnt = saved ? saved.streak >= repeat : false;
  const color = player === 'white' ? 'белых' : 'чёрных';
  const status = () => {
    if (wrong) return <p className={wrong.tone}>{figurine(wrong.text)}</p>;
    if (done && guided) return <p>Теперь то же самое по памяти.</p>;
    if (done && step.type === 'puzzle') return <p className="good">{mistakes ? 'Решено, но с помощью. Задача вернётся.' : 'Решено.'}</p>;
    if (done) {
      if (mistakes) return <p className="bad">Были ошибки, счёт начинается заново.</p>;
      return <p className="good">{learnt ? 'Линия выучена. Напомню о ней позже.' : 'Чисто. Ещё раз для закрепления.'}</p>;
    }
    if (!mine) return <p className="muted">Ход соперника…</p>;
    const words = texts.slice(0, help);
    if (words.length) return words.map((text, i) => <p key={i}>{figurine(text)}</p>);
    return <p>{guided ? 'Сделайте ход по стрелке.' : step.type === 'puzzle' ? `Ход ${color}. Найдите лучший ход.` : `Ваш ход за ${color}.`}</p>;
  };

  const action = wrong
    ? <button className="primary" onClick={back} disabled={wrong.checking}><RotateCcw size={18} />Вернуть</button>
    : done && (guided || !learnt)
      ? <button className="primary" onClick={restart}><RotateCcw size={18} />{guided ? 'По памяти' : 'Ещё раз'}</button>
      : undefined;
  const board = wrong ?? { fen, uci: last?.uci };
  return (
    <BoardScreen
      score={null}
      orientation={orientation}
      board={
        <Board
          fen={board.fen}
          lastMove={board.uci ? squares(board.uci) : undefined}
          check={new Chess(board.fen).isCheck()}
          orientation={orientation}
          arrows={shown && !wrong ? [{ uci: expected.uci, tone: 'good', main: true }] : []}
          marked={marked && !wrong ? expected.uci.slice(0, 2) : undefined}
          onMove={onMove}
          locked={!mine || !!wrong}
        />
      }
      toolbar={
        <>
          <IconButton icon={RotateCcw} label="Начать заново" onClick={restart} disabled={at === 0 && !wrong} />
          <span className="gap" />
          <IconButton icon={Lightbulb} label="Подсказка" onClick={hint} disabled={!mine || shown || !!wrong} />
          <IconButton icon={ArrowUpDown} label="Перевернуть доску" onClick={() => setOrientation(orientation === 'white' ? 'black' : 'white')} />
        </>
      }
      header={frame.header}
      footer={frame.footer(action)}
    >
      {(step.title || line) && (
        <div className="step-title">
          <h2>{step.title ?? 'Линия'}</h2>
          {line && (
            <span className="pips" role="img" aria-label={`Чистых проходов ${streak} из ${repeat}`}>
              {Array.from({ length: repeat }, (_, i) => <i key={i} className={i < streak ? 'on' : ''} />)}
            </span>
          )}
        </div>
      )}
      <div className="task" role="status">{status()}</div>
      {step.text && at === 0 && <Prose text={step.text} />}
      {line && at > 0 && <Transcript start={step.fen} moves={moves.slice(0, at)} current={last} />}
      {done && step.type === 'puzzle' && step.explain && <Prose text={step.explain} />}
      {done && step.type === 'puzzle' && step.source && <p><a className="muted" href={step.source} target="_blank" rel="noreferrer">Откуда позиция</a></p>}
    </BoardScreen>
  );
}
