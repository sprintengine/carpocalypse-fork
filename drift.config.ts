/** Builds the drift yard as a page of its own, which needs no server: `npx vite build -c drift.config.ts --mode drift`. */
import { mergeConfig, type Plugin } from 'vite';
import game from './vite.config';

const ABOUT = 'A test track for the cars of Carpocalypse, an off-road racing game in 3D in the browser. Pick a car, drive a lap over tarmac, wet tarmac, gravel, dirt, sand, mud, snow and ice, and change the engine, the weight, the tyres and the rest with sliders.';

const page: Plugin = {
  name: 'drift',
  enforce: 'pre',
  // The yard has no menu, no music, no learned bots and no ghosts, so nobody ever sees or hears those files.
  generateBundle(_, bundle) {
    for (const [file, { type, ...it }] of Object.entries(bundle)) if (type === 'asset' && 'originalFileNames' in it && it.originalFileNames.some((f) => /^src\/(music|ghosts|learned|assets\/(maps|shots))\/|\.woff$/.test(f))) delete bundle[file];
  },
  transformIndexHtml: {
    order: 'post',
    handler: (html) => html.replaceAll(/"\/(icon|app|physics|assets)/g, '"./$1').replace('</head>', `<meta name="claude:search" content="${ABOUT}"></head>`).replace('<title>Carpocalypse</title>', '<title>Carpocalypse drift yard</title>'),
  },
};

export default mergeConfig(game, { base: './', plugins: [page], build: { outDir: 'dist-drift', assetsInlineLimit: 0, rolldownOptions: { output: { entryFileNames: 'assets/[name].js', chunkFileNames: 'assets/[name].js', assetFileNames: 'assets/[name][extname]' } } } });
