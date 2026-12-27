import path from 'node:path';
import os from 'node:os';
import { Chess } from 'chess.js';
import { afterEach, describe, expect, it } from 'vitest';
// @ts-expect-error plain JS module
import { createChecker } from '../server/claims.mjs';
// @ts-expect-error plain JS module
import { openDatabase } from '../server/db.mjs';
// @ts-expect-error plain JS module
import { createLive, onBoard, readPicture } from '../server/live.mjs';
// @ts-expect-error plain JS module
import { createCollector, createTutor } from '../server/tutor.mjs';
import { wholeWords } from '../src/ui/tutor/useTyped';

const start = new Chess().fen();
const analyse = async ({ fen }: { fen: string }) => ({ fen, lines: [{ san: [new Chess(fen).moves()[0]], score: { cp: 20 }, win: 52 }] });
const library = async () => ({ position: () => ({ opening: null, games: 0, moves: [] }) });

/** A page that listens to the events and does what they say. */
function openPage(live: ReturnType<typeof createLive>, moves: string[] = [], side: string | null = null) {
  const chess = new Chess();
  moves.forEach((san) => chess.move(san));
  const events: { type: string; [key: string]: unknown }[] = [];
  const show = () => live.show({ page: 'p', title: 'Партия', start, moves: chess.history(), side });
  const res = {
    writeHead() {},
    write(text: string) {
      if (!text.startsWith('data:')) return;
      const event = JSON.parse(text.slice(5));
      events.push(event);
      if (event.type === 'move') {
        chess.move({ from: event.uci.slice(0, 2), to: event.uci.slice(2, 4) });
        show();
      }
      if (event.type === 'back') {
        for (let i = 0; i < event.plies; i++) chess.undo();
        show();
      }
    },
  };
  live.listen({ on() {} }, res, 'p', {});
  show();
  return { chess, events, show };
}

describe('the live board', () => {
  it('tells what is on the board and what the last move lost', async () => {
    const live = createLive({ analyse, library });
    openPage(live, ['e4', 'e5']);
    const seen = await live.call('look_at_board');
    expect(seen).toMatchObject({ screen: 'Партия', moves: '1.e4 e5', sideToMove: 'white' });
    expect(seen.lastMove).toMatchObject({ san: 'e5', by: 'black' });
  });

  it('reads castling, material and attacks off the board', () => {
    const { check, white, black } = onBoard('r1bqk2r/pppp1Npp/2n2n2/4p3/2B1P3/8/PPPP1bPP/RNBQ1K1R b kq - 1 6');
    expect(check).toBe(false);
    expect(white.mayStillCastle).toEqual([]);
    expect(black.mayStillCastle).toEqual(['O-O', 'O-O-O']);
    expect(black.attacked).toContainEqual({ piece: 'Bf2', by: ['Kf1'], defended: false });
    expect([white.material, black.material]).toEqual([38, 38]);
  });

  it('plays and takes back on the page', async () => {
    const live = createLive({ analyse, library });
    const { chess } = openPage(live);
    await expect(live.call('play_move', { san: 'e4' })).resolves.toMatchObject({ moves: '1.e4', sideToMove: 'black' });
    await expect(live.call('play_move', { san: 'Ke2' })).rejects.toThrow('невозможен');
    await live.call('take_back', { plies: 1 });
    expect(chess.fen()).toBe(start);
  });

  it('checks claims about any position without an open board', async () => {
    const live = createLive({ analyse, library });
    const { results } = await live.call('check_claims', { fen: start, moves: 'e4 e5 Nf3', claims: [{ kind: 'attacks', from: 'f3', to: 'e5' }, { kind: 'attacks', from: 'f3', to: 'd5' }] });
    expect(results.map(({ ok }: { ok: boolean }) => ok)).toEqual([true, false]);
    await expect(live.call('check_claims', { claims: [] })).rejects.toThrow('не открыта');
  });

  it('does not move in a position the teacher has not seen', async () => {
    const live = createLive({ analyse, library });
    const { chess, show } = openPage(live);
    await live.call('look_at_board');
    chess.move('d4');
    show();
    await expect(live.call('play_move', { san: 'd5' })).rejects.toThrow('уже другая');
    await expect(live.call('play_move', { san: 'd5' })).resolves.toMatchObject({ moves: '1.d4 d5' });
  });

  it('wakes an agent that waits for the player', async () => {
    const live = createLive({ analyse, library });
    const { chess, show } = openPage(live);
    const news = live.call('wait_for_player', { seconds: 5 });
    chess.move('c4');
    show();
    expect((await news).board.moves).toBe('1.c4');
    const words = live.call('wait_for_player', { seconds: 5 });
    live.say('player', 'Почему?');
    expect((await words).messages).toMatchObject([{ text: 'Почему?' }]);
    await expect(live.call('wait_for_player', { seconds: 1 })).resolves.toEqual({ nothing: true });
  });

  it('keeps the boards of two windows apart', async () => {
    const live = createLive({ analyse, library });
    openPage(live, ['e4']);
    live.show({ page: 'other', title: 'Лаборатория', start, moves: ['d4'] });
    live.turnTo('p');
    expect((await live.call('look_at_board', {}, 'tutor')).moves).toBe('1.e4');
    expect((await live.call('look_at_board')).moves).toBe('1.d4');
    live.hide('other');
    expect((await live.call('look_at_board')).moves).toBe('1.e4');
  });

  it('refuses broken boards and unknown tools', () => {
    const live = createLive({ analyse, library });
    expect(() => live.show({ start: 'x', moves: [] })).toThrow('FEN');
    expect(() => live.show({ start, moves: ['Qh5'] })).toThrow('Qh5');
    expect(() => live.call('constructor')).toThrow('Нет инструмента');
  });
});

