import { ArrowRight, ArrowUp, BookOpen, Eraser, MoveUpRight, Plus, RotateCcw, Split, Square, Trash2, Undo2, X } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { finalScore, titles, verdictOf } from '../../lib/review';
import { createReader } from '../../lib/notation';
import type { GameTree } from '../../lib/tree';
import { movesOf } from '../../lib/branches';
import { figurine, numbered } from '../../lib/uci';
import { Choice, IconButton, Popover, Row } from '../kit';
import { PointerContext, type Pointer } from '../lesson/MoveText';
import { Prose } from '../lesson/Prose';
import { MoveList } from '../MoveList';
import { isRare, Popular, useStats } from '../Popular';
import { loadSettings } from '../storage';
import { useMaia } from '../useMaia';
import { sideToMove, tutor, useTutor, type Message, type Side } from './store';
import { useTyped } from './useTyped';
import { Chess } from 'chess.js';

const sides = [['none', 'Нет'], ['white', 'Белые'], ['black', 'Чёрные']] as const;
const questions = ['Объясните позицию', 'Почему последний ход такой?', 'Какой здесь план?', 'Подскажите, но не ход'];
const pointer: Pointer = { point: tutor.point, play: tutor.follow };

/** While moves are explained, the player may already write the next question. */
const canAsk = (state: { busy: boolean; messages: Message[] }) => !state.busy || (!!state.messages.findLast(({ pending }) => pending)?.game && state.messages.at(-1)?.role !== 'player');

const tones = { best: 'good', good: 'good', inaccuracy: 'warn', mistake: 'bad', blunder: 'bad' };
const steps = { look: 'Смотрит на доску', think: 'Думает', count: 'Считает варианты', check: 'Сверяет с доской и движком', lesson: 'Готовит разбор', proof: 'Проверяет разбор движком' };
const LESSON = 'Сделайте отдельный разбор по этой позиции и по тому, о чём мы говорили.';
const same = (a: string, b: string) => a.split(' ').slice(0, 4).join(' ') === b.split(' ').slice(0, 4).join(' ');

function Words({ message }: { message: Message }) {
  const { fen, line, text, pending, step = 'think' } = message;
  const reader = useMemo(() => (fen ? createReader(line, fen) : undefined), [fen, line]);
  const typed = useTyped(text, !!pending);
  // Finding the moves in a text takes time, so it is done once a word and not once a frame.
  const words = useMemo(() => <Prose text={typed} reader={reader} />, [typed, reader]);
  if (!typed && !pending) return null;
  if (!typed) return <p className="thinking"><span key={step}>{steps[step]}</span><i>.</i><i>.</i><i>.</i></p>;
  return <div className={pending || typed !== text ? 'writing' : undefined}>{words}</div>;
}

/** The moves an answer explains, with the engine's verdict. Without words of the coach its lines say the rest. */
function Judged({ message: { moves, text, pending, fen, line } }: { message: Message }) {
  const rival = useTutor((state) => state.training?.rival);
  const reader = useMemo(() => createReader(line, fen!), [fen, line]);
  if (!moves) return null;
  const alone = !text && !pending;
  return (
    <ul className="judged">
      {moves.map(({ san, by, before, best, lost, better, reply, mated }, i) => {
        const verdict = mated ? 'blunder' : verdictOf(lost, best);
        const bad = verdict !== 'best' && verdict !== 'good';
        const after = moves[i + 1]?.before ?? fen!;
        const words = [`Сильнее было ${numbered(before, better)}.`, reply.length > 0 && `Теперь сильнее всего ${numbered(after, reply)}.`].filter(Boolean).join(' ');
        return (
          <li key={before}>
            <i className={`side ${by}`} role="img" aria-label={by === 'white' ? 'Белые' : 'Чёрные'} />
            <strong>{figurine(numbered(before, [san]))}</strong>
            {rival && <span className="muted">{by === rival ? 'Maia' : 'Вы'}</span>}
            <span className={`verdict ${tones[verdict]}`}>{titles[verdict]}</span>
            {alone && bad && <Prose text={words} reader={reader} />}
          </li>
        );
      })}
    </ul>
  );
}

