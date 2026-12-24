// The board the player has open right now. Pages report it here, and whoever teaches (Claude inside the
// trainer or any other agent) sees it, talks about it and moves on it through the tools below.
import { Chess } from 'chess.js';
import { createChecker } from './claims.mjs';
import { numbered, readFen, RequestError, splitMoves } from './chess.mjs';

const KEPT = 200;
const ANSWER_IN = 6000;
const COLORS = ['good', 'other', 'bad'];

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
    rating: Number(body.rating) || null,
  };
}

/** `statistics` reads the player's own history: `report` and `moves` of stats.mjs with a filter. */
export function createLive({ analyse, library, statistics }) {
  const checker = createChecker({ analyse, library, statistics });
  /** What Claude inside the trainer is answering right now; see `listenTo`. */
  let answering = null;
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
    const board = boardOf(who);
    const message = { id: nextId++, role, text: text(body, 20_000), fen: board?.fen ?? null, line: board ? board.fens : [], ...extra };
    messages = [...messages, message].slice(-KEPT);
    send('message', { message });
    changed();
    return message;
  };

  const shown = (who) => {
    const board = boardOf(who);
    if (!board) throw new RequestError('Сейчас не открыта ни одна доска. Попросите ученика открыть партию, урок или песочницу.', 409);
    return board;
  };

  /** Everything a teacher should know about a position before saying a word: checked by the engine, not guessed. */
  async function facts(at, lines = 4) {
    const { fen, start, moves, fens } = at;
    const { opening, games, moves: popular } = await library().then((lib) => lib.position({ fen }));
    const here = await analyse({ fen, depth: 18, lines });
    let lastMove = null;
    if (moves.length) {
      const before = await analyse({ fen: fens.at(-2), depth: 18, lines: 4 });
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

  /** Where a line starts: the given position or the one on the board. */
  function reach({ fen, moves }, who) {
    const chess = readFen(fen || shown(who).fen);
    for (const san of splitMoves(moves)) {
      try {
        chess.move(san);
      } catch {
        throw new RequestError(`Ход ${san} невозможен после ${chess.history().join(' ') || 'начала линии'}`);
      }
    }
    return chess.fen();
  }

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
  const claimHelp = `Виды: ${checker.kinds.join('; ')}.`;
  const tools = {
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
      description: `Сверить утверждения с доской и движком, прежде чем говорить. ${claimHelp}`,
      input: { claims: { type: 'array', items: claim } },
      required: ['claims'],
      run: async ({ claims = [] }, who) => ({ results: await checker.check(claims.slice(0, 30), (known.get(who) ?? shown(who)).fens) }),
    },
    reply: {
      inside: true,
      description: `Ответ ученику. Другого способа ему ответить нет. Каждое предложение отдельно: text и claims, на которых оно держится. Все ходы и поля из text должны быть в claims этого же предложения (ходы, уже сделанные в партии, не нужны). Общие советы без проверяемых фактов: opinion: true, ученик увидит их как мнение тренера. Одно предложение это одна мысль: не склеивайте несколько утверждений. Если что-то неверно, ответ вернётся с причинами: пришлите только исправленные предложения с replace (номер неверного), остальные уже приняты; пустой text убирает предложение. ${claimHelp}`,
      input: {
        sentences: {
          type: 'array',
          items: { type: 'object', required: ['text'], properties: { text: string, opinion: { type: 'boolean' }, claims: { type: 'array', items: claim }, paragraph: { type: 'boolean', description: 'начать новый абзац' }, replace: { type: 'integer', description: 'номер предложения, вместо которого это' } } },
        },
      },
      required: ['sentences'],
      run: async ({ sentences }, who) => {
        if (!answering) throw new RequestError('Сейчас ученик ничего не спрашивал', 409);
        if (!Array.isArray(sentences) || !sentences.length) throw new RequestError('Нужны sentences');
        return answering(sentences.slice(0, 40), known.get(who) ?? { fens: [], moves: [] });
      },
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
      description: 'Нарисовать на доске стрелки и выделить поля. Пустой вызов стирает рисунок. Рисунок исчезает со сменой позиции. color: good, other или bad.',
      input: {
        arrows: { type: 'array', items: { type: 'object', properties: { from: string, to: string, color: { type: 'string', enum: COLORS } }, required: ['from', 'to'] } },
        squares: { type: 'array', items: { type: 'object', properties: { square: string, color: { type: 'string', enum: COLORS } }, required: ['square'] } },
      },
      run: async ({ arrows = [], squares = [] }, who) => {
        const now = shown(who);
        const square = (name) => {
          if (!/^[a-h][1-8]$/.test(name)) throw new RequestError(`Нет поля ${name}`);
          return name;
        };
        const tone = (color) => (COLORS.includes(color) ? color : 'good');
        send('draw', {
          page: now.page,
          fen: now.fen,
          arrows: arrows.slice(0, 12).filter(({ from, to }) => from !== to).map(({ from, to, color }) => ({ uci: square(from) + square(to), tone: tone(color) })),
          marks: squares.slice(0, 16).map(({ square: name, color }) => ({ square: square(name), tone: tone(color) })),
        });
        return { done: true };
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
    const tool = Object.hasOwn(tools, name) ? tools[name] : null;
    if (!tool) throw new RequestError(`Нет инструмента ${name}. Есть: ${Object.keys(tools).join(', ')}`, 404);
    return tool.run(input ?? {}, who);
  };

  return {
    board: () => boardOf('tutor'),
    /** Claude inside the trainer now talks about the board of this page. */
    turnTo: (page) => void (asking = String(page)),
    messages: () => messages,
    facts,
    say,
    send,
    call,
    review: checker.review,
    evidence: (sentences, at) => checker.evidence(sentences, at.fens, onBoard),
    /** The teacher has been told about this board. */
    told(who, at) {
      seen.set(who, at.fen);
      known.set(who, at);
    },
    /** Where the sentences of `reply` go until the answer is over. */
    listenTo: (listener) => void (answering = listener),
    /** Removes a message that came to nothing. */
    drop(id) {
      messages = messages.filter((message) => message.id !== id);
      send('dropped', { id });
    },
    clear() {
      messages = [];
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
            instructions: 'Доска шахматного тренажёра. Сначала look_at_board. Любую мысль о позиции проверяйте через analyse до того, как её высказать.',
          });
        case 'ping': return answer({});
        case 'tools/list':
          return answer({
            tools: Object.entries(tools).filter(([, tool]) => (who === 'outside' ? !tool.inside : !tool.outside)).map(([name, { description, input = {}, required = [] }]) => ({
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
