/// <reference types="vitest/config" />
import { createHash } from 'node:crypto';
import { globSync, readFileSync, statSync } from 'node:fs';
import { defineConfig } from 'vite';
import { filled } from './src/page.ts';

/** Names this version of the game. The page and the server may be built on different computers, so it comes from the code alone. */
const sum = createHash('sha256');
for (const file of globSync('{src,server}/**/*.{ts,css}').sort()) if (statSync(file).isFile()) sum.update(file).update(readFileSync(file));

export default defineConfig({
  plugins: [{ name: 'text', transformIndexHtml: { order: 'pre', handler: filled } }],
  define: { __BUILD__: JSON.stringify(sum.digest('hex').slice(0, 12)) },
  // The game server is one file that needs nothing else beside it.
  ssr: { noExternal: true },
  // In development the game server runs beside this one, with `npm start`.
  server: { proxy: { '/ws': { target: 'ws://127.0.0.1:8792', ws: true } } },
  // Some tests drive whole races, which takes long on a busy computer.
  test: { testTimeout: 60_000 },
  // The physics engine is most of the download, and it is needed before the first frame.
  build: { target: 'es2022', chunkSizeWarningLimit: 6000 },
});
