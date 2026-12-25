// One-step launch: installs packages when they change, builds when the code changes, starts the server
// and opens the trainer. With --background the server keeps running without a window of its own.
import { exec, execFileSync, execSync, spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { closeSync, existsSync, mkdirSync, openSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { buildStamp, port, root, sourceId } from './app.mjs';
import { ensureMaia, maiaDir } from './maia.mjs';
import { appId, profileWith } from './window.mjs';

const background = process.argv.includes('--background');
const address = `http://localhost:${port}`;
const run = (command) => execSync(command, { cwd: root, stdio: 'inherit', windowsHide: true });
const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/** The trainer that already runs on this port, if there is one. */
async function running() {
  try {
    const response = await fetch(`${address}/api/app`, { signal: AbortSignal.timeout(3000) });
    const about = await response.json();
    return typeof about.build === 'string' ? about : null;
  } catch {
    return null;
  }
}

function prepare(id) {
  const stamp = path.join(root, 'node_modules', '.chess-coach-lock');
  const lock = createHash('sha256').update(readFileSync(path.join(root, 'package-lock.json'))).digest('hex');
  if (!existsSync(stamp) || readFileSync(stamp, 'utf8') !== lock) {
    console.log('Ставлю зависимости. Интернет нужен только для этого шага.');
    run('npm ci --no-audit --no-fund');
    writeFileSync(stamp, lock);
  }
  if (buildStamp.read() === id) return;
  run('npm run build --silent');
  writeFileSync(buildStamp.file, id);
}

/** Brings the trainer's window to the front if it is open already, so that windows do not pile up. */
function show() {
  const title = readFileSync(path.join(root, 'index.html'), 'utf8').match(/<title>(.*?)<\/title>/)[1];
  const script = `
    Add-Type -Namespace Coach -Name Window -MemberDefinition @'
[DllImport("user32.dll", CharSet = CharSet.Unicode)] public static extern IntPtr FindWindow(string kind, string title);
[DllImport("user32.dll")] public static extern bool IsIconic(IntPtr window);
[DllImport("user32.dll")] public static extern bool ShowWindow(IntPtr window, int how);
[DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr window);
[DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();
[DllImport("user32.dll")] public static extern bool SetWindowPos(IntPtr window, IntPtr after, int x, int y, int width, int height, uint flags);
[DllImport("user32.dll")] public static extern void keybd_event(byte key, byte scan, uint flags, UIntPtr extra);
'@
    $window = [Coach.Window]::FindWindow([NullString]::Value, '${title}')
    if ($window -eq [IntPtr]::Zero) { exit 1 }
    if ([Coach.Window]::IsIconic($window)) { [void][Coach.Window]::ShowWindow($window, 9) }
    # Windows gives the focus only to the program that had the last input: press a key that means nothing (0xE8).
    [Coach.Window]::keybd_event(0xE8, 0, 0, [UIntPtr]::Zero)
    [Coach.Window]::keybd_event(0xE8, 0, 2, [UIntPtr]::Zero)
    [void][Coach.Window]::SetForegroundWindow($window)
    Start-Sleep -Milliseconds 200
    if ([Coach.Window]::GetForegroundWindow() -ne $window) {
      # No focus, but the window can still be put above the others: topmost for a moment, then ordinary again.
      [void][Coach.Window]::SetWindowPos($window, [IntPtr](-1), 0, 0, 0, 0, 0x13)
      [void][Coach.Window]::SetWindowPos($window, [IntPtr](-2), 0, 0, 0, 0, 0x13)
      Write-Output 'raised without focus'
    } else { Write-Output 'in front' }`;
  try {
    // Encoded, so that neither quotes nor Cyrillic letters are lost on the way.
    const result = execFileSync('powershell', ['-NoProfile', '-NonInteractive', '-EncodedCommand', Buffer.from(script, 'utf16le').toString('base64')], { windowsHide: true, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], timeout: 15_000 });
    console.log(`Окно тренажёра уже открыто: ${result.trim()}`);
    return true;
  } catch {
    return false;
  }
}

/** Opens a window without tabs in the player's usual browser, so that the trainer looks like a program. */
function open() {
  if (process.platform !== 'win32') {
    exec(`${process.platform === 'darwin' ? 'open' : 'xdg-open'} ${address}`, () => {});
    return;
  }
  if (show()) return;
  // New versions of Windows keep the choice in UserChoiceLatest, older ones in UserChoice.
  const key = 'HKCU\\Software\\Microsoft\\Windows\\Shell\\Associations\\UrlAssociations\\http';
  let usual = '';
  try {
    const choices = execFileSync('reg', ['query', key, '/s', '/v', 'ProgId'], { encoding: 'utf8', windowsHide: true, stdio: ['ignore', 'pipe', 'ignore'] });
    usual = choices.split('UserChoiceLatest')[1] ?? choices;
  } catch {
    // Edge is always there.
  }
  const [, browser, folder] = [['Chrome', 'chrome', 'Google\\Chrome'], ['Brave', 'brave', 'BraveSoftware\\Brave-Browser'], ['Vivaldi', 'vivaldi', 'Vivaldi']]
    .find(([name]) => usual.includes(name)) ?? ['', 'msedge', 'Microsoft\\Edge'];
  // The installed trainer opens as itself: then its bar can stand in place of the window's title.
  const id = appId(`${address}/`);
  const profile = profileWith(process.env.LOCALAPPDATA && path.join(process.env.LOCALAPPDATA, folder, 'User Data'), id);
  const what = profile ? `"--profile-directory=${profile}" --app-id=${id}` : `--app=${address}`;
  exec(`start "" ${browser} ${what}`, { windowsHide: true }, () => {});
}

const id = sourceId();
const old = await running();
if (old && old.build !== id) {
  console.log('Перезапускаю тренажёр: вышла новая версия.');
  await fetch(`${address}/api/app/stop`, { method: 'POST' }).catch(() => {});
  for (let i = 0; i < 50 && (await running()); i++) await pause(100);
}
const current = old?.build === id;
if (!current) {
  try {
    prepare(id);
  } catch {
    console.error('Не получилось подготовить тренажёр. Причина в сообщении выше.');
    process.exit(1);
  }
  await ensureMaia().catch((error) => {
    console.warn(`Maia-3 не скачалась: ${error.message}. Остальное работает, попробую при следующем запуске.`);
  });
  if (background) {
    mkdirSync(maiaDir, { recursive: true });
    const log = openSync(path.join(maiaDir, 'server.log'), 'w');
    const flags = process.argv.includes('--lan') ? ['--lan'] : [];
    spawn(process.execPath, [path.join(root, 'server', 'index.mjs'), ...flags], { cwd: root, detached: true, stdio: ['ignore', log, log], windowsHide: true }).unref();
    closeSync(log);
    let ready = false;
    for (let i = 0; i < 100 && !ready; i++) {
      await pause(200);
      ready = (await running())?.build === id;
    }
    if (!ready) {
      console.error(`Тренажёр не запустился. Возможно, порт ${port} занят. Подробности в data/server.log.`);
      process.exit(1);
    }
  } else await import('./index.mjs');
}
if (current) console.log(`Тренажёр уже работает: ${address}`);
if (!process.argv.includes('--no-open')) open();
