/** Builds the whole game with the cars of the drift yard in its races, as a page of its own to try them: `npx vite build -c trial.config.ts --mode trial`. */
import { mergeConfig, type Plugin } from 'vite';
import game from './vite.config';

const ABOUT = 'A test version of Carpocalypse, an off-road racing game in 3D in the browser, with a new way to drive in its races: pick a vehicle and a map and race 19 bots. Playing with friends does not work here.';

const page: Plugin = {
  name: 'trial',
  enforce: 'pre',
  // Nobody has learned to drive these cars yet.
  generateBundle(_, bundle) {
    for (const [file, { type, ...it }] of Object.entries(bundle)) if (type === 'asset' && 'originalFileNames' in it && it.originalFileNames.some((f) => /^src\/learned\/|\.woff$/.test(f))) delete bundle[file];
  },
  transformIndexHtml: {
    order: 'post',
    handler: (html) => html.replaceAll(/"\/(icon|app|physics|assets)/g, '"./$1').replace('</head>', `<meta name="claude:search" content="${ABOUT}"></head>`).replace('<title>Carpocalypse</title>', '<title>Carpocalypse test race</title>'),
  },
};

export default mergeConfig(game, { base: './', plugins: [page], build: { outDir: 'dist-trial', assetsInlineLimit: 0, rolldownOptions: { output: { entryFileNames: 'assets/[name].js', chunkFileNames: 'assets/[name].js', assetFileNames: 'assets/[name][extname]' } } } });
