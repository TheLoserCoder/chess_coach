import type { NewGame } from '../lib/games';
import type { TreeNode } from '../lib/tree';
import { api } from './api';

const names = { task: 'Свои ошибки', puzzle: 'Задачи' };

/** Keeps an answer to a task for the statistics, apart from games. The first answer of a day counts. */
export function recordAttempt(source: 'task' | 'puzzle', fen: string, node: TreeNode, assisted: boolean): void {
  const now = new Date();
  const game: NewGame = {
    id: `${source}-${now.toLocaleDateString('sv')}`,
    source,
    playedAt: now.toISOString(),
    side: fen.split(' ')[1] === 'w' ? 'white' : 'black',
    opponent: names[source],
    result: '*',
  };
  // A lost record must not disturb the task itself.
  api.addGame(game, [{ fen, uci: node.move!.uci, san: node.move!.san, after: node.fen, assisted }]).catch(() => {});
}
