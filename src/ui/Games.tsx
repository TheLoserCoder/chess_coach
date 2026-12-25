import { useEffect, useState, type FormEvent } from 'react';
import { readGames } from '../lib/games';
import { rebuildGame } from '../lib/rebuild';
import { api, type StoredGame } from './api';
import { BoneEmpty, BoneRows, usualRows } from './bones';
import { Choice, Empty, Row } from './kit';
import { go, href } from './router';
import { loadNick, newGameId, save } from './storage';
import { useLoaded, useShape } from './useLoaded';

const sites = [['chess.com', 'Chess.com'], ['lichess', 'Lichess'], ['pgn', 'PGN']] as const;
const day = (iso: string) => new Date(iso).toLocaleDateString('ru', { day: 'numeric', month: 'short', year: 'numeric' });

function resultOf(game: StoredGame): readonly [string, string] {
  if (game.result === '1/2-1/2') return ['½', 'muted'];
  if (game.result !== '1-0' && game.result !== '0-1') return ['…', 'muted'];
  return (game.result === '1-0') === (game.side === 'white') ? ['1', 'good'] : ['0', 'bad'];
}

export function GameRow({ game, date }: { game: StoredGame; date: string }) {
  const [result, tone] = resultOf(game);
  return (
    <Row
      href={href('games', game.id)}
      media={<i className={`side ${game.side}`} role="img" aria-label={game.side === 'white' ? 'Белыми' : 'Чёрными'} />}
      title={game.opponent}
      aside={
        <>
          {game.clock && <span className="muted count-text">{game.clock}</span>}
          <span className={`num ${game.mistakes ? 'bad' : 'muted'}`} title="Ошибок в партии">{game.pending ? '…' : game.mistakes}</span>
          <span className="muted date">{date}</span>
          <b className={`count ${tone}`}>{result}</b>
        </>
      }
    />
  );
}

const NO_GAMES = 'Партий пока нет. Загрузите свои или сыграйте с Maia.';

export function Games({ id }: { id?: string }) {
  const { data: games, error: noGames, refresh } = useLoaded('games', api.games);
  const rows = useShape('games', games && Math.min(games.length, 50), 12);
  const [shown, setShown] = useState(50);
  const [error, setError] = useState('');

  // An address with a game opens it on the board.
  useEffect(() => {
    if (!id) return;
    api.gameMoves(id).then((moves) => {
      if (!moves.length) throw new Error('Такой партии нет в базе');
      newGameId();
      save('tree', rebuildGame(moves));
      go('#/play');
    }).catch((reason) => setError(reason.message));
  }, [id]);

  return (
    <main className="page">
      <header className="page-header">
        <h1>Мои партии</h1>
        <a className="button" href="#/library">Библиотека</a>
      </header>
      {(error || noGames) && <p className="error" role="alert">{error || noGames}</p>}
      <AddGames onAdded={refresh} />
      {!games && (rows ? <BoneRows className="small" rows={usualRows(rows)} /> : <BoneEmpty text={NO_GAMES} action />)}
      {games?.length === 0 && <Empty text={NO_GAMES} action={<a className="button" href="#/">Сыграть с Maia</a>} />}
      {games && games.length > 0 && (
        <ul className="rows small">
          {games.slice(0, shown).map((game) => <GameRow key={game.id} game={game} date={day(game.playedAt)} />)}
        </ul>
      )}
      {games && games.length > shown && <button onClick={() => setShown((n) => n + 50)}>Показать ещё</button>}
    </main>
  );
}

function AddGames({ onAdded }: { onAdded: () => void }) {
  const [nick, setNick] = useState(loadNick);
  const [site, setSite] = useState<(typeof sites)[number][0]>('chess.com');
  const [text, setText] = useState('');
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setBusy(true);
    setMessage('Загружаю…');
    try {
      save('nick', nick);
      const pgn = site === 'pgn' ? text : (await api.fetchGames(site, nick.trim(), 50)).pgn;
      const { games, skipped } = readGames(pgn, nick);
      let added = 0;
      for (const { game, moves } of games) if ((await api.addGame(game, moves)).added) added++;
      setText('');
      setMessage(
        games.length
          ? `Новых: ${added}. Уже были: ${games.length - added}. Пропущено: ${skipped}.`
          : `Партий игрока ${nick} не нашлось. Проверьте ник и сайт.`,
      );
      onAdded();
    } catch (reason) {
      setMessage((reason as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <form className="add-games" onSubmit={submit}>
      <Choice label="Откуда" value={site} options={sites} onChange={setSite} />
      <input aria-label="Ваш ник" placeholder="Ваш ник" value={nick} onChange={(e) => setNick(e.target.value)} required autoComplete="off" />
      <button className="primary" type="submit" disabled={busy}>{site === 'pgn' ? 'Добавить' : 'Загрузить партии'}</button>
      {site === 'pgn' && <textarea aria-label="Партии в PGN" placeholder="Вставьте партии, можно сразу много" rows={5} value={text} onChange={(e) => setText(e.target.value)} required />}
      <p role="status" className="muted">{message || (site === 'pgn' ? '' : 'Последние 50 партий')}</p>
    </form>
  );
}
