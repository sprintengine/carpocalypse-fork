import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { startVitest, type Reporter } from 'vitest/node';
import { Mistake, parse, USAGE } from './args';
import { FIELDS, jobsOf, type Order } from './jobs';
import type { Match } from './play';
import { isBroken, table, type Broken } from './table';

/** Says only what went wrong, because the tables say the rest. */
const quiet: Reporter = {
  onTestRunEnd(modules, errors) {
    for (const e of [...errors, ...modules.flatMap((m) => [...m.errors(), ...[...m.children.allTests('failed')].flatMap((t) => t.result().errors ?? [])])]) console.error(e.stack ?? e.message);
  },
};

const said = (dir: string): number => readdirSync(dir).filter((f) => f.endsWith('.json')).length;

/** Plays all matches and hands them back in their order, whoever played them. One that is missing is null. */
async function run(order: Order, dir: string): Promise<(Match | Broken | null)[]> {
  const jobs = jobsOf(order);
  writeFileSync(join(dir, 'jobs'), JSON.stringify(jobs));
  const workers = Math.min(order.workers, jobs.length);
  Object.assign(process.env, { BALANCE_DIR: dir, BALANCE_WORKERS: String(workers) });
  console.error(`${jobs.length} matches with ${workers} at a time, seed ${order.base}`);
  const news = setInterval(() => console.error(`${said(dir)} of ${jobs.length}`), 15_000);
  try {
    const vitest = await startVitest('test', [], { config: 'balance/vitest.config.ts', watch: false, reporters: [quiet] });
    await vitest.close();
  } finally {
    clearInterval(news);
  }
  return jobs.map((_, i) => {
    const file = join(dir, `${i}.json`);
    return existsSync(file) ? (JSON.parse(readFileSync(file, 'utf8')) as Match | Broken) : null;
  });
}

/** What `npm run balance` does. It returns 0 only when every match was played to some end. */
export async function main(args: string[]): Promise<number> {
  let order: Order;
  try {
    order = parse(args, process.env);
  } catch (e) {
    if (!(e instanceof Mistake)) throw e;
    console.error(`${e.message}\n\n${USAGE}`);
    return 1;
  }
  const dir = mkdtempSync(join(tmpdir(), 'balance-'));
  try {
    const all = await run(order, dir);
    const there = all.filter((m) => m !== null);
    for (const map of order.maps) {
      for (const field of FIELDS) {
        const some = there.filter(({ job }) => job.map === map && job.field === field);
        if (some.length) console.log(`\n${table(some)}`);
      }
    }
    const lost = all.length - there.length;
    if (lost) console.error(`\n${lost} matches are missing, because a worker stopped.`);
    return lost || there.some(isBroken) ? 1 : 0;
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}
