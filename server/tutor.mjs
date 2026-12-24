// Claude inside the trainer. It is the player's own Claude Code, started without files, commands or
// internet: all it can do is look at the board and use the tools of live.mjs.
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createInterface } from 'node:readline';
import { RequestError } from './chess.mjs';
import { onBoard } from './live.mjs';

const IDLE = 20 * 60_000;
const SILENT = 3 * 60_000;
const ATTEMPTS = 3;
const SENTENCES = 40;
/** How long the board has to stand still before it is looked at in advance. */
const RESTED = 300;

const REVIEWER = `Вы корректор шахматных объяснений. Вам дают позицию и предложения тренера, часто по частям: одно сообщение за другим, пока он пишет. Показанные раньше предложения уже видел ученик, оценивайте только новые, но замечайте, если они противоречат прежним. Предложения приходят с проверенными фактами (claims). Факты верны. Для каждого предложения решите, говорит ли его текст что-то неверное о позиции или то, чего нет ни в фактах, ни на доске: перепутаны фигура, сторона или поле; «единственный», «выигрывает», «заперт», «не теряет» без факта; довод, который верен в начале линии, но не в её конце (сверьтесь с board этой линии); линия, где важный лучший ответ соперника не назван, а вывод без него обманывает; в mistakes видно, какие ходы линии плохи; предложения противоречат друг другу; слово лишено смысла. Мнения (opinion) не должны содержать проверяемых фактов о позиции. Факт statistics говорит о прошлых партиях ученика, а не о позиции на доске: сверяйте с ним только число и вид ошибки. Стиль не оценивайте.
Каждый раз отвечайте только JSON-массивом неверных предложений: [{"index": 0, "why": "коротко, что неверно"}]. Если всё верно: []`;
const WHO = 'tutor';

/** With COACH_TIMING=1 the server prints what an answer spends its time on. */
let began = 0;
const mark = (what) => process.env.COACH_TIMING && console.log(`[claude] ${((performance.now() - began) / 1000).toFixed(2)} ${what}`);

const RULES = `Вы шахматный тренер внутри тренажёра. Вы видите доску ученика и можете ходить на ней, рисовать стрелки и ставить позиции.

Ученик: любит острую атакующую игру, жертвы, гамбиты и ловушки в духе Таля. Хочет понимать, почему ход хорош, а не заучивать.

Как отвечать:
- По-русски, на «вы», спокойно и коротко: обычно 2–4 предложения. Подробнее, если просят. Без восклицаний, без эмодзи, без таблиц и без заголовков.
- Ходы пишите латинскими буквами с номером: 4.Ng5, 4...d5. Такие ходы в тексте ученик нажимает мышью. Поля так: f7.
- Вместе с сообщением приходят проверенные данные о позиции: линии Stockfish, потеря последнего хода и ходы людей. Они точные, пользуйтесь ими.
- Не выдумывайте. Прежде чем назвать вариант, угрозу или оценку, которых в данных нет, проверьте их через analyse. Если проверка мысль опровергла, не высказывайте её.
- Рокировка, материал и то, что под боем и чем защищено, даны в поле board: сверяйтесь с ним. Каждая фраза должна быть верна и согласована с остальными; в сомнительном случае лучше сказать меньше.
- Называйте, о чьих фигурах речь. Не путайте свои фигуры и фигуры ученика.
- Цвета стрелок и полей: good зелёный, other синий, bad красный.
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

Если ученик просит разыграть позицию или показать вариант, поставьте его на доску через set_position или play_move, не только словами. draw помогает показать план стрелками: сначала напишите ответ, потом вызовите draw и больше ничего не добавляйте.

Ученик ждёт, поэтому не тяните:
- Доска, линии движка и ходы людей уже пришли вместе с вопросом. Не запрашивайте их снова и сразу отвечайте, если их хватает.
- Если нужно проверить несколько мыслей, вызовите analyse для всех сразу, одним шагом.

Как писать ответ:
- Каждое предложение отдельной строкой, и строка это один объект JSON, без другого текста и без оформления кода: {"text": "Конь f7 бьёт ладью h8.", "claims": [{"kind": "attacks", "from": "f7", "to": "h8"}]}
- Самое важное первым: тренажёр проверяет и показывает предложения по одному, пока вы пишете следующие.
- Все ходы и поля из text должны быть в claims этого же предложения (ходы, уже сделанные в партии, не нужны). Мнение: {"text": "...", "opinion": true}. Новый абзац: "paragraph": true.
- Неверные предложения вернутся с причинами. Тогда пришлите только исправленные, с полем "replace": номер. Пустой text убирает предложение.
- `;

