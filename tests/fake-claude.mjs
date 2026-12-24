// Stands in for Claude Code in tests: speaks the same stream of JSON and moves through the same tools.
import { createInterface } from 'node:readline';

const servers = JSON.parse(process.argv[process.argv.indexOf('--mcp-config') + 1]);
const { url } = servers.mcpServers.board;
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

for await (const line of createInterface({ input: process.stdin })) {
  const { content } = JSON.parse(line).message;
  if (content.includes('Ученик ждёт вашего хода')) {
    const board = await tool('look_at_board');
    const san = board.engine[0].line[0];
    const played = await tool('play_move', { san });
    say(played.error ?? `Мой ход ${san}.`);
  } else if (content.includes('стрелк')) {
    await tool('draw', { arrows: [{ from: 'g1', to: 'f3' }], squares: [{ square: 'f7', color: 'bad' }] });
    say('Смотрите на f7.');
  } else if (content.includes('поставь')) {
    await tool('set_position', { fen: '4k3/8/8/8/8/8/4P3/4K3 w - - 0 1' });
    say('Поставил.');
  } else if (content.includes('молчи')) {
    await new Promise(() => setInterval(() => {}, 1000));
  } else {
    const board = await tool('look_at_board');
    say(`Экран: ${board.screen}. Можно сыграть 1.e4 e5 2.Nf3.`);
  }
  out({ type: 'result', subtype: 'success', is_error: false, result: '' });
}
