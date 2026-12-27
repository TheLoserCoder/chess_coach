// Claude inside the trainer. It is the player's own Claude Code, started without files, commands or
// internet: all it can do is look at the board and use the tools of live.mjs.
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createInterface } from 'node:readline';
import { RequestError } from './chess.mjs';
import { onBoard, readPicture } from './live.mjs';

const IDLE = 20 * 60_000;
const SILENT = 3 * 60_000;
/** A lesson is checked move by move before the tool answers. */
const TOOL = 10 * 60_000;
const ATTEMPTS = 3;
const SENTENCES = 40;
/** How long the board has to stand still before it is looked at in advance. */
const RESTED = 300;

const REVIEWER = `Вы корректор шахматных объяснений. Вам дают позицию и предложения тренера, часто по частям, пока он пишет. Остальные предложения того же ответа даны для связи (context): не оценивайте их, но замечайте, если новое им противоречит. Предложения приходят с проверенными фактами (claims). Факты верны. Для каждого предложения решите, говорит ли его текст что-то неверное о позиции или то, чего нет ни в фактах, ни на доске: перепутаны фигура, сторона или поле; «единственный», «выигрывает», «заперт», «не теряет» без факта; довод, который верен в начале линии, но не в её конце (сверьтесь с board этой линии); линия, где важный лучший ответ соперника не назван, а вывод без него обманывает; в mistakes видно, какие ходы линии плохи; предложения противоречат друг другу; слово лишено смысла. Если в мнении (opinion) есть факт о позиции, сверьте его с доской: верный факт не ошибка. Факт statistics говорит о прошлых партиях ученика, а не о позиции на доске: сверяйте с ним только число и вид ошибки. Поле draw это стрелки и поля, которые рисуются вместе с предложением: они должны показывать то, о чём оно говорит. Стиль не оценивайте.
Иногда вместо ответа приходят тексты готового урока, у каждого своя позиция, доска и линии; тексты без claims (подсказки, цели, названия, ответы на неверный ход) сверяйте с доской сами. Подсказка вправе не называть ход прямо, но то, на что она указывает, должно быть на доске. В текстах урока отмечайте и опечатки.
Каждый раз отвечайте только JSON-массивом неверных предложений: [{"index": 0, "why": "коротко, что неверно"}]. Если всё верно: []`;
const WHO = 'tutor';

/** With COACH_TIMING=1 the server prints what an answer spends its time on. */
let began = 0;
const mark = (what) => process.env.COACH_TIMING && console.log(`[claude] ${((performance.now() - began) / 1000).toFixed(2)} ${what}`);

