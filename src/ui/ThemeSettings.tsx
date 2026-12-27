import type { SettingsProps } from './Play';
import { SYSTEM, THEMES, type Theme, type ThemeChoice } from './themes';

const LINES: [ThemeChoice, string, Theme[]][] = [
  ...THEMES.map(([id, name]): [ThemeChoice, string, Theme[]] => [id, name, [id]]),
  ['system', 'Как в системе', [SYSTEM.dark, SYSTEM.light]],
];

/** The trainer in small, in the colours of one theme and with the player's board. */
function Face({ theme }: { theme: Theme }) {
  return (
    <span className="theme-face" data-theme={theme}>
      <span className="theme-top"><i /><i /><i /><i /></span>
      <span className="theme-board" />
      <span className="theme-panel"><i /><i /><i /></span>
    </span>
  );
}

/** The colours of the whole trainer. A choice is seen at once, on the window itself. */
export function ThemeSettings({ settings, change }: SettingsProps) {
  return (
    <div className="themes">
      <section>
        <h3>Тема</h3>
        <div className="theme-list" role="group" aria-label="Тема">
          {LINES.map(([id, name, faces]) => (
            <button key={id} className="theme" aria-pressed={settings.theme === id} onClick={() => change({ theme: id })}>
              <span className="theme-picture" aria-hidden="true">{faces.map((theme) => <Face key={theme} theme={theme} />)}</span>
              <span>{name}</span>
            </button>
          ))}
        </div>
      </section>
    </div>
  );
}
