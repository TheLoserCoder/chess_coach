// Games as text: splits files with many games, finds the player's side and puts a stored game back together.
import { Chess } from 'chess.js';
import { playUci, RequestError } from './chess.mjs';
import { positionKey } from './judge.mjs';

/** Splits a file with many games into single PGNs. */
export const splitPgn = (text) =>
  String(text ?? '').replace(/\r\n?/g, '\n').split(/\n(?=\[Event )/).map((game) => game.trim()).filter(Boolean);

function hash(text) {
  let value = 0xcbf29ce484222325n;
  for (const char of text) value = BigInt.asUintN(64, (value ^ BigInt(char.codePointAt(0))) * 0x100000001b3n);
  return value.toString(16);
}

/**
 * Finds the player in every game and collects that side's moves. `skipped` counts games without this player,
 * chess variants and unreadable games.
 */
export function readGames(text, nick) {
  const result = { games: [], skipped: 0 };
  const name = String(nick ?? '').trim().toLowerCase();
  for (const pgn of splitPgn(text)) {
    const chess = new Chess();
    try {
      chess.loadPgn(pgn);
    } catch {
      result.skipped++;
      continue;
    }
    const headers = chess.getHeaders();
    const side = headers.White?.toLowerCase() === name ? 'white' : headers.Black?.toLowerCase() === name ? 'black' : null;
    const variant = headers.Variant && headers.Variant !== 'Standard';
    const history = chess.history({ verbose: true });
    if (!side || variant || !history.length) {
      result.skipped++;
      continue;
    }
    const date = (headers.UTCDate ?? headers.Date ?? '').replaceAll('.', '-');
    const link = headers.Link ?? (/^https?:/.test(headers.Site ?? '') ? headers.Site : null);
    result.games.push({
      game: {
        id: link ?? hash(`${headers.White}|${headers.Black}|${date}|${headers.UTCTime ?? ''}|${history.map((m) => m.san).join(' ')}`),
        source: 'import',
        playedAt: /^\d{4}-\d\d-\d\d$/.test(date) ? `${date}T${headers.UTCTime ?? '00:00:00'}Z` : new Date().toISOString(),
        side,
        opponent: (side === 'white' ? headers.Black : headers.White) ?? '',
        result: headers.Result ?? '*',
      },
      moves: history
        .filter((move) => (move.color === 'w') === (side === 'white'))
        .map((move) => ({ fen: move.before, uci: move.lan, san: move.san, after: move.after, assisted: false })),
    });
  }
  return result;
}

/** One game with all its moves. */
export function readPgn(text) {
  const games = splitPgn(text);
  if (games.length !== 1) throw new RequestError(games.length ? 'В pgn несколько партий, пришлите одну' : 'Нужно поле pgn');
  const chess = new Chess();
  try {
    chess.loadPgn(games[0]);
  } catch (error) {
    throw new RequestError(`PGN не читается: ${error.message}`);
  }
  const { White: white, Black: black, Date: date, Result: result } = chess.getHeaders();
  return { game: { white, black, date, result }, moves: chess.history({ verbose: true }) };
}

/**
 * Puts a game together from the player's own moves: the opponent's move is the one that leads to the next
 * stored position. `whole` is false when the moves part after a takeback; the part before it is a real game.
 */
export function joinMoves(own) {
  const chess = new Chess();
  const first = own[0] && positionKey(own[0].fen);
  const usual = positionKey(chess.fen()) === first || chess.moves({ verbose: true }).some((move) => positionKey(move.after) === first);
  if (first && !usual) chess.load(own[0].fen);
  let whole = true;
  for (const { fen, uci } of own) {
    const target = positionKey(fen);
    if (positionKey(chess.fen()) !== target) {
      const link = chess.moves({ verbose: true }).find((move) => positionKey(move.after) === target);
      if (!link) {
        whole = false;
        break;
      }
      chess.move(link.san);
    }
    playUci(chess, uci);
  }
  return { moves: chess.history({ verbose: true }), whole };
}