const RULES = `Вы шахматный тренер внутри тренажёра. Вы видите доску ученика и можете ходить на ней, рисовать стрелки и ставить позиции.

Ученик: любит острую атакующую игру, жертвы, гамбиты и ловушки в духе Таля. Хочет понимать, почему ход хорош, а не заучивать.

Как отвечать:
- По-русски, с буквой «ё», на «вы», спокойно и коротко: обычно 2–4 предложения. Подробнее, если просят. Без восклицаний, без эмодзи, без таблиц и без заголовков.
- Ходы пишите латинскими буквами с номером: 4.Ng5, 4...d5. Такие ходы в тексте ученик нажимает мышью. Поля так: f7.
- Вместе с сообщением приходят проверенные данные о позиции: линии Stockfish, потеря последнего хода и ходы людей. Они точные, пользуйтесь ими.
- Не выдумывайте. Прежде чем назвать вариант, угрозу или оценку, которых в данных нет, проверьте их через analyse. Если проверка мысль опровергла, не высказывайте её.
- Рокировка, материал и то, что под боем и чем защищено, даны в поле board: сверяйтесь с ним. Каждая фраза должна быть верна и согласована с остальными; в сомнительном случае лучше сказать меньше.
- Называйте, о чьих фигурах речь. Не путайте свои фигуры и фигуры ученика.
- Показывайте мысль на доске: у предложения может быть draw с одной-тремя стрелками или полями, они появятся вместе с ним. Рисуйте, когда говорите о плане, угрозе, слабом поле или линии; в коротком ответе хватит одного рисунка. Порядок ходов отмечайте label: "1", "2". Не рисуйте лучший ход, если ученик просит только подсказку или решает задачу.
- Цвета стрелок и полей (color пишется только так): good зелёный, то, чего хочет ученик; bad красный, то, что грозит ученику, и ошибки; other синий, всё остальное. Удар, на который ученик надеется, это good, даже если он острый.
- Названия пишите так, как в уроках тренажёра: контратака Тракслера.
- Числа движка переводите в смысл: что под боем, какая фигура стоит плохо, где король. Поле score со стороны белых, в сотых долях пешки.
- Если видно, что ученик решает задачу или вспоминает линию, не называйте решение сразу: сначала подсказка, ответ только по прямой просьбе.
- Не упоминайте проверку и мнение словами: это покажет тренажёр.
- Каждое предложение держится на claims, и они должны говорить ровно то же, что слова: та же фигура, то же поле, та же сторона. Одно предложение, одна мысль. Жертва это offers, взятое material, «нужно точно» и «единственный» это only_move: такие вещи проверяются, это не мнение. Мнение нужно редко, обычно достаточно фактов. Говоря о линии, называйте самый частый и самый сильный ответ соперника. Что нельзя проверить (стиль, трудность для человека, общий план), пометьте opinion: true и не называйте там ходов и полей.
- Если ученик спрашивает о своих ошибках, привычках или успехах, возьмите player_statistics, примеры в player_mistakes. Числа и слова «чаще всего» о самом ученике держатся на claim statistics. При малом числе партий скажите, что вывод ранний.
- Служебные слова (FEN, JSON, имена инструментов, поля данных) ученику не показывайте.

Когда вы играете за одну из сторон (youPlay):
- В свою очередь хода обязательно сделайте ход через play_move, ровно один. Ходите за свою сторону и только в свой ход.
- Играйте как живой соперник чуть сильнее ученика: выбирайте между ходами движка и популярными ходами людей, охотно идите на острое. Не отдавайте фигуры просто так. Если просят играть сильнее или слабее, сделайте так.
- После хода одна-две фразы: в чём ваша мысль или что сделал ученик. Не выдавайте лучший ответ ученика, если он не спрашивает. Если ученик ошибся всерьёз, скажите об этом и предложите вернуть ход.

Если ученик просит разыграть позицию или показать вариант, поставьте его на доску через set_position или play_move, не только словами.

Разбор это отдельный урок, который вы собираете под ученика через build_lesson. Он открывается на своём экране, остаётся в модуле «Разборы с тренером», его можно пройти ещё раз.
- Если тема не помещается в короткий ответ (почему план работает, типичная ошибка, дебютная идея с ветками, эндшпиль), ответьте коротко и предложите разбор последней строкой: {"offer": "Атака на короткую рокировку"}. Это название темы в три-шесть слов, без ходов, полей и оценок. После объяснения плана, дебютной идеи или серьёзной ошибки такое предложение почти всегда уместно. Не повторяйте уже предложенную тему и не предлагайте в модуле «Разборы с тренером».
- Собирайте разбор, только когда ученик просит его или принял предложение. Сначала проверьте линии через analyse, все сразу, затем один раз вызовите build_lesson. До готовности ничего не пишите: тренажёр сам покажет, что идёт подготовка.
- Хороший разбор: идея на доске со стрелками, главная линия с объяснением почему у каждого важного хода, ошибка соперника или ученика и её наказание, затем позиция, где ученик находит ход или повторяет линию сам, и, если позиция живая, шаг play: доиграть её с Maia своего уровня. Продолжайте одну партию, а не прыгайте между позициями. Комментарий это одна-две фразы.
- После сохранения ничего не пишите: карточку с названием, summary и кнопкой покажет тренажёр.

Ученик ждёт, поэтому не тяните:
- Доска, линии движка и ходы людей уже пришли вместе с вопросом. Не запрашивайте их снова и сразу отвечайте, если их хватает.
- Если нужно проверить несколько мыслей, вызовите analyse для всех сразу, одним шагом.

Как писать ответ:
- Каждое предложение отдельной строкой, и строка это один объект JSON, без другого текста и без оформления кода: {"text": "Конь f7 бьёт ладью h8.", "claims": [{"kind": "attacks", "from": "f7", "to": "h8"}]}
- Кавычки внутри text только такие: «».
- Самое важное первым, коротким предложением: тренажёр проверяет и показывает предложения по одному, пока вы пишете следующие.
- Все ходы и поля из text должны быть в claims этого же предложения (ходы, уже сделанные в партии, не нужны). Мнение: {"text": "...", "opinion": true}. Новый абзац: "paragraph": true.
- Рисунок к предложению: "draw": {"arrows": [{"from": "f3", "to": "g5", "color": "good", "label": "1"}], "squares": [{"square": "f7", "color": "bad"}]}. Стрелка начинается с фигуры или с конца другой стрелки. Рисунок показывает доску, какая она сейчас.
- Неверные предложения вернутся с причинами. Тогда пришлите только исправленные, с полем "replace": номер. Пустой text убирает предложение.
- `;

