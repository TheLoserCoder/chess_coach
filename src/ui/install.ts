import { useSyncExternalStore } from 'react';

/** The browser's own question whether to install the trainer. Only Chrome and its relatives have it. */
interface InstallPrompt extends Event {
  prompt: () => Promise<{ outcome: 'accepted' | 'dismissed' }>;
}
interface Overlay extends EventTarget { visible: boolean }

/**
 * `offer`: the trainer can be installed. `title`: the window still has a title of its own. `merged`: the bar stands in its place.
 * `none`: an ordinary tab or a phone, where nothing can be done.
 */
export type WindowState = 'offer' | 'title' | 'merged' | 'none';

const overlay = (navigator as { windowControlsOverlay?: Overlay }).windowControlsOverlay;
let question: InstallPrompt | null = null;
const listeners = new Set<() => void>();
const tell = () => listeners.forEach((listener) => listener());

// The event comes once, soon after the start, so it is caught before anyone opens the settings.
window.addEventListener('beforeinstallprompt', (event) => {
  event.preventDefault();
  question = event as InstallPrompt;
  tell();
});
window.addEventListener('appinstalled', () => {
  question = null;
  tell();
});
overlay?.addEventListener('geometrychange', tell);

const state = (): WindowState => {
  if (overlay?.visible) return 'merged';
  if (question) return 'offer';
  return overlay && matchMedia('(display-mode: standalone)').matches ? 'title' : 'none';
};
export const useWindowState = (): WindowState => useSyncExternalStore((listener) => {
  listeners.add(listener);
  return () => void listeners.delete(listener);
}, state);

export async function install(): Promise<void> {
  const asked = question;
  // One event asks only once; after a refusal the browser sends another.
  question = null;
  await asked?.prompt();
  tell();
}
