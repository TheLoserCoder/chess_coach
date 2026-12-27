import { beforeEach, describe, expect, it, vi } from 'vitest';

const game = { id: 'g' } as never;
const move = (uci: string) => [{ uci }] as never;
let answer: () => Response;
let sent: string[];
let kept: Map<string, string>;

/** The page starts again, with what the browser has kept. */
const load = async () => {
  vi.resetModules();
  return import('../src/ui/outbox');
};
beforeEach(() => {
  kept = new Map();
  sent = [];
  answer = () => Response.json({});
  vi.stubGlobal('localStorage', { getItem: (key: string) => kept.get(key) ?? null, setItem: (key: string, value: string) => void kept.set(key, value) });
  vi.stubGlobal('window', { setTimeout: () => 0, clearTimeout: () => {} });
  vi.stubGlobal('fetch', async (_: string, { body }: { body: string }) => {
    const response = answer();
    if (response.ok) sent.push(JSON.parse(body).moves?.[0].uci ?? 'result');
    return response;
  });
});

describe('moves on their way to the database', () => {
  it('wait while the trainer is silent and go out in order after a restart', async () => {
    answer = () => {
      throw new TypeError('Failed to fetch');
    };
    const first = await load();
    await first.keepMove(game, move('e2e4'));
    await first.keepMove(game, move('g1f3'));
    await first.keepResult('g', '1-0');
    expect(sent).toEqual([]);
    answer = () => Response.json({});
    await (await load()).flush();
    expect(sent).toEqual(['e2e4', 'g1f3', 'result']);
    await (await load()).flush();
    expect(sent).toHaveLength(3);
  });

  it('do not wait behind one that is refused', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { keepMove } = await load();
    answer = () => Response.json({ error: 'нет' }, { status: 400 });
    await keepMove(game, move('a1a1'));
    answer = () => Response.json({});
    await keepMove(game, move('e2e4'));
    expect(sent).toEqual(['e2e4']);
  });

  it('go out at once when the browser keeps nothing', async () => {
    vi.stubGlobal('localStorage', { getItem: () => null, setItem: () => { throw new Error('full'); } });
    await (await load()).keepMove(game, move('e2e4'));
    expect(sent).toEqual(['e2e4']);
  });
});
