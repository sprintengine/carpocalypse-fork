import { beforeAll, expect, test, vi } from 'vitest';
import { Room } from '../src/net/room';
import { readNews, writeMine, type News, type Tell } from '../src/net/wire';
import { trackOf } from '../src/sim/maps';
import { BURN, DT, initPhysics, Race, type Racer } from '../src/sim/race';
import type { Route, Track } from '../src/sim/track';
import { v3 } from '../src/sim/vec';
import { KINDS, PACE, type VehicleKind } from '../src/sim/vehicle';

// Physics takes a while on a busy machine.
vi.setConfig({ testTimeout: 60_000 });

let track: Track;
beforeAll(async () => {
  await initPhysics();
  track = trackOf('cauldron');
});

const road = (name: string): Route => track.routes.find((r) => r.name === name)!;

/** A race with one person in it, at `d` metres along a road. `turn` is how far they look to the left, in radians. */
function drop(kind: VehicleKind, name: string, d: number, speed: number, turn = 0): { race: Race; r: Racer } {
  const race = new Race(track, [kind], 1, 3, 1);
  while (race.time < 1) race.step();
  const r = race.racers[0];
  const route = road(name);
  const p = route.samples[Math.round(d / route.step)];
  Object.assign(r, { route, s: p.s, progress: p.s - track.startS, far: -Infinity });
  r.vehicle.place(v3(p.x, p.y + 1, p.z), Math.atan2(p.tx, p.tz) + turn, speed);
  race.events = [];
  return { race, r };
}

test('twenty bots finish three laps in about four minutes, and no road is always the best', () => {
  // In carnage they push each other off all the time, which says nothing about the roads.
  const race = new Race(track, [], 1, undefined, undefined, 'easy');
  const at = race.racers.map(() => ({ name: '', since: 0 }));
  const times: Record<string, number[]> = {};
  while (race.time < 330 && race.racers.some((r) => r.finishedAt === null)) {
    race.step();
    race.events = [];
    for (const r of race.racers) {
      const a = at[r.id];
      if (a.name === r.route.name) continue;
      // Whoever swaps roads halfway does not count for either of them.
      const all = race.time - a.since;
      if (a.name && r.route.s0 !== road(a.name).s0 && all > 6) (times[a.name] ??= []).push(all);
      Object.assign(a, { name: r.route.name, since: race.time });
    }
  }
  const ends = race.racers.map((r) => r.finishedAt ?? Infinity);
  expect(Math.min(...ends)).toBeGreaterThan(200);
  // Whoever is last meets the most oil.
  expect(Math.max(...ends)).toBeLessThan(320);
  for (const split of ['hangman fork', 'the gallows', 'the breach', 'widowmaker', 'hot crust']) {
    const [rim, ledge] = ['rim', 'ledge'].map((w) => {
      const all = times[`${split}, ${w}`];
      expect(all.length, `${split}, ${w}`).toBeGreaterThan(5);
      // The middle one, because a few falls would say more about luck than about the road.
      return all.sort((a, b) => a - b)[all.length >> 1];
    });
    expect(Math.abs(rim - ledge), split).toBeLessThan(2.5);
  }
  for (const cut of ['the rib', 'the big jump', 'the broken bridge']) expect(times[cut].length, cut).toBeGreaterThan(2);
  race.dispose();
}, 60000);

test('whoever turns left goes into the volcano, wherever they are on the lower roads', () => {
  for (const [name, d] of [['start', 80], ['hangman fork, ledge', 170], ['the breach, ledge', 200], ['before widowmaker', 60], ['hot crust, ledge', 150]] as const) {
    const { race, r } = drop('jeep', name, d, 16, 0.9);
    let [touched, back] = [0, 0];
    const from = race.time;
    while (race.time < from + 9 && !back) {
      race.step();
      for (const e of race.events) {
        if (e.type === 'lava') touched ||= race.time;
        if (e.type === 'reset') back = race.time;
      }
      race.events = [];
    }
    expect(touched - from, name).toBeGreaterThan(0);
    expect(touched - from, name).toBeLessThan(4);
    expect(back - touched, name).toBeLessThan(BURN + 0.8);
    for (let i = 0; i < 30; i++) race.step();
    expect(r.offTrack, name).toBeLessThan(0);
    race.dispose();
  }
});

test.each(KINDS.flatMap((kind) => [['the big jump', kind], ['before the breach', kind]] as const))('%s: a %s gets across with the boost', (name, kind) => {
  const broken = road(name).samples.filter((p) => !p.solid);
  const { race, r } = drop(kind, name, broken[0].d - 62, 24);
  r.bot = true;
  const seen: string[] = [];
  let air = 0;
  for (let i = 0; i < 60 * 5; i++) {
    race.step();
    air = Math.max(air, r.vehicle.airTime);
    seen.push(...race.events.map((e) => e.type));
    race.events = [];
  }
  expect(air).toBeGreaterThan(1);
  expect(seen).not.toContain('lava');
  expect(r.s).toBeGreaterThan(broken.at(-1)!.s);
  race.dispose();
});

