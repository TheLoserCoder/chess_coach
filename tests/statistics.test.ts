import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
// @ts-expect-error plain JS module of the server
import { openDatabase } from '../server/db.mjs';
// @ts-expect-error plain JS module of the server
import { openStatistics } from '../server/statistics.mjs';
// @ts-expect-error plain JS module of the server
import { report } from '../server/stats.mjs';

const game = { id: 'g', source: 'maia', playedAt: '2026-01-01T00:00:00Z', side: 'white', opponent: 'Maia', result: '*' };
const move = (n: number) => ({ fen: `8/8/8/8/8/8/8/8 w - - 0 ${n}`, uci: 'e2e4', san: 'e4', after: 'x', assisted: false });

let folder: string;
let db: ReturnType<typeof openDatabase>;
let statistics: ReturnType<typeof openStatistics>;
beforeEach(() => {
  folder = mkdtempSync(path.join(tmpdir(), 'coach-statistics-'));
  db = openDatabase(path.join(folder, 'coach.db'));
  statistics = openStatistics(path.join(folder, 'coach.db'));
});
afterEach(async () => {
  await statistics.close();
  db.close();
  rmSync(folder, { recursive: true, force: true });
});
const judge = () => {
  for (let next = db.nextPending(); next; next = db.nextPending()) {
    db.saveVerdict({ id: next.id, loss: 20, kind: 'plan', phase: 'opening', best: 'd2d4', bestLine: '1.d4', replyLine: '' });
  }
};

describe('statistics in a thread of their own', () => {
  it('count the same and notice every new move', async () => {
    db.addGame({ game, moves: [move(1)] });
    judge();
    const first = await statistics.report({});
    expect(first).toEqual(structuredClone(report(db.moves(), {})));
    expect(await statistics.report({})).toEqual(first);
    db.addGame({ game, moves: [move(2)] });
    judge();
    const second = await statistics.report({});
    expect(second).not.toEqual(first);
    expect(second).toEqual(structuredClone(report(db.moves(), {})));
  });

  it('answer a wrong question with its status, and go on', async () => {
    await expect(statistics.report({ source: 'nowhere' })).rejects.toMatchObject({ status: 400 });
    await expect(statistics.report({})).resolves.toBeTruthy();
  });
});
