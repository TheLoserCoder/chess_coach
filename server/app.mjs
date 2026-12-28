// The running trainer itself: which build it is, whether phones may connect, and how to stop it.
import { createHash } from 'node:crypto';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
/** Put here by the installer (installer/stage.mjs): everything is built already, and nothing has to be prepared. */
export const installed = existsSync(path.join(root, 'installed.json'));
/** An installed trainer has a port of its own, so that it and a copy started from the repository do not stop each other. */
export const port = Number(process.env.PORT ?? (installed ? 4273 : 4173));
const stamp = path.join(root, 'dist', '.build');

/** Changes whenever a file the trainer is made of changes. */
export function sourceId() {
  if (installed) return buildStamp.read();
  const hash = createHash('sha256');
  const add = (name) => {
    const file = path.join(root, name);
    if (!existsSync(file)) return;
    const info = statSync(file);
    if (info.isDirectory()) for (const child of readdirSync(file).sort()) add(`${name}/${child}`);
    else hash.update(`${name} ${info.size} ${Math.trunc(info.mtimeMs)}\n`);
  };
  for (const name of ['index.html', 'package-lock.json', 'public', 'server', 'src', 'starter', 'vite.config.ts']) add(name);
  return hash.digest('hex').slice(0, 16);
}

export const buildStamp = {
  file: stamp,
  read: () => (existsSync(stamp) ? readFileSync(stamp, 'utf8') : ''),
};

export const build = buildStamp.read();
const isLocal = (address) => address === '127.0.0.1' || address === '::1' || address === '::ffff:127.0.0.1';
/** Only the computer that runs the trainer may switch it off or open it to the network. */
export const fromThisComputer = (req) => isLocal(req.socket.remoteAddress);

const homeAddresses = () =>
  Object.values(os.networkInterfaces()).flatMap((nets) => nets ?? []).filter((net) => net.family === 'IPv4' && !net.internal).map((net) => net.address);

let handler = null;
let wanted = false;
/** One listener for each home network address, because 127.0.0.1 has its own. */
const listeners = new Map();

async function listen(address) {
  const server = http.createServer(handler);
  const ready = await new Promise((resolve) => server.once('error', () => resolve(false)).listen(port, address, () => resolve(true)));
  if (!ready) return;
  server.on('error', () => listeners.delete(address));
  listeners.set(address, server);
}

/** The router may give the computer another address at any time, so this runs again every minute. */
async function refresh() {
  const addresses = wanted && handler ? homeAddresses() : [];
  for (const [address, server] of listeners) {
    if (addresses.includes(address)) continue;
    listeners.delete(address);
    server.close();
    server.closeAllConnections();
  }
  for (const address of addresses) if (!listeners.has(address)) await listen(address);
}

let queue = Promise.resolve();
const update = () => (queue = queue.then(refresh));

export const app = {
  start(requestHandler, network) {
    handler = requestHandler;
    wanted = network;
    setInterval(update, 60_000).unref();
    return update();
  },
  async about() {
    await update();
    return { build, network: wanted, addresses: [...listeners.keys()].map((address) => `http://${address}:${port}`) };
  },
  async setNetwork(on) {
    wanted = on;
    return app.about();
  },
  stop() {
    // The answer has to leave first.
    setTimeout(() => process.exit(0), 200);
    return { stopped: true };
  },
};
