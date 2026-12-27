// CHANNEL=chrome node tools/bench/freezes.mjs <address> [part of a name] : where the picture stops while the player scrolls and plays.
// Use a server of your own with an empty base and all the lessons (COACH_LESSONS), never the player's: games are played here.
// The first scene is an empty page: when it stops too, the computer is busy with something else.
// TIMES=5 repeats every scene. TRACE=1 also tells what the threads of the browser did in the longest frames.
// SLOW=4 makes the page's processor four times slower. For every scene: the longest frames, tasks over 50 ms and what they were busy with.
import { chromium } from '@playwright/test';

const [address, only = ''] = process.argv.slice(2);
const slow = Number(process.env.SLOW ?? 1);
const browser = await chromium.launch({
  ...(process.env.CHANNEL ? { channel: process.env.CHANNEL } : { executablePath: '/opt/pw-browsers/chromium' }),
  args: ['--enable-gpu', '--ignore-gpu-blocklist'],
});
const wait = (ms) => new Promise((done) => setTimeout(done, ms));

const scene = async (name, open, act) => {
  if (!only.split(',').some((part) => name.includes(part))) return;
  for (let i = 0; i < Number(process.env.TIMES ?? 1); i++) await once(name, open, act);
};

/** What the threads were busy with in the longest frames: `marks` are the frames, [end, length], by the clock of the page. */
function explain(events, marks) {
  const zero = events.find((event) => event.name === 'freezes-start')?.ts;
  if (!zero) return;
  const names = new Map(events.filter((event) => event.name === 'thread_name').map((event) => [`${event.pid} ${event.tid}`, event.args.name]));
  for (const [end, length] of marks.sort((a, b) => b[1] - a[1]).slice(0, 3).filter(([, ms]) => ms > 34)) {
    const [from, to] = [zero + (end - length) * 1000, zero + end * 1000];
    const busy = new Map();
    for (const { ph, ts, dur, pid, tid, name } of events) {
      const part = ph === 'X' ? Math.min(to, ts + dur) - Math.max(from, ts) : 0;
      if (part < 4000) continue;
      const key = `${names.get(`${pid} ${tid}`) ?? tid}: ${name}`;
      busy.set(key, (busy.get(key) ?? 0) + part / 1000);
    }
    console.log(`    кадр ${Math.round(length)} мс: ${[...busy].sort((a, b) => b[1] - a[1]).slice(0, 14).map(([key, ms]) => `${key} ${Math.round(ms)}`).join(' | ') || 'все потоки свободны'}`);
  }
}

async function once(name, open, act) {
  const context = await browser.newContext({ viewport: { width: 1920, height: 1000 } });
  // Every scene starts from the beginning: nothing left open by the one before it.
  await context.route('**/api/state**', (route) => route.abort());
  const page = await context.newPage();
  page.on('pageerror', (error) => console.log('ERR', error.message));
  await page.addInitScript(() => {
    window.__frames = [];
    window.__ends = [];
    let last = performance.now();
    const frame = (now) => {
      window.__frames.push(now - last);
      window.__ends.push(now - window.__zero);
      last = now;
      requestAnimationFrame(frame);
    };
    requestAnimationFrame(frame);
    new PerformanceObserver((list) => list.getEntries().forEach((entry) => window.__tasks?.push(Math.round(entry.duration)))).observe({ entryTypes: ['longtask'] });
  });
  const devtools = await context.newCDPSession(page);
  if (slow > 1) await devtools.send('Emulation.setCPUThrottlingRate', { rate: slow });
  const whole = await browser.newBrowserCDPSession();
  const events = [];
  whole.on('Tracing.dataCollected', ({ value }) => value.forEach((event) => events.push(event)));
  try {
    await open(page);
    if (process.env.TRACE) await whole.send('Tracing.start', { transferMode: 'ReportEvents', traceConfig: { includedCategories: ['toplevel', 'cc', 'gpu', 'viz', 'blink', 'blink.user_timing', 'devtools.timeline', 'disabled-by-default-devtools.timeline'] } });
    await devtools.send('Profiler.enable');
    await devtools.send('Profiler.setSamplingInterval', { interval: 500 });
    await devtools.send('Profiler.start');
    await page.evaluate(() => {
      window.__frames = [];
      window.__ends = [];
      window.__tasks = [];
      window.__zero = performance.now();
      performance.mark('freezes-start');
    });
    await act(page);
    await wait(300);
    const { frames, ends, tasks } = await page.evaluate(() => ({ frames: window.__frames, ends: window.__ends, tasks: window.__tasks }));
    const { profile } = await devtools.send('Profiler.stop');
    const nodes = new Map(profile.nodes.map((node) => [node.id, node.callFrame]));
    const busy = new Map();
    profile.samples.forEach((id, i) => {
      const { functionName, url, lineNumber, columnNumber } = nodes.get(id);
      if (/^\((idle|program|root)\)$/.test(functionName)) return;
      const key = `${functionName || '?'} ${url.split('/').pop()}:${lineNumber}:${columnNumber}`;
      busy.set(key, (busy.get(key) ?? 0) + profile.timeDeltas[i] / 1000);
    });
    const worst = [...frames].sort((a, b) => b - a);
    const sum = [...busy.values()].reduce((a, b) => a + b, 0);
    console.log(`${name}: худшие кадры ${worst.slice(0, 5).map(Math.round)} мс, дольше 34 мс ${frames.filter((ms) => ms > 34).length} из ${frames.length}, задачи ${tasks.length} на ${tasks.reduce((a, b) => a + b, 0)} мс, скрипт ${Math.round(sum)} мс`);
    if (process.env.BUSY) console.log([...busy].sort((a, b) => b[1] - a[1]).slice(0, 8).map(([key, ms]) => `    ${Math.round(ms)} мс ${key}`).join('\n'));
    if (process.env.TRACE) {
      const over = new Promise((done) => whole.once('Tracing.tracingComplete', done));
      await whole.send('Tracing.end');
      await over;
      explain(events, frames.map((ms, i) => [ends[i], ms]));
    }
  } catch (error) {
    console.log(`${name}: не вышло, ${error.message.split('\n')[0]}`);
  }
  await context.close();
}