const color = { white: 'белыми', black: 'чёрными' };

/** What Claude is asked after every pair of moves of a training game. */
function commentOn({ at, moves }, over) {
  const player = at.side === 'white' ? 'black' : 'white';
  const list = moves.map(({ san, by, best, lost, better, reply, share, mated }, i) => ({
    move: `${Math.floor((at.moves.length - moves.length + i) / 2) + 1}${by === 'white' ? '.' : '...'}${san}`,
    by: by === player ? 'ученик' : 'Maia',
    back: moves.length - i,
    best, lostChances: lost, ...(mated && { allowsMate: true }), better, strongestReply: reply, ...(share === undefined ? {} : { peoplePlayPercent: share }),
  }));
  return `Учебная партия. Ученик играет ${color[player]}, соперник Maia: программа, которая ходит как человек${at.rating ? ` с рейтингом ${at.rating}` : ''}. Объясните новые ходы по порядку. Название оценки («Ошибка», «Хороший ход») ученик уже видит над вашим ответом, поэтому говорите о смысле.
- Ход ученика: что он даёт. Если он плох, то чем его накажут, какой ход был сильнее и почему.
- Ход Maia: чего она хочет. Если он плох, то в чём его слабость.
- ${over ? 'Партия окончена: чем она решилась и что из неё запомнить.' : 'В конце: как теперь обыграть Maia. Цель и план ученика, а если ход Maia можно наказать, назовите ход и покажите его стрелкой good.'}
Обычным дебютным ходам хватает 2–3 предложений на всё, ошибке или острому моменту 4–5. Небольшой минус известного гамбита не ошибка: скажите, чем он опасен сопернику. Не повторяйте того, что уже говорили о прошлых ходах. Разбор (offer) предлагайте только после серьёзной ошибки. На доске ничего не меняйте.
Позиция перед ходом это back из списка: claims о том, что было лучше, пишите с этим back.
Новые ходы: ${JSON.stringify(list)}`;
}

/** Takes the objects out of a text while it is still being written. */
export function createCollector() {
  let depth = 0;
  let quoted = false;
  let escaped = false;
  let piece = '';
  return (text) => {
    const found = [];
    for (const char of text) {
      // No string goes on to the next line, so a stray quotation mark spoils one sentence and not the rest.
      if (char === '\n' && quoted) {
        depth = 0;
        quoted = escaped = false;
        piece = '';
      }
      if (!depth && char !== '{') continue;
      piece += char;
      if (escaped) escaped = false;
      else if (char === '\\') escaped = quoted;
      else if (char === '"') quoted = !quoted;
      else if (!quoted && char === '{') depth++;
      else if (!quoted && char === '}' && !--depth) {
        try {
          const value = JSON.parse(piece);
          found.push(...(Array.isArray(value.sentences) ? value.sentences : [value]));
        } catch {
          // A broken line is as good as an unwritten one.
        }
        piece = '';
      }
    }
    return found.filter((sentence) => typeof sentence?.text === 'string' || typeof sentence?.offer === 'string');
  };
}

