import react from '@vitejs/plugin-react';
import { createReadStream, existsSync } from 'node:fs';
import { defineConfig, type Plugin } from 'vite';
// @ts-expect-error plain JS module shared with the production server
import { contentType, engineDir, isolationHeaders, safeJoin } from './server/engine-files.mjs';

const engineFiles: Plugin = {
  name: 'engine-files',
  configureServer(server) {
    server.middlewares.use('/engine', (req, res, next) => {
      const file = safeJoin(engineDir, (req.url ?? '/').split('?')[0].slice(1));
      if (!file || file === engineDir || !existsSync(file)) return next();
      res.writeHead(200, { ...isolationHeaders, 'Content-Type': contentType(file) });
      createReadStream(file).pipe(res);
    });
  },
};

export default defineConfig({
  plugins: [react(), engineFiles],
  server: { headers: isolationHeaders },
  test: { include: ['tests/**/*.test.ts'] },
} as Parameters<typeof defineConfig>[0]);
