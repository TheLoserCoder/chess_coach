// Checks what a teacher is about to say. Every sentence about the position carries claims that can be
// compared with the board and with Stockfish; the rest is an opinion and is shown as one.
import { Chess } from 'chess.js';
import { RequestError, splitMoves } from './chess.mjs';

const VALUE = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 0 };
const LETTER = { p: 'пешка', n: 'конь', b: 'слон', r: 'ладья', q: 'ферзь', k: 'король' };
const COLOR = { w: 'white', b: 'black' };
const TOKEN = /(?<![\w-])(?:O-O-O|O-O|[KQRBN][a-h]?[1-8]?x?[a-h][1-8]|[a-h]x[a-h][1-8](?:=[QRBN])?|[a-h][1-8](?:=[QRBN])?)(?![\w-])/g;
const NUMBER = /\d+\s*%|[+−-]\d+[.,]\d|\d+[.,]\d+/;

const PIECE = { пешк: 'p', кон: 'n', слон: 'b', ладь: 'r', ладе: 'r', ладей: 'r', ферз: 'q', корол: 'k' };
const NAMED = /(пешк|кон|слон|ладей|ладь|ладе|ферз|корол)[а-яё]*\s+(?:(?:на|с|со)\s+)?([a-h][1-8])(?![\w-])/gi;

/** Strong words and the claims that can back them; any one of the listed kinds is enough. */
const WORDS = [
  [/главн\S* (?:лини|вариант|ответ|ход)|основн\S* (?:лини|вариант|ответ|ход)|чаще всего|чаще игра|популярн|на практике|в практической партии/i, ['people', 'statistics']],
  [/(?:сильнее|лучше) всего|сам\S+ сильн|сильнейш|лучший ход|лучшим ходом/i, ['best_move', 'only_move']],
  [/единственн/i, ['only_move']],
  [/перевес|преимуществ|шансы равны|равенств|компенс/i, ['score']],
  [/жертв|отда[юеё]\S*|предлага\S+ (?:пешк|кон|слон|лад|ферз)/i, ['offers', 'material']],
  [/связк|связан|связыва/i, ['pinned']],
];

