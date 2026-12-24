// Claude inside the trainer. It is the player's own Claude Code, started without files, commands or
// internet: all it can do is look at the board and use the tools of live.mjs.
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createInterface } from 'node:readline';
import { RequestError } from './chess.mjs';

const IDLE = 20 * 60_000;
const SILENT = 3 * 60_000;
const REDRAW = 80;
const WHO = 'tutor';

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
- Служебные слова (FEN, JSON, имена инструментов, поля данных) ученику не показывайте.

Когда вы играете за одну из сторон (youPlay):
- В свою очередь хода обязательно сделайте ход через play_move, ровно один. Ходите за свою сторону и только в свой ход.
- Играйте как живой соперник чуть сильнее ученика: выбирайте между ходами движка и популярными ходами людей, охотно идите на острое. Не отдавайте фигуры просто так. Если просят играть сильнее или слабее, сделайте так.
- После хода одна-две фразы: в чём ваша мысль или что сделал ученик. Не выдавайте лучший ответ ученика, если он не спрашивает. Если ученик ошибся всерьёз, скажите об этом и предложите вернуть ход.

Если ученик просит разыграть позицию или показать вариант, поставьте его на доску через set_position или play_move, не только словами. draw помогает показать план стрелками.`;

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

export function createTutor({ live, folder, model = process.env.COACH_CLAUDE_MODEL ?? 'opus', find = findClaude }) {
  let running = null;
  let busy = false;
  let idle;

  const state = () => ({ available: !!find(), busy });
  const setBusy = (value) => {
    busy = value;
    live.send('tutor', state());
  };

  function start(port) {
    const file = find();
    if (!file) throw new RequestError('На этом компьютере нет Claude Code. Установите его с claude.com/claude-code и войдите в свой аккаунт.', 409);
    mkdirSync(folder, { recursive: true });
    const servers = { mcpServers: { board: { type: 'http', url: `http://127.0.0.1:${port}/api/mcp?who=${WHO}` } } };
    // Tests put a script in place of the program.
    const script = file.endsWith('.mjs');
    const child = spawn(script ? process.execPath : file, [
      ...(script ? [file] : []),
      '-p', '--input-format', 'stream-json', '--output-format', 'stream-json', '--verbose', '--include-partial-messages',
      '--model', model, '--effort', 'low', '--system-prompt', RULES,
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
      self.fail?.(new Error(reason));
    };
    child.on('error', (error) => ended(error.message));
    child.on('exit', () => ended(self.errors.trim() || 'программа завершилась'));
    return self;
  }

  function stop() {
    clearTimeout(idle);
    const old = running;
    running = null;
    old?.child.kill();
  }

  /** Sends one message and passes on the text of the answer as it grows. */
  function exchange(self, content, onText) {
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
          if (running === self) stop();
          fail?.(new Error('слишком долго нет ответа'));
        }, SILENT);
      };
      // Text before and after a tool call are separate blocks.
      const blocks = [];
      self.fail = (error) => finish(reject, error);
      self.listener = (event) => {
        alive();
        const part = event.type === 'stream_event' ? event.event : null;
        if (part?.type === 'content_block_start' && part.content_block?.type === 'text') blocks.push('');
        if (part?.type === 'content_block_delta' && part.delta?.type === 'text_delta') {
          blocks[blocks.length - 1] += part.delta.text;
          onText(blocks.map((block) => block.trim()).filter(Boolean).join('\n\n'));
        }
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
    try {
      await reply(request, port, message);
    } catch (error) {
      if (message.text) live.send('update', Object.assign(message, { pending: false }));
      else live.drop(message.id);
      throw error;
    }
  }

  async function reply(request, port, message) {
    const board = live.board();
    const facts = board ? await live.facts(board) : null;
    if (board) live.told(WHO, board.fen);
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
    let sent = 0;
    const show = (words, pending) => {
      Object.assign(message, { text: words, pending });
      // The text grows many times a second, the page does not need every letter.
      if (pending && Date.now() - sent < REDRAW) return;
      sent = Date.now();
      live.send('update', { id: message.id, text: words, pending });
    };
    let said = await exchange(self, parts.join('\n\n'), (words) => show(words, true));
    if (!request && !facts?.over && myTurn() && live.board()?.fen === board?.fen) {
      const first = said;
      said = await exchange(self, 'Ход на доске ещё не сделан. Сделайте его через play_move.', (words) => show([first, words].filter(Boolean).join('\n\n'), true));
      said = [first, said].filter(Boolean).join('\n\n');
    }
    show(said, false);
  }

  return {
    state,
    stop,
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
          idle = setTimeout(stop, IDLE);
          idle.unref();
        });
      return { started: true };
    },
    /** Breaks off the answer. The next question starts a new process with the same conversation. */
    interrupt() {
      const old = running;
      if (old?.fail) old.fail(Object.assign(new Error('остановлено'), { stopped: true }));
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
