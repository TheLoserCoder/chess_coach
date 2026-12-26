// CHANNEL=chrome node tools/bench/page.mjs <address> : what a player waits for in the page itself.
import { chromium } from '@playwright/test';
const address = process.argv[2];
const browser = await chromium.launch(process.env.CHANNEL ? { channel: process.env.CHANNEL } : { executablePath: '/opt/pw-browsers/chromium' });
const context = await browser.newContext({ viewport: { width: 1600, height: 900 } });
await context.addInitScript(() => {
  // Searches that go through the server.
  const ask = window.fetch;
  window.fetch = async (url, o) => {
    if (!/engine\/pages/.test(String(url))) return ask(url, o);
    const search = /search/.test(String(url)); const say = (t) => window.__log.push([performance.now(), 9, t]);
    say(search ? '> native ' + o.body : 'NEW native'); o.signal?.addEventListener('abort', () => say('abort'));
    const answer = await ask(url, o); if (!search) { say('native ready ' + answer.status); return answer; }
    if (!answer.body) return answer;
    const text = new TextDecoder();
    return new Response(answer.body.pipeThrough(new TransformStream({ transform(part, c) { for (const m of text.decode(part, { stream: true }).matchAll(/info depth (\d+) .*multipv 3 |bestmove/g)) say(m[1] ? 'depth ' + m[1] : m[0]); c.enqueue(part); } })), { status: answer.status });
  };
  const log = (window.__log = []); const Real = window.Worker; let n = 0;
  window.Worker = class extends Real {
    constructor(url, o) { super(url, o); this.n = ++n; this.engine = /engine/.test(String(url)); if (!this.engine) return;
      log.push([performance.now(), this.n, 'NEW ' + url]);
      this.addEventListener('message', (e) => { for (const l of String(e.data).split('\n')) { const m = /^info depth (\d+) .*multipv 3 /.exec(l); if (m) log.push([performance.now(), this.n, 'depth ' + m[1]]); else if (/^(uciok|readyok|bestmove)/.test(l)) log.push([performance.now(), this.n, l.split(' ')[0]]); } }); }
    postMessage(m, ...r) { if (this.engine && /^(position|go|stop|uci)/.test(m)) log.push([performance.now(), this.n, '> ' + m]); return super.postMessage(m, ...r); }
    terminate() { if (this.engine) log.push([performance.now(), this.n, 'CLOSED']); return super.terminate(); }
  };
});
const page = await context.newPage();
page.on('pageerror', (e) => console.log('ERR', e.message));
const sq = async (name) => { const b = await page.locator('cg-board').boundingBox(); const s = b.width / 8; await page.mouse.click(b.x + (name.charCodeAt(0) - 96.5) * s, b.y + (8.5 - Number(name[1])) * s); };
const move = async (u) => { await sq(u.slice(0, 2)); await sq(u.slice(2, 4)); };
const mark = (t) => page.evaluate((t) => window.__log.push([performance.now(), 0, '=== ' + t]), t);
const pause = (ms) => page.waitForTimeout(ms);
await page.goto(address + '/#/play'); await page.locator('cg-board').waitFor(); await pause(9000);
console.log('isolated', await page.evaluate(() => [crossOriginIsolated, navigator.hardwareConcurrency]));
await mark('move e2e4 after a pause'); await move('e2e4'); await pause(4000);
await mark('six quick moves'); for (const m of ['e7e5', 'g1f3', 'b8c6', 'f1c4', 'g8f6', 'f3g5']) { await move(m); await pause(150); } await mark('last quick move made'); await pause(12000);
await mark('to sandbox'); await page.evaluate(() => { location.hash = '#/sandbox'; }); await pause(7000);
await mark('back to play'); await page.evaluate(() => { location.hash = '#/play'; }); await pause(7000);
const log = await page.evaluate(() => window.__log); let base = 0; let previous = '';
for (const [t, n, text] of log) { if (n === 0) base = t; const short = text.startsWith('depth') && !/ (6|10|14|18|20|22)$/.test(text); if (!short) console.log(String(Math.round(t - base)).padStart(7), 'e' + n, text); }
await browser.close();