describe('pictures and the conversation', () => {
  it('draws only what a piece can do', () => {
    expect(readPicture(start, { arrows: [{ from: 'g1', to: 'f3', label: '1' }, { from: 'f3', to: 'g5' }], squares: [{ square: 'f7', color: 'bad' }] })).toEqual({
      fen: start, arrows: [{ uci: 'g1f3', tone: 'good', label: '1' }, { uci: 'f3g5', tone: 'good' }], marks: [{ square: 'f7', tone: 'bad' }],
    });
    expect(() => readPicture(start, { arrows: [{ from: 'e4', to: 'e5' }] })).toThrow('e4e5');
    expect(() => readPicture(start, { squares: [{ square: 'k9' }] })).toThrow('k9');
  });

  it('is still there after the trainer was closed, until the player clears it', () => {
    const db = openDatabase(':memory:');
    const open = () => createLive({ analyse, library, chat: () => db.chat });
    const live = open();
    live.say('player', 'Почему?');
    const answer = live.say('claude', '', { pending: true });
    live.extend(answer, { text: 'Потому.', pending: false });
    live.say('claude', '', { pending: true });
    const next = open();
    expect(next.messages().map(({ text }: { text: string }) => text)).toEqual(['Почему?', 'Потому.']);
    expect(next.say('player', 'Ещё').id).toBeGreaterThan(answer.id);
    next.clear();
    expect(open().messages()).toEqual([]);
    db.close();
  });
});

describe('Claude in the trainer', () => {
  let stop = () => {};
  afterEach(() => stop());
  const make = (find = () => path.resolve('tests/fake-claude.mjs') as string | null) => {
    const live = createLive({ analyse, library });
    const tutor = createTutor({ live, folder: os.tmpdir(), find });
    stop = tutor.stop;
    return { live, tutor };
  };

  it('says so when Claude Code is not installed', () => {
    const { tutor } = make(() => null);
    expect(tutor.state().available).toBe(false);
    expect(() => tutor.ask({ text: 'Привет', page: 'p' }, 1)).toThrow('нет Claude Code');
  });

  it('can be stopped in the middle of an answer', async () => {
    const { live, tutor } = make();
    openPage(live);
    tutor.ask({ text: 'молчи', page: 'p' }, 1);
    expect(() => tutor.ask({ text: 'ещё', page: 'p' }, 1)).toThrow('ещё отвечает');
    await new Promise((resolve) => setTimeout(resolve, 300));
    tutor.interrupt();
    await expect.poll(() => tutor.state().busy).toBe(false);
    expect(live.messages().map((message: { role: string }) => message.role)).toEqual(['player']);
  });

  it('moves only when it is its turn', () => {
    const { live, tutor } = make();
    openPage(live, [], 'black');
    expect(() => tutor.ask({ text: '', page: 'p' }, 1)).toThrow('не Claude');
  });
});

