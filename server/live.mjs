// The board the player has open right now. Pages report it here, and whoever teaches (Claude inside the
// trainer or any other agent) sees it, talks about it and moves on it through the tools below.
import { Chess } from 'chess.js';
import { createChecker } from './claims.mjs';
import { lostArrows } from './arrows.mjs';
import { numbered, readFen, RequestError, splitMoves } from './chess.mjs';
import { createWorkshop } from './workshop.mjs';

const KEPT = 200;
const ANSWER_IN = 6000;
const COLORS = ['good', 'other', 'bad'];
/** While the moves of a training game are explained, the game is the player's: the teacher may look things up and no more. */
const LOOKUP = ['analyse', 'popular_moves', 'player_statistics', 'player_mistakes'];
const MOVES_AT_ONCE = 6;
const MATE_SOON = 5;

const sideOf = (fen) => (fen.split(' ')[1] === 'w' ? 'white' : 'black');
const same = (a, b) => a.split(' ').slice(0, 4).join(' ') === b.split(' ').slice(0, 4).join(' ');
const text = (value, limit) => String(value ?? '').slice(0, limit);

const VALUE = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 0 };

/** What can be read off the board without an engine, and what a language model is likely to get wrong. */
export function onBoard(fen) {
  const chess = new Chess(fen);
  const pieces = chess.board().flat().filter(Boolean);
  const name = ({ type, square }) => (type === 'p' ? square : type.toUpperCase() + square);
  const rights = fen.split(' ')[2];
  const about = (color) => {
    const other = color === 'w' ? 'b' : 'w';
    const [short, long] = color === 'w' ? ['K', 'Q'] : ['k', 'q'];
    const own = pieces.filter((piece) => piece.color === color);
    return {
      material: own.reduce((sum, piece) => sum + VALUE[piece.type], 0),
      mayStillCastle: [rights.includes(short) && 'O-O', rights.includes(long) && 'O-O-O'].filter(Boolean),
      attacked: own.filter((piece) => piece.type !== 'k').flatMap((piece) => {
        const by = chess.attackers(piece.square, other);
        if (!by.length) return [];
        return [{ piece: name(piece), by: by.map((square) => name({ ...chess.get(square), square })), defended: chess.attackers(piece.square, color).length > 0 }];
      }),
    };
  };
  return { check: chess.isCheck(), white: about('w'), black: about('b') };
}

const SQUARE = /^[a-h][1-8]$/;

/** A picture for the board out of what a teacher wrote. Throws when it does not fit the position. */
export function readPicture(fen, { arrows = [], squares = [] } = {}) {
  const square = (name) => {
    if (!SQUARE.test(name)) throw new RequestError(`Нет поля ${name}`);
    return name;
  };
  const tone = (color) => (COLORS.includes(color) ? color : 'good');
  const lines = arrows.slice(0, 12).filter(({ from, to }) => square(from) !== square(to));
  const lost = lostArrows(fen, lines);
  if (lost.length) throw new RequestError(`Стрелки ${lost.join(', ')}: ни одна фигура так не ходит. Начинайте стрелку с фигуры или с конца другой стрелки`);
  return {
    fen,
    arrows: lines.map(({ from, to, color, label }) => ({ uci: from + to, tone: tone(color), ...(label ? { label: text(label, 2) } : {}) })),
    marks: squares.slice(0, 16).map(({ square: name, color }) => ({ square: square(name), tone: tone(color) })),
  };
}

/** Checks what a page sent: the moves must lead from `start` to the position shown. */
function readBoard(body) {
  const chess = readFen(body.start || body.fen);
  const start = chess.fen();
  const moves = [];
  const fens = [start];
  for (const san of splitMoves(body.moves)) {
    try {
      moves.push(chess.move(san).san);
    } catch {
      throw new RequestError(`Ход ${san} невозможен`);
    }
    fens.push(chess.fen());
  }
  const last = typeof body.lastMove === 'string' ? body.lastMove : null;
  return {
    page: text(body.page, 60),
    title: text(body.title, 200),
    note: text(body.note, 8000),
    start, moves, fens, last,
    fen: chess.fen(),
    /** The side the teacher plays. */
    side: ['white', 'black'].includes(body.side) ? body.side : null,
    /** The side the player looks from. */
    view: ['white', 'black'].includes(body.view) ? body.view : null,
    rating: Number(body.rating) || null,
  };
}

