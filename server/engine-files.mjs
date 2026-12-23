import { createRequire } from 'node:module';
import path from 'node:path';
import { maiaDir } from './maia.mjs';

const require = createRequire(import.meta.url);

/** Folder with the prebuilt Stockfish files from the npm package. */
const engineDir = path.join(path.dirname(require.resolve('stockfish/package.json')), 'bin');

/** Multi-threaded Stockfish needs these headers to get SharedArrayBuffer. */
export const isolationHeaders = {
  'Cross-Origin-Opener-Policy': 'same-origin',
  'Cross-Origin-Embedder-Policy': 'require-corp',
  'Cross-Origin-Resource-Policy': 'same-origin',
};

const types = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.ico': 'image/x-icon',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.mp3': 'audio/mpeg',
  '.wasm': 'application/wasm',
};

export const contentType = (file) => types[path.extname(file)] ?? 'application/octet-stream';

/** Files served from outside the build: the engine package and the downloaded Maia weights. */
export function sharedFile(pathname) {
  if (pathname.startsWith('/engine/')) return safeJoin(engineDir, pathname.slice('/engine/'.length));
  // Only the weights: the player's database is in the same folder.
  if (pathname.startsWith('/maia/')) return pathname === '/maia/maia3-5m.pt' ? path.join(maiaDir, 'maia3-5m.pt') : null;
  return undefined;
}

/** Resolves a request path inside `root`, or null if it would escape it. */
export function safeJoin(root, requestPath) {
  let decoded;
  try {
    decoded = decodeURIComponent(requestPath);
  } catch {
    return null;
  }
  if (decoded.includes('\0')) return null;
  const file = path.resolve(root, '.' + path.sep + decoded);
  return file === root || file.startsWith(root + path.sep) ? file : null;
}
