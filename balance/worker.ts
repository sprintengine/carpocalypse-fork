import { closeSync, openSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'vitest';
import { initPhysics } from '../src/sim/race';
import type { Job } from './jobs';
import { play, type Match } from './play';
import type { Broken } from './table';

/** Takes a match, unless another worker already has it. Only one of them can create the file. */
function take(file: string): boolean {
  try {
    closeSync(openSync(file, 'wx'));
    return true;
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === 'EEXIST') return false;
    throw e;
  }
}

test('matches', async () => {
  const dir = process.env.BALANCE_DIR!;
  const jobs = JSON.parse(readFileSync(join(dir, 'jobs'), 'utf8')) as Job[];
  await initPhysics();
  for (const [i, job] of jobs.entries()) {
    if (!take(join(dir, `${i}.taken`))) continue;
    let done: Match | Broken;
    try {
      done = play(job);
    } catch (e) {
      done = { job, error: e instanceof Error ? e.message : String(e) };
    }
    // Under its own name it is always whole.
    writeFileSync(join(dir, `${i}.part`), JSON.stringify(done));
    renameSync(join(dir, `${i}.part`), join(dir, `${i}.json`));
  }
});
