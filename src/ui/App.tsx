import { BookOpen, ChartNoAxesColumn, ChessKnight, FlaskConical, House, Layers, LibraryBig, Settings as Gear, Volume2, VolumeX } from 'lucide-react';
import { useCallback, useEffect, useLayoutEffect, useState } from 'react';
import { analyst } from './analyst';
import { Collection } from './Collection';
import { Games } from './Games';
import { IconButton } from './kit';
import { Lessons } from './Lessons';
import { applyLook, ArrowContext } from './look';
import { Match } from './Match';
import { Play } from './Play';
import { Puzzle } from './Puzzle';
import { useRoute } from './router';
import { Sandbox } from './Sandbox';
import { SettingsWindow } from './SettingsWindow';
import { tuneSound } from './sound';
import { Stats } from './Stats';
import { loadSettings, save, type Settings } from './storage';
import { Today } from './Today';
import { Training } from './Training';

const sections = [
  ['', 'Главная', House],
  ['lessons', 'Уроки', BookOpen],
  ['play', 'Игра', ChessKnight],
  ['sandbox', 'Песочница', FlaskConical],
  ['games', 'Партии', Layers],
  ['library', 'Библиотека', LibraryBig],
  ['stats', 'Ошибки', ChartNoAxesColumn],
] as const;

export function App() {
  const { path, query } = useRoute();
  const [settings, setSettings] = useState(loadSettings);
  const [tuning, setTuning] = useState(false);
  const change = useCallback((part: Partial<Settings>) => setSettings((all) => ({ ...all, ...part })), []);
  useEffect(() => save('settings', settings), [settings]);
  useLayoutEffect(() => applyLook(settings.look), [settings.look]);
  useLayoutEffect(() => tuneSound(settings), [settings]);
  useEffect(() => void analyst.wake(), []);

  const section = path[0] ?? '';
  const view = () => {
    switch (section) {
      case 'lessons': return <Lessons path={path.slice(1)} query={query} settings={settings} change={change} />;
      case 'play': return <Play settings={settings} change={change} fen={query.get('fen') ?? undefined} />;
      case 'match': return <Match settings={settings} change={change} />;
      case 'puzzle': return <Puzzle key={path[1]} from={path[1]} side={query.get('side') ?? undefined} />;
      case 'sandbox': return <Sandbox settings={settings} change={change} />;
      case 'library': return <Collection />;
      case 'games': return <Games id={path[1]} />;
      case 'stats': return <Stats kind={path[1]} />;
      case 'train': return <Training key={path[1]} kind={path[1]} />;
      default: return <Today settings={settings} change={change} />;
    }
  };
  return (
    <ArrowContext value={settings.look.arrows}>
      <div className="app">
        <nav aria-label="Разделы">
          {sections.map(([key, name, Icon]) => (
            // On a phone the library is reached from «Партии».
            <a key={key} className={key === 'library' ? 'wide-only' : undefined} href={`#/${key}`} title={name} aria-current={section === key || (key === 'stats' && section === 'train') || (key === 'play' && section === 'match') || (key === '' && section === 'puzzle') ? 'page' : undefined}>
              <Icon size={22} strokeWidth={1.75} />
              <span>{name}</span>
            </a>
          ))}
          <span className="gap" />
          <IconButton
            icon={settings.muted ? VolumeX : Volume2}
            label={settings.muted ? 'Включить звук' : 'Выключить звук'}
            onClick={() => change({ muted: !settings.muted })}
          />
          <IconButton className="gear" icon={Gear} label="Настройки" onClick={() => setTuning(true)} />
        </nav>
        {view()}
        {tuning && <SettingsWindow settings={settings} change={change} close={() => setTuning(false)} />}
      </div>
    </ArrowContext>
  );
}
