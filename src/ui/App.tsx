import { ArrowLeft, ArrowRight, Bookmark, BookOpen, ChartNoAxesColumn, ChessKnight, FlaskConical, House, Layers, LibraryBig, Settings as Gear, Volume2, VolumeX } from 'lucide-react';
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { readLine } from '../lib/line';
import { Bookmarks } from './Bookmarks';
import { Collection } from './Collection';
import { Games } from './Games';
import { IconButton } from './kit';
import { Lessons } from './Lessons';
import { applyLook, ArrowContext } from './look';
import { Match } from './Match';
import { Play } from './Play';
import { Programme } from './Programme';
import { Puzzle } from './Puzzle';
import { closeSettings, goBack, goForward, openSettings, useRoute, useSettingsOpen, useTravel, useVisit } from './router';
import { Repetition } from './Repetition';
import { Sandbox } from './Sandbox';
import { SettingsWindow } from './SettingsWindow';
import { tuneSound } from './sound';
import { Stats } from './Stats';
import { loadSettings, save, type Settings } from './storage';
import { applyTheme } from './themes';
import { Tip } from './Tip';
import { Today } from './Today';
import { Training } from './Training';
import { useScrollBack } from './useScrollBack';

const sections = [
  ['', 'Главная', House],
  ['lessons', 'Уроки', BookOpen],
  ['play', 'Игра', ChessKnight],
  ['sandbox', 'Лаборатория', FlaskConical],
  ['games', 'Партии', Layers],
  ['library', 'Библиотека', LibraryBig],
  ['bookmarks', 'Закладки', Bookmark],
  ['stats', 'Ошибки', ChartNoAxesColumn],
] as const;

export function App() {
  const { path, query } = useRoute();
  const [settings, setSettings] = useState(loadSettings);
  const tuning = useSettingsOpen();
  const travel = useTravel();
  const visit = useVisit();
  const change = useCallback((part: Partial<Settings>) => setSettings((all) => ({ ...all, ...part })), []);
  const screen = useRef<HTMLDivElement>(null);
  useScrollBack(screen, visit);
  useEffect(() => save('settings', settings), [settings]);
  useLayoutEffect(() => applyLook(settings.look), [settings.look]);
  useLayoutEffect(() => applyTheme(settings.theme), [settings.theme]);
  useLayoutEffect(() => tuneSound(settings), [settings]);

  const section = path[0] ?? '';
  const view = () => {
    switch (section) {
      case 'lessons': return <Lessons path={path.slice(1)} query={query} settings={settings} change={change} />;
      case 'play': return <Play settings={settings} change={change} fen={query.get('fen') ?? undefined} review={query.has('review')} />;
      case 'match': return <Match settings={settings} change={change} />;
      case 'puzzle': return <Puzzle key={`${visit} ${path[1]} ${query.get('day')} ${query.get('theme')} ${query.has('hard')} ${query.has('climb')}`} visit={visit} from={path[1]} side={query.get('side') ?? undefined} day={query.get('day')} theme={query.get('theme') ?? undefined} hard={query.has('hard')} climb={query.has('climb')} />;
      case 'days': return <Programme />;
      case 'sandbox': return <Sandbox key={visit} visit={visit} line={readLine(query)} side={query.get('side') === 'black' ? 'black' : 'white'} settings={settings} change={change} />;
      case 'bookmarks': return <Bookmarks query={query} />;
      case 'library': return <Collection />;
      case 'games': return <Games id={path[1]} />;
      case 'repeat': return <Repetition key={path[1]} kind={path[1]} settings={settings} change={change} />;
      case 'stats': return <Stats view={path[1]} query={query} />;
      case 'train': return <Training key={`${path[1]} ${query.get('day')}`} kind={path[1]} day={query.get('day')} />;
      default: return <Today settings={settings} change={change} />;
    }
  };
  return (
    <ArrowContext value={settings.look.arrows}>
      <div className="app">
        <header className="top">
          <div className="travel">
            <IconButton icon={ArrowLeft} label="Предыдущая страница" onClick={goBack} disabled={!travel.back} />
            <IconButton icon={ArrowRight} label="Следующая страница" onClick={goForward} disabled={!travel.forward} />
          </div>
          <nav aria-label="Разделы">
            {sections.map(([key, name, Icon]) => {
              const now = (section === key && !(key && query.has('day'))) || (key === 'stats' && section === 'train' && !query.has('day')) || (key === 'play' && section === 'match') || (key === '' && (section === 'puzzle' || section === 'repeat' || section === 'days' || query.has('day')));
              return (
                // On a phone the library is reached from «Партии», the bookmarks from «Уроки».
                <a
                  key={key}
                  className={key === 'library' || key === 'bookmarks' ? 'wide-only' : undefined}
                  href={`#/${key}`}
                  aria-label={name}
                  data-tip={name}
                  aria-current={now ? 'page' : undefined}
                  onClick={(event) => {
                    // A link to the address that is already open makes no step.
                    if (!tuning || (location.hash || '#/') !== `#/${key}`) return;
                    event.preventDefault();
                    closeSettings();
                  }}
                >
                  <Icon size={20} strokeWidth={1.75} />
                  <span>{name}</span>
                </a>
              );
            })}
          </nav>
          <IconButton
            className="wide-only"
            icon={settings.muted ? VolumeX : Volume2}
            label={settings.muted ? 'Включить звук' : 'Выключить звук'}
            onClick={() => change({ muted: !settings.muted })}
          />
          <IconButton className="gear" icon={Gear} label="Настройки" pressed={tuning} onClick={tuning ? closeSettings : openSettings} />
        </header>
        {/* The screen waits under the settings, the bar on top stays in use. */}
        <div className="view" ref={screen} inert={tuning}>{view()}</div>
        {tuning && <SettingsWindow settings={settings} change={change} close={closeSettings} />}
        <Tip />
      </div>
    </ArrowContext>
  );
}
