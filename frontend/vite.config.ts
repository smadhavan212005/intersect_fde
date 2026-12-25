import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = fileURLToPath(new URL('.', import.meta.url));

// The API runs on :3000 in development; the built app is served by that same server in production.
export default defineConfig({
  root: here,
  plugins: [react()],
  resolve: { alias: { '@shared': resolve(here, '../shared') } },
  build: { outDir: resolve(here, '../dist/frontend'), emptyOutDir: true, sourcemap: false, target: 'es2020' },
  server: {
    port: 5173,
    proxy: {
      // Tell the API which host the browser actually used, so its same-origin check on writes passes in development.
      '/api': {
        target: 'http://localhost:3000',
        configure: (proxy) => proxy.on('proxyReq', (req, incoming) => req.setHeader('x-forwarded-host', incoming.headers.host ?? '')),
      },
      '/healthz': 'http://localhost:3000',
    },
  },
});
