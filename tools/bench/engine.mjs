// node tools/bench/engine.mjs <repo> [native exe ...]
// Time to depth for the wasm build used by the trainer and for native builds. 8000 means the depth was not reached in 8 s.
import { spawn } from 'node:child_process';
import { createInterface } from 'node:readline';
import path from 'node:path';
const [repo, ...native] = process.argv.slice(2);
const FENS = [
 'r1bqkbnr/pppp1ppp/2n5/4p3/2B1P3/5N2/PPPP1PPP/RNBQK2R b KQkq - 3 3',
 'r2q1rk1/ppp2ppp/2npbn2/2b1p3/4P3/2PP1N2/PPBN1PPP/R1BQ1RK1 w - - 0 9',
 'r4rk1/1pp1qppp/p1np1n2/2b1p1B1/2B1P1b1/P1NP1N2/1PP1QPPP/R4RK1 w - - 0 10',
 ];
const DEPTHS = [6, 14, 18, 20];
function engine(cmd, args) {
  const child = spawn(cmd, args, { stdio: ['pipe', 'pipe', 'ignore'], windowsHide: true });
  let read; createInterface({ input: child.stdout }).on('line', (l) => read?.(l));
  const send = (t) => child.stdin.write(t + '\n');
  const wait = (t, word, on) => new Promise((ok) => { read = (l) => { on?.(l); if (l.startsWith(word)) ok(); }; send(t); });
  return { child, send, wait };
}
export async function run(name, cmd, args, { threads, hash = 128, pv = 3, load = 0 }) {
  const t0 = performance.now(); const e = engine(cmd, args);
  await e.wait('uci', 'uciok'); e.send(`setoption name Threads value ${threads}`); e.send(`setoption name Hash value ${hash}`); e.send(`setoption name MultiPV value ${pv}`);
  await e.wait('isready', 'readyok'); const start = performance.now() - t0;
  const sum = DEPTHS.map(() => []); let nps = [];
  for (const fen of FENS) {
    await e.wait('ucinewgame\nisready', 'readyok');
    e.send(`position fen ${fen}`); const t = performance.now(); const at = {}; let last = 0;
    await e.wait(`go depth 20 movetime 8000`, 'bestmove', (l) => {
      const m = /^info depth (\d+) .*multipv (\d+) .* nps (\d+)/.exec(l); if (!m || Number(m[2]) !== pv) return;
      at[m[1]] ??= performance.now() - t; last = Number(m[3]);
    });
    DEPTHS.forEach((d, i) => sum[i].push(at[d] ?? 8000)); nps.push(last);
  }
  // Moving on in the middle of a search: how long "stop" takes.
  e.send(`position fen ${FENS[1]}`); const s = performance.now(); let asked;
  await new Promise((r) => { setTimeout(() => { asked = performance.now(); e.send('stop'); }, 400); e.wait('go infinite', 'bestmove').then(r); });
  const stop = performance.now() - asked; e.child.kill();
  const avg = (a) => Math.round(a.reduce((x, y) => x + y, 0) / a.length);
  console.log([name, `thr=${threads}`, `hash=${hash}`, `pv=${pv}`, `load=${load}`, `start=${Math.round(start)}ms`, ...DEPTHS.map((d, i) => `d${d}=${avg(sum[i])}(max ${Math.round(Math.max(...sum[i]))})`), `Mnps=${(avg(nps) / 1e6).toFixed(2)}`, `stop=${Math.round(stop)}ms`].join('  '));
}
const wasm = path.join(repo, 'node_modules/stockfish/bin/stockfish-19.js');
const lite = path.join(repo, 'node_modules/stockfish/bin/stockfish-19-lite.js');
const T = (process.env.T ?? '1,4,8,14').split(',').map(Number);
for (const threads of T) await run('wasm-full', process.execPath, [wasm], { threads });
await run('wasm-lite', process.execPath, [lite], { threads: Math.min(8, Math.max(...T)) });
const best = T.includes(8) ? 8 : T.at(-1);
await run('wasm-full', process.execPath, [wasm], { threads: best, pv: 1 });
await run('wasm-full', process.execPath, [wasm], { threads: best, hash: 1024 });
for (const exe of native) {
  for (const threads of T) await run('native:' + path.basename(exe), exe, [], { threads });
  await run('native:' + path.basename(exe), exe, [], { threads: best, hash: 1024 });
}
// The same with other engines working beside it, like the text writers' checks or Claude's.
for (const load of [4, 12]) {
  const others = Array.from({ length: load }, () => { const e = engine(process.execPath, [wasm.replace('19.js', '19-single.js')]); e.send(`position fen ${FENS[2]}`); e.send('go infinite'); return e; });
  await new Promise((r) => setTimeout(r, 3000));
  await run('wasm-full', process.execPath, [wasm], { threads: best, load });
  if (native.length) await run('native:' + path.basename(native[0]), native[0], [], { threads: best, load });
  others.forEach((e) => e.child.kill());
}
process.exit(0);