function* places() {
  if (process.env.COACH_CLAUDE) yield process.env.COACH_CLAUDE;
  const names = process.platform === 'win32' ? ['claude.exe'] : ['claude'];
  const home = os.homedir();
  const folders = [path.join(home, '.local', 'bin'), ...(process.env.PATH ?? '').split(path.delimiter).filter(Boolean)];
  for (const folder of folders) for (const name of names) yield path.join(folder, name);
  if (process.platform !== 'win32' || !process.env.APPDATA) return;
  // A copy from npm has only a script on the path; the program itself lies deeper.
  yield path.join(process.env.APPDATA, 'npm', 'node_modules', '@anthropic-ai', 'claude-code', 'bin', 'claude.exe');
  // The desktop app keeps a copy of its own.
  const versions = path.join(process.env.APPDATA, 'Claude', 'claude-code');
  if (existsSync(versions)) for (const version of readdirSync(versions).sort((a, b) => b.localeCompare(a, 'en', { numeric: true }))) yield path.join(versions, version, 'claude.exe');
}
export const findClaude = () => [...places()].find((file) => existsSync(file)) ?? null;

/** Without the marks of another Claude session that the trainer may have been started from. */
const cleanEnv = () => Object.fromEntries(Object.entries(process.env).filter(([name]) => name !== 'CLAUDECODE' && !name.startsWith('CLAUDE_CODE_SESSION') && name !== 'CLAUDE_CODE_ENTRYPOINT'));

const explain = (reason) => {
  if (/log ?in|authenticat|OAuth|API key|401/i.test(reason)) return 'Claude Code на этом компьютере не вошёл в аккаунт. Откройте терминал, введите claude и войдите, затем повторите.';
  if (/limit/i.test(reason)) return `Лимит Claude исчерпан: ${reason}`;
  return `Claude не ответил: ${reason}`;
};

/** Sentences as a text; opinions stand apart under their own name. */
export function compose(sentences) {
  const paragraphs = [];
  let last = null;
  for (const { text, opinion = false, paragraph } of sentences) {
    const words = String(text ?? '').trim();
    if (!words) continue;
    if (!last || paragraph || last.opinion !== opinion) paragraphs.push((last = { opinion, words: [] }));
    last.words.push(words);
  }
  return paragraphs.map(({ opinion, words }) => `${opinion ? '*Мнение тренера:* ' : ''}${words.join(' ')}`).join('\n\n');
}

/** One picture out of the shown sentences. When the board has changed between them, the last position counts. */
export function pictureOf(items) {
  const pictures = items.flatMap(({ picture }) => picture ?? []);
  const fen = pictures.at(-1)?.fen;
  const own = pictures.filter((picture) => picture.fen === fen);
  const once = (list, key) => [...new Map(list.map((shape) => [shape[key], shape])).values()];
  return fen && { fen, arrows: once(own.flatMap(({ arrows }) => arrows), 'uci'), marks: once(own.flatMap(({ marks }) => marks), 'square') };
}

