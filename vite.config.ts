import { defineConfig } from 'vite';

export default defineConfig({
  // The physics engine is most of the download, and it is needed before the first frame.
  build: { target: 'es2022', chunkSizeWarningLimit: 6000 },
});
