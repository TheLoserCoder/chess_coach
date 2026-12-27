import { createReadStream } from 'node:fs';
import { stat } from 'node:fs/promises';
import http from 'node:http';
import path from 'node:path';
import { handleApi, judgeMoves, networkAllowed, packages } from './api.mjs';
import { app, port, root } from './app.mjs';
import { contentType, isolationHeaders, safeJoin, sharedFile } from './engine-files.mjs';
import { ensureNative } from './native.mjs';

const dist = path.join(root, 'dist');

async function answer(req, res) {
  if (await handleApi(req, res)) return;
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    res.writeHead(405).end();
    return;
  }
  const { pathname } = new URL(req.url ?? '/', 'http://localhost');
  const shared = sharedFile(pathname);
  const file = shared === undefined ? safeJoin(dist, pathname === '/' ? 'index.html' : pathname.slice(1)) : shared;
  const info = file && (await stat(file).catch(() => null));
  if (!file || !info?.isFile()) {
    res.writeHead(404, isolationHeaders).end('Not found');
    return;
  }
  const hashed = pathname.startsWith('/assets/');
  // The engine and Maia weigh over 100 MB, so a browser that has them must not load them again.
  const etag = `"${info.size}-${Math.trunc(info.mtimeMs)}"`;
  if (req.headers['if-none-match'] === etag) {
    res.writeHead(304, { ...isolationHeaders, ETag: etag }).end();
    return;
  }
  res.writeHead(200, {
    ...isolationHeaders,
    ETag: etag,
    'Content-Type': contentType(file),
    'Content-Length': info.size,
    'Cache-Control': hashed ? 'public, max-age=31536000, immutable' : 'no-cache',
  });
  if (req.method === 'HEAD') res.end();
  else createReadStream(file).on('error', () => res.destroy()).pipe(res);
}

const server = http.createServer(answer);

server.on('error', (error) => {
  if (error.code === 'EADDRINUSE') {
    console.error(`Порт ${port} занят. Возможно, тренажёр уже запущен: http://localhost:${port}`);
  } else {
    console.error(error);
  }
  process.exit(1);
});

server.listen(port, '127.0.0.1', async () => {
  console.log(`Тренажёр: http://localhost:${port}`);
  await app.start(answer, process.argv.includes('--lan') || networkAllowed());
  judgeMoves();
  // Lessons loaded before work without the internet, so nobody waits for the new ones.
  packages.refresh();
  // The trainer does not wait for it: until then the engine of the browser works.
  ensureNative().catch((error) => console.warn(`Stockfish для компьютера не поставлен: ${error.message}. Работает браузерный, попробую при следующем запуске.`));
  for (const address of (await app.about()).addresses) console.log(`Телефон:  ${address}`);
});