/** Takes the objects out of a text while it is still being written. */
export function createCollector() {
  let depth = 0;
  let quoted = false;
  let escaped = false;
  let piece = '';
  return (text) => {
    const found = [];
    for (const char of text) {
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
    return found.filter((sentence) => typeof sentence?.text === 'string');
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

export function createTutor({ live, folder, model = process.env.COACH_CLAUDE_MODEL ?? 'opus', find = findClaude }) {
  const rules = RULES + live.claimHelp;
  let running = null;
  let reviewer = null;
  /** Breaks off the answer that is being given. */
  let cancel = null;
  let busy = false;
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
    ], { cwd: folder, env: cleanEnv(), stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true });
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
      if (reviewer === self) reviewer = null;
      self.fail?.(new Error(reason));
    };
    child.on('error', (error) => ended(error.message));
    child.on('exit', () => ended(self.errors.trim() || 'программа завершилась'));
    return self;
  }

  function stop() {
    clearTimeout(idle);
    const old = [running, reviewer];
    running = reviewer = null;
    for (const self of old) self?.child.kill();
  }

  /** Sends one message and waits for the end of the answer. */
  function exchange(self, content, heard = () => {}) {
    return new Promise((resolve, reject) => {
      let silence;
      const finish = (done, value) => {
        clearTimeout(silence);
        self.listener = self.fail = null;
        done(value);
      };
      const alive = () => {
        clearTimeout(silence);
        silence = setTimeout(() => {
          const { fail } = self;
          if (running === self || reviewer === self) stop();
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

  async function answer(request, port) {
    const message = live.say('claude', '', { pending: true });
    const stopped = new Promise((_, reject) => (cancel = reject));
    const show = (part) => {
      if (!message.pending) return;
      Object.assign(message, part);
      live.send('update', { message: { id: message.id, ...part } });
    };
    try {
      await Promise.race([reply(request, port, message, show), stopped]);
      show({ pending: false });
    } catch (error) {
      if (message.text) show({ pending: false });
      else {
        message.pending = false;
        live.drop(message.id);
      }
      throw error;
    } finally {
      cancel = null;
    }
  }

  async function reply(request, port, message, show) {
    began = performance.now();
    const board = live.board();
    const step = (name) => message.step !== name && !message.text && show({ step: name });
    step('look');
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
    parts.push(request ? `Ученик пишет: ${request}` : 'Ученик ждёт вашего хода. Сделайте ход и коротко скажите о нём.');

    // Sentences are checked while the next ones are being written, and the player sees each one
    // as soon as it and everything before it has turned out to be true.
    const read = createReading(port);
    const draft = [];
    const reveal = () => {
      const waiting = draft.findIndex(({ problems }) => !problems || problems.length);
      const text = compose((waiting < 0 ? draft : draft.slice(0, waiting)).map(({ sentence }) => sentence));
      if (text === message.text) return;
      if (!message.text) mark('первые слова показаны');
      show({ text });
    };
    const examine = async (item) => {
      const { sentence, at, index } = item;
      // Both at once: what the reader says does not matter if a claim is wrong.
      const reading = read(item);
      reading.catch(() => {});
      const found = await live.review([sentence], at);
      mark(`предложение ${index}: факты сверены${found.length ? `, неверно: ${JSON.stringify(found[0].wrong)}` : ''}`);
      const wrong = found.length ? found[0].wrong : await reading;
      if (draft[index] !== item) return;
      item.problems = wrong;
      reveal();
    };
    const take = ({ replace, ...sentence }) => {
      const fixed = Number.isInteger(replace) && draft[replace]?.problems?.length > 0;
      if (!fixed && (Number.isInteger(replace) || draft.length >= SENTENCES || draft.some((item) => item.sentence.text === sentence.text))) return;
      const item = { sentence, at: live.known(WHO), index: fixed ? replace : draft.length, problems: null };
      draft[item.index] = item;
      mark(`предложение ${item.index} написано`);
      step('check');
      item.checked = sentence.text.trim() ? examine(item) : Promise.resolve(void (item.problems = []));
      // The failure is met below, where the answer waits for all of them.
      item.checked.catch(() => {});
    };
    const hear = async (content) => {
      const collect = createCollector();
      await exchange(self, content, ({ text, tool }) => {
        if (tool) step('count');
        else collect(text).forEach(take);
      });
      await Promise.all(draft.map(({ checked }) => checked));
      reveal();
    };

    step('think');
    await hear(parts.join('\n\n'));
    if (!request && !facts?.over && myTurn() && live.board()?.fen === board?.fen) await hear('Ход на доске ещё не сделан. Сделайте его через play_move, затем напишите о нём.');
    if (!draft.length) await hear('Ученик ещё не получил ответа. Напишите его строками JSON, как описано.');
    const wrong = () => draft.filter(({ problems }) => problems.length);
    for (let i = 1; i < ATTEMPTS && wrong().length; i++) {
      await hear(`Эти предложения не показаны. Пришлите только исправления с replace, равным index: ${JSON.stringify(wrong().map(({ index, sentence, problems }) => ({ index, text: sentence.text, wrong: problems })))}`);
    }
    // What could not be put right is left out.
    const words = compose(draft.filter(({ problems }) => !problems.length).map(({ sentence }) => sentence));
    show({ text: words || 'Ответ не прошёл проверку по доске и движку, поэтому я его не показываю. Спросите иначе или посмотрите линии движка.' });
    mark('готово');
  }

  /** A second pair of eyes for slips of the tongue that the claims themselves do not show. It takes everything that has come up since its last reading at once. */
  function createReading(port) {
    let queue = [];
    let reading = null;
    let told = null;
    async function next() {
      while (queue.length) {
        const batch = queue;
        queue = [];
        try {
          const { at } = batch.at(-1).item;
          const fen = at.fens?.at(-1);
          const sentences = batch.map(({ item }) => item.sentence);
          const lines = await live.evidence(sentences, at);
          mark(`корректору: ${batch.map(({ item }) => item.index)}`);
          const about = told === at ? 'Продолжение того же ответа.' : `${told ? 'Продолжение того же ответа, позиция изменилась' : 'Новый ответ'}.\nПозиция: ${fen}\nПоследние ходы: ${at.moves?.slice(-6).join(' ')}\nНа доске: ${fen ? JSON.stringify(onBoard(fen)) : 'ничего'}`;
          told = at;
          const list = batch.map(({ item: { index, sentence: { text, opinion, claims } } }) => ({ index, text, ...(opinion ? { opinion } : {}), claims }));
          reviewer ??= start(port, REVIEWER);
          const said = await exchange(reviewer, `${about}\nЛинии: ${JSON.stringify(lines)}\nПредложения: ${JSON.stringify(list)}`);
          let found;
          try {
            found = JSON.parse(said.slice(said.indexOf('['), said.lastIndexOf(']') + 1));
          } catch {
            throw new Error('проверка ответа не удалась');
          }
          mark(`корректор прочитал ${batch.map(({ item }) => item.index)}: ${JSON.stringify(found)}`);
          for (const { item, resolve } of batch) resolve(found.filter(({ index }) => index === item.index).map(({ why }) => String(why)));
        } catch (error) {
          for (const { reject } of batch) reject(error);
        }
      }
      reading = null;
    }
    return (item) => new Promise((resolve, reject) => {
      queue.push({ item, resolve, reject });
      reading ??= next();
    });
  }

  let warming;
  const rest = () => {
    clearTimeout(idle);
    idle = setTimeout(stop, IDLE);
    idle.unref();
  };

  return {
    state,
    stop,
    /** The player has the conversation open: gets everything ready that does not depend on the question. */
    prepare(page, port) {
      clearTimeout(warming);
      warming = setTimeout(() => {
        if (busy || !find()) return;
        running ??= start(port);
        reviewer ??= start(port, REVIEWER);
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
      if (busy) throw new RequestError('Claude ещё отвечает', 409);
      live.turnTo(page);
      if (!words && !myTurn()) throw new RequestError('Сейчас ход не Claude', 409);
      if (!find()) throw new RequestError('На этом компьютере нет Claude Code. Установите его с claude.com/claude-code и войдите в свой аккаунт.', 409);
      if (words) live.say('player', words);
      setBusy(true);
      clearTimeout(idle);
      answer(words, port)
        .catch((error) => {
          if (!error.stopped) live.say('error', error instanceof RequestError ? error.message : explain(error.message));
        })
        .finally(() => {
          setBusy(false);
          rest();
        });
      return { started: true };
    },
    /** Breaks off the answer. The next question starts a new process with the same conversation. */
    interrupt() {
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
