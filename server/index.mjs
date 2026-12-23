import { createReadStream } from 'node:fs';
import { stat } from 'node:fs/promises';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { handleApi } from './api.mjs';
import { contentType, isolationHeaders, safeJoin, sharedFile } from './engine-files.mjs';

const dist = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'dist');
const lan = process.argv.includes('--lan');
const port = Number(process.env.PORT ?? 4173);

const server = http.createServer(async (req, res) => {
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
});

server.on('error', (error) => {
  if (error.code === 'EADDRINUSE') {
    console.error(`Порт ${port} занят. Возможно, тренажёр уже запущен: http://localhost:${port}`);
  } else {
    console.error(error);
  }
  process.exit(1);
});

server.listen(port, lan ? '0.0.0.0' : '127.0.0.1', () => {
  console.log(`Тренажёр: http://localhost:${port}`);
  if (!lan) return;
  for (const nets of Object.values(os.networkInterfaces())) {
    for (const net of nets ?? []) {
      if (net.family === 'IPv4' && !net.internal) console.log(`Телефон:  http://${net.address}:${port}`);
    }
  }
});