export function createTutor({ live, folder, model = process.env.COACH_CLAUDE_MODEL ?? 'opus', find = findClaude }) {
  const rules = RULES + live.claimHelp;
  let running = null;
  /** Two readers of the answer, so that a corrected sentence need not wait until the rest is read, and two of a lesson. */
  const readers = [null, null, null, null];
  const ANSWER = [0, 1];
  const LESSON = [2, 3];
  /** Breaks off the answer that is being given. */
  let cancel = null;
  let busy = false;
  /** What is being answered: a question, or moves of a training game. */
  let job = null;
  /** A question that came while moves were being explained. It is answered next. */
  let queued = null;
  let idle;

  const state = () => ({ available: !!find(), busy });
  const setBusy = (value) => {
    busy = value;
    live.send('tutor', state());
  };

  function start(port, system = rules) {
    const file = find();
    if (!file) throw new RequestError('На этом компьютере нет Claude Code. Установите его с claude.com/claude-code и войдите в свой аккаунт.', 409);
    mkdirSync(folder, { recursive: true });
    // The reader gets no tools at all.
    const servers = { mcpServers: { ...(system === rules ? { board: { type: 'http', url: `http://127.0.0.1:${port}/api/mcp?who=${WHO}` } } : {}) } };
    // Tests put a script in place of the program.
    const script = file.endsWith('.mjs');
    const child = spawn(script ? process.execPath : file, [
      ...(script ? [file] : []),
      '-p', '--input-format', 'stream-json', '--output-format', 'stream-json', '--verbose', '--include-partial-messages',
      '--model', model, '--effort', 'low', '--system-prompt', system,
      '--tools', '', '--mcp-config', JSON.stringify(servers), '--strict-mcp-config', '--allowedTools', 'mcp__board',
      '--permission-prompts', 'none', '--setting-sources', '', '--disable-slash-commands', '--no-session-persistence',
    ], { cwd: folder, env: { ...cleanEnv(), MCP_TOOL_TIMEOUT: String(TOOL) }, stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true });
    const self = { child, listener: null, fail: null, new: true, errors: '' };
    createInterface({ input: child.stdout }).on('line', (line) => {
      let event;
      try {
        event = JSON.parse(line);
      } catch {
        return;
      }
      self.listener?.(event);
    });
    child.stderr.on('data', (data) => (self.errors = (self.errors + data).slice(-2000)));
    child.stdin.on('error', () => {});
    const ended = (reason) => {
      if (running === self) running = null;
      if (readers.includes(self)) readers[readers.indexOf(self)] = null;
      self.fail?.(new Error(reason));
    };
    child.on('error', (error) => ended(error.message));
    child.on('exit', () => ended(self.errors.trim() || 'программа завершилась'));
    return self;
  }

  function stop() {
    clearTimeout(idle);
    const old = [running, ...readers];
    running = null;
    readers.fill(null);
    for (const self of old) self?.child.kill();
  }

  /** Sends one message and waits for the end of the answer. */
  function exchange(self, content, heard = () => {}) {
    return new Promise((resolve, reject) => {
      if (self.child.killed) return reject(new Error('программа завершилась'));
      let silence;
      const finish = (done, value) => {
        clearTimeout(silence);
        self.listener = self.fail = null;
        done(value);
      };
      const alive = () => {
        clearTimeout(silence);
        silence = setTimeout(() => {
          if (self === running && live.building()) return alive();
          const { fail } = self;
          if (running === self || readers.includes(self)) stop();
          fail?.(new Error('слишком долго нет ответа'));
        }, SILENT);
      };
      // Text before and after a tool call are separate blocks.
      const blocks = [];
      self.fail = (error) => finish(reject, error);
      self.listener = (event) => {
        alive();
        const part = event.type === 'stream_event' ? event.event : null;
        const name = self === running ? 'тренер' : 'корректор';
        if (event.type === 'system' && event.subtype === 'init') mark(`${name}: запущен`);
        if (part?.type === 'message_start') mark(`${name}: модель отвечает`);
        if (part?.type === 'content_block_start') mark(`${name}: ${part.content_block?.type} ${part.content_block?.name ?? ''}`);
        if (part?.type === 'message_delta') mark(`${name}: ${part.usage?.output_tokens} токенов`);
        if (event.type === 'result') mark(`${name}: закончил`);
        if (part?.type === 'content_block_start' && part.content_block?.type === 'text') blocks.push('');
        if (part?.type === 'content_block_delta' && part.delta?.type === 'text_delta') {
          blocks[blocks.length - 1] += part.delta.text;
          heard({ text: part.delta.text });
        }
        if (part?.type === 'content_block_start' && part.content_block?.type === 'tool_use') heard({ tool: part.content_block.name });
        if (event.type !== 'result') return;
        const words = blocks.map((block) => block.trim()).filter(Boolean).join('\n\n');
        if (event.is_error) finish(reject, new Error(event.result || event.errors?.join('; ') || event.subtype));
        else finish(resolve, words || event.result || '');
      };
      alive();
      self.child.stdin.write(`${JSON.stringify({ type: 'user', message: { role: 'user', content } })}\n`);
    });
  }

  const myTurn = () => {
    const board = live.board();
    return !!board?.side && board.fen.split(' ')[1] === board.side[0];
  };

  async function answer({ words, moment }, port) {
    const message = live.say('claude', '', { pending: true, ...(moment && { game: moment.game, fen: moment.at.fen, line: moment.at.fens }) });
    const stopped = new Promise((_, reject) => (cancel = reject));
    const show = (part) => {
      if (!message.pending) return;
      live.extend(message, part);
    };
    try {
      await Promise.race([reply(words, port, message, show, moment), stopped]);
      show({ pending: false });
    } catch (error) {
      if (message.text || message.lesson || message.moves) show({ pending: false });
      else {
        message.pending = false;
        live.drop(message.id);
      }
      throw error;
    } finally {
      cancel = null;
    }
  }

  async function reply(request, port, message, show, moment) {
    began = performance.now();
    const board = moment?.at ?? live.board();
    const step = (name) => message.step !== name && !message.text && show({ step: name });
    step('look');
    // The verdicts come from the engine alone, so they are shown at once and also without Claude.
    const moves = moment && (await live.judged(moment.at, moment.plies));
    if (moves) show({ moves });
    if (moment && !find()) return;
    const facts = board ? await live.facts(board) : null;
    mark('факты о позиции');
    if (board) live.told(WHO, board);
    running ??= start(port);
    const self = running;
    const parts = [];
    if (self.new) {
      self.new = false;
      // A fresh process remembers nothing, so it gets the end of the conversation.
      const before = live.messages().filter((other) => other !== message && other.role !== 'error').slice(0, request ? -1 : undefined).slice(-12);
      if (before.length) parts.push(`Начало разговора:\n${before.map(({ role, text }) => `${role === 'player' ? 'Ученик' : 'Вы'}: ${text}`).join('\n')}`);
    }
    parts.push(facts ? `Доска ученика:\n${JSON.stringify(facts)}` : 'Доска у ученика сейчас не открыта.');
    if (moves) parts.push(commentOn({ at: { ...board, side: moment.rival }, moves }, facts.over));
    else parts.push(request ? `Ученик пишет: ${request}` : 'Ученик ждёт вашего хода. Сделайте ход и коротко скажите о нём.');
    // Without the reminder the first answer of a new process tends to come as plain text.
    parts.push('Ответ ученику пишите только строками JSON: {"text": "...", "claims": [...]}');

    // Sentences are checked while the next ones are being written, and the player sees each one
    // as soon as it and everything before it has turned out to be true.
    const draft = [];
    const read = createReading(port, draft);
    let offer = '';
    /** The words of these sentences and what they draw. */
    const spoken = (items) => {
      const good = items.filter(({ problems }) => !problems.length);
      const drawing = pictureOf(good);
      return { text: compose(good.map(({ sentence }) => sentence)), ...(drawing && { drawing }) };
    };
    const reveal = () => {
      const waiting = draft.findIndex(({ problems, tries }) => !problems || (problems.length && tries < ATTEMPTS));
      const said = spoken(waiting < 0 ? draft : draft.slice(0, waiting));
      if (!said.text || said.text === message.text) return;
      if (!message.text) mark('первые слова показаны');
      show(said);
    };
    const examine = async (item) => {
      const { sentence, at, index } = item;
      const drawn = [];
      if (sentence.draw && at.fens.length) {
        try {
          item.picture = readPicture(at.fens.at(-1), sentence.draw);
        } catch (error) {
          drawn.push(`draw: ${error.message}`);
        }
      }
      const claims = live.review([sentence], at).then((found) => {
        const wrong = [...drawn, ...(found[0]?.wrong ?? [])];
        mark(`предложение ${index}: факты сверены${wrong.length ? `, неверно: ${JSON.stringify(wrong)}` : ''}`);
        return wrong;
      });
      // Both at once: one objection is enough to send the sentence back, but showing it takes the consent of both.
      const wrong = await new Promise((resolve, reject) => {
        const checks = [claims, read(item)];
        for (const check of checks) check.then((found) => found.length && resolve(found), reject);
        Promise.all(checks).then(() => resolve([]), reject);
      });
      if (draft[index] !== item) return;
      item.problems = wrong;
      reveal();
    };
    const take = ({ replace, ...sentence }) => {
      if (sentence.offer) return void (offer = String(sentence.offer).trim().slice(0, 80));
      if (typeof sentence.text !== 'string') return;
      const fixed = Number.isInteger(replace) && draft[replace]?.problems?.length > 0;
      if (!fixed && (Number.isInteger(replace) || draft.length >= SENTENCES || draft.some((item) => item.sentence.text === sentence.text))) return;
      const index = fixed ? replace : draft.length;
      const item = { sentence, at: live.known(WHO), index, problems: null, tries: (draft[index]?.tries ?? 0) + 1 };
      draft[index] = item;
      mark(`предложение ${item.index} написано`);
      step('check');
      item.checked = sentence.text.trim() ? examine(item) : Promise.resolve(void (item.problems = []));
      // The failure is met below, where the answer waits for all of them.
      item.checked.catch(() => {});
    };
    const hear = async (content) => {
      const collect = createCollector();
      const said = await exchange(self, content, ({ text, tool }) => {
        if (tool) step(tool.endsWith('build_lesson') ? 'lesson' : 'count');
        else collect(text).forEach(take);
      });
      reveal();
      if (!draft.length) mark(`без предложений: ${said}`);
    };

    step('think');
    await hear(parts.join('\n\n'));
    if (!request && !moment && !facts?.over && myTurn() && live.board()?.fen === board?.fen) await hear('Ход на доске ещё не сделан. Сделайте его через play_move, затем напишите о нём.');
    if (!draft.length && !message.lesson) await hear('Ученик ещё не получил ответа. Напишите его строками JSON, как описано.');
    // Corrections do not wait for the rest of the answer: the player waits for them.
    for (;;) {
      const wrong = draft.filter(({ problems, tries }) => problems?.length && tries < ATTEMPTS);
      if (wrong.length) {
        await hear(`Эти предложения не показаны. Пришлите только исправления с replace, равным index: ${JSON.stringify(wrong.map(({ index, sentence, problems }) => ({ index, text: sentence.text, wrong: problems })))}`);
        // A sentence that Claude has left as it was is not asked for again.
        for (const item of wrong) if (draft[item.index] === item) item.tries = ATTEMPTS;
        continue;
      }
      const checking = draft.filter(({ problems }) => !problems);
      if (!checking.length) break;
      await Promise.race(checking.map(({ checked }) => checked));
    }
    // What could not be put right is left out.
    const said = spoken(draft);
    // An offer is a name and nothing more: a move or a judgement in it would go unchecked.
    if (offer && !message.lesson && !(await live.review([{ text: offer, opinion: true }], live.known(WHO))).length) said.offer = offer;
    show(said.text || message.lesson || moves ? said : { text: 'Ответ не прошёл проверку по доске и движку, поэтому я его не показываю. Спросите иначе или посмотрите линии движка.' });
    mark('готово');
  }

  const verdictOf = (said) => {
    try {
      return JSON.parse(said.slice(said.indexOf('['), said.lastIndexOf(']') + 1));
    } catch {
      throw new Error('проверка ответа не удалась');
    }
  };

  /** The same second pair of eyes for the texts of a lesson, each about a position of its own. Two readers share them. */
  async function proofread(texts) {
    const all = await Promise.all(texts.map(async ({ text, claims, opinion, fens, moves }, index) => {
      const fen = fens.at(-1);
      return { index, text, ...(opinion ? { opinion } : {}), claims, position: fen, lastMoves: moves.slice(-6).join(' '), board: fen && onBoard(fen), lines: await live.evidence([{ claims: claims ?? [] }], { fens }) };
    }));
    const half = Math.ceil(all.length / LESSON.length);
    const found = await Promise.all(LESSON.map(async (place, i) => {
      const list = all.slice(i * half, (i + 1) * half);
      if (!list.length) return [];
      readers[place] ??= start(0, REVIEWER);
      const context = all.filter((item) => !list.includes(item)).map(({ text }) => text);
      return verdictOf(await exchange(readers[place], `Тексты готового урока, у каждого своя позиция.\ncontext: ${JSON.stringify(context)}\nПредложения: ${JSON.stringify(list)}`));
    }));
    return found.flat();
  }
  live.proofreadBy(proofread);

  /**
   * A second pair of eyes for slips of the tongue that the claims themselves do not show.
   * A free reader takes everything that has come up at once; `draft` is the whole answer so far.
   */
  function createReading(port, draft) {
    let queue = [];
    const reading = ANSWER.map(() => false);
    async function read(place) {
      reading[place] = true;
      while (queue.length) {
        const batch = queue;
        queue = [];
        const numbers = batch.map(({ item }) => item.index);
        try {
          const { at } = batch.at(-1).item;
          const fen = at.fens?.at(-1);
          const lines = (await Promise.all(batch.map(({ lines: found }) => found))).flat();
          mark(`корректору ${place}: ${numbers}`);
          const list = batch.map(({ item: { index, sentence: { text, opinion, claims, draw } } }) => ({ index, text, ...(opinion ? { opinion } : {}), claims, ...(draw && { draw }) }));
          const context = draft.filter(({ index }) => !numbers.includes(index)).map(({ sentence }) => sentence.text);
          readers[place] ??= start(port, REVIEWER);
          const said = await exchange(readers[place], `Позиция: ${fen}\nПоследние ходы: ${at.moves?.slice(-6).join(' ')}\nНа доске: ${fen ? JSON.stringify(onBoard(fen)) : 'ничего'}\nЛинии: ${JSON.stringify(lines)}\ncontext: ${JSON.stringify(context)}\nПредложения: ${JSON.stringify(list)}`);
          const found = verdictOf(said);
          mark(`корректор ${place} прочитал ${numbers}: ${JSON.stringify(found)}`);
          for (const { item, resolve } of batch) resolve(found.filter(({ index }) => index === item.index).map(({ why }) => String(why)));
        } catch (error) {
          for (const { reject } of batch) reject(error);
        }
      }
      reading[place] = false;
    }
    return (item) => new Promise((resolve, reject) => {
      const lines = live.evidence([item.sentence], item.at);
      lines.catch(() => {});
      queue.push({ item, lines, resolve, reject });
      const free = reading.indexOf(false);
      if (free >= 0) void read(free);
    });
  }

  let warming;
  const rest = () => {
    clearTimeout(idle);
    idle = setTimeout(stop, IDLE);
    idle.unref();
  };

  function run(next, port) {
    job = next;
    setBusy(true);
    clearTimeout(idle);
    if (next.words) live.turnTo(next.page);
    answer(next, port)
      .catch((error) => {
        if (error.stopped) return;
        const words = error instanceof RequestError ? error.message : explain(error.message);
        // In a training game the same trouble would be told after every move.
        const told = next.moment && live.messages().findLast(({ role, moves }) => role !== 'claude' || !moves);
        if (told?.role !== 'error' || told.text !== words) live.say('error', words);
      })
      .finally(() => {
        const after = queued;
        job = queued = null;
        if (after) return run(after, port);
        setBusy(false);
        rest();
      });
  }

  return {
    state,
    stop,
    /** The player has the conversation open: gets everything ready that does not depend on the question. */
    prepare(page, port) {
      clearTimeout(warming);
      warming = setTimeout(() => {
        if (busy || !find()) return;
        running ??= start(port);
        for (const i of ANSWER) readers[i] ??= start(port, REVIEWER);
        rest();
        live.turnTo(page);
        const board = live.board();
        // A failure here will be met again when the question comes.
        if (board) live.facts(board).catch(() => {});
      }, RESTED);
      warming.unref();
    },
    /** `text` is what the player wrote; without it Claude makes its move. The answer arrives as events. */
    ask({ text, page }, port) {
      const words = String(text ?? '').trim().slice(0, 4000);
      if (busy && (!job?.moment || !words || queued)) throw new RequestError('Claude ещё отвечает', 409);
      live.turnTo(page);
      if (!words && !myTurn()) throw new RequestError('Сейчас ход не Claude', 409);
      if (!find()) throw new RequestError('На этом компьютере нет Claude Code. Установите его с claude.com/claude-code и войдите в свой аккаунт.', 409);
      if (words) live.say('player', words);
      if (busy) queued = { words, page };
      else run({ words, page }, port);
      return { started: true };
    },
    /**
     * Explains the last `plies` moves of a training game that led to `fen`. `rival` is the side of Maia and `game`
     * tells games apart. Nothing is started when that position is no longer in the game.
     */
    explain({ page, game, fen, plies, rival }, port) {
      if (busy) throw new RequestError('Claude ещё отвечает', 409);
      if (!['white', 'black'].includes(rival)) throw new RequestError('Нужен rival: white или black');
      const at = live.atMoment(page, fen);
      if (!at?.moves.length) return { started: false };
      live.turnTo(page);
      run({ page, words: '', moment: { at, plies, rival, game: String(game ?? '').slice(0, 60) || 'game' } }, port);
      return { started: true };
    },
    /** Breaks off the answer. The next question starts a new process with the same conversation. */
    interrupt() {
      queued = null;
      cancel?.(Object.assign(new Error('остановлено'), { stopped: true }));
      stop();
      return state();
    },
    reset() {
      this.interrupt();
      live.clear();
      return state();
    },
  };
}
