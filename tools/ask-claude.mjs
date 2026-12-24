// Asks Claude inside a running trainer about a few positions and measures how long the player waits.
//   node tools/ask-claude.mjs http://localhost:4173
// With COACH_TIMING=1 the server also prints what the time goes to.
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
        const said = event.message.text;
        if (said && !first) first = seconds();
        if (said) text = said;
      }
      if (event.type === 'message' && event.message.role === 'error') text = `ОШИБКА: ${event.message.text}`;
      if (event.type === 'tutor' && !event.busy) done?.();
    }
  }
})();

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