test.each(KINDS.flatMap((kind) => [['the big jump', kind], ['before the breach', kind]] as const))('%s: a %s that is put back just before the gap can still get across', (name, kind) => {
  const broken = road(name).samples.filter((p) => !p.solid);
  const { race, r } = drop(kind, name, broken[0].d - 4, 0);
  race.reset(r);
  Object.assign(r, { bot: true, fuel: 0 });
  race.events = [];
  for (let i = 0; i < 60 * 12; i++) race.step();
  expect(race.events.map((e) => e.type)).not.toContain('lava');
  expect(race.events.map((e) => e.type)).not.toContain('reset');
  expect(r.s).toBeGreaterThan(broken.at(-1)!.s);
  race.dispose();
});

test('friends can race here together, and a fall looks the same to everybody', () => {
  let now = 1000;
  // The room picks the same race every time.
  const random = vi.spyOn(Math, 'random').mockReturnValue(0.42);
  const room = new Room('TEST', 'canyon', () => now);
  const [a, b] = ['a', 'b'].map((name) => {
    const p = { token: '', told: [] as Tell[], news: null as News | null };
    p.token = room.join((d) => {
      if (typeof d === 'string') p.told.push(JSON.parse(d) as Tell);
      else p.news = readNews(d.slice().buffer as ArrayBuffer);
    }, 'jeep', undefined, () => name)!;
    return p;
  });
  room.hear(a.token, { t: 'swap', n: 0, map: 'cauldron', mode: 'race' });
  for (const p of [a, b]) room.hear(p.token, { t: 'ready' });
  now += 5000;
  room.tick();
  const start = a.told.find((m) => m.t === 'start')!;
  random.mockRestore();
  expect(b.told.find((m) => m.t === 'start')).toMatchObject({ map: 'cauldron', seed: start.seed });

  const own = new Race(track, start.kinds, start.seed);
  const me = own.racers[start.you];
  own.judge = false;
  for (const r of own.racers) r.remote = r !== me;
  // They drive like a bot, over the gap too, until they turn left into the lava.
  me.bot = true;
  let [acc, fell, back] = [0, 0, 0];
  const play = (seconds: number): void => {
    for (let t = 0; t < seconds; t += 0.05) {
      now += 50;
      a.news?.racers.forEach((n, i) => i !== start.you && own.follow(own.racers[i], n.moving, 0));
      for (acc += 0.05 * PACE; acc >= DT; acc -= DT) {
        own.step();
        for (const e of own.events) {
          if (e.type === 'lava' && e.id === start.you) fell++;
          if (e.type === 'reset' && e.id === start.you && fell) back++;
        }
        own.events = [];
      }
      room.hear(a.token, writeMine(me, 0, now, 0));
      room.tick();
    }
  };
  const apart = (): number => {
    const [p, q] = [me.vehicle.pos, b.news!.racers[start.you].moving.pos];
    return Math.hypot(p.x - q.x, p.y - q.y, p.z - q.z);
  };
  play(62);
  // Others may knock them into the lava a few times on the way there.
  for (let i = 0; i < 12 && me.progress <= 1000; i++) play(5);
  expect(me.progress).toBeGreaterThan(1000);
  expect(apart()).toBeLessThan(3);
  [fell, back] = [0, 0];
  // Another vehicle can knock them straight again, so they may need more than one try.
  for (let tries = 0; tries < 4 && !fell; tries++) {
    me.bot = true;
    // From the rim road they would land on the ledge road first, so they wait for a road beside the lava.
    for (let i = 0; i < 40 && !(/^(start|before )/.test(me.route.name) && !me.vehicle.airTime && !me.ragdoll && !me.burn); i++) play(0.5);
    // Somebody may have rammed them into the lava already, which does not count.
    [fell, back] = [0, 0];
    me.bot = false;
    Object.assign(me.controls, { throttle: 1, steer: 0, brake: 0, handbrake: false });
    const p = me.vehicle.pos;
    const heading = track.sampleAt(me.route, me.s);
    me.vehicle.place(v3(p.x, p.y + 0.5, p.z), Math.atan2(heading.tx, heading.tz) + 0.9, 16);
    play(4);
  }
  for (let i = 0; i < 8 && !back; i++) play(0.5);
  expect([fell, back]).toEqual([1, 1]);
  me.controls.throttle = 0;
  me.bot = true;
  play(3);
  expect(me.offTrack).toBeLessThan(0);
  expect(apart()).toBeLessThan(3);
  expect(b.news!.racers[start.you].progress).toBeCloseTo(me.progress, -1);
  own.dispose();
  room.close();
}, 60000);
