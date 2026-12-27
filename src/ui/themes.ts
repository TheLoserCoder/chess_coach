/** The colours of the whole interface. Their values are in src/themes.css. */
export const THEMES = [
  ['warm', 'Тёплая', 'dark'],
  ['graphite', 'Графит', 'dark'],
  ['night', 'Ночь', 'dark'],
  ['forest', 'Лес', 'dark'],
  ['black', 'Чёрная', 'dark'],
  ['paper', 'Бумага', 'light'],
  ['snow', 'Снег', 'light'],
  ['mint', 'Мята', 'light'],
] as const;

export type Theme = (typeof THEMES)[number][0];
export type ThemeChoice = Theme | 'system';

/** What «Как в системе» takes for a dark and a light system. index.html knows the same two. */
export const SYSTEM: { dark: Theme; light: Theme } = { dark: 'warm', light: 'paper' };

const lightSystem = () => window.matchMedia('(prefers-color-scheme: light)');

function show(theme: Theme): void {
  const root = document.documentElement;
  root.dataset.theme = theme;
  // The frame of the browser and the buttons of the trainer's own window (window/main.cjs) follow this colour.
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', getComputedStyle(root).getPropertyValue('--bg').trim());
}

/** Shows a theme. «system» goes on following the system until the returned function is called. */
export function applyTheme(choice: ThemeChoice): () => void {
  if (choice !== 'system') {
    show(THEMES.some(([id]) => id === choice) ? choice : 'warm');
    return () => undefined;
  }
  const system = lightSystem();
  const follow = () => show(system.matches ? SYSTEM.light : SYSTEM.dark);
  follow();
  system.addEventListener('change', follow);
  return () => system.removeEventListener('change', follow);
}
