// Stands in for Claude Code in tests: speaks the same stream of JSON and moves through the same tools.
import { createInterface } from 'node:readline';

// The reader of answers gets no tools and finds a mistake in one word only.
const servers = JSON.parse(process.argv[process.argv.indexOf('--mcp-config') + 1]);
const url = servers.mcpServers.board?.url;
const out = (event) => console.log(JSON.stringify(event));
const tool = async (name, args = {}) => {
  const response = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } }),
  });
  const { result } = await response.json();
  return result.isError ? { error: result.content[0].text } : JSON.parse(result.content[0].text);
};
const say = (text) => {
  out({ type: 'stream_event', event: { type: 'content_block_start', content_block: { type: 'text' } } });
  for (const piece of text.match(/.{1,12}/gs)) out({ type: 'stream_event', event: { type: 'content_block_delta', delta: { type: 'text_delta', text: piece } } });
};

const reply = (...sentences) => say(sentences.map((sentence) => JSON.stringify(sentence)).join('\n'));
const wrong = { text: 'Конь g1 бьёт на e4.', claims: [{ kind: 'attacks', from: 'g1', to: 'e4' }] };

for await (const line of createInterface({ input: process.stdin })) {
  const { content } = JSON.parse(line).message;
  if (!url) {
    const list = JSON.parse(content.slice(content.indexOf('Предложения: ') + 13));
    say(JSON.stringify(list.filter(({ text }) => text.includes('ОГОВОРКА')).map(({ index }) => ({ index, why: 'оговорка' }))));
    out({ type: 'result', subtype: 'success', is_error: false, result: '' });
    continue;
  }
  if (content.startsWith('Эти предложения не показаны')) {
    reply(content.includes('ОГОВОРКА') ? { text: 'Исправлено.', opinion: true, replace: 0 } : { ...wrong, replace: 1 });
  } else if (content.includes('Учебная партия. ')) {
    const moves = JSON.parse(content.split('Новые ходы: ')[1].split('\n')[0]);
    // The game belongs to the player, so this has to be refused.
    const touched = await tool('play_move', { san: 'a3' }).catch((error) => ({ error: error.message }));
    if (content.includes('Ученик играет чёрными')) await new Promise((resolve) => setTimeout(resolve, 700));
    reply({ text: `Объясняю ${moves.map(({ by, move }) => `${by} ${move}`).join(', ')}.`, claims: moves.map(({ move, back }) => ({ kind: 'line', back, moves: move.replace(/^[0-9.]+/, '') })) }, { text: touched.error ? 'Партию веду не я.' : 'Я сходил сам.', opinion: true });
  } else if (content.includes('Ученик ждёт вашего хода')) {
    const board = await tool('look_at_board');
    const san = board.engine[0].line[0];
    const played = await tool('play_move', { san });
    reply({ text: played.error ?? `Мой ход ${san}.` , claims: [{ kind: 'line', back: 1, moves: san }] });
  } else if (content.includes('стрелк')) {
    const draw = { arrows: [{ from: 'g1', to: 'f3', label: '1' }], squares: [{ square: 'f7', color: 'bad' }] };
    reply({ text: 'Смотрите на f7.', claims: [{ kind: 'piece', square: 'f7', piece: 'p', side: 'black' }], draw }, { offer: 'Слабость у чёрного короля' });
  } else if (content.includes('разбор')) {
    // The first draft holds a mistake, as real ones do.
    const steps = [
      { type: 'text', title: 'Идея', text: 'Конь g1 держит f3.', claims: [{ kind: 'attacks', from: 'g1', to: 'f3' }], shapes: [{ from: 'g1', to: 'f3' }] },
      { type: 'line', title: 'Главная линия', play: 'white', moves: [{ san: 'e4', comment: 'Пешка e4 бьёт на h8.', claims: [{ kind: 'attacks', from: 'e4', to: 'h8' }] }, 'e5', 'Nf3'] },
    ];
    const first = await tool('build_lesson', { title: 'Борьба за центр', steps });
    const fixes = first.problems?.map(({ at }) => ({ at, value: 'Пешка занимает центр и держит d5.' }));
    const done = await tool('build_lesson', { draft: first.draft, fixes: [...fixes, { at: 'steps[1].moves[0].claims', value: [{ kind: 'attacks', from: 'e4', to: 'd5' }] }] });
    reply({ text: done.saved ? 'Разбор готов.' : JSON.stringify(done), opinion: true });
  } else if (content.includes('поставь')) {
    await tool('set_position', { fen: '4k3/8/8/8/8/8/4P3/4K3 w - - 0 1' });
    reply({ text: 'Поставил.', opinion: true });
  } else if (content.includes('ошибись')) {
    const right = { text: 'Конь g1 держит f3.', claims: [{ kind: 'attacks', from: 'g1', to: 'f3' }] };
    reply(right, wrong, { text: 'Играть надо смело.', opinion: true });
  } else if (content.includes('оговорись')) {
    reply({ text: 'ОГОВОРКА.', opinion: true });
  } else if (content.includes('молчи')) {
    if (content.includes('начни')) say(`${JSON.stringify({ text: 'Начало.', opinion: true })}\n{"text": "Продол`);
    await new Promise(() => setInterval(() => {}, 1000));
  } else {
    const board = await tool('look_at_board');
    const mine = board.engine[0].line[0];
    // The name of a lesson may hold a word that needs a claim of its own, so it is left out.
    reply({ text: `Экран: ${board.screen.split(' «')[0]}.`, claims: [{ kind: 'piece', square: 'f7', piece: 'p', side: 'black' }] }, { text: `Можно ${mine}.`, claims: [{ kind: 'good_move', san: mine }] });
  }
  out({ type: 'result', subtype: 'success', is_error: false, result: '' });
}