/** What an answer brings besides its words: its picture, a lesson or the offer of one. */
function Extras({ message: { drawing, lesson, offer, pending }, busy }: { message: Message; busy: boolean }) {
  const shown = useTutor((state) => !!drawing && !!state.fen && state.drawing?.fen === drawing.fen && same(state.fen, drawing.fen));
  return (
    <>
      {drawing && !pending && (
        <button className="chip" aria-pressed={shown} onClick={() => tutor.draw(drawing)}><MoveUpRight size={18} strokeWidth={1.75} />{shown ? 'Убрать рисунок' : 'Показать на доске'}</button>
      )}
      {lesson && (
        <section className="lesson-card" aria-label="Разбор">
          <p className="muted">Разбор, шагов: {lesson.steps}</p>
          <h3>{lesson.title}</h3>
          {lesson.summary && <p>{lesson.summary}</p>}
          <button className="primary" onClick={() => tutor.openLesson(lesson)}>Открыть разбор<ArrowRight size={18} strokeWidth={1.75} /></button>
        </section>
      )}
      {offer && !pending && (
        <section className="lesson-card" aria-label="Предложение разбора">
          <p className="muted">Можно разобрать отдельно</p>
          <h3>{offer}</h3>
          <button disabled={busy} onClick={() => void tutor.ask(`Да, сделайте разбор «${offer}».`)}><BookOpen size={18} strokeWidth={1.75} />Сделать разбор</button>
        </section>
      )}
    </>
  );
}

/** Branches the player has left: any of them goes on from where it was. */
function KeptBranches() {
  const kept = useTutor((state) => state.kept);
  if (!kept.length) return null;
  return (
    <>
      <span>Сыграно с тренером</span>
      <Popover label="Сыгранные ветки" trigger={<><Split size={18} strokeWidth={1.75} />{kept.length}</>}>
        {(close) => (
          <ul className="rows kept-branches">
            {kept.map((branch) => (
              <Row
                key={branch.id}
                onOpen={() => { close(); tutor.resume(branch); }}
                media={<Split size={18} strokeWidth={1.75} />}
                title={branch.title}
                text={numbered(branch.tree.nodes[branch.tree.root].fen, movesOf(branch.tree)) || 'С начала ветки'}
                menu={<IconButton icon={Trash2} label="Удалить ветку" onClick={() => tutor.forget(branch.id)} />}
              />
            ))}
          </ul>
        )}
      </Popover>
    </>
  );
}

function Chat() {
  const messages = useTutor((state) => state.messages);
  const busy = useTutor((state) => state.busy);
  const available = useTutor((state) => state.available);
  const error = useTutor((state) => state.error);
  const side = useTutor((state) => state.side);
  const fen = useTutor((state) => state.fen);
  const training = useTutor((state) => state.training);
  const chat = useRef<HTMLDivElement>(null);
  const follow = useRef(true);
  // The end of the conversation stays in sight while it grows, unless the player has scrolled up to read.
  // scrollIntoView would also scroll the page and pull the board away on a phone.
  useEffect(() => {
    const body = chat.current?.closest('.panel-body');
    if (!body) return;
    const scrolled = () => void (follow.current = body.scrollHeight - body.scrollTop - body.clientHeight < 40);
    const grown = new ResizeObserver(() => {
      if (follow.current) body.scrollTop = body.scrollHeight;
    });
    body.addEventListener('scroll', scrolled, { passive: true });
    grown.observe(chat.current!);
    return () => {
      body.removeEventListener('scroll', scrolled);
      grown.disconnect();
    };
  }, []);
  // A new question brings the player back to the end.
  useEffect(() => {
    const body = chat.current?.closest('.panel-body');
    if (body && messages.length) body.scrollTop = body.scrollHeight;
  }, [messages.length]);

  const waiting = !!side && !!fen && sideToMove(fen) === side && !finalScore(fen) && !busy;
  return (
    <PointerContext value={pointer}>
      <div ref={chat} className="chat" role="log" aria-label="Разговор с Claude" aria-busy={busy}>
        {!available && (
          <p className="muted">На компьютере с тренажёром не найден Claude Code. Установите его с claude.com/claude-code и войдите в свой аккаунт. Статистика ходов работает и без него.</p>
        )}
        {available && !messages.length && !training?.on && (
          <>
            <p className="muted">Claude видит эту доску. Спросите о позиции или выберите, за кого ему играть.</p>
            <div className="filters">{questions.map((text) => <button key={text} className="chip" disabled={busy} onClick={() => void tutor.ask(text)}>{text}</button>)}</div>
          </>
        )}
        {messages.map((message) => (
          <div key={message.id} className={`message ${message.role}`}>
            {message.role === 'claude' ? <><Judged message={message} /><Words message={message} /><Extras message={message} busy={busy} /></> : <p>{message.text}</p>}
          </div>
        ))}
        {training?.on && !messages.some(({ game }) => game === training.game) && <p className="muted">Учебная партия: сделайте ход, и тренер объяснит его и ответ Maia. Ждать объяснений не нужно, вопрос можно задать в любой момент.</p>}
        {error && <p className="error" role="alert">{error}</p>}
        {waiting && available && messages.length > 0 && <button onClick={tutor.retry}><RotateCcw size={18} strokeWidth={1.75} />Попросить ход</button>}
      </div>
    </PointerContext>
  );
}

