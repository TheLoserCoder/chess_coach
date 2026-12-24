import { Play as PlayIcon } from 'lucide-react';
import { IconButton } from './kit';
import type { SettingsProps } from './Play';
import { Pick, PresetTools } from './PresetTools';
import { presetId, type SoundPreset } from './presets';
import { hear, SOUND_SETS, SOUNDS, type Sound, type SoundLook, type SoundSet } from './sound';

const same = (a: SoundLook, b: SoundLook) =>
  a.soundSet === b.soundSet && a.volume === b.volume && SOUNDS.every(([sound]) => a.sounds[sound] === b.sounds[sound]);

/** Which sounds the trainer makes: a whole set, or every sound chosen by itself. */
export function SoundSettings({ settings, change }: SettingsProps) {
  const { soundSet, sounds, volume } = settings;
  const now: SoundLook = { soundSet, sounds, volume };
  const plain = !Object.keys(sounds).length;
  const mine = settings.presets.filter((preset): preset is SoundPreset => preset.kind === 'sound');
  const choose = (sound: SoundLook) => {
    change({ ...sound, muted: false });
    void hear('move', sound);
  };
  const tune = (sound: Sound, value: string) => {
    const { [sound]: _, ...rest } = sounds;
    const next: SoundLook = { ...now, sounds: value ? { ...rest, [sound]: value as SoundSet | 'off' } : rest };
    change({ sounds: next.sounds, muted: false });
    void hear(sound, next);
  };
  const save = (name: string) => {
    const preset: SoundPreset = { id: presetId(), name, kind: 'sound', sound: now };
    change({ presets: [...settings.presets.filter((old) => old.kind !== 'sound' || old.name !== name), preset] });
  };
  return (
    <div className="sounds">
      <section className="look-list" aria-label="Наборы звуков">
        <ul className="picks" role="group" aria-label="Набор звуков">
          {mine.length > 0 && <li className="picks-title">Мои</li>}
          {mine.map((preset) => (
            <Pick
              key={preset.id}
              name={preset.name}
              chosen={same(preset.sound, now)}
              onChoose={() => choose(preset.sound)}
              preset={preset}
              remove={() => change({ presets: settings.presets.filter((old) => old !== preset) })}
            />
          ))}
          {mine.length > 0 && <li className="picks-title">Готовые</li>}
          {SOUND_SETS.map(([id, name, text]) => (
            <Pick key={id} name={name} text={text} chosen={plain && soundSet === id} onChoose={() => choose({ soundSet: id, sounds: {}, volume })} />
          ))}
        </ul>
        <PresetTools presets={mine} fileName="Мои звуки" save={save} add={(added) => change({ presets: [...settings.presets, ...added] })} />
      </section>
      <section className="sound-list">
        <div className="volume">
          <label htmlFor="volume">Громкость</label>
          <input id="volume" type="range" min={0} max={100} step={5} value={volume} onChange={(event) => change({ volume: Number(event.target.value) })} onPointerUp={() => void hear('move', now)} />
          <span className="num">{volume}%</span>
        </div>
        <ul>
          {SOUNDS.map(([sound, name]) => (
            <li key={sound} className="sound">
              <IconButton icon={PlayIcon} label={`Послушать: ${name}`} disabled={sounds[sound] === 'off'} onClick={() => void hear(sound, now)} />
              <label htmlFor={`sound-${sound}`}>{name}</label>
              <select id={`sound-${sound}`} value={sounds[sound] ?? ''} onChange={(event) => tune(sound, event.target.value)}>
                <option value="">Как в наборе</option>
                {SOUND_SETS.map(([id, title]) => <option key={id} value={id}>{title}</option>)}
                <option value="off">Без звука</option>
              </select>
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}
