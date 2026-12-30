import { Wreck, type Blow, type MetalKind, type Shown } from './crash';

/** Works out beside the game how the metal of vehicles bends. */
export type Ask =
  /** `left` is how much of the last dents is still there. A small `rank` goes first. */
  | { type: 'blow'; id: number; kind: MetalKind; blow: Blow; left: number; rank: number }
  | { type: 'gone'; id: number };
/** `done` comes once for every blow. `shown` is null for one that was skipped. */
export interface Answer { id: number; shown: Shown | null; done: boolean }

const self = globalThis as unknown as { onmessage: (e: MessageEvent<Ask>) => void; postMessage: (what: Answer, give?: Transferable[]) => void };
interface Job { wreck: Wreck; next: Extract<Ask, { type: 'blow' }>[]; busy: boolean; rank: number }
const jobs = new Map<number, Job>();
/** Vehicles that are gone leave their metal to the next one, because it takes a while to lay out. */
const spare = new Map<MetalKind, Wreck[]>();
const kinds = new Map<number, MetalKind>();

function begin(job: Job): void {
  const n = job.next.shift()!;
  if (n.left < 1) job.wreck[n.left ? 'fix' : 'renew'](n.left);
  job.wreck.start(n.blow);
  job.busy = true;
}

// Between two frames, the next message gets its turn.
const { port1, port2 } = new MessageChannel();
let running = false;
port1.onmessage = () => {
  let best: [number, Job] | null = null;
  for (const [id, job] of jobs) if ((job.busy || job.next.length) && (!best || job.rank < best[1].rank)) best = [id, job];
  if (!best) return void (running = false);
  const [id, job] = best;
  if (!job.busy) begin(job);
  const { shown, done } = job.wreck.next();
  if (done) job.busy = false;
  self.postMessage({ id, shown, done }, [shown.bones.buffer]);
  port2.postMessage(null);
};

self.onmessage = ({ data }) => {
  if (data.type === 'gone') {
    const [job, kind] = [jobs.get(data.id), kinds.get(data.id)];
    jobs.delete(data.id);
    kinds.delete(data.id);
    if (job && kind) {
      job.wreck.renew();
      spare.set(kind, [...(spare.get(kind) ?? []), job.wreck]);
    }
    return;
  }
  let job = jobs.get(data.id);
  if (!job) {
    jobs.set(data.id, (job = { wreck: spare.get(data.kind)?.pop() ?? new Wreck(data.kind), next: [], busy: false, rank: 0 }));
    kinds.set(data.id, data.kind);
  }
  job.rank = data.rank;
  // Whoever is hit all the time does not fall behind the race.
  if (job.next.length > 1) {
    data.left *= job.next.pop()!.left;
    self.postMessage({ id: data.id, shown: null, done: true });
  }
  job.next.push(data);
  if (!running) {
    running = true;
    port2.postMessage(null);
  }
};