function People() {
  const fen = useTutor((state) => state.fen);
  const [{ rating }] = useState(loadSettings);
  const legal = useMemo(() => {
    try {
      return !!fen && !!new Chess(fen) && !finalScore(fen);
    } catch {
      return false;
    }
  }, [fen]);
  const stats = useStats(legal ? fen : null);
  const { prediction } = useMaia(legal && isRare(stats), [fen ?? ''], rating);
  if (!legal) return <p className="muted">В этой позиции ходов нет.</p>;
  return (
    <Popular
      stats={stats}
      prediction={prediction}
      rating={rating}
      onPlay={(uci) => {
        const chess = new Chess(fen!);
        const move = chess.move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] });
        tutor.follow({ before: fen!, san: move.san, uci, fen: chess.fen() });
      }}
    />
  );
}

function Ask() {
  const [text, setText] = useState('');
  const ready = useTutor(canAsk);
  const busy = useTutor((state) => state.busy);
  const available = useTutor((state) => state.available);
  const board = useTutor((state) => !!state.fen);
  const send = () => {
    if (!text.trim() || !ready) return;
    // A question that was not taken comes back into the field.
    void tutor.ask(text.trim()).then((taken) => taken || setText(text));
    setText('');
  };
  return (
    <form className="inline-form ask" onSubmit={(event) => { event.preventDefault(); send(); }}>
      <IconButton icon={BookOpen} label="Сделать разбор" onClick={() => void tutor.ask(LESSON)} disabled={!ready || !available || !board} />
      <input aria-label="Сообщение для Claude" placeholder="Спросите о позиции" value={text} disabled={!available} onChange={(event) => setText(event.target.value)} />
      {busy && !(ready && text.trim())
        ? <IconButton icon={Square} label="Остановить ответ" onClick={tutor.stop} />
        : <IconButton type="submit" icon={ArrowUp} label="Отправить" disabled={!text.trim() || !available} />}
    </form>
  );
}

/** Claude next to the board: the conversation, the side it plays and what people play here. */
export function TutorPanel({ branch }: { branch?: GameTree }) {
  const tab = useTutor((state) => state.tab);
  const side = useTutor((state) => state.side);
  const training = useTutor((state) => (branch ? null : state.training));
  const messages = useTutor((state) => state.messages.length);
  return (
    <>
      <header className="panel-header">
        <div className="tabs" role="tablist">
          <button role="tab" aria-selected={tab === 'chat'} onClick={() => tutor.tab('chat')}>Claude</button>
          <button role="tab" aria-selected={tab === 'people'} onClick={() => tutor.tab('people')}>Ходы людей</button>
        </div>
        <span className="gap" />
        {tab === 'chat' && <IconButton icon={Eraser} label="Начать разговор заново" onClick={tutor.reset} disabled={!messages} />}
        {branch
          ? <button onClick={() => { tutor.leave(); tutor.toggle(false); }}><Undo2 size={18} strokeWidth={1.75} />Вернуться</button>
          : <IconButton icon={X} label="Закрыть панель Claude" onClick={() => tutor.toggle(false)} />}
      </header>
      <div className="panel-body">
        <div className="settings">
          {training && (
            <>
              <label htmlFor="coach-panel">Объяснять ходы</label>
              <input id="coach-panel" type="checkbox" checked={training.on} onChange={(event) => tutor.setCoach(event.target.checked)} />
            </>
          )}
          {training?.on ? (
            <>
              <span>{`Maia ${training.rating}, ${training.rival === 'white' ? 'белые' : 'чёрные'}`}</span>
              <button onClick={tutor.again}><Plus size={18} strokeWidth={1.75} />Новая партия</button>
            </>
          ) : (
            <>
              <span>Claude играет</span>
              <Choice label="Claude играет" value={side ?? 'none'} options={sides} onChange={(next) => tutor.setSide(next === 'none' ? null : (next as Side))} />
            </>
          )}
          {!branch && <KeptBranches />}
        </div>
        {branch && branch.nodes[branch.root].children.length > 0 && <div className="branch-moves"><MoveList tree={branch} onSelect={tutor.select} /></div>}
        {tab === 'chat' ? <Chat /> : <People />}
      </div>
      {tab === 'chat' && <footer className="panel-footer"><Ask /></footer>}
    </>
  );
}
