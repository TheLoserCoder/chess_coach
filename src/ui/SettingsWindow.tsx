import { X } from 'lucide-react';
import qrcode from 'qrcode-generator';
import { useEffect, useRef, useState } from 'react';
import { RATINGS } from '../lib/maia';
import { api, type AppInfo } from './api';
import { Choice, IconButton } from './kit';
import { LookSettings } from './LookSettings';
import type { SettingsProps } from './Play';
import { knownSet, playSound, SOUND_SETS, type Sound } from './sound';

/** A window over the open screen, so that a lesson or a game stays where it was and shows every change at once. */
export function SettingsWindow({ settings, change, close }: SettingsProps & { close: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    dialog.current?.showModal();
    // The arrow keys must not turn the moves of the game behind the window. The window itself needs only the browser's own keys.
    const mute = (event: KeyboardEvent) => event.stopImmediatePropagation();
    window.addEventListener('keydown', mute, true);
    return () => window.removeEventListener('keydown', mute, true);
  }, []);
  return (
    <dialog
      ref={dialog}
      className="settings-window"
      aria-labelledby="settings-title"
      onClose={close}
      onClick={(event) => event.target === event.currentTarget && dialog.current?.close()}
    >
      <header>
        <h2 id="settings-title">Настройки</h2>
        <IconButton icon={X} label="Закрыть" onClick={() => dialog.current?.close()} />
      </header>
      <div className="settings-body">
        <LookSettings look={settings.look} change={(part) => change({ look: { ...settings.look, ...part } })} />
        <SoundSettings settings={settings} change={change} />
        <section>
          <h3>Движки</h3>
          <div className="settings">
            <span>Stockfish</span>
            <Choice label="Stockfish" value={settings.engine} options={[['auto', 'Сам'], ['full', 'Полный'], ['lite', 'Лёгкий']]} onChange={(engine) => change({ engine })} />
            <label htmlFor="rating">Рейтинг Maia</label>
            <select id="rating" value={settings.rating} onChange={(e) => change({ rating: Number(e.target.value) })}>
              {RATINGS.map((value) => (
                <option key={value}>{value}</option>
              ))}
            </select>
          </div>
        </section>
        <Device />
      </div>
    </dialog>
  );
}

const SAMPLES: [Sound, string][] = [['move', 'Ход'], ['capture', 'Взятие'], ['check', 'Шах'], ['victory', 'Победа'], ['defeat', 'Поражение'], ['draw', 'Ничья']];

function SoundSettings({ settings, change }: SettingsProps) {
  const current = knownSet(settings.soundSet);
  return (
    <section>
      <h3>Звуки</h3>
      <div className="filters" role="group" aria-label="Набор звуков">
        {SOUND_SETS.map(([id, name]) => (
          <button
            key={id}
            className="chip"
            aria-pressed={current === id}
            onClick={() => {
              change({ soundSet: id, muted: false });
              void playSound(id, 'move');
            }}
          >
            {name}
          </button>
        ))}
      </div>
      <div className="filters" role="group" aria-label="Послушать">
        <span className="muted">Послушать</span>
        {SAMPLES.map(([sound, name]) => <button key={sound} onClick={() => void playSound(current, sound)}>{name}</button>)}
      </div>
    </section>
  );
}

function QrCode({ text }: { text: string }) {
  const code = qrcode(0, 'M');
  code.addData(text);
  code.make();
  const size = code.getModuleCount();
  let path = '';
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) if (code.isDark(y, x)) path += `M${x} ${y}h1v1h-1z`;
  return (
    <svg className="qr" viewBox={`-2 -2 ${size + 4} ${size + 4}`} role="img" aria-label={`QR-код: ${text}`}>
      <path d={path} />
    </svg>
  );
}

/** Phones and switching the trainer off: only on the computer it runs on. */
function Device() {
  const [info, setInfo] = useState<AppInfo | null>(null);
  const [error, setError] = useState('');
  const [stopped, setStopped] = useState(false);
  const run = (request: Promise<AppInfo>) => request.then((next) => { setInfo(next); setError(''); }, (reason: Error) => setError(reason.message));
  useEffect(() => void run(api.app()), []);
  if (!info?.here) return error ? <p className="muted">{error}</p> : null;
  if (stopped) return <p>Тренажёр выключен. Окно можно закрыть.</p>;
  return (
    <>
      <section>
        <h3>Телефон и планшет</h3>
        <div className="settings">
          <span>Доступ по домашней сети</span>
          <Choice label="Доступ по домашней сети" value={info.network ? 'on' : 'off'} options={[['off', 'Нет'], ['on', 'Есть']]} onChange={(value) => run(api.setNetwork(value === 'on'))} />
        </div>
        {info.network && info.addresses.length === 0 && <p className="muted">Компьютер не подключён к домашней сети.</p>}
        {info.network && info.addresses.length > 0 && (
          <>
            <p className="muted">Наведите камеру телефона. Телефон и компьютер должны быть в одной сети Wi-Fi. Если Windows спросит про доступ Node.js к сети, разрешите его.</p>
            <div className="phones">
              {info.addresses.map((address) => (
                <figure key={address}>
                  <QrCode text={address} />
                  <figcaption className="num">{address.replace('http://', '')}</figcaption>
                </figure>
              ))}
            </div>
          </>
        )}
      </section>
      <section>
        <h3>Работа в фоне</h3>
        <p className="muted">Тренажёр работает, даже если закрыть окно. После перезагрузки компьютера запустите его снова.</p>
        <button onClick={() => api.stopApp().then(() => setStopped(true), (reason: Error) => setError(reason.message))}>Выключить тренажёр</button>
      </section>
      {error && <p className="muted">{error}</p>}
    </>
  );
}
