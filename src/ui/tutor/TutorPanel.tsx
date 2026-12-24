import { ArrowUp, Eraser, RotateCcw, Square, Undo2, X } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { finalScore } from '../../lib/review';
import { createReader } from '../../lib/notation';
import type { GameTree } from '../../lib/tree';
import { Choice, IconButton } from '../kit';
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

const steps = { look: 'Смотрит на доску', think: 'Думает', count: 'Считает варианты', check: 'Сверяет с доской и движком' };

function Words({ message }: { message: Message }) {
  const { fen, line, text, pending, step = 'think' } = message;
  const reader = useMemo(() => (fen ? createReader(line, fen) : undefined), [fen, line]);
  const typed = useTyped(text, !!pending);
  // Finding the moves in a text takes time, so it is done once a word and not once a frame.
  const words = useMemo(() => <Prose text={typed} reader={reader} />, [typed, reader]);
  if (!typed) return <p className="thinking"><span key={step}>{steps[step]}</span><i>.</i><i>.</i><i>.</i></p>;
  return <div className={pending || typed !== text ? 'writing' : undefined}>{words}</div>;
}

function Chat() {
  const messages = useTutor((state) => state.messages);
  const busy = useTutor((state) => state.busy);
  const available = useTutor((state) => state.available);
  const error = useTutor((state) => state.error);
  const side = useTutor((state) => state.side);
  const fen = useTutor((state) => state.fen);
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
        {available && !messages.length && (
          <>
            <p className="muted">Claude видит эту доску. Спросите о позиции или выберите, за кого ему играть.</p>
            <div className="filters">{questions.map((text) => <button key={text} className="chip" disabled={busy} onClick={() => void tutor.ask(text)}>{text}</button>)}</div>
          </>
        )}
        {messages.map((message) => (
          <div key={message.id} className={`message ${message.role}`}>
            {message.role === 'claude' ? <Words message={message} /> : <p>{message.text}</p>}
          </div>
        ))}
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
  const busy = useTutor((state) => state.busy);
  const available = useTutor((state) => state.available);
  const send = () => {
    if (!text.trim() || busy) return;
    // A question that was not taken comes back into the field.
    void tutor.ask(text.trim()).then((taken) => taken || setText(text));
    setText('');
  };
  return (
    <form className="inline-form ask" onSubmit={(event) => { event.preventDefault(); send(); }}>
      <input aria-label="Сообщение для Claude" placeholder="Спросите о позиции" value={text} disabled={!available} onChange={(event) => setText(event.target.value)} />
      {busy
        ? <IconButton icon={Square} label="Остановить ответ" onClick={tutor.stop} />
        : <IconButton type="submit" icon={ArrowUp} label="Отправить" disabled={!text.trim() || !available} />}
    </form>
  );
}

/** Claude next to the board: the conversation, the side it plays and what people play here. */
export function TutorPanel({ branch }: { branch?: GameTree }) {
  const tab = useTutor((state) => state.tab);
  const side = useTutor((state) => state.side);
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
          <span>Claude играет</span>
          <Choice label="Claude играет" value={side ?? 'none'} options={sides} onChange={(next) => tutor.setSide(next === 'none' ? null : (next as Side))} />
        </div>
        {branch && branch.nodes[branch.root].children.length > 0 && <div className="branch-moves"><MoveList tree={branch} onSelect={tutor.select} /></div>}
        {tab === 'chat' ? <Chat /> : <People />}
      </div>
      {tab === 'chat' && <footer className="panel-footer"><Ask /></footer>}
    </>
  );
}
