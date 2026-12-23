import { defineConfig } from 'vite';

export default defineConfig({
  // The game server is one file that needs nothing else beside it.
  ssr: { noExternal: true },
  // In development the game server runs beside this one, with `npm start`.
  server: { proxy: { '/ws': { target: 'ws://127.0.0.1:8792', ws: true } } },
  // The physics engine is most of the download, and it is needed before the first frame.
  build: { target: 'es2022', chunkSizeWarningLimit: 6000 },
});
