/** Builds a version of the game for racing the learned bots alone, without any server: `npx vite build -c neural/try.config.ts`. */
import { mergeConfig, type Plugin } from 'vite';
import game from '../vite.config';

const swap = (code: string, from: string, to: string): string => {
  if (!code.includes(from)) throw new Error(`Not there any more: ${from}`);
  return code.replace(from, () => to);
};

const ABOUT = 'A racing game in the browser: a wild off-road race in 3D against 19 bots on seven maps. The bots taught themselves to drive with machine learning, and a switch puts the normal bots back.';

const trial: Plugin = {
  name: 'trial',
  enforce: 'pre',
  transform(code, id) {
    if (id.endsWith('/src/main.ts')) {
      const start = 'race = new Race(stage.track, friends?.kinds ?? [kind], raceSeed, undefined, undefined, friends?.bots ?? bite, playing, friends?.sides, worn);';
      return `import { teach } from '../neural/try';\n${swap(code, start, `${start.replace('friends?.bots ?? bite', "'carnage'")}\n  if (playing === 'race') teach(race, stage.id);`)}`;
    }
    if (id.endsWith('/src/text.ts')) return swap(code, "bots: { easy: 'Easy', carnage: 'Carnage' }", "bots: { easy: 'Normal', carnage: 'Learned' }");
  },
  transformIndexHtml: {
    order: 'post',
    handler: (html) => swap(html.replaceAll('"/icon', '"./icon').replaceAll('"/app', '"./app').replaceAll('"/physics', '"./physics').replaceAll('"/assets', '"./assets'), '</head>', `<meta name="claude:search" content="${ABOUT}"><style>#find,#meet,#modes{display:none!important}</style></head>`).replace('<title>Carpocalypse</title>', '<title>Carpocalypse: race the learned bots</title>'),
  },
};

// The nets keep their names, so that only they change when the bots have learned more.
export default mergeConfig(game, { base: './', plugins: [trial], build: { outDir: 'dist-try', assetsInlineLimit: 0, rolldownOptions: { output: { assetFileNames: (a: { names: string[] }) => (a.names[0]?.endsWith('.bin') ? 'brains/[name][extname]' : 'assets/[name]-[hash][extname]') } } } });
