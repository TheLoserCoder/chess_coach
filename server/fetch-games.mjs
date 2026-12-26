// Loads the latest public games of a player. Needs the internet; everything else works without it.
const headers = { 'User-Agent': 'chess-coach (personal trainer)' };

async function get(url, accept) {
  const response = await fetch(url, { headers: { ...headers, Accept: accept }, signal: AbortSignal.timeout(60_000) });
  if (response.status === 404) throw new Error('Игрок не найден');
  if (response.status === 429) throw new Error('Сайт просит подождать, попробуйте через минуту');
  if (!response.ok) throw new Error(`Сайт ответил ${response.status}`);
  return response;
}

async function chessCom(nick, max) {
  const base = `https://api.chess.com/pub/player/${encodeURIComponent(nick.toLowerCase())}/games/archives`;
  const { archives } = await (await get(base, 'application/json')).json();
  const games = [];
  for (const url of archives.reverse()) {
    if (new URL(url).hostname !== 'api.chess.com') continue;
    const month = await (await get(url, 'application/json')).json();
    games.push(...month.games.filter((game) => game.rules === 'chess' && game.pgn).reverse());
    if (games.length >= max) break;
  }
  return games.slice(0, max).map((game) => game.pgn).join('\n\n');
}

async function lichess(nick, max) {
  const url = `https://lichess.org/api/games/user/${encodeURIComponent(nick)}?max=${max}&perfType=ultraBullet,bullet,blitz,rapid,classical,correspondence`;
  return (await get(url, 'application/x-chess-pgn')).text();
}

/** The latest games as one PGN text. */
export async function fetchGames({ site, nick, max = 50 }) {
  if (!['chess.com', 'lichess'].includes(site)) throw new Error('site: chess.com или lichess');
  if (!/^[\w-]{2,30}$/.test(nick ?? '')) throw new Error('Проверьте ник');
  const limit = Math.min(200, Math.max(1, Number(max) || 50));
  return site === 'lichess' ? lichess(nick, limit) : chessCom(nick, limit);
}