describe('an answer that is still being written', () => {
  it('gives each sentence as soon as it is complete', () => {
    const collect = createCollector();
    expect(collect('Вот ответ:\n{"text": "Скобка } и \\"кавычка\\"", "cla')).toEqual([]);
    expect(collect('ims": [{"kind": "line"}]}\n{"te')).toEqual([{ text: 'Скобка } и "кавычка"', claims: [{ kind: 'line' }] }]);
    expect(collect('xt": "Второе"} {сломано} {"sentences": [{"text": "Третье"}]}')).toEqual([{ text: 'Второе' }, { text: 'Третье' }]);
    expect(collect('\n{"text": "лишняя " кавычка"}\n{"text": "Целое"}')).toEqual([{ text: 'Целое' }]);
  });

  it('is never cut inside a word or a phrase in italics', () => {
    const text = 'Сначала 4.Ng5 и\n\n*Мнение тренера:* смело';
    expect(text.slice(0, wholeWords(text, 11))).toBe('Сначала');
    expect(text.slice(0, wholeWords(text, 27))).toBe('Сначала 4.Ng5 и\n\n');
    expect(wholeWords(text, 99)).toBe(text.length);
  });

  const ask = (text: string) => {
    const live = createLive({ analyse, library });
    const { events } = openPage(live);
    const tutor = createTutor({ live, folder: os.tmpdir(), find: () => path.resolve('tests/fake-claude.mjs') });
    tutor.ask({ text, page: 'p' }, 1);
    return { live, tutor, events };
  };

  it('is shown up to the sentence that is not ready', async () => {
    const { live, tutor } = ask('начни и молчи');
    await expect.poll(() => live.messages().at(-1), { timeout: 10_000 }).toMatchObject({ text: '*Мнение тренера:* Начало.', pending: true });
    expect(tutor.state().busy).toBe(true);
    // What has been shown stays when the answer is broken off.
    tutor.interrupt();
    await expect.poll(() => tutor.state().busy).toBe(false);
    expect(live.messages().at(-1)).toMatchObject({ text: '*Мнение тренера:* Начало.', pending: false });
  }, 15_000);

  it('never shows what is wrong and never takes a word back', async () => {
    const { live, tutor, events } = ask('ошибись');
    await expect.poll(() => tutor.state().busy, { timeout: 10_000 }).toBe(false);
    tutor.stop();
    const last = live.messages().at(-1);
    expect(last).toMatchObject({ text: 'Конь g1 держит f3.\n\n*Мнение тренера:* Играть надо смело.', pending: false });
    const texts = events.filter(({ type }) => type === 'update').flatMap(({ message }) => (message as { text?: string }).text ?? []);
    expect(texts.length).toBeGreaterThan(0);
    for (const text of texts) expect(last.text.startsWith(text)).toBe(true);
  }, 15_000);
});

