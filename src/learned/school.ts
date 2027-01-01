import type { Fit } from '../sim/addons';
import { built, CAST } from '../sim/cast';
import type { Race } from '../sim/race';
import type { Net } from './driver';
import { corrected } from './heist';
import { learned } from './pilots';
import { unpack } from './unpack';

type Outfits = Record<string, Record<string, Fit>>;
/** The add-ons that suit each character best on each map, as `neural/pick_outfits.py` has found them: for the cars of before, and for the realistic ones. */
const [before, realistic] = ['outfits', 'outfits-real'].map((name) => import.meta.glob<Outfits>('./brains/outfits*.json', { import: 'default', eager: true })[`./brains/${name}.json`] ?? {});

/** Gives the bots of a race what they have learned. `map` is where they race. */
export type Teach = (race: Race, map: string) => void;

/** `files` says where the net of each map and vehicle is. Whoever has the race brings them, because a page loads them when it needs them, and the server has them with it. */
export function school(files: Record<string, string>): Teach {
  const at = new Map(Object.entries(files).map(([path, url]) => [path.split('/').at(-1), url]));
  const got = new Map<string, Promise<Net>>();
  const load = (file: string): Promise<Net> => {
    const net = got.get(file) ?? fetch(file).then((r) => (r.ok ? r.arrayBuffer() : Promise.reject(new Error(r.statusText)))).then(unpack);
    got.set(file, net);
    // Without a connection the next race tries again.
    net.catch(() => got.delete(file));
    return net;
  };
  // Until a net is there, which takes less than the countdown, and where there is none, the bots drive as they always did.
  return (race, map) => {
    // The realistic cars need nets of their own, and so does Hardcore, where they take care of their spare wheel. With the cars of before, the bots of the game are better in Hardcore where there are none.
    const real = race.real ? '-real' : '';
    const fileOf = (kind: string): string | undefined => {
      const plain = at.get(`${map}-${kind}${real}.bin`);
      return race.mode === 'hardcore' ? at.get(`${map}-${kind}${real}-hardcore.bin`) ?? (race.real ? plain : undefined) : plain;
    };
    const outfits = race.real ? realistic : before;
    if (race.mode === 'heist') {
      // Here one net drives all vehicles.
      const file = at.get(`${map}-heist.bin`);
      let net: Net | null = null;
      if (file) load(file).then((it) => (net = it), () => {});
      return corrected(race, () => net);
    }
    if (built(race.bite)) for (const r of race.racers) {
      const fit = r.mind && outfits[map]?.[CAST.indexOf(r.mind)];
      if (r.bot && fit && fileOf(r.vehicle.kind)) race.equip(r.id, fit);
    }
    const nets = new Map<string, Net>();
    for (const kind of new Set(race.racers.filter((r) => r.bot).map((r) => r.vehicle.kind))) {
      const file = fileOf(kind);
      if (file) load(file).then((net) => nets.set(kind, net), () => {});
    }
    learned(race, (r) => nets.get(r.vehicle.kind) ?? null);
  };
}
