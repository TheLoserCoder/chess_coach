import { useEffect, useState } from 'react';
import { analyst } from './analyst';
import { AnalystView } from './AnalystView';
import { Sandbox } from './Sandbox';

const views = [
  ['board', 'Доска'],
  ['analyst', 'Аналитик'],
] as const;

export function App() {
  const [view, setView] = useState<(typeof views)[number][0]>('board');
  useEffect(() => void analyst.wake(), []);
  return (
    <>
      <nav aria-label="Разделы">
        {views.map(([key, name]) => (
          <button key={key} aria-current={view === key ? 'page' : undefined} onClick={() => setView(key)}>
            {name}
          </button>
        ))}
      </nav>
      {view === 'board' ? <Sandbox /> : <AnalystView />}
    </>
  );
}