describe('claims about a position', () => {
  const fen = 'r1bqk2r/pppp1Npp/2n2n2/4p3/2B1P3/8/PPPP1bPP/RNBQ1K1R b kq - 1 6';
  const { check, review } = createChecker({ analyse, library });
  const holds = async (claim: object) => (await check([claim], [fen]))[0].ok;

  it('compares them with the board', async () => {
    expect(await holds({ kind: 'attacks', from: 'f7', to: 'h8' })).toBe(true);
    expect(await holds({ kind: 'attacks', from: 'f7', to: 'f2' })).toBe(false);
    expect(await holds({ kind: 'can_castle', side: 'white', can: false })).toBe(true);
    expect(await holds({ kind: 'can_castle', side: 'white' })).toBe(false);
    expect(await holds({ kind: 'piece', square: 'c4', piece: 'b', side: 'white' })).toBe(true);
    expect(await holds({ kind: 'hanging', square: 'f2' })).toBe(true);
    expect(await holds({ kind: 'material', moves: 'Qe7 Nxh8', side: 'white', points: 5 })).toBe(true);
    expect(await holds({ kind: 'line', moves: 'Qe7 Qh8' })).toBe(false);
    expect(await holds({ kind: 'nonsense' })).toBe(false);
  });

  it('shows where a line leads', async () => {
    const evidence = createChecker({ analyse, library }).evidence;
    const [line] = await evidence([{ claims: [{ kind: 'line', moves: 'Qe7 Nxh8' }] }], [fen], onBoard);
    expect(line).toMatchObject({ line: 'Qe7 Nxh8', board: { white: { material: 38 }, black: { material: 33 } } });
  });

  it('tells an offered piece from a taken one', async () => {
    const offer = 'r1bqkb1r/pppp1ppp/2n5/8/2Bpn3/2N2N2/PPP2PPP/R1BQ1RK1 b kq - 1 6';
    expect((await check([{ kind: 'offers', square: 'c3', san: 'dxc3' }], [offer]))[0].ok).toBe(true);
    expect((await check([{ kind: 'offers', square: 'c5', san: 'Bc5' }], [offer]))[0].ok).toBe(false);
  });

  it('does not call a trade a sacrifice', async () => {
    const trade = 'rnbqk2r/pppnbppp/4p3/3pP1B1/3P3P/2N5/PPP2PP1/R2QKBNR b KQkq - 0 6';
    expect((await check([{ kind: 'offers', square: 'g5', san: 'Bxg5' }], [trade]))[0].ok).toBe(false);
  });

  it('wants strong words to be backed by the right claim', async () => {
    const at = { fens: [fen], moves: [] };
    const claims = [{ kind: 'line', moves: 'Qe7' }];
    for (const text of ['Сильнее всего Qe7.', 'После Qe7 у чёрных перевес.', 'Единственный ход Qe7.', 'Чёрные жертвуют ладью ходом Qe7.']) {
      expect(await review([{ text, claims }], at)).toHaveLength(1);
    }
    expect(await review([{ text: 'Ферзь уходит Qe7.', claims }], at)).toEqual([]);
  });

  it('judges a move by the lines it stands in', async () => {
    // Alone the move looks bad, next to the others it is the best one.
    const fickle = async ({ moves }: { moves?: string[] }) => ({ lines: moves ? [{ san: moves, win: 45 }] : [{ san: ['Qe7'], win: 30 }, { san: ['Qf6'], win: 33 }] });
    const checker = createChecker({ analyse: fickle, library });
    const results = await checker.check([{ kind: 'best_move', san: 'Qe7' }, { kind: 'good_move', san: 'Qf6' }, { kind: 'good_move', san: 'a6' }], [fen]);
    expect(results.map(({ ok }: { ok: boolean }) => ok)).toEqual([true, true, false]);
  });

  it('lets a line that loses material speak for giving it up', async () => {
    const at = { fens: ['r1bqk2r/ppp2p1p/5np1/2bP4/4p3/1BPnQ3/PP1P1PPP/RNB2KNR w kq - 2 11'], moves: [] };
    expect(await review([{ text: 'После Qxc5 Nxc5 вы отдаёте ферзя.', claims: [{ kind: 'line', moves: 'Qxc5 Nxc5' }] }], at)).toEqual([]);
    expect(await review([{ text: 'Ходом Ba4+ вы отдаёте слона.', claims: [{ kind: 'line', moves: 'Ba4+' }] }], at)).toHaveLength(1);
  });

  it('sees a pin', async () => {
    const pin = 'rnbqk1nr/pppp1ppp/8/4p3/1b1P4/2N5/PPP1PPPP/R1BQKBNR w KQkq - 0 3';
    expect((await check([{ kind: 'pinned', square: 'c3', behind: 'e1' }], [pin]))[0].ok).toBe(true);
    expect((await check([{ kind: 'pinned', square: 'c1', behind: 'e1' }], [pin]))[0].ok).toBe(false);
  });

  it('wants every move and number to be backed', async () => {
    const at = { fens: [fen], moves: [] };
    const attack = { kind: 'attacks', from: 'f7', to: 'd8' };
    expect(await review([{ text: 'Конь f7 бьёт d8.', claims: [attack] }], at)).toEqual([]);
    expect(await review([{ text: 'Конь g5 бьёт d8.', claims: [attack] }], at)).toHaveLength(1);
    // A piece named where it stands needs no claim of its own.
    expect(await review([{ text: 'Конь f7 бьёт ферзя на d8, а слон c4 помогает.', claims: [attack] }], at)).toEqual([]);
    expect(await review([{ text: 'Конь f7 бьёт d8, а конь c4 помогает.', claims: [attack] }], at)).toHaveLength(1);
    expect(await review([{ text: 'Сильно Qe7.', opinion: true }], at)).toHaveLength(1);
    expect(await review([{ text: 'Так побеждают в 70% партий.', opinion: true }], at)).toHaveLength(1);
    expect(await review([{ text: 'Король в опасности.' }], at)).toHaveLength(1);
    expect(await review([{ text: 'Такие гамбиты на практике срабатывают.', opinion: true }], at)).toHaveLength(1);
    expect(await review([{ text: 'Атакуйте смело.', opinion: true }], at)).toEqual([]);
  });
});

