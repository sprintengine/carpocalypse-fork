// Node cannot load the sources by itself, because they import each other without file endings. This makes one file of each program.
import { fileURLToPath } from 'node:url';
import { build } from 'vite';

const root = fileURLToPath(new URL('..', import.meta.url));
for (const name of process.argv.slice(2)) {
  await build({ root, configFile: false, assetsInclude: ['**/*.bin'], logLevel: 'error', publicDir: false, build: { ssr: `neural/${name}.ts`, outDir: 'node_modules/.neural', target: 'node22', minify: false, emptyOutDir: false, rollupOptions: { output: { entryFileNames: '[name].mjs' } } } });
}