/** Turns the wheel with the pointer over the text, so that it meets everything that passes under it. */
const scroll = (selector, x = 0.4) => async (page) => {
  const box = await page.locator(selector).first().boundingBox();
  await page.mouse.move(box.x + box.width * x, box.y + Math.min(box.height / 2, 400));
  for (let i = 0; i < 60; i++) {
    await page.mouse.wheel(0, i < 40 ? 240 : -400);
    await wait(30);
  }
};
const at = (hash, ready, rest = 1500) => async (page) => {
  await page.goto(`${address}/#/${hash}`);
  await page.locator(ready).first().waitFor({ timeout: 60_000 });
  await wait(rest);
};
const square = async (page, name) => {
  const box = await page.locator('cg-board').boundingBox();
  await page.mouse.click(box.x + ((name.charCodeAt(0) - 96.5) * box.width) / 8, box.y + ((8.5 - Number(name[1])) * box.width) / 8);
};
const play = (moves, pause) => async (page) => {
  for (const uci of moves) {
    await square(page, uci.slice(0, 2));
    await square(page, uci.slice(2, 4));
    await wait(pause);
  }
};
const line = ['e2e4', 'e7e5', 'g1f3', 'b8c6', 'f1c4', 'g8f6', 'f3g5', 'd7d5', 'e4d5', 'c6a5', 'c4b5', 'c7c6', 'd5c6', 'b7c6'];
const press = (key, times, pause) => async (page) => {
  for (let i = 0; i < times; i++) {
    await page.keyboard.press(key);
    await wait(pause);
  }
};

console.log('видеокарта:', await (async () => {
  const page = await browser.newPage();
  const name = await page.evaluate(() => {
    const gl = document.createElement('canvas').getContext('webgl');
    return gl?.getParameter(gl.getExtension('WEBGL_debug_renderer_info')?.UNMASKED_RENDERER_WEBGL ?? gl.RENDERER) ?? 'нет';
  });
  await page.close();
  return name;
})());
await scene('пустая страница', async (page) => {
  await page.goto(`${address}/api/app`);
  await page.setContent(`<div class="page" style="height:900px;overflow:auto">${'<p>Строка</p>'.repeat(300)}</div>`);
}, scroll('.page'));
await scene('уроки, сразу после открытия', at('lessons', '.card', 0), scroll('.page', 0.6));
await scene('уроки, прокрутка', at('lessons', '.card', 4000), scroll('.page', 0.6));
await scene('модуль, прокрутка', at('lessons/french', '.row'), scroll('.page', 0.6));
await scene('программа, прокрутка', at('days', '.row'), scroll('.page', 0.6));
await scene('справочник, открытие', at('lessons/french', '.row'), async (page) => {
  await page.evaluate(() => (location.hash = '#/lessons/french/f-answers'));
  await page.locator('.panel-footer button').first().waitFor({ timeout: 60_000 });
  await wait(1000);
});
await scene('справочник, текст', at('lessons/french/f-answers', '.panel-footer button', 3000), scroll('.panel-body'));
await scene('справочник, стрелки по ходам', at('lessons/french/f-answers', '.panel-footer button', 3000), press('ArrowRight', 25, 80));
await scene('список разделов', at('lessons/french/f-answers', '.panel-footer button', 3000), async (page) => {
  if (await page.locator('.lesson-side .step-list').isVisible()) await scroll('.lesson-side .step-list')(page);
});
await scene('игра, быстрые ходы с движком', at('play', 'cg-board', 3000), play(line, 200));
await scene('игра, движок думает', at('play', 'cg-board', 1000), async (page) => {
  await play(line.slice(0, 1), 0)(page);
  await wait(6000);
});
await scene('партия с Maia', async (page) => {
  await at('', '.paces', 1500)(page);
  await page.getByRole('button', { name: 'Белые', exact: true }).click();
  await page.getByRole('button', { name: /^10\+0|^5\+0/ }).first().click();
  const over = page.getByRole('button', { name: 'Начать новую' });
  await wait(500);
  if (await over.isVisible()) await over.click();
  await page.locator('cg-board').waitFor();
}, async (page) => {
  for (const uci of ['e2e4', 'd2d3', 'g1f3', 'h2h3']) {
    const before = await page.locator('.move').count();
    await play([uci], 0)(page);
    await page.waitForFunction((n) => document.querySelectorAll('.move').length >= n + 2, before, { timeout: 15_000 }).catch(() => {});
  }
});
await scene('переходы между экранами', at('', '.paces', 2000), async (page) => {
  for (const hash of ['lessons', 'play', 'sandbox', 'games', 'library', 'stats', 'lessons/french', '']) {
    await page.evaluate((to) => (location.hash = `#/${to}`), hash);
    await wait(700);
  }
});
await browser.close();
