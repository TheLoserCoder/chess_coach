import react from '@vitejs/plugin-react';
import { createReadStream, statSync } from 'node:fs';
import { defineConfig, type Plugin } from 'vite';
// @ts-expect-error plain JS module shared with the production server
import { handleApi } from './server/api.mjs';
// @ts-expect-error plain JS module shared with the production server
import { contentType, isolationHeaders, sharedFile } from './server/engine-files.mjs';

const engineFiles: Plugin = {
  name: 'engine-files',
  configureServer(server) {
    server.middlewares.use(async (req, res, next) => {
      if (await handleApi(req, res)) return;
      const file = sharedFile((req.url ?? '/').split('?')[0]);
      if (file === undefined) return next();
      if (!file || !statSync(file, { throwIfNoEntry: false })?.isFile()) {
        res.writeHead(404).end();
        return;
      }
      res.writeHead(200, { ...isolationHeaders, 'Content-Type': contentType(file) });
      createReadStream(file).pipe(res);
    });
  },
};

export default defineConfig({
  plugins: [react(), engineFiles],
  worker: { format: 'es' },
  server: { headers: isolationHeaders },
  test: { include: ['tests/**/*.test.ts'] },
} as Parameters<typeof defineConfig>[0]);
