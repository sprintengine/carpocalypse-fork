/// <reference types="vitest/config" />
import { createHash } from 'node:crypto';
import { globSync, readFileSync, statSync } from 'node:fs';
import { defineConfig, type Plugin } from 'vite';
import { filled } from './src/page.ts';

/** Names this version of the game. The page and the server may be built on different computers, so it comes from the code alone. */
const sum = createHash('sha256');
for (const file of globSync('{src,server}/**/*.{ts,css}').sort()) if (statSync(file).isFile()) sum.update(file).update(readFileSync(file));

/**
 * The physics engine comes as text inside a script, which is a third larger than the engine itself, and nothing else can load
 * while the browser reads it. This puts it in a file of its own, so that the browser gets it ready while it comes in. The game
 * server and the tests keep the text.
 */
function engine(): Plugin {
  const text = /\w+\.toByteArray\("(AGFzb[\w+/=]+)"\)\.buffer/;
  return {
    name: 'engine',
    apply: (_, { command, isSsrBuild }) => command === 'build' && !isSsrBuild,
    transform(code, id) {
      if (!/rapier3d-compat.*\.mjs$/.test(id)) return;
      const found = text.exec(code);
      if (!found) throw new Error('The physics engine is no longer where it was');
      const file = this.emitFile({ type: 'asset', name: 'physics.wasm', source: Buffer.from(found[1], 'base64') });
      return { code: code.replace(text, `import.meta.ROLLUP_FILE_URL_${file}`), map: null };
    },
    // The page asks for it at once, and not only when the script is there.
    transformIndexHtml: (_, { bundle }) => Object.keys(bundle ?? {}).filter((name) => name.endsWith('.wasm')).map((name) => (
      { tag: 'link', attrs: { rel: 'preload', as: 'fetch', type: 'application/wasm', crossorigin: true, href: `/${name}` }, injectTo: 'head' as const })),
  };
}

export default defineConfig({
  plugins: [{ name: 'text', transformIndexHtml: { order: 'pre', handler: filled } }, engine()],
  define: { __BUILD__: JSON.stringify(sum.digest('hex').slice(0, 12)) },
  // What the bots have learned.
  assetsInclude: ['**/*.bin'],
  // The game server is one file that needs nothing else beside it.
  ssr: { noExternal: true },
  // In development the game server runs beside this one, with `npm start`.
  server: { proxy: { '/ws': { target: 'ws://127.0.0.1:8792', ws: true }, '/api': 'http://127.0.0.1:8792' } },
  // Some tests drive whole races, which takes long on a busy computer.
  test: { testTimeout: 60_000 },
  build: {
    target: 'es2022',
    chunkSizeWarningLimit: 2000,
    // These two change much less often than the game does, so whoever comes back after an update has them already.
    rolldownOptions: { output: { codeSplitting: { groups: [{ name: 'physics', test: /rapier3d-compat/ }, { name: 'three', test: /node_modules\/three\/build\// }] } } },
  },
});
