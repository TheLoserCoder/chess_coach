// Ищет задачи движком в партиях дебюта, у которого нет своей метки у Lichess. Запуск: node scripts/mine-puzzles.mjs traxler ПАПКА
// Результат забирает scripts/build-packs.py.
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { Chess } from 'chess.js';
import { openLibrary } from '../server/library.mjs';
import { stopEngine } from '../server/stockfish.mjs';

const openings = {
  traxler: { moves: 'e4 e5 Nf3 Nc6 Bc4 Nf6 Ng5 Bc5', side: 'black', tag: 'Italian_Game_Two_Knights_Defense_Traxler_Counterattack' },
  nakhmanson: { moves: 'e4 e5 Nf3 Nc6 Bc4 Nf6 d4 exd4 O-O Nxe4 Nc3', side: 'white', tag: 'Italian_Game_Scotch_Gambit_Nakhmanson_Gambit' },
};
const [name, folder, part = '0', parts = '1', limit = '400'] = process.argv.slice(2);
const { moves, side, tag } = openings[name];
const library = await openLibrary();
const step = 5;
const found = [];
for (const band of [0, 1, 2]) {
  for (let offset = Number(part) * step; offset < Number(limit); offset += step * Number(parts)) {
    const query = { moves, side, band, offset, depth: 16 };
    const games = new Map(library.games({ moves, band, winner: side, limit: step, offset }).map((game) => [game.url, game]));
    if (!games.size) break;
    const { puzzles } = await library.mine({ ...query, count: step });
    for (const puzzle of puzzles) {
      // One obvious capture teaches nothing.
      if (puzzle.solution.length < 3 && !puzzle.solution[0].includes('#')) continue;
      const [url, ply] = puzzle.source.split('#');
      const chess = new Chess();
      const line = games.get(url).moves.split(' ').slice(0, Number(ply));
      for (const san of line.slice(0, -1)) chess.move(san);
      const fen = chess.fen();
      const uci = [line.at(-1), ...puzzle.solution].map((san) => chess.move(san).lan);
      const mate = chess.isCheckmate() ? `mate mateIn${(puzzle.solution.length + 1) / 2} ` : '';
      const id = url.split('/').at(-1);
      found.push([`${id}-${ply}`, fen, uci.join(' '), 0, `${mate}mined`, tag, `${id}#${ply}`]);
    }
  }
}
stopEngine();
mkdirSync(folder, { recursive: true });
writeFileSync(path.join(folder, `${name}${parts === '1' ? '' : `.${part}`}.json`), JSON.stringify(found));
console.log(name, part, found.length);
