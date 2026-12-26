import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';

const workers = Number(process.env.BALANCE_WORKERS) || 1;

/** Not part of `npm test`. Every worker is a project that runs the same file, and they share out the matches among themselves. */
export default defineConfig({
  root: fileURLToPath(new URL('..', import.meta.url)),
  test: {
    pool: 'forks',
    maxWorkers: workers,
    projects: Array.from({ length: workers }, (_, i) => ({ test: { name: `worker ${i + 1}`, include: ['balance/worker.ts'], testTimeout: 0, pool: 'forks' as const } })),
  },
});
