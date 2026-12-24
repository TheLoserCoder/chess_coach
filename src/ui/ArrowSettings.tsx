import type { BoardArrow } from './Arrows';
import { Colors } from './ColorPicker';
import { Choice } from './kit';
import { defaultArrows, type ArrowLook } from './look';
import type { SettingsProps } from './Play';
import { Sample } from './Sample';

/** One arrow of every kind. */
const ARROWS: BoardArrow[] = [
  { uci: 'c5f2', tone: 'good', main: true },
  { uci: 'e8g8', tone: 'other', label: '2' },
  { uci: 'd7d6', tone: 'other', label: '3' },
  { uci: 'a7a5', tone: 'people', label: '34' },
  { uci: 'f6g4', tone: 'bad' },
  { uci: 'c3b5', tone: 'text', main: true },
];
const SWATCHES = ['#2f7d32', '#2c5d8f', '#b3261e', '#7a3f9c', '#0a8f9c', '#c77700', '#d6336c', '#2b2b2b'];
const COLORS = [
  ['good', 'Лучший ход', SWATCHES],
  ['other', 'Другие варианты', SWATCHES],
  ['bad', 'Ошибка', SWATCHES],
  ['people', 'Ходы людей', SWATCHES],
  ['text', 'Ход из текста', SWATCHES],
] as const;

export function ArrowSettings({ settings, change }: SettingsProps) {
  const { arrows } = settings.look;
  const set = (part: Partial<ArrowLook>) => change({ look: { ...settings.look, arrows: { ...arrows, ...part } } });
  const usual = JSON.stringify(arrows) === JSON.stringify(defaultArrows);
  return (
    <div className="look">
      <Sample arrows={ARROWS} />
      <div className="look-tune">
        <section>
          <h3>Вид</h3>
          <div className="settings">
            <span>Над фигурами</span>
            <Choice label="Над фигурами" value={arrows.over ? 'on' : 'off'} options={[['on', 'Да'], ['off', 'Нет']]} onChange={(value) => set({ over: value === 'on' })} />
            <span>Цифры</span>
            <Choice label="Цифры" value={arrows.digits ? 'on' : 'off'} options={[['on', 'Да'], ['off', 'Нет']]} onChange={(value) => set({ digits: value === 'on' })} />
          </div>
          <div className="volume">
            <label htmlFor="arrow-width">Толщина</label>
            <input id="arrow-width" type="range" min={50} max={250} step={10} value={arrows.width} onChange={(event) => set({ width: Number(event.target.value) })} />
            <span className="num">{arrows.width}%</span>
            <label htmlFor="arrow-opacity">Плотность</label>
            <input id="arrow-opacity" type="range" min={20} max={100} step={2} value={arrows.opacity} onChange={(event) => set({ opacity: Number(event.target.value) })} />
            <span className="num">{arrows.opacity}%</span>
          </div>
        </section>
        <section>
          <h3>Цвета</h3>
          <Colors list={COLORS} value={arrows.colors} onChange={(tone, color) => set({ colors: { ...arrows.colors, [tone]: color } })} />
        </section>
        <button disabled={usual} onClick={() => set(defaultArrows)}>Вернуть обычные стрелки</button>
      </div>
    </div>
  );
}
