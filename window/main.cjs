// The trainer's own window on Windows. It has no title of the system: the bar of the page stands in its place, and
// Windows draws its three buttons inside that bar. The trainer itself is the server; this only shows its page.
const { app, BrowserWindow, Menu, screen, shell } = require('electron');
const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '..');
const data = process.env.COACH_WINDOW_DATA ?? path.join(root, 'data', 'window');
const address = process.argv.find((item) => /^http:\/\/localhost:\d+$/.test(item)) ?? 'http://localhost:4173';
const placeFile = path.join(data, 'place.json');
const APP_ID = 'ChessCoach.Trainer';
// As in the theme «warm» of src/themes.css; the page then names the colour of its own theme. The height is --top without its line.
const BACK = '#1b1718';

/** The buttons of Windows on this background: light on a dark one, dark on a light one. */
function overlay(color) {
  const [red, green, blue] = [1, 3, 5].map((at) => parseInt(color.slice(at, at + 2), 16));
  return { color, symbolColor: red * 0.299 + green * 0.587 + blue * 0.114 > 140 ? '#2a2220' : '#f4ece2', height: 47 };
}

fs.mkdirSync(data, { recursive: true });
app.setPath('userData', data);
app.setAppUserModelId(APP_ID);
Menu.setApplicationMenu(null);

let window = null;

/** Where the window was closed, if that place is still on a screen. The first time it takes the whole screen. */
function lastPlace() {
  try {
    const { maximized, x, y, width, height } = JSON.parse(fs.readFileSync(placeFile, 'utf8'));
    if (![x, y, width, height].every(Number.isInteger)) return { maximized: true };
    const seen = screen.getAllDisplays().some(({ workArea: area }) =>
      x < area.x + area.width - 100 && x + width > area.x + 100 && y >= area.y - 20 && y < area.y + area.height - 50);
    return seen ? { maximized, bounds: { x, y, width, height } } : { maximized: true };
  } catch {
    return { maximized: true };
  }
}

const isOwn = (url) => {
  try {
    return new URL(url).origin === address;
  } catch {
    return false;
  }
};

/** Keys a browser window has by itself. */
function key(event, input) {
  if (input.type !== 'keyDown') return;
  const page = window.webContents;
  const ctrl = input.control && !input.alt;
  const zoom = (step) => page.setZoomLevel(step ? Math.max(-3, Math.min(5, page.getZoomLevel() + step)) : 0);
  const action =
    input.key === 'F5' || (ctrl && input.code === 'KeyR') ? () => page.reload()
    : input.key === 'F11' ? () => window.setFullScreen(!window.isFullScreen())
    : input.key === 'F12' ? () => page.toggleDevTools()
    : ctrl && ['=', '+'].includes(input.key) ? () => zoom(0.5)
    : ctrl && input.key === '-' ? () => zoom(-0.5)
    : ctrl && input.key === '0' ? () => zoom(0)
    : input.alt && input.key === 'ArrowLeft' ? () => page.navigationHistory.goBack()
    : input.alt && input.key === 'ArrowRight' ? () => page.navigationHistory.goForward()
    : null;
  if (!action) return;
  event.preventDefault();
  action();
}

/** The background of the last theme, so that a light window does not open dark. */
function lastColor() {
  try {
    const { color } = JSON.parse(fs.readFileSync(placeFile, 'utf8'));
    return /^#[0-9a-f]{6}$/i.test(color) ? color : BACK;
  } catch {
    return BACK;
  }
}

function open() {
  let back = lastColor();
  const { maximized, bounds } = lastPlace();
  window = new BrowserWindow({
    width: 1440, height: 900, ...bounds, minWidth: 480, minHeight: 600,
    show: false, title: 'Шахматный тренажёр', backgroundColor: back,
    icon: path.join(root, 'public', process.platform === 'win32' ? 'icon.ico' : 'icon-512.png'),
    titleBarStyle: 'hidden', titleBarOverlay: overlay(back),
  });
  if (process.platform === 'win32') {
    // Pinned to the taskbar, the window starts the whole trainer and not an empty Electron.
    window.setAppDetails({
      appId: APP_ID, appIconPath: path.join(root, 'public', 'icon.ico'), appIconIndex: 0,
      relaunchCommand: `wscript.exe "${path.join(root, 'start.vbs')}"`, relaunchDisplayName: 'Шахматный тренажёр',
    });
  }
  const page = window.webContents;
  window.once('ready-to-show', () => (maximized ? window.maximize() : window.show()));
  window.on('close', () => {
    try {
      fs.writeFileSync(placeFile, JSON.stringify({ color: back, maximized: window.isMaximized(), ...(window.isMaximized() ? window.getNormalBounds() : window.getBounds()) }));
    } catch {
      // Next time the window takes the whole screen.
    }
  });
  page.on('did-change-theme-color', (_event, color) => {
    if (!/^#[0-9a-f]{6}$/i.test(color ?? '')) return;
    back = color;
    window.setBackgroundColor(color);
    window.setTitleBarOverlay?.(overlay(color));
  });
  // Buttons «back» and «forward» of the mouse.
  window.on('app-command', (event, command) => {
    if (command === 'browser-backward') page.navigationHistory.goBack();
    if (command === 'browser-forward') page.navigationHistory.goForward();
  });
  page.on('before-input-event', key);
  // Everything outside the trainer opens in the usual browser.
  const outside = (url) => /^https?:/.test(url) && void shell.openExternal(url);
  page.setWindowOpenHandler(({ url }) => {
    outside(url);
    return { action: 'deny' };
  });
  page.on('will-navigate', (event) => {
    if (isOwn(event.url)) return;
    event.preventDefault();
    outside(event.url);
  });
  // The server may still be starting or be restarted by an update.
  page.on('did-fail-load', (_event, code, _text, _url, isMain) => {
    if (isMain && code !== -3) setTimeout(() => !window?.isDestroyed() && window.loadURL(address), 1000);
  });
  window.loadURL(address);
}

if (!app.requestSingleInstanceLock()) app.quit();
else {
  app.on('second-instance', () => {
    if (!window) return;
    if (window.isMinimized()) window.restore();
    window.show();
    window.moveTop();
    window.focus();
  });
  app.on('window-all-closed', () => app.quit());
  app.whenReady().then(open);
}