describe('the player\'s statistics', () => {
  const statistics = {
    report: () => ({ total: { games: 12, tempo: 4 }, patterns: [{ kind: 'left-hanging', count: 7 }, { kind: 'lost-tempo', count: 4 }] }),
    moves: (query: object) => ({ total: 0, moves: [], query }),
  };
  it('backs words about habits, also with no board open', async () => {
    const { check, review } = createChecker({ analyse, library, statistics });
    const results = await check([
      { kind: 'statistics', name: 'left-hanging', value: 7, most: true },
      { kind: 'statistics', name: 'tempo', value: 5 },
      { kind: 'statistics', name: 'lost-tempo', most: true },
      { kind: 'statistics', name: 'nonsense', value: 1 },
    ], []);
    expect(results.map(({ ok }: { ok: boolean }) => ok)).toEqual([true, false, false, false]);
    const text = 'Чаще всего вы оставляете фигуру без защиты.';
    expect(await review([{ text, claims: [{ kind: 'statistics', name: 'left-hanging', most: true }] }], { fens: [], moves: [] })).toEqual([]);
  });
  it('is open to agents', async () => {
    const live = createLive({ analyse, library, statistics });
    expect(await live.call('player_statistics', {})).toMatchObject({ total: { games: 12 } });
    expect(await live.call('player_mistakes', { color: 'white' })).toMatchObject({ query: { kind: 'mistake', color: 'white' } });
  });
});

describe('the coach in a training game', () => {
  let stop = () => {};
  afterEach(() => stop());
  const make = (moves: string[], rival: string, find: () => string | null = () => path.resolve('tests/fake-claude.mjs')) => {
    const live = createLive({ analyse, library });
    openPage(live, moves);
    const tutor = createTutor({ live, folder: os.tmpdir(), find });
    stop = tutor.stop;
    const chess = new Chess();
    const fens = moves.map((san) => (chess.move(san), chess.fen()));
    return { live, tutor, explain: (at: number, plies: number) => tutor.explain({ page: 'p', game: 'g', rival, fen: fens[at], plies }, 1) };
  };

  it('explains the moves up to a position even if the game has gone on', async () => {
    const { live, tutor, explain } = make(['e4', 'e5', 'Nf3'], 'black');
    expect(explain(1, 2)).toEqual({ started: true });
    await expect.poll(() => tutor.state().busy, { timeout: 10_000 }).toBe(false);
    const said = live.messages().at(-1);
    expect(said).toMatchObject({ game: 'g', pending: false, moves: [{ san: 'e4', by: 'white' }, { san: 'e5', by: 'black' }] });
    expect(said.text).toContain('Объясняю ученик 1.e4, Maia 1...e5.');
    expect(said.line).toHaveLength(3);
  }, 15_000);

  it('gives the verdicts of the engine without Claude', async () => {
    const { live, tutor, explain } = make(['e4', 'e5'], 'black', () => null);
    explain(1, 2);
    await expect.poll(() => tutor.state().busy).toBe(false);
    // Here the engine always wants the first move there is, a3 and then a6.
    expect(live.messages()).toMatchObject([{ text: '', pending: false, moves: [{ san: 'e4', best: false, better: ['a3'] }, { san: 'e5', best: false }] }]);
  });

  it('answers a question once the moves are explained', async () => {
    const { live, tutor, explain } = make(['e4'], 'white');
    explain(0, 1);
    tutor.ask({ text: 'ошибись', page: 'p' }, 1);
    expect(() => tutor.ask({ text: 'ещё', page: 'p' }, 1)).toThrow('ещё отвечает');
    await expect.poll(() => tutor.state().busy, { timeout: 10_000 }).toBe(false);
    expect(live.messages().map(({ role }: { role: string }) => role)).toEqual(['claude', 'player', 'claude']);
    expect(live.messages().at(-1).text).toContain('Конь g1 держит f3.');
  }, 15_000);

  it('calls out a move that allows mate in a position that was lost anyway', async () => {
    const moves = ['f3', 'e5', 'g4'];
    const mating = async ({ fen }: { fen: string }) => ({ fen, lines: [{ san: ['x'], score: fen.includes('6P1') ? { mate: -1 } : { cp: -900 }, win: 1 }] });
    const live = createLive({ analyse: mating, library });
    openPage(live, moves);
    const at = live.atMoment('p', new Chess('rnbqkbnr/pppp1ppp/8/4p3/6P1/5P2/PPPPP2P/RNBQKBNR b KQkq - 0 2').fen());
    expect(await live.judged(at, 3)).toMatchObject([{ san: 'f3' }, { san: 'e5' }, { san: 'g4', mated: true }]);
    expect((await live.judged(at, 3))[0].mated).toBeUndefined();
  });

  it('does nothing about a position that was taken back', () => {
    const { tutor } = make(['e4', 'e5'], 'black');
    expect(tutor.explain({ page: 'p', game: 'g', rival: 'black', fen: 'x', plies: 2 }, 1)).toEqual({ started: false });
    expect(tutor.state().busy).toBe(false);
  });
});
