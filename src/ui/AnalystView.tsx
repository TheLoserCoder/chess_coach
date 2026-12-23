import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { readGames } from '../lib/games';
import type { MistakeKind } from '../lib/mistakes';
import { buildReport, ENOUGH_GAMES, type MoveRow, type Report } from '../lib/report';
import { figurine } from '../lib/uci';
import { advice, phaseNames } from './advice';
import { analyst } from './analyst';
import { api } from './api';
import { Board } from './Board';
import { Training } from './Training';

const number = (value: number) => value.toFixed(1).replace('.', ',');

export function AnalystView() {
  const [report, setReport] = useState<Report | null>(null);
  const [progress, setProgress] = useState({ total: 0, done: 0 });
  const [training, setTraining] = useState<{ kind?: MistakeKind } | null>(null);
  const [error, setError] = useState('');

  const refresh = useCallback(async () => {
    try {
      const [rows, state] = await Promise.all([api.moves(), api.progress()]);
      setReport(buildReport(rows));
      setProgress(state);
      setError('');
    } catch (reason) {
      setError((reason as Error).message);
    }
  }, []);

  useEffect(() => {
    void refresh();
    return analyst.subscribe(() => void refresh());
  }, [refresh]);

  if (training) {
    return (
      <Training
        kind={training.kind}
        onClose={() => {
          setTraining(null);
          void refresh();
        }}
      />
    );
  }

  return (
    <div className="analyst">
      <section>
        <h1>Ваши типовые ошибки</h1>
        {error && <p className="error" role="alert">{error}</p>}
        {report && report.moves === 0 && (
          <p>Пока нет данных. Загрузите свои партии или сыграйте на доске против Maia-3: я разберу каждый ваш ход.</p>
        )}
        {report && report.moves > 0 && (
          <p>
            Партий: {report.games}, ваших ходов: {report.moves}, ошибок: {report.mistakes}.
            {report.games < ENOUGH_GAMES && ` Выводы станут надёжнее примерно с ${ENOUGH_GAMES} партий.`}
          </p>
        )}
        {progress.done < progress.total && (
          <p className="muted" role="status">
            Разбираю в фоне: {progress.done} из {progress.total} ходов. Держите тренажёр открытым.
          </p>
        )}
        {report && report.mistakes > 0 && (
          <button className="primary" onClick={() => setTraining({})}>Решать свои ошибки</button>
        )}
      </section>

      {report && report.patterns.length > 0 && (
        <section>
          <h2>Что исправлять в первую очередь</h2>
          {report.patterns.map((pattern) => (
            <article key={pattern.kind}>
              <h3>{advice[pattern.kind].title}</h3>
              <p className="muted">
                Всего: {pattern.count}.
                {report.games >= ENOUGH_GAMES &&
                  ` На 100 ходов раньше было ${number(pattern.before)}, теперь ${number(pattern.now)}.`}
              </p>
              <p>{advice[pattern.kind].tip}</p>
              <div className="examples">
                {pattern.examples.map((row) => (
                  <Example key={row.id} row={row} />
                ))}
              </div>
              <button onClick={() => setTraining({ kind: pattern.kind })}>Тренировать это</button>
            </article>
          ))}
        </section>
      )}

      {report && report.habits.length > 0 && (
        <section>
          <h2>Повторяете один и тот же ход</h2>
          <div className="examples">
            {report.habits.map((habit) => (
              <Example key={habit.example.id} row={habit.example} times={habit.count} />
            ))}
          </div>
        </section>
      )}

      {report && report.mistakes > 0 && (
        <section>
          <h2>Где ошибаетесь чаще</h2>
          <table>
            <thead>
              <tr><th>Часть партии</th><th>Ваших ходов</th><th>Ошибок на 100 ходов</th></tr>
            </thead>
            <tbody>
              {report.phases.map((row) => (
                <tr key={row.phase}>
                  <td>{phaseNames[row.phase]}</td>
                  <td>{row.moves}</td>
                  <td>{row.moves ? number(row.rate) : 'нет ходов'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      )}

      <AddGames onAdded={refresh} />
    </div>
  );
}

const nothing = () => {};

function Example({ row, times }: { row: MoveRow; times?: number }) {
  return (
    <figure>
      <Board
        fen={row.fen}
        check={false}
        orientation={row.fen.split(' ')[1] === 'w' ? 'white' : 'black'}
        shapes={[
          { orig: row.uci.slice(0, 2) as never, dest: row.uci.slice(2, 4) as never, brush: 'red' },
          { orig: row.best.slice(0, 2) as never, dest: row.best.slice(2, 4) as never, brush: 'green' },
        ]}
        onMove={nothing}
        locked
      />
      <figcaption>
        {times && <strong>Таких ошибок: {times}. </strong>}
        Вы сыграли {figurine(row.san)}. Сильнее {figurine(row.bestLine)}.
      </figcaption>
    </figure>
  );
}

function AddGames({ onAdded }: { onAdded: () => void }) {
  const [nick, setNick] = useState(() => localStorage.getItem('nick') ?? '');
  const [site, setSite] = useState('chess.com');
  const [text, setText] = useState('');
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setBusy(true);
    setMessage('Загружаю партии…');
    try {
      localStorage.setItem('nick', nick);
      const pgn = text.trim() || (await api.fetchGames(site, nick.trim(), 50)).pgn;
      const { games, skipped } = readGames(pgn, nick);
      let added = 0;
      for (const { game, moves } of games) if ((await api.addGame(game, moves)).added) added++;
      setText('');
      setMessage(
        games.length
          ? `Новых партий: ${added}. Уже были: ${games.length - added}. Пропущено: ${skipped}.`
          : `Не нашёл партий игрока ${nick}. Проверьте ник и сайт.`,
      );
      void analyst.wake();
      onAdded();
    } catch (reason) {
      setMessage((reason as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <section>
      <h2>Добавить мои партии</h2>
      <form onSubmit={submit}>
        <label>
          Ваш ник
          <input value={nick} onChange={(e) => setNick(e.target.value)} required autoComplete="off" />
        </label>
        <label>
          Сайт
          <select value={site} onChange={(e) => setSite(e.target.value)}>
            <option value="chess.com">Chess.com</option>
            <option value="lichess">Lichess</option>
          </select>
        </label>
        <label htmlFor="games-text">Или вставьте партии в PGN, можно сразу много:</label>
        <textarea id="games-text" rows={4} value={text} onChange={(e) => setText(e.target.value)} />
        <button type="submit" disabled={busy}>{text.trim() ? 'Добавить из текста' : 'Загрузить последние 50'}</button>
        {message && <p role="status">{message}</p>}
      </form>
    </section>
  );
}