const bare = (san) => String(san).replace(/^\d+\.+\s*/, '').replace(/[+#!?]/g, '');
const chance = (win, side) => (side === 'white' ? win : 100 - win);
const turnOf = (chess) => COLOR[chess.turn()];
const fail = (why) => ({ ok: false, why });
const good = { ok: true };
const verdict = (ok, why) => (ok ? good : fail(why));

/** Points of material that `side` has more than the other one. */
const balance = (chess, side) => chess.board().flat().filter(Boolean).reduce((sum, { type, color }) => sum + (COLOR[color] === side ? 1 : -1) * VALUE[type], 0);

/** The same position with the other side to move. Null when that is impossible. */
function passed(fen) {
  const fields = fen.split(' ');
  fields[1] = fields[1] === 'w' ? 'b' : 'w';
  fields[3] = '-';
  try {
    return new Chess(fields.join(' ')).fen();
  } catch {
    return null;
  }
}

export function createChecker({ analyse, library, statistics }) {
  const depth = 18;
  // Three lines even where one is asked for: looking at a single line, the engine can miss a sacrifice for many depths.
  const winAt = async (fen, moves) => (await analyse({ fen, depth, ...(moves ? { moves } : { lines: 4 }) })).lines[0].win;

  /**
   * The best line and the chances after `san` for the side to move. A move that stands among the best lines
   * is judged by them: looked at alone, the same move can get quite another score at the same depth.
   */
  const compare = async (chess, san) => {
    const fen = chess.fen();
    const side = turnOf(chess);
    const { lines } = await analyse({ fen, depth, lines: 4 });
    const own = lines.find((line) => line.san[0] && bare(line.san[0]) === bare(san))?.win ?? (await winAt(fen, [bare(san)]));
    return { best: lines[0], loss: chance(lines[0].win, side) - chance(own, side) };
  };

  /** Each kind gets the position of the claim. */
  const kinds = {
    piece: {
      about: 'на поле square стоит фигура piece (p n b r q k) стороны side',
      run: ({ square, piece, side }, chess) => {
        const found = chess.get(square);
        return verdict(found && found.type === String(piece).toLowerCase() && COLOR[found.color] === side, found ? `на ${square} стоит ${LETTER[found.type]}, сторона ${COLOR[found.color]}` : `поле ${square} пустое`);
      },
    },
    attacks: {
      about: 'фигура с поля from нападает на поле to или держит его',
      run: ({ from, to }, chess) => {
        const piece = chess.get(from);
        if (!piece) return fail(`поле ${from} пустое`);
        return verdict(chess.attackers(to, piece.color).includes(from), `${LETTER[piece.type]} ${from} не достаёт до ${to}`);
      },
    },
    hanging: {
      about: 'фигура на square под боем и не защищена',
      run: ({ square }, chess) => {
        const piece = chess.get(square);
        if (!piece) return fail(`поле ${square} пустое`);
        const enemy = piece.color === 'w' ? 'b' : 'w';
        if (!chess.attackers(square, enemy).length) return fail(`на ${square} никто не нападает`);
        const by = chess.attackers(square, piece.color);
        return verdict(!by.length, `${square} защищено с ${by.join(', ')}`);
      },
    },
    pinned: {
      about: 'фигура на square связана: за ней на поле behind стоит более ценная фигура',
      run: ({ square, behind }, chess) => {
        const piece = chess.get(square);
        const rear = chess.get(behind);
        if (!piece || !rear || piece.color !== rear.color) return fail('на square и behind должны стоять фигуры одного цвета');
        const enemy = piece.color === 'w' ? 'b' : 'w';
        const before = chess.attackers(behind, enemy);
        const without = new Chess(chess.fen());
        without.remove(square);
        const opened = without.attackers(behind, enemy).filter((from) => !before.includes(from));
        return verdict(opened.length > 0, `если убрать фигуру с ${square}, на ${behind} никто не нападёт`);
      },
    },
    can_castle: {
      about: 'у стороны side ещё есть право на рокировку (can: false, если права уже нет)',
      run: ({ side, can = true }, chess) => {
        const rights = chess.getCastlingRights(side === 'white' ? 'w' : 'b');
        const has = rights.k || rights.q;
        return verdict(has === can, has ? 'право на рокировку есть' : 'права на рокировку нет');
      },
    },
    line: { about: 'ходы moves возможны (проверяется сама линия)', run: () => good },
    check: { about: 'после moves королю стороны, которая ходит, объявлен шах', run: (_, chess) => verdict(chess.isCheck(), 'шаха нет') },
    mate: { about: 'после moves на доске мат', run: (_, chess) => verdict(chess.isCheckmate(), 'мата нет') },
    material: {
      about: 'за moves сторона side выиграла points очков материала (пешка 1, конь и слон 3, ладья 5, ферзь 9; минус, если отдала)',
      run: ({ side, points }, chess, base) => {
        const real = balance(chess, side) - balance(base, side);
        return verdict(real === Number(points), `на самом деле ${real}`);
      },
    },
    score: {
      about: 'оценка движка после moves: better white, black или equal; size: small (шансы 52–64%), clear (60–88%) или winning (от 80%)',
      run: async ({ better, size }, chess) => {
        const win = await winAt(chess.fen());
        if (better === 'equal') return verdict(win >= 40 && win <= 60, `шансы белых ${win}%`);
        const own = chance(win, better);
        const [low, high] = { small: [52, 64], clear: [60, 88], winning: [80, 100] }[size] ?? [52, 100];
        return verdict(own >= low && own <= high, `шансы белых ${win}%`);
      },
    },
    good_move: {
      about: 'san один из лучших ходов в позиции после moves',
      run: async ({ san }, chess) => {
        const { loss } = await compare(chess, san);
        return verdict(loss <= 4, `ход теряет ${Math.round(loss)}% шансов`);
      },
    },
    best_move: {
      about: 'san сильнейший ход в позиции после moves',
      run: async ({ san }, chess) => {
        const { best, loss } = await compare(chess, san);
        return verdict(loss <= 2, `сильнее ${best.san[0]}`);
      },
    },
    bad_move: {
      about: 'san в позиции после moves это ошибка: теряет не меньше 8% шансов',
      run: async ({ san }, chess) => {
        const { loss } = await compare(chess, san);
        return verdict(loss >= 8, `ход теряет только ${Math.round(Math.max(0, loss))}% шансов`);
      },
    },
    only_move: {
      about: 'san единственный хороший ход в позиции после moves: любой другой теряет не меньше 8% шансов',
      run: async ({ san }, chess) => {
        const side = turnOf(chess);
        const [first, second] = (await analyse({ fen: chess.fen(), depth, lines: 2 })).lines;
        if (bare(first.san[0]) !== bare(san)) return fail(`лучший ход ${first.san[0]}`);
        return verdict(!second || chance(first.win, side) - chance(second.win, side) >= 8, `почти не хуже ${second?.san[0]}`);
      },
    },
    offers: {
      about: 'после moves фигуру на square (или пешку) можно взять ходом san, и это жертва, а не размен на равную фигуру',
      run: ({ square, san }, chess) => {
        const move = chess.move(bare(san));
        if (!move.captured || move.to !== square) return fail(`${san} ничего не берёт на ${square}`);
        const back = chess.moves({ verbose: true }).some(({ to }) => to === square);
        return verdict(!back || VALUE[move.captured] > VALUE[move.piece], `это размен: на ${square} берут в ответ`);
      },
    },
    threat: {
      about: 'сторона, которая сейчас не ходит, грозит ходом san: если дать ей ещё один ход, она заметно выиграет',
      run: async ({ san }, chess) => {
        const other = passed(chess.fen());
        if (!other || chess.isCheck()) return fail('так угрозу не проверить: сначала нужно ответить на шах');
        const side = turnOf(new Chess(other));
        const now = chance(await winAt(chess.fen()), side);
        const then = chance(await winAt(other, [bare(san)]), side);
        return verdict(then - now >= 8, `этот ход прибавил бы только ${Math.round(then - now)}% шансов`);
      },
    },
    statistics: {
      about: 'в статистике ошибок ученика число name (поле из total или вид ошибки из patterns) равно value; filter тот же, что в player_statistics; most: true значит, что этот вид ошибки самый частый',
      /** It is about the player's history, not about the board. */
      anywhere: true,
      run: async ({ name, value, filter, most }) => {
        const { total, patterns } = await statistics.report(filter);
        const count = (kind) => patterns.find((pattern) => pattern.kind === kind)?.count;
        const real = Object.hasOwn(total, name) ? total[name] : count(name);
        if (real === undefined) return fail(`в статистике нет ${name}`);
        if (value === undefined && !most) return fail('нужно value или most');
        if (value !== undefined && Math.abs(real - Number(value)) > 0.05) return fail(`на самом деле ${real}`);
        return verdict(!most || patterns.every((pattern) => pattern.count <= real) && count(name) === real, 'это не самый частый вид ошибок');
      },
    },
    people: {
      about: 'san играют примерно share процентов людей в позиции после moves (можно band)',
      run: async ({ san, share, band }, chess) => {
        const { games, moves } = (await library()).position({ fen: chess.fen(), band });
        if (games < 10) return fail('партий слишком мало для статистики');
        const real = moves.find((move) => bare(move.san) === bare(san))?.share ?? 0;
        return verdict(Math.abs(real - Number(share)) <= 5, `на самом деле ${real}%`);
      },
    },
  };

  async function checkOne(claim, fens) {
    const kind = Object.hasOwn(kinds, claim?.kind) ? kinds[claim.kind] : null;
    if (!kind) return fail(`нет вида ${claim?.kind}`);
    if (kind.anywhere) {
      try {
        return kind.run(claim);
      } catch (error) {
        return fail(error.message);
      }
    }
    const back = Math.max(0, Math.trunc(Number(claim.back)) || 0);
    if (back >= fens.length) return fail(`назад можно не больше чем на ${fens.length - 1}`);
    const base = new Chess(fens[fens.length - 1 - back]);
    const chess = new Chess(base.fen());
    try {
      for (const san of splitMoves(claim.moves)) chess.move(san);
    } catch {
      return fail(`линия ${claim.moves} невозможна`);
    }
    try {
      return await kind.run(claim, chess, base);
    } catch (error) {
      return fail(error instanceof RequestError ? error.message : `не проверить: ${error.message}`);
    }
  }

  const check = (claims, fens) => Promise.all(claims.map(async (claim) => ({ claim, ...(await checkOne(claim, fens)) })));

  /**
   * Every line of the claims with the position at its end, for the one who reads the answer again:
   * an attack from the start of a line may be gone at its end, and a reply left out may be the best one.
   */
  async function evidence(sentences, fens, describe) {
    const lines = new Map();
    for (const { claims = [] } of sentences) {
      for (const { moves, san, back } of claims) {
        const from = fens[fens.length - 1 - (Number(back) || 0)] ?? fens[0];
        const line = [...splitMoves(moves), ...(san ? [san] : [])].map(bare);
        const key = `${from} ${line.join(' ')}`;
        if (line.length && lines.size < 8) lines.set(key, { from, line, back });
      }
    }
    const found = await Promise.all([...lines.values()].map(async ({ from, line, back }) => {
      const chess = new Chess(from);
      const steps = [];
      try {
        for (const move of line) {
          steps.push({ move, fen: chess.fen(), side: turnOf(chess) });
          chess.move(move);
        }
      } catch {
        return null;
      }
      const [end, ...costs] = await Promise.all([
        analyse({ fen: chess.fen(), depth: 14, lines: 2 }),
        // Quicker than a claim: this only points the reader at what to look at.
        ...steps.map(async ({ move, fen, side }) => {
          const { lines: top } = await analyse({ fen, depth: 12, lines: 3 });
          const best = top[0];
          const own = top.find(({ san }) => san[0] && bare(san[0]) === move) ?? (await analyse({ fen, depth: 12, moves: [move] })).lines[0];
          const loss = chance(best.win, side) - chance(own.win, side);
          return loss >= 8 ? `${move} теряет ${Math.round(loss)}%, лучше ${best.san[0]}` : null;
        }),
      ]);
      return {
        line: line.join(' '), ...(back ? { back } : {}), mistakes: costs.filter(Boolean), fen: chess.fen(), board: describe(chess.fen()),
        next: end.lines.map((item) => ({ line: item.san.slice(0, 6).join(' '), whiteWinChance: item.win })),
      };
    }));
    return found.filter(Boolean);
  }

  /** Moves and squares that the claims speak about. */
  function covered(claims) {
    const known = new Set();
    for (const { moves, san, from, to, square, behind } of claims) {
      for (const move of [...splitMoves(moves), san].filter(Boolean).map(bare)) {
        known.add(move);
        const squares = move.match(/[a-h][1-8]/g);
        if (squares) known.add(squares.at(-1));
      }
      for (const name of [from, to, square, behind]) if (name) known.add(name);
    }
    return known;
  }

  /** Whether a line of these claims ends with one side having given up more than it got. */
  const givesUp = (claims, fens) => claims.some(({ moves, san, back }) => {
    const from = fens[fens.length - 1 - (Number(back) || 0)];
    if (!from) return false;
    const chess = new Chess(from);
    const before = balance(chess, 'white');
    try {
      for (const move of [...splitMoves(moves), ...(san ? [san] : [])]) chess.move(bare(move));
    } catch {
      return false;
    }
    return Math.abs(balance(chess, 'white') - before) >= 2;
  });

  /** Squares named together with the piece that really stands there, as in «ферзь на e3». */
  function standing(text, fen) {
    if (!fen) return [];
    const chess = new Chess(fen);
    return [...text.matchAll(NAMED)].filter(([, name, square]) => chess.get(square)?.type === PIECE[name.toLowerCase()]).map(([, , square]) => square);
  }

  return {
    check,
    evidence,
    wordHelp: 'Некоторые слова требуют своего вида claim: «чаще всего», «главный вариант», «на практике» people или statistics; «сильнее всего», «лучший ход» best_move; «единственный» only_move; «перевес», «преимущество», «компенсация» score; «жертва», «отдаёт» offers или material; «связан» pinned.',
    kinds: Object.entries(kinds).map(([name, { about }]) => `${name}: ${about}`),
    names: Object.keys(kinds),
    /** What is wrong with each sentence, or nothing. `played` are the moves of the game itself. */
    async review(sentences, { fens, moves: played }) {
      const problems = [];
      for (const [index, sentence] of sentences.entries()) {
        const wrong = [];
        const claims = Array.isArray(sentence.claims) ? sentence.claims : [];
        const known = covered(claims);
        for (const san of played) known.add(bare(san));
        for (const square of standing(String(sentence.text ?? ''), fens.at(-1))) known.add(square);
        const loose = [...new Set(String(sentence.text ?? '').match(TOKEN) ?? [])].filter((token) => !known.has(token));
        if (loose.length) wrong.push(`${loose.join(', ')}: нет в claims этого предложения, поэтому не проверено`);
        if (!claims.length && !sentence.opinion) wrong.push('нет claims; если это мнение, поставьте opinion: true');
        if (!claims.length && NUMBER.test(sentence.text)) wrong.push('число без проверки');
        for (const [words, needed] of WORDS) {
          const said = words.exec(sentence.text);
          if (said && !claims.some(({ kind }) => needed.includes(kind)) && !(needed.includes('material') && givesUp(claims, fens))) wrong.push(`«${said[0]}» держится на claim ${needed.join(' или ')}, а его здесь нет`);
        }
        for (const { claim, ok, why } of await check(claims, fens)) if (!ok) wrong.push(`${JSON.stringify(claim)} неверно: ${why}`);
        if (wrong.length) problems.push({ index, text: sentence.text, wrong });
      }
      return problems;
    },
  };
}