/**
 * `statistics` reads the player's own history: `report` and `moves` of stats.mjs with a filter.
 * `chat` opens the store that keeps the conversation when the trainer is closed: db.mjs.
 * `more` are tools that have nothing to do with the board, for agents from outside only.
 */
export function createLive({ analyse, library, statistics, courses, chat: openChat, more = {} }) {
  const checker = createChecker({ analyse, library, statistics });
  const workshop = courses && createWorkshop({ courses, checker, analyse });
  /** Reads the texts of a lesson once more; Claude inside the trainer brings it. */
  let proofread;
  let building = 0;
  const pages = new Set();
  /** Boards by page. With several open, agents from outside look at the one used last. */
  const boards = new Map();
  let used = null;
  /** The page Claude inside the trainer has been asked from. */
  let asking = null;
  const boardOf = (who) => boards.get(who === 'tutor' ? asking : used) ?? null;
  const waiting = new Set();
  let messages = [];
  let nextId = 1;
  let chat;
  /** Brings back the conversation from before the trainer was closed, once somebody needs it. */
  const recall = () => {
    if (chat || !openChat) return;
    chat = openChat();
    // An answer that was cut off keeps the part that had been shown.
    messages = chat.all().filter(({ role, text: said, lesson, moves }) => role !== 'claude' || said || lesson || moves).map(({ pending, step, ...message }) => message);
    nextId = (messages.at(-1)?.id ?? 0) + 1;
  };
  /** The position each teacher knows about, so that nobody moves in a position they have not seen. */
  const seen = new Map();
  /** The whole board at that moment: claims are about it, even if the player has moved on since. */
  const known = new Map();

  const send = (type, data = {}) => {
    const packet = `data: ${JSON.stringify({ type, ...data })}\n\n`;
    for (const res of pages) res.write(packet);
  };
  const changed = () => {
    for (const check of [...waiting]) check();
  };
  const close = (page) => {
    boards.delete(page);
    if (used === page) used = [...boards.keys()].at(-1) ?? null;
    changed();
  };
  /** Resolves with what `ready` returns once it returns something, or with null when time is up. */
  const until = (ready, ms) => new Promise((resolve) => {
    const finish = (value) => {
      clearTimeout(timer);
      waiting.delete(check);
      resolve(value);
    };
    const check = () => {
      const value = ready();
      if (value) finish(value);
    };
    const timer = setTimeout(() => finish(null), ms);
    waiting.add(check);
    check();
  });

  const say = (role, body, extra = {}, who = 'tutor') => {
    recall();
    const board = boardOf(who);
    const message = { id: nextId++, role, text: text(body, 20_000), fen: board?.fen ?? null, line: board ? board.fens : [], ...extra };
    messages = [...messages, message].slice(-KEPT);
    chat?.put(message);
    chat?.forget(messages[0].id);
    send('message', { message });
    changed();
    return message;
  };
  /** Adds to a message that is already there. */
  const extend = (message, part) => {
    Object.assign(message, part);
    // Words come many times a second; the whole answer is kept when it is over.
    if (!message.pending || part.lesson || part.moves) chat?.put(message);
    send('update', { message: { id: message.id, ...part } });
  };

  const shown = (who) => {
    const board = boardOf(who);
    if (!board) throw new RequestError('Сейчас не открыта ни одна доска. Попросите ученика открыть партию, урок или лабораторию.', 409);
    return board;
  };

  /** Everything a teacher should know about a position before saying a word: checked by the engine, not guessed. */
  async function facts(at, lines = 4) {
    const { fen, start, moves, fens } = at;
    const { opening, games, moves: popular } = await library().then((lib) => lib.position({ fen }));
    // Both positions are searched at the same time.
    const [here, before] = await Promise.all([analyse({ fen, depth: 18, lines }), moves.length ? analyse({ fen: fens.at(-2), depth: 18, lines: 4 }) : null]);
    let lastMove = null;
    if (moves.length) {
      const sign = sideOf(fens.at(-2)) === 'white' ? 1 : -1;
      lastMove = {
        san: moves.at(-1),
        by: sideOf(fens.at(-2)),
        lostChances: Math.max(0, Math.round(sign * (before.lines[0].win - here.lines[0].win) * 10) / 10),
        engineWanted: before.lines[0].san.slice(0, 6),
      };
    }
    return {
      screen: at.title,
      ...(at.note ? { about: at.note } : {}),
      fen,
      sideToMove: sideOf(fen),
      youPlay: at.side,
      ...(at.rating ? { playerRating: at.rating } : {}),
      moves: numbered(start, moves) || (at.last ? `последний ход ${at.last}` : ''),
      over: !!here.over,
      board: onBoard(fen),
      lastMove,
      // Scores are always from White's side.
      engine: here.lines.map(({ san, score, win }) => ({ line: san, score, whiteWinChance: win })),
      opening: opening?.name ?? null,
      people: { games, moves: popular.slice(0, 6).map(({ san, share, games: n, white, black }) => ({ san, share, games: n, whiteWon: Math.round((100 * white) / n), blackWon: Math.round((100 * black) / n) })) },
    };
  }

  /** The board of a page as it was when `fen` stood on it: the game may have gone on since. */
  function atMoment(page, fen) {
    const board = boards.get(String(page));
    const last = board ? board.fens.lastIndexOf(fen) : -1;
    if (last < 0) return null;
    return { ...board, fen, fens: board.fens.slice(0, last + 1), moves: board.moves.slice(0, last), last: null };
  }

  /** The last `plies` moves before a position, each with what the engine thinks of it. */
  async function judged({ fens, moves }, plies) {
    const count = Math.min(moves.length, MOVES_AT_ONCE, Math.max(1, Math.trunc(Number(plies)) || 1));
    const first = moves.length - count;
    const lib = await library();
    // The same searches as in `facts`, so they are made once.
    const found = await Promise.all(fens.slice(first).map((fen) => analyse({ fen, depth: 18, lines: 4 })));
    return moves.slice(first).map((san, i) => {
      const [before, after] = [found[i], found[i + 1]];
      const fen = fens[first + i];
      const sign = sideOf(fen) === 'white' ? 1 : -1;
      const best = before.lines[0].san[0] === san;
      // In a lost position the chances hardly fall, yet a move that lets the king be mated is no good move.
      const mate = after.lines[0].score.mate * sign;
      const mated = !best && mate < 0 && mate >= -MATE_SOON && !(before.lines[0].score.mate * sign < 0);
      const share = lib.position({ fen }).moves.find((move) => move.san === san)?.share;
      return {
        san, by: sideOf(fen), before: fen, best,
        lost: best ? 0 : Math.max(0, Math.round(sign * (before.lines[0].win - after.lines[0].win) * 10) / 10),
        better: best ? [] : before.lines[0].san.slice(0, 5),
        reply: after.over ? [] : after.lines[0].san.slice(0, 5),
        ...(mated && { mated }),
        ...(share === undefined ? {} : { share }),
      };
    });
  }

  /** Sends an order to the page with the board and waits until the board shows `fen`. */
  async function order(type, data, fen, who) {
    const { page } = shown(who);
    send(type, { page, ...data });
    const board = await until(() => (same(boards.get(page)?.fen ?? '', fen) ? boards.get(page) : null), ANSWER_IN);
    if (!board) throw new RequestError('Доска не ответила. Возможно, в этом месте урока ходить нельзя: предложите ученику разыграть позицию в отдельной ветке.', 409);
    seen.set(who, board.fen);
    known.set(who, board);
    return { done: true, fen: board.fen, sideToMove: sideOf(board.fen), moves: numbered(board.start, board.moves) };
  }

  const fresh = (who) => {
    const now = shown(who);
    if (seen.has(who) && !same(seen.get(who), now.fen)) {
      seen.set(who, now.fen);
      throw new RequestError(`Позиция на доске уже другая: ${now.fen}, ходы ${numbered(now.start, now.moves)}. Посмотрите на неё ещё раз.`, 409);
    }
    return now;
  };

  /** Positions of a line from the given position or from the one on the board, the first one included. */
  function along({ fen, moves }, who) {
    // Claude inside the trainer speaks of the position it was asked about, even if the player has moved on.
    const chess = readFen(fen || (who === 'tutor' && known.get(who)?.fen) || shown(who).fen);
    const fens = [chess.fen()];
    for (const san of splitMoves(moves)) {
      try {
        chess.move(san);
      } catch {
        throw new RequestError(`Ход ${san} невозможен после ${chess.history().join(' ') || 'начала линии'}`);
      }
      fens.push(chess.fen());
    }
    return fens;
  }
  const reach = (line, who) => along(line, who).at(-1);

  const string = { type: 'string' };
  const filter = {
    from: { ...string, description: 'с какого дня, 2026-12-24' }, to: string,
    source: { type: 'string', enum: ['games', 'maia', 'import', 'tasks', 'all'] },
    color: { type: 'string', enum: ['white', 'black'] }, phase: { type: 'string', enum: ['opening', 'middlegame', 'endgame'] },
    kind: string, game: string, opening: string,
  };
  const claim = {
    type: 'object',
    required: ['kind'],
    properties: {
      kind: { type: 'string', enum: checker.names },
      back: { type: 'integer', minimum: 0, description: 'на сколько полуходов раньше позиции на доске' },
      moves: { type: 'string', description: 'ходы от этой позиции, SAN через пробел' },
      san: string, from: string, to: string, square: string, behind: string, piece: string,
      side: { type: 'string', enum: ['white', 'black'] },
      can: { type: 'boolean' }, points: { type: 'integer' }, share: { type: 'number' }, band: { type: 'integer' },
      better: { type: 'string', enum: ['white', 'black', 'equal'] },
      size: { type: 'string', enum: ['small', 'clear', 'winning'] },
      name: string, value: { type: 'number' }, most: { type: 'boolean' }, filter: { type: 'object', properties: filter },
    },
  };
  const color = { type: 'string', enum: COLORS };
  const picture = {
    type: 'object',
    properties: {
      arrows: { type: 'array', items: { type: 'object', properties: { from: string, to: string, color, label: string }, required: ['from', 'to'] } },
      squares: { type: 'array', items: { type: 'object', properties: { square: string, color }, required: ['square'] } },
    },
  };
  const claimHelp = `Виды: ${checker.kinds.join('; ')}.`;
  const tools = {
    ...more,
    look_at_board: {
      description: 'Позиция на доске ученика прямо сейчас: экран, ходы, оценка и линии Stockfish, что играют люди. Оценки всегда со стороны белых.',
      run: async (_, who) => {
        const now = shown(who);
        seen.set(who, now.fen);
        known.set(who, now);
        return facts(now);
      },
    },
    analyse: {
      description: 'Проверить мысль движком Stockfish. Без fen берётся позиция на доске; moves это ходы от неё (SAN через пробел), которые нужно сделать перед расчётом.',
      input: { fen: string, moves: string, lines: { type: 'integer', minimum: 1, maximum: 5 }, depth: { type: 'integer', minimum: 8, maximum: 22 } },
      run: async ({ fen, moves, lines = 3, depth = 16 }, who) => analyse({ fen: reach({ fen, moves }, who), lines, depth }),
    },
    check_claims: {
      // The sentences of Claude inside the trainer are checked without asking.
      outside: true,
      description: `Сверить утверждения с доской и движком, прежде чем говорить. Без fen и moves речь о доске ученика, с ними о любой позиции. ${claimHelp}`,
      input: { fen: string, moves: string, claims: { type: 'array', items: claim } },
      required: ['claims'],
      run: async ({ fen, moves, claims = [] }, who) => ({
        results: await checker.check(claims.slice(0, 30), fen || moves ? along({ fen, moves }, who) : (known.get(who) ?? shown(who)).fens),
      }),
    },
    popular_moves: {
      description: 'Какие ходы чаще делают живые люди и чем кончаются партии (Lichess, первые 12 ходов). band: 0 до 1300, 1 от 1300, 2 от 1700, 3 от 2100.',
      input: { fen: string, moves: string, band: { type: 'integer', minimum: 0, maximum: 3 } },
      run: async ({ fen, moves, band }, who) => (await library()).position({ fen: reach({ fen, moves }, who), band }),
    },
    player_statistics: {
      description: 'Постоянная статистика ошибок ученика по его собственным ходам без подсказок: зевки (blunders), упущенные возможности (missed), потерянные темпы (tempo), позиционные ошибки (position), сколько ошибок соперника использовано, виды ошибок с примерами. by добавляет разбивку по дням, неделям, партиям, дебютам. rate это ошибок на 100 ходов.',
      input: { ...filter, by: { type: 'string', enum: ['day', 'week', 'month', 'game', 'opening', 'opponent', 'phase', 'color'] } },
      run: async (query) => statistics.report(query),
    },
    player_mistakes: {
      description: 'Сами ходы ученика из статистики, последние первыми: позиция, ход, что было сильнее, чем наказывают. kind: вид ошибки, mistake (все ошибки) или chance (не использовал ошибку соперника).',
      input: { ...filter, limit: { type: 'integer', minimum: 1, maximum: 50 }, offset: { type: 'integer', minimum: 0 } },
      run: async (query) => statistics.moves({ kind: 'mistake', limit: 10, ...query }),
    },
    play_move: {
      description: 'Сделать ход на доске ученика. san: ход в латинской нотации, например Nxf7+.',
      input: { san: string },
      required: ['san'],
      run: async ({ san }, who) => {
        const now = fresh(who);
        const chess = new Chess(now.fen);
        let move;
        try {
          move = chess.move(san);
        } catch {
          throw new RequestError(`Ход ${san} невозможен. Можно: ${chess.moves().join(' ')}`);
        }
        return order('move', { uci: move.lan, before: now.fen }, chess.fen(), who);
      },
    },
    take_back: {
      description: 'Вернуть на доске последние ходы. plies: сколько полуходов.',
      input: { plies: { type: 'integer', minimum: 1, maximum: 20 } },
      run: async ({ plies = 1 }, who) => {
        const now = fresh(who);
        const count = Math.max(1, Math.trunc(Number(plies)) || 1);
        if (count > now.moves.length) throw new RequestError(`Вернуть можно не больше ${now.moves.length}`);
        return order('back', { plies: count }, now.fens.at(-1 - count), who);
      },
    },
    set_position: {
      description: 'Поставить на доску другую позицию в отдельной ветке. Партия или урок ученика при этом не теряются. fen, затем по желанию moves (SAN через пробел).',
      input: { fen: string, moves: string },
      run: async ({ fen, moves }, who) => {
        const start = readFen(fen || shown(who).fen).fen();
        const end = reach({ fen: start, moves }, who);
        return order('position', { start, moves: splitMoves(moves) }, end, who);
      },
    },
    draw: {
      // Claude inside the trainer draws together with its sentences.
      outside: true,
      description: 'Нарисовать на доске стрелки и выделить поля. Пустой вызов стирает рисунок. Рисунок исчезает со сменой позиции. color: good, other или bad; label: один-два символа на стрелке, например номер хода.',
      input: picture.properties,
      run: async ({ arrows, squares }, who) => {
        const now = shown(who);
        send('draw', { page: now.page, drawing: readPicture(now.fen, { arrows, squares }) });
        return { done: true };
      },
    },
    build_lesson: {
      description: `Собрать отдельный разбор: личный урок по шагам, который ученик откроет из разговора и пройдёт в своём темпе. Он сохраняется в модуле «Разборы с тренером».
summary это одна-две фразы о том, чему учит разбор: ученик увидит их на карточке.
Шаги (steps, лучше 4–7) имеют type:
- text: статья о позиции. text, shapes.
- line: ходы с объяснениями. moves: [{san, comment, claims, shapes, variations, risky}]; variations это списки ходов вместо этого хода. С play ("white" или "black") ученик сначала смотрит линию, потом повторяет ходы этой стороны сам.
- puzzle: ученик сам находит ход. solution (SAN, ходы ученика через один, начиная с первого; ход ученика должен быть единственным сильным), hints, wrong {"ход": "почему плох"}, explain.
- play: доиграть с Maia. side, rating (600–2600), goal.
У каждого шага есть title. Начало шага: позиция на доске; back это на сколько полуходов раньше, lead это ходы от неё до начала шага (SAN через пробел). Другая позиция: fen.
shapes: [{from, to, color, label}] рисуются после хода; без to выделяется поле.
claims стоят рядом с каждым comment, text и explain, как у предложений ответа. У comment позиция claims это позиция после этого хода, у text и explain начало шага. Мнение: opinion: true.
Ход, который теряет 10% шансов и больше, отметьте risky: true и честно скажите в comment, чем он плох.
Если есть problems, разбор ещё не сохранён: пришлите draft и fixes только для этих мест.`,
      input: { title: string, summary: string, steps: { type: 'array', items: { type: 'object' } }, draft: string, fixes: { type: 'array', items: { type: 'object', properties: { at: string, value: {} }, required: ['at'] } }, lesson: { ...string, description: 'id уже сохранённого разбора, чтобы заменить его' } },
      run: async (input, who) => {
        if (!workshop) throw new RequestError('Здесь разборы не сохраняются', 409);
        const at = known.get(who) ?? boardOf(who) ?? { fens: [], moves: [] };
        const answer = who === 'tutor' ? messages.findLast(({ pending }) => pending) : null;
        if (answer && !answer.text) extend(answer, { step: 'proof' });
        building++;
        try {
          const result = await workshop.build(input, at, { read: who === 'tutor' ? proofread : undefined, wanted: () => !answer || answer.pending });
          if (!result.saved) {
            if (answer && !answer.text) extend(answer, { step: 'lesson' });
            return result;
          }
          const { course, lesson: id, title, summary, steps } = result;
          const lesson = { course, id, title, summary, steps };
          if (answer) extend(answer, { lesson });
          else say('claude', '', { lesson }, who);
          return result;
        } finally {
          building--;
        }
      },
    },
    /** Claude inside the trainer simply answers; these two are for agents that come from outside. */
    say: {
      outside: true,
      description: 'Написать ученику в панель Claude рядом с доской.',
      input: { text: string },
      required: ['text'],
      run: async ({ text: words }, who) => {
        if (!String(words ?? '').trim()) throw new RequestError('Нужен text');
        return { id: say('claude', words, {}, who).id };
      },
    },
    wait_for_player: {
      outside: true,
      description: 'Подождать, пока ученик сделает ход или напишет сообщение. after: id последнего прочитанного сообщения. Возвращает новую позицию и сообщения; если за seconds ничего не было, nothing: true.',
      input: { seconds: { type: 'integer', minimum: 1, maximum: 100 }, after: { type: 'integer' } },
      run: async ({ seconds = 50, after }, who) => {
        const from = Number.isInteger(after) ? after : messages.at(-1)?.id ?? 0;
        const before = seen.get(who) ?? boardOf(who)?.fen;
        const words = () => messages.filter((message) => message.id > from && message.role === 'player').map(({ id, text: said }) => ({ id, text: said }));
        const ready = () => {
          const board = boardOf(who);
          return (board && (!before || !same(board.fen, before))) || words().length > 0;
        };
        const news = await until(ready, Math.min(100, Math.max(1, Number(seconds) || 50)) * 1000);
        if (!news) return { nothing: true };
        const board = boardOf(who);
        if (board) {
          seen.set(who, board.fen);
          known.set(who, board);
        }
        return { messages: words(), board: board && { screen: board.title, fen: board.fen, sideToMove: sideOf(board.fen), youPlay: board.side, moves: numbered(board.start, board.moves) } };
      },
    },
  };

  /** `who` keeps apart what Claude inside the trainer and agents from outside have seen. */
  const call = (name, input, who = 'outside') => {
    recall();
    const tool = Object.hasOwn(tools, name) ? tools[name] : null;
    if (!tool || (tool.outside && who !== 'outside')) throw new RequestError(`Нет инструмента ${name}. Есть: ${Object.keys(tools).join(', ')}`, 404);
    if (who === 'tutor' && messages.findLast(({ pending }) => pending)?.game && !LOOKUP.includes(name)) throw new RequestError('Это партия ученика с Maia: сейчас нужно только объяснить ходы. Позиция и линии уже даны.', 409);
    return tool.run(input ?? {}, who);
  };

  return {
    toolNames: Object.keys(tools),
    board: () => boardOf('tutor'),
    /** Claude inside the trainer now talks about the board of this page. */
    turnTo: (page) => void (asking = String(page)),
    messages: () => (recall(), messages),
    facts,
    atMoment,
    judged,
    say,
    send,
    extend,
    call,
    /** Whether a lesson is being checked right now: that takes longer than any other tool. */
    building: () => building > 0,
    proofreadBy: (read) => void (proofread = read),
    review: checker.review,
    evidence: (sentences, at) => checker.evidence(sentences, at.fens, onBoard),
    /** The teacher has been told about this board. */
    told(who, at) {
      seen.set(who, at.fen);
      known.set(who, at);
    },
    /** The board a teacher has seen last, for the claims about it. */
    known: (who) => known.get(who) ?? { fens: [], moves: [] },
    /** What a claim may say, for the teacher's instructions. */
    claimHelp: `${claimHelp} Поля: ${Object.keys(claim.properties).join(', ')}. back: на сколько полуходов раньше позиции на доске; moves: ходы от этой позиции, SAN через пробел; side: white или black. ${checker.wordHelp}`,
    /** Removes a message that came to nothing. */
    drop(id) {
      messages = messages.filter((message) => message.id !== id);
      chat?.drop(id);
      send('dropped', { id });
    },
    clear() {
      recall();
      messages = [];
      chat?.clear();
      send('cleared');
    },
    show(body) {
      const next = readBoard(body);
      boards.set(next.page, next);
      used = next.page;
      changed();
      return { fen: next.fen };
    },
    /** A page closed its board. */
    hide(page) {
      close(page);
      return { hidden: true };
    },
    /** Keeps the answer open and writes every event into it. */
    listen(req, res, page, hello) {
      recall();
      res.writeHead(200, { 'Content-Type': 'text/event-stream; charset=utf-8', 'Cache-Control': 'no-store', Connection: 'keep-alive' });
      res.write(`data: ${JSON.stringify({ type: 'hello', messages, ...hello })}\n\n`);
      pages.add(res);
      const beat = setInterval(() => res.write(':\n\n'), 25_000);
      req.on('close', () => {
        clearInterval(beat);
        pages.delete(res);
        close(page);
      });
    },
    /** The Model Context Protocol over plain HTTP: enough of it for any Claude to connect. */
    async mcp({ id, method, params }, who = 'outside') {
      const answer = (result) => ({ jsonrpc: '2.0', id, result });
      switch (method) {
        case 'initialize':
          return answer({
            protocolVersion: params?.protocolVersion ?? '2025-06-18',
            capabilities: { tools: {} },
            serverInfo: { name: 'chess-coach', version: '1' },
            instructions: 'Шахматный тренажёр. Сначала read_guide: как всё устроено, как писать уроки и разбирать партии. Для доски ученика look_at_board. Любую мысль о позиции проверяйте через analyse до того, как её высказать.',
          });
        case 'ping': return answer({});
        case 'tools/list':
          return answer({
            tools: Object.entries(tools).filter(([, tool]) => who === 'outside' || !tool.outside).map(([name, { description, input = {}, required = [] }]) => ({
              name, description, inputSchema: { type: 'object', properties: input, required },
            })),
          });
        case 'tools/call': {
          try {
            return answer({ content: [{ type: 'text', text: JSON.stringify(await call(params?.name, params?.arguments, who)) }] });
          } catch (error) {
            return answer({ content: [{ type: 'text', text: error.message }], isError: true });
          }
        }
        default: return { jsonrpc: '2.0', id, error: { code: -32601, message: `Unknown method ${method}` } };
      }
    },
  };
}
