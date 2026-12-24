import { Search } from 'lucide-react';
import { useEffect, useState } from 'react';
import { createTree, goTo, playMove, type GameTree } from '../lib/tree';
import { api, type LibraryGame } from './api';
import { BoneRows, usualRows } from './bones';
import { Choice, Empty, Row } from './kit';
import { go } from './router';
import { newGameId, save } from './storage';
import { useLoaded } from './useLoaded';

const PAGE = 30;
const levels = [['', 'Любой'], ['0', '<1300'], ['1', '1300+'], ['2', '1700+'], ['3', '2100+']] as const;
const winners = [['', 'Все'], ['white', 'Белые'], ['black', 'Чёрные']] as const;
const results: Record<string, string> = { '1-0': '1–0', '0-1': '0–1', '1/2-1/2': '½–½' };

function treeOf(moves: string): GameTree {
  let tree = createTree();
  for (const san of moves.split(' ')) tree = playMove(tree, san) ?? tree;
  return goTo(tree, tree.root);
}

interface FamousGame {
  title?: string;
  white: string;
  black: string;
  year: number | null;
  result: string;
  moves: string;
}

function open(moves: string) {
  newGameId();
  save('tree', treeOf(moves));
  go('#/play');
}

const dot = (result: string) => <i className={`side ${result === '1-0' ? 'white' : result === '0-1' ? 'black' : ''}`} />;

export function Collection() {
  const [source, setSource] = useState<'famous' | 'lichess'>('famous');
  return (
    <main className="page">
      <header className="page-header">
        <h1>Библиотека</h1>
        <a className="button" href="#/games">Мои партии</a>
      </header>
      <div className="filters">
        <Choice label="Какие партии" value={source} options={[['famous', 'Памятные'], ['lichess', 'База Lichess']]} onChange={setSource} />
      </div>
      {source === 'famous' ? <Famous /> : <Lichess />}
    </main>
  );
}

/** Games worth knowing: attacks and sacrifices of great players. */
function Famous() {
  const { data: games } = useLoaded('famous', async () => (await import('../../content/famous.json')).default as FamousGame[]);
  const [query, setQuery] = useState('');
  const text = query.trim().toLowerCase();
  const shown = games?.filter((game) => [game.title, game.white, game.black, game.year].join(' ').toLowerCase().includes(text));
  return (
    <>
      <div className="search">
        <Search size={20} strokeWidth={1.75} />
        <input type="search" aria-label="Игрок" placeholder="Игрок: Таль, Нежметдинов, Морфи" value={query} onChange={(event) => setQuery(event.target.value)} />
      </div>
      {shown?.length === 0 && <Empty text="Такой партии здесь пока нет." />}
      {!shown && <BoneRows className="small wrap" rows={usualRows(PAGE)} />}
      {shown && <ul className="rows small wrap">
        {shown.map((game) => (
          <Row
            key={game.moves}
            onOpen={() => open(game.moves)}
            media={dot(game.result)}
            title={`${game.white} – ${game.black}`}
            aside={
              <>
                {game.title && <span className="muted wide-only">{game.title}</span>}
                <span className="muted num year">{game.year}</span>
                <span className="count">{results[game.result] ?? game.result}</span>
              </>
            }
          />
        ))}
      </ul>}
    </>
  );
}

/** Games of ordinary people from the offline base, found by opening. */
function Lichess() {
  const [query, setQuery] = useState('');
  const [names, setNames] = useState<string[]>([]);
  const [opening, setOpening] = useState('');
  const [band, setBand] = useState<(typeof levels)[number][0]>('');
  const [winner, setWinner] = useState<(typeof winners)[number][0]>('');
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

  const key = `library ${band} ${winner} ${opening}`;
  const load = (offset: number) => api.libraryGames({ opening, band, winner, limit: String(PAGE), offset: String(offset) });
  const { data: first, stale, error: noGames } = useLoaded(key, () => load(0));
  /** What «Показать ещё» has added to the first page of this search. */
  const [added, setAdded] = useState<{ key: string; list: LibraryGame[] }>({ key, list: [] });
  const rest = added.key === key ? added.list : [];
  const games = first && [...first, ...rest];
  const more = !!games?.length && games.length % PAGE === 0 && !stale;

  const choose = (name: string) => {
    setOpening(name);
    setQuery(name);
    setNames([]);
  };
  return (
    <>
      {(error || noGames) && <p className="error" role="alert">{error || noGames}</p>}
      <section className="stack">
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
            {names.map((name) => <button key={name} className="chip" title={name} onClick={() => choose(name)}><span className="crop">{name.split(/: |, /).slice(-2).join(', ')}</span></button>)}
          </div>
        )}
        <div className="filters">
          <Choice label="Рейтинг" value={band} options={levels} onChange={setBand} />
          <Choice label="Кто победил" value={winner} options={winners} onChange={setWinner} />
        </div>
      </section>
      {!games && <BoneRows className="small wrap" rows={usualRows(PAGE)} />}
      {games?.length === 0 && <Empty text="Таких партий в базе нет." />}
      {games && games.length > 0 && (
        <ul className={`rows small wrap${stale ? ' stale-list' : ''}`}>
          {games.map((game) => (
            <Row
              key={game.id}
              onOpen={() => open(game.moves)}
              title={game.opening}
              media={dot(game.result)}
              aside={
                <>
                  <span className="muted num wide-only date">{game.white} – {game.black}</span>
                  <span className="muted num wide-only date">{Math.ceil(game.plies / 2)} ходов</span>
                  <span className="count">{results[game.result] ?? game.result}</span>
                </>
              }
            />
          ))}
        </ul>
      )}
      {games && more && <button onClick={() => load(games.length).then((list) => setAdded({ key, list: [...rest, ...list] }), (reason) => setError(reason.message))}>Показать ещё</button>}
      <p className="muted">Партии игроков Lichess за сентябрь 2025, лицензия CC0. Имён в базе нет, только рейтинги.</p>
    </>
  );
}
