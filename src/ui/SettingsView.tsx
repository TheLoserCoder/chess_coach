import qrcode from 'qrcode-generator';
import { useEffect, useState } from 'react';
import { RATINGS } from '../lib/maia';
import { api, type AppInfo } from './api';
import { Choice } from './kit';
import type { SettingsProps } from './Play';
import { playSound } from './sound';

export function SettingsView({ settings, change }: SettingsProps) {
  return (
    <main className="page narrow">
      <h1>Настройки</h1>
      <div className="settings">
        <span>Stockfish</span>
        <Choice label="Stockfish" value={settings.engine} options={[['auto', 'Сам'], ['full', 'Полный'], ['lite', 'Лёгкий']]} onChange={(engine) => change({ engine })} />
        <span>Звук ходов</span>
        <Choice
          label="Звук ходов"
          value={settings.soundSet === 'drops' ? 'drops' : 'wood'}
          options={[['wood', 'Дерево'], ['drops', 'Капли']]}
          onChange={(soundSet) => {
            change({ soundSet, muted: false });
            void playSound(soundSet, 'capture');
          }}
        />
        <label htmlFor="rating">Рейтинг Maia</label>
        <select id="rating" value={settings.rating} onChange={(e) => change({ rating: Number(e.target.value) })}>
          {RATINGS.map((value) => (
            <option key={value}>{value}</option>
          ))}
        </select>
      </div>
      <Device />
    </main>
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
        <h2>Телефон и планшет</h2>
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
        <h2>Работа в фоне</h2>
        <p className="muted">Тренажёр работает, даже если закрыть окно. После перезагрузки компьютера запустите его снова.</p>
        <button onClick={() => api.stopApp().then(() => setStopped(true), (reason: Error) => setError(reason.message))}>Выключить тренажёр</button>
      </section>
      {error && <p className="muted">{error}</p>}
    </>
  );
}
