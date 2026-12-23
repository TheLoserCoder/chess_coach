import { Search } from 'lucide-react';
import { useEffect, useState } from 'react';
import { createTree, goTo, playMove, type GameTree } from '../lib/tree';
import { api, type LibraryGame } from './api';
import { Choice, Empty, Row } from './kit';
import { go } from './router';
import { newGameId, save } from './storage';

const PAGE = 30;
const levels = [['', 'Любой'], ['0', '<1300'], ['1', '1300+'], ['2', '1700+'], ['3', '2100+']] as const;
const winners = [['', 'Все'], ['white', 'Белые'], ['black', 'Чёрные']] as const;
const results: Record<string, string> = { '1-0': '1–0', '0-1': '0–1', '1/2-1/2': '½–½' };

function treeOf(moves: string): GameTree {
  let tree = createTree();
  for (const san of moves.split(' ')) tree = playMove(tree, san) ?? tree;
  return goTo(tree, tree.root);
}

/** Games of other people from the offline base, found by opening. */
export function Collection() {
  const [query, setQuery] = useState('');
  const [names, setNames] = useState<string[]>([]);
  const [opening, setOpening] = useState('');
  const [band, setBand] = useState<(typeof levels)[number][0]>('');
  const [winner, setWinner] = useState<(typeof winners)[number][0]>('');
  const [games, setGames] = useState<LibraryGame[]>();
  const [more, setMore] = useState(false);
  const [error, setError] = useState('');

  // The list of openings follows the typing after a short pause.
  useEffect(() => {
    const text = query.trim();
    if (text.length < 2 || text === opening) return setNames([]);
    let current = true;
    const timer = setTimeout(() => {
      api.openings(text).then((list) => current && setNames([...new Set(list.map((item) => item.name))]), (reason) => current && setError(reason.message));
    }, 200);
    return () => {
      current = false;
      clearTimeout(timer);
    };
  }, [query, opening]);

  const load = async (offset: number) => {
    const list = await api.libraryGames({ opening, band, winner, limit: String(PAGE), offset: String(offset) });
    setMore(list.length === PAGE);
    return list;
  };
  useEffect(() => {
    let current = true;
    setGames(undefined);
    load(0).then((list) => current && setGames(list), (reason) => current && setError(reason.message));
    return () => {
      current = false;
    };
    // `load` depends only on these three.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [opening, band, winner]);

  const choose = (name: string) => {
    setOpening(name);
    setQuery(name);
    setNames([]);
  };
  const open = (game: LibraryGame) => {
    newGameId();
    save('tree', treeOf(game.moves));
    go('#/play');
  };

  return (
    <main className="page">
      <header className="page-header">
        <h1>Библиотека партий</h1>
        <a className="button" href="#/games">Мои партии</a>
      </header>
      {error && <p className="error" role="alert">{error}</p>}
      <section>
        <form className="search" role="search" onSubmit={(event) => { event.preventDefault(); choose(names[0] ?? query.trim()); }}>
          <Search size={20} strokeWidth={1.75} />
          <input
            type="search"
            aria-label="Дебют"
            placeholder="Дебют по-английски или код: London, Danish Gambit, C57"
            value={query}
            onChange={(event) => {
              setQuery(event.target.value);
              if (!event.target.value) setOpening('');
            }}
          />
        </form>
        {names.length > 0 && (
          <div className="filters" role="group" aria-label="Найденные дебюты">
            {names.map((name) => <button key={name} className="chip" onClick={() => choose(name)}>{name}</button>)}
          </div>
        )}
        <div className="filters">
          <Choice label="Рейтинг" value={band} options={levels} onChange={setBand} />
          <Choice label="Кто победил" value={winner} options={winners} onChange={setWinner} />
        </div>
      </section>
      {games?.length === 0 && <Empty text="Таких партий в базе нет." />}
      {games && games.length > 0 && (
        <ul className="rows small">
          {games.map((game) => (
            <Row
              key={game.id}
              onOpen={() => open(game)}
              title={game.opening}
              media={<i className={`side ${game.result === '1-0' ? 'white' : game.result === '0-1' ? 'black' : ''}`} />}
              aside={
                <>
                  <span className="muted num date">{game.white} – {game.black}</span>
                  <span className="muted num wide-only date">{Math.ceil(game.plies / 2)} ходов</span>
                  <span className="count">{results[game.result] ?? game.result}</span>
                </>
              }
            />
          ))}
        </ul>
      )}
      {games && more && <button onClick={() => load(games.length).then((list) => setGames([...games, ...list]), (reason) => setError(reason.message))}>Показать ещё</button>}
      <p className="muted">Партии игроков Lichess за сентябрь 2025, лицензия CC0. Имён в базе нет, только рейтинги.</p>
    </main>
  );
}
