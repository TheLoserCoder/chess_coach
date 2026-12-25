import { LayoutGrid, MoveUpRight, SlidersHorizontal, Volume2, X } from 'lucide-react';
import qrcode from 'qrcode-generator';
import { useEffect, useRef, useState } from 'react';
import { RATINGS } from '../lib/maia';
import { api, type AppInfo } from './api';
import { ArrowSettings } from './ArrowSettings';
import { install, useWindowState } from './install';
import { Choice, IconButton } from './kit';
import { LookSettings } from './LookSettings';
import type { SettingsProps } from './Play';
import { SoundSettings } from './SoundSettings';
import { useLoaded, useShape } from './useLoaded';

const TABS = [['look', 'Доска и фигуры', LayoutGrid], ['arrows', 'Стрелки', MoveUpRight], ['sound', 'Звуки', Volume2], ['trainer', 'Тренажёр', SlidersHorizontal]] as const;

/** A window over the open screen, so that a lesson or a game stays where it was. */
export function SettingsWindow({ settings, change, close }: SettingsProps & { close: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [tab, setTab] = useState<(typeof TABS)[number][0]>('look');
  useEffect(() => {
    const before = document.activeElement as HTMLElement | null;
    // Not a modal one: the bar on top must go back and forward from here too. App.tsx turns the screen underneath off.
    dialog.current?.show();
    // The arrow keys must not turn the moves of the game behind the window.
    const mute = (event: KeyboardEvent) => {
      // Escape goes on: an open list inside takes it.
      if (event.key !== 'Escape' && !dialog.current?.contains(event.target as Node)) event.stopImmediatePropagation();
    };
    const escape = (event: KeyboardEvent) => event.key === 'Escape' && !event.defaultPrevented && close();
    window.addEventListener('keydown', mute, true);
    window.addEventListener('keydown', escape);
    return () => {
      window.removeEventListener('keydown', mute, true);
      window.removeEventListener('keydown', escape);
      before?.focus();
    };
  }, [close]);
  return (
    <>
    {/* A colour dragged out of its field ends with a click here; only a press closes the window. */}
    <div className="settings-shade" onPointerDown={close} />
    <dialog
      ref={dialog}
      className="settings-window"
      aria-labelledby="settings-title"
      onKeyDown={(event) => event.key !== 'Escape' && event.stopPropagation()}
    >
      <header>
        <h2 id="settings-title">Настройки</h2>
        <div className="sections" role="tablist" aria-label="Разделы настроек">
          {TABS.map(([key, name, Icon]) => <button key={key} role="tab" aria-selected={tab === key} onClick={() => setTab(key)}><Icon size={20} strokeWidth={1.75} />{name}</button>)}
        </div>
      </header>
      <IconButton icon={X} label="Закрыть" onClick={close} />
      <div className="settings-body" role="tabpanel">
        {tab === 'look' && <LookSettings settings={settings} change={change} />}
        {tab === 'arrows' && <ArrowSettings settings={settings} change={change} />}
        {tab === 'sound' && <SoundSettings settings={settings} change={change} />}
        {tab === 'trainer' && (
          <div className="trainer">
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
            <WindowTitle />
            <Device />
          </div>
        )}
      </div>
    </dialog>
    </>
  );
}

/** How to put the bar on top in place of the window's title. The browser lets only the player do it. */
function WindowTitle() {
  const state = useWindowState();
  if (state === 'none' || state === 'merged') return null;
  return (
    <section>
      <h3>Окно без заголовка</h3>
      {state === 'offer' ? (
        <>
          <p className="muted">Разделы встанут на место заголовка Windows. Для этого тренажёр нужно один раз установить как приложение браузера: уроки и настройки останутся на месте.</p>
          <button onClick={() => void install()}>Установить</button>
        </>
      ) : (
        <p className="muted">Нажмите стрелку вверх в заголовке установленного окна, рядом с кнопкой «Свернуть». Заголовок спрячется, и разделы встанут на его место.</p>
      )}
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
  const { data, error: noInfo, refresh } = useLoaded('app', api.app);
  // Until the answer comes the sections stand in their places; only this computer has them.
  const info = useShape<AppInfo>('app', data, { here: ['localhost', '127.0.0.1'].includes(location.hostname), network: false, addresses: [] });
  const [error, setError] = useState('');
  const [stopped, setStopped] = useState(false);
  const run = (request: Promise<AppInfo>) => request.then(() => { setError(''); return refresh(); }, (reason: Error) => setError(reason.message));
  if (!info.here) return noInfo ? <p className="muted">{noInfo}</p> : null;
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
