import { RATINGS } from '../lib/maia';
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
          value={settings.soundSet}
          options={[['wood', 'Дерево'], ['piano', 'Пианино']]}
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
    </main>
  );
}
