// Asks Claude inside a running trainer about a few positions and measures how long the player waits.
//   node tools/ask-claude.mjs http://localhost:4173
// A word `game` after the address plays a training game instead and shows how every pair of moves is explained.
// With COACH_TIMING=1 the server also prints what the time goes to.
import { writeFileSync } from 'node:fs';
import { Chess } from 'chess.js';

const base = `${process.argv[2] ?? 'http://localhost:4173'}/api`;
const page = 'ask-claude';
const start = new Chess().fen();
const TRAXLER = 'e4 e5 Nf3 Nc6 Bc4 Nf6 Ng5 Bc5'.split(' ');
const QUESTIONS = [
  { start: 'r1bqk2r/ppp2p1p/5np1/2bP4/4p3/1BPnQ3/PP1P1PPP/RNB2KNR w kq - 2 11', text: 'Почему мы тут хотим слоном на a4, а не забираем вражеского слона?' },
  { moves: TRAXLER, text: 'Что здесь происходит и на что я надеюсь за чёрных?' },
  { moves: [...TRAXLER, 'Nxf7'], text: 'Какой здесь план?' },
  { moves: 'e4 e5 Nf3 Nc6 Bc4 Nf6 d4 exd4 O-O Nxe4 Nc3'.split(' '), text: 'Объясните позицию' },
  { moves: 'e4 e6 d4 d5 Nc3 Bb4 e5 c5 a3 Bxc3+ bxc3'.split(' '), text: 'Почему последний ход такой?' },
  { moves: 'e4 e6 d4 d5 Nc3 Bb4 e5 c5 a3 Bxc3+ bxc3'.split(' '), text: 'Подскажите, но не ход' },
];

/** The player is White; the mistakes of both sides are such as people of 1100 make. */
const GAME = 'e4 e5 Nf3 Nc6 Bc4 Nd4 Nxe5 Qg5 Nxf7 Qxg2 Rf1 Qxe4+ Be2 Nf3#'.split(' ');

const call = async (method, path, body) => {
  const response = await fetch(base + path, { method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  const answer = await response.json();
  if (!response.ok) throw new Error(answer.error);
  return answer;
};

let asked = 0;
let first = 0;
let text = '';
let done = null;
let verdicts = '';
let drawn = '';
const seconds = () => ((performance.now() - asked) / 1000).toFixed(1);

const { body } = await fetch(`${base}/live/events?page=${page}`);
(async () => {
  let rest = '';
  for await (const chunk of body.pipeThrough(new TextDecoderStream())) {
    const packets = (rest + chunk).split('\n\n');
    rest = packets.pop();
    for (const packet of packets) {
      if (!packet.startsWith('data:')) continue;
      const event = JSON.parse(packet.slice(5));
      if (event.type === 'update') {
        if (event.message.moves) verdicts = `${seconds()} с: ${event.message.moves.map(({ san, lost }) => `${san} −${lost}%`).join(', ')}`;
        if (event.message.drawing) drawn = event.message.drawing.arrows.map(({ uci, tone }) => `${uci} ${tone}`).join(', ');
        const said = event.message.text;
        if (said && !first) first = seconds();
        if (said) text = said;
      }
      if (event.type === 'message' && event.message.role === 'error') text = `ОШИБКА: ${event.message.text}`;
      if (event.type === 'tutor' && !event.busy) done?.();
    }
  }
})();

if (process.argv[3] === 'game') {
  const chess = new Chess();
  const report = [];
  for (const [i, san] of GAME.entries()) {
    chess.move(san);
    if (i % 2 === 0) continue;
    await call('PUT', '/live/board', { page, title: 'Учебная партия', start, moves: chess.history(), side: null, rating: 1100, talking: true });
    [asked, first, text, verdicts, drawn] = [performance.now(), 0, '', '', ''];
    const over = new Promise((resolve) => (done = resolve));
    await call('POST', '/tutor/explain', { page, game: 'ask-claude', rival: 'black', fen: chess.fen(), plies: 2 });
    await over;
    report.push(`\n## ${GAME.slice(i - 1, i + 1).join(' ')}\nоценки ${verdicts}\nпервые слова ${first} с, всё ${seconds()} с, стрелки: ${drawn || 'нет'}\n${text}`);
    console.log(report.at(-1));
  }
  // A console of Windows may spoil the letters, a file does not.
  if (process.argv[4]) writeFileSync(process.argv[4], report.join('\n'));
  process.exit();
}

for (const { start: from = start, moves = [], text: question } of QUESTIONS) {
  await call('PUT', '/live/board', { page, title: 'Обычная партия', start: from, moves, side: null, rating: 1100, talking: true });
  // The player looks at the board before asking.
  await new Promise((resolve) => setTimeout(resolve, 4000));
  asked = performance.now();
  first = 0;
  const over = new Promise((resolve) => (done = resolve));
  await call('POST', '/tutor/ask', { page, text: question });
  await over;
  console.log(`\n## ${question}\nпозиция: ${from === start ? moves.join(' ') : from}\nпервые слова ${first} с, весь ответ ${seconds()} с\n${text}`);
}
process.exit();
