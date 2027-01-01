import { beforeAll, expect, test, vi } from 'vitest';
import { JACK } from '../src/sim/addons';
import { TIDE, VENT } from '../src/sim/arena';
import { WHEEL_BACK } from '../src/sim/damage';
import { RULES, teamOf, type Flags } from '../src/sim/flags';
import { mapAfter, modesOf, MAPS, trackOf } from '../src/sim/maps';
import { DT, initPhysics, Race, type RaceEvent } from '../src/sim/race';
import type { VehicleKind } from '../src/sim/vehicle';
import { HOME, racing, WIFI } from './network';

const arena = MAPS.ember.arena!;
const [blue, purple] = arena.bases;
vi.setConfig({ testTimeout: 120_000 });
beforeAll(async () => {
  vi.spyOn(Math, 'random').mockReturnValue(0.42);
  await initPhysics();
});

/** A match in which nobody drives, and the test puts everybody where it wants them. Odd ids are purple. */
function match(kinds: VehicleKind[] = ['jeep', 'jeep', 'jeep', 'jeep']): { race: Race; flags: Flags; put: (id: number, x: number, z: number, yaw?: number, speed?: number) => void; run: (seconds?: number) => RaceEvent[]; said: () => string[] } {
  const race = new Race(trackOf('ember'), kinds, 3);
  race.racers.forEach((r) => (r.bot = false));
  const heard: string[] = [];
  const run = (seconds = DT * 2): RaceEvent[] => {
    const all: RaceEvent[] = [];
    for (let t = 0; t < seconds; t += DT) {
      race.step();
      all.push(...race.events);
      race.events = [];
    }
    for (const e of all) if (e.type === 'flag') heard.push(`${e.what} ${e.team} by ${e.id}`);
    return all;
  };
  const put = (id: number, x: number, z: number, yaw = 0, speed = 0): void => race.racers[id].vehicle.place({ x, y: race.track.floorAt(x, 60, z) + 1, z }, yaw, speed);
  race.time = 0.01;
  return { race, flags: race.flags!, put, run, said: () => heard.splice(0) };
}

test('the teams are even, and everybody starts in their own fort', () => {
  const { race, flags, run } = match();
  run();
  expect(race.racers).toHaveLength(10);
  expect(race.racers.filter((r) => teamOf(r.id) === 0)).toHaveLength(5);
  for (const r of race.racers) {
    const b = arena.bases[teamOf(r.id)];
    expect(Math.hypot(r.vehicle.pos.x - b.x, r.vehicle.pos.z - b.z)).toBeLessThan(b.radius);
    expect(r.vehicle.fwd.x * Math.sin(b.yaw) + r.vehicle.fwd.z * Math.cos(b.yaw)).toBeGreaterThan(0.9);
  }
  expect(flags.score).toEqual([0, 0]);
  expect(modesOf(mapAfter('ember'))).toContain('flags');
  race.dispose();
});

test('a flag scores at the own base, but only while the own flag stands there', () => {
  const { race, flags, put, run, said } = match();
  put(0, purple.x, purple.z);
  run();
  expect([flags.flags[1].by, said()]).toEqual([0, ['taken 1 by 0']]);
  // The other team has the blue flag, so there is nothing to score with.
  put(1, blue.x, blue.z);
  run();
  put(1, 0, 0);
  put(0, blue.x, blue.z);
  run(0.3);
  expect([flags.flags[0].by, flags.score]).toEqual([1, [0, 0]]);
  // A bomb and a half later the thief is broken, and a friend sends the flag home.
  flags.bombed(race.racers[1], 1, race.racers[2]);
  flags.bombed(race.racers[1], 1, race.racers[2]);
  run();
  expect(flags.out(race.racers[1])).toBe(true);
  const { x, z } = flags.flags[0].pos;
  put(2, x, z);
  run(0.1);
  expect(flags.score).toEqual([1, 0]);
  expect(said()).toEqual(['taken 0 by 1', 'dropped 0 by 1', 'home 0 by 2', 'scored 1 by 0']);
  expect([flags.lives[0].scored, flags.lives[2].sent, flags.lives[2].broke]).toEqual([1, 1, 1]);
  expect(flags.flags.every((f) => f.home)).toBe(true);
  race.dispose();
});

test('a flag on the ground goes to whoever comes first, or home by itself', () => {
  const { race, flags, put, run, said } = match();
  put(0, purple.x, purple.z);
  run();
  put(0, 0, 0);
  run();
  flags.bombed(race.racers[0], 2.5, race.racers[1]);
  run();
  const { x, z } = flags.flags[1].pos;
  put(2, x, z);
  run();
  expect(flags.flags[1].by).toBe(2);
  flags.bombed(race.racers[2], 2.5, race.racers[1]);
  put(2, 120, 100);
  run(RULES.back - 1);
  expect(flags.flags[1].home).toBe(false);
  run(1.5);
  expect(flags.flags[1].home).toBe(true);
  expect(said()).toEqual(['taken 1 by 0', 'dropped 1 by 0', 'taken 1 by 2', 'dropped 1 by 2', 'home 1 by -1']);
  race.dispose();
});

test('lava breaks a vehicle, and the flag ends up where people can get it', () => {
  const { race, flags, put, run } = match();
  put(0, purple.x, purple.z);
  run();
  let lake: [number, number] | null = null;
  for (let x = -100; x < 100 && !lake; x += 5) for (let z = -100; z < 100 && !lake; z += 5) if (flags.nav.kindAt(x, z) === 'lava' && flags.nav.roomAt(x, z) <= 0 && race.track.lavaAt(x, z) > race.track.heightAt(x, z) + 1) lake = [x, z];
  put(0, ...lake!);
  const seen = run(1.5).map((e) => e.type);
  expect(seen).toContain('lava');
  expect(flags.out(race.racers[0])).toBe(true);
  const f = flags.flags[1];
  expect(f.by).toBeNull();
  expect(['open', 'bridge', 'cave']).toContain(flags.nav.kindAt(f.pos.x, f.pos.z));
  run(RULES.wait);
  // They are back at their own base, whole again, and nothing hurts them yet.
  const { pos } = race.racers[0].vehicle;
  expect(Math.hypot(pos.x - blue.x, pos.z - blue.z)).toBeLessThan(blue.radius);
  flags.bombed(race.racers[0], 1, race.racers[1]);
  expect(flags.lives[0]).toMatchObject({ health: RULES.health, out: 0 });
  race.dispose();
});

test('a ram costs the one who is hit more than the one who hits, and friends cost nothing', () => {
  const crash = (a: number, b: number, speed = 22, kinds?: VehicleKind[]): [number, number] => {
    const { race, flags, put, run } = match(kinds);
    flags.lives.forEach((l) => (l.safe = 0));
    // In front of the blue fort there is room. Nobody drives here, so uphill they would lose their speed before they hit.
    const uphill = (p: { x: number; z: number }): boolean => race.track.heightAt(p.x + 16, p.z) > race.track.heightAt(p.x, p.z);
    const s = [...Array(400)].map((_, i) => ({ x: -200 + (i % 20) * 10, z: -150 + Math.floor(i / 20) * 10 })).find((p) => !uphill(p) && Array.from({ length: 11 }, (_, k) => flags.nav.roomAt(p.x + k * 3, p.z)).every((n) => n > 8) && flags.nav.clear(p.x, p.z, p.x + 30, p.z, 6, true))!;
    put(b, s.x + 16, s.z, 0);
    put(a, s.x, s.z, Math.PI / 2, speed);
    run(24 / speed);
    const left: [number, number] = [flags.lives[a].health, flags.lives[b].health];
    race.dispose();
    return left;
  };
  const [hits, hit] = crash(0, 1);
  expect(hit).toBeLessThan(85);
  expect(hits).toBeLessThan(100);
  expect(hits).toBeGreaterThan(hit);
  expect(crash(0, 2)).toEqual([100, 100]);
  // The truck hardly feels the bike.
  const [truck, bike] = crash(0, 1, 11, ['truck', 'bike', 'jeep', 'jeep']);
  expect(bike).toBeLessThan(95);
  expect(truck).toBeGreaterThan(bike);
});

test('a bomb earns boost when a foe drives over it, and nothing when a friend does', () => {
  const paid = (id: number): number => {
    const { race, put, run } = match();
    const [x, z] = race.flags!.nav.nearest(-120, 40);
    race.bombs.list.push({ id: 0, owner: 0, pos: { x, y: race.track.floorAt(x, 60, z) + 0.35, z }, vel: { x: 0, y: 0, z: 0 }, age: 1, lies: true });
    put(id, x, z);
    const all = run(0.2);
    race.dispose();
    expect(all.some((e) => e.type === 'blast')).toBe(true);
    return all.filter((e) => e.type === 'style' && e.way === 'bomb').length;
  };
  expect([paid(1), paid(2)]).toEqual([1, 0]);
});

test('foes who drive side by side lose nothing when one of them lands a jump', () => {
  const { race, flags, put } = match();
  flags.lives.forEach((l) => (l.safe = 0));
  const s = [...Array(400)].map((_, i) => ({ x: -200 + (i % 20) * 10, z: -150 + Math.floor(i / 20) * 10 })).find((p) => Array.from({ length: 15 }, (_, k) => flags.nav.roomAt(p.x + k * 3, p.z)).every((n) => n > 8) && flags.nav.clear(p.x, p.z, p.x + 42, p.z, 6, true))!;
  put(0, s.x, s.z, Math.PI / 2, 20);
  put(1, s.x, s.z + 3.2, Math.PI / 2, 20);
  const { body, pos } = race.racers[1].vehicle;
  body.setTranslation({ x: pos.x, y: pos.y + 6, z: pos.z }, true);
  const [a, b] = race.racers.map((r) => r.vehicle);
  let [landed, near] = [false, Infinity];
  for (let t = 0; t < 1.6; t += DT) {
    race.step();
    if (b.impact < 1.5 || landed) continue;
    landed = true;
    near = Math.hypot(a.pos.x - b.pos.x, a.pos.z - b.pos.z);
  }
  expect(landed).toBe(true);
  expect(near).toBeLessThan(4.5);
  expect([flags.lives[0].health, flags.lives[1].health]).toEqual([100, 100]);
  race.dispose();
});

test('the lava comes over the paths and goes again, and the vents throw people up', () => {
  const { race, flags, put, run } = match();
  const [ax, az, bx, bz] = arena.floods[0];
  const [x, z] = [(ax + bx) / 2, (az + bz) / 2];
  race.time = 1;
  put(0, x, z);
  run(1);
  expect(flags.out(race.racers[0])).toBe(false);
  race.time = TIDE.every - TIDE.lasts - 0.1;
  run(1);
  expect(flags.out(race.racers[0])).toBe(true);
  const v = arena.vents[0];
  race.time = v.at + VENT.every * 5 - 0.5;
  put(2, v.x, v.z);
  const events = run(1);
  expect(events.filter((e) => e.type === 'vent')).toMatchObject([{ id: 2 }]);
  expect(race.racers[2].vehicle.pos.y).toBeGreaterThan(race.track.heightAt(v.x, v.z) + 3);
  race.dispose();
});

test('a vent throws somebody up who has come from another one in the same round', () => {
  const { race, put, run } = match();
  const [first, , second] = [...arena.vents].sort((a, b) => a.at - b.at);
  race.time = first.at + VENT.every * 5 - 0.1;
  put(2, first.x, first.z);
  expect(run(0.4).filter((e) => e.type === 'vent')).toHaveLength(1);
  expect(second.at).toBeGreaterThan(first.at);
  race.time = second.at + VENT.every * 5 - 0.1;
  put(2, second.x, second.z);
  expect(run(0.4).filter((e) => e.type === 'vent')).toHaveLength(1);
  race.dispose();
});

test('bots stay close to a friend who has the flag, and do not run into them', () => {
  const { race, flags, put, run } = match(['jeep']);
  put(0, purple.x, purple.z);
  run();
  expect(flags.flags[1].by).toBe(0);
  const [me, ...friends] = race.racers.filter((r) => teamOf(r.id) === 0);
  race.racers.forEach((r) => (r.bot = friends.includes(r)));
  // The carrier has stopped on open ground, and everybody else of the team starts around them.
  const [x, z] = flags.nav.nearest(-120, 40);
  put(0, x, z, 1.5);
  friends.forEach((r, i) => {
    const [a, b] = flags.nav.nearest(x + [45, -45, 30, -30][i], z + [20, -20, -45, 45][i]);
    put(r.id, a, b, Math.atan2(x - a, z - b), 12);
  });
  let near = 0;
  for (let i = 0; i < 12 * 60; i++) {
    run(DT);
    expect(me.vehicle.impact).toBeLessThan(3);
    // Whoever leads the way home waits further on.
    if (i > 5 * 60) near += friends.filter((r) => Math.hypot(r.vehicle.pos.x - me.vehicle.pos.x, r.vehicle.pos.z - me.vehicle.pos.z) < 70).length / (7 * 60);
  }
  // The guard stays at the flag.
  expect(near).toBeGreaterThan(1.8);
  race.dispose();
});

test('a bot that comes to a jump at the wrong angle turns towards it, and does not drive round in circles', () => {
  for (const start of [0, 1, 2, 3, 4, 5]) {
    const { race, flags, put, run } = match();
    const { x, z } = arena.crossings.find((q) => q.name === 'the south jump')!;
    // They are on their way to the blue flag, as if they had been turning round the place in front of the jump for a while.
    const [cx, cz] = [x + 41, z + 1];
    const a = (start * Math.PI) / 3;
    race.racers[1].bot = true;
    put(1, cx + 6.6 * Math.cos(a), cz + 6.6 * Math.sin(a), Math.atan2(Math.sin(a), -Math.cos(a)), 7);
    race['pilot']!['minds'][1].pick = 2;
    let t = 0;
    for (; t < 22 && Math.hypot(race.racers[1].vehicle.pos.x - cx, race.racers[1].vehicle.pos.z - cz) < 40; t += DT) run(DT);
    expect(t, `from ${start}`).toBeLessThan(22);
    expect(flags.out(race.racers[1])).toBe(false);
    race.dispose();
  }
});

test('nearly the whole team goes after somebody who has their flag', () => {
  const { race, flags, put, run } = match(['jeep']);
  put(1, blue.x, blue.z);
  run();
  expect(flags.flags[0].by).toBe(1);
  const [x, z] = flags.nav.nearest(-60, 60);
  put(1, x, z);
  const hunters = race.racers.filter((r) => teamOf(r.id) === 0 && r.id);
  hunters.forEach((r, i) => {
    const [a, b] = flags.nav.nearest(-150, -40 + i * 25);
    put(r.id, a, b, Math.PI / 2, 5);
  });
  race.racers.forEach((r) => (r.bot = hunters.includes(r)));
  for (let i = 0; i < 40 * 60 && flags.flags[0].by === 1; i++) run(DT);
  expect(flags.out(race.racers[1])).toBe(true);
  race.dispose();
});

test('whoever is weak can still drive up the hill to their fort, whichever number they have', () => {
  for (const id of [0, 1, 2, 3]) {
    const race = new Race(trackOf('frost'), ['truck', 'truck', 'truck', 'truck'], 3);
    race.racers.forEach((r) => (r.bot = false));
    race.time = 0.01;
    const { vehicle, controls } = race.racers[id];
    const [x, z] = [146, -1];
    vehicle.place({ x, y: race.track.heightAt(x, z) + 1, z }, Math.PI / 2, 0);
    race.flags!.lives[id].health = RULES.weak;
    // Nobody steers, and three wheels pull to one side, so they turn off again further up.
    let up = 0;
    for (let t = 0; t < 4; t += DT) {
      controls.throttle = 1;
      race.step();
      up = Math.max(up, vehicle.pos.x - x);
    }
    expect(vehicle.lost, `number ${id}`).toBeGreaterThan(0);
    expect(up, `number ${id}`).toBeGreaterThan(12);
    race.dispose();
  }
});

test.each(['flags', 'hill'] as const)('in %s a lost wheel is back after ten seconds, and comes off once until the next start', (mode) => {
  const race = new Race(trackOf('ember'), ['jeep', 'jeep', 'jeep'], 3, undefined, undefined, undefined, mode, undefined, [{}, {}, { body: 'jack' }]);
  race.racers.forEach((r) => (r.bot = false));
  race.time = 0.01;
  const { lives } = race.teams!;
  const run = (seconds: number): void => {
    for (let t = 0; t < seconds; t += DT) race.step();
  };
  const off = (id: number): boolean => race.racers[id].vehicle.lost > 0;
  // Somebody who has been whole for long loses it for the whole time as well.
  run(12);
  lives[0].health = lives[2].health = RULES.weak;
  run(1);
  expect([off(0), off(1), off(2)]).toEqual([true, false, true]);
  // The repair kit is quicker.
  run(WHEEL_BACK * JACK.back - 0.5);
  expect([off(0), off(2)]).toEqual([true, false]);
  // Another hit takes no second wheel, and does not make it last longer.
  lives[0].health = 20;
  run(WHEEL_BACK * (1 - JACK.back) - 1);
  expect(off(0)).toBe(true);
  run(1);
  expect(off(0)).toBe(false);
  lives[0].health = 10;
  run(2);
  expect(off(0)).toBe(false);
  // Whoever starts again is whole, and can lose one again.
  lives[0].health = RULES.health;
  run(0.1);
  lives[0].health = RULES.weak;
  run(0.1);
  expect(off(0)).toBe(true);
  race.dispose();
});

test('a page that has just come takes no wheel off again that is back already', () => {
  const [server, page] = [match(), match()];
  server.flags.lives[0].health = 30;
  page.race.judge = false;
  page.flags.hear(server.flags.state);
  page.run(1);
  expect(page.race.racers[0].vehicle.lost).toBe(0);
  server.flags.lives[2].health = 30;
  page.flags.hear(server.flags.state);
  page.run(1);
  expect(page.race.racers[2].vehicle.lost).toBeGreaterThan(0);
  server.race.dispose();
  page.race.dispose();
});

test('whoever has a flag cannot boost', () => {
  const { race, flags, put, run } = match();
  const r = race.racers[0];
  const lit = (): boolean => {
    r.fuel = 1;
    Object.assign(r.controls, { throttle: 1, boost: true });
    run(0.2);
    return r.vehicle.boosting;
  };
  expect(lit()).toBe(true);
  put(0, purple.x, purple.z);
  run();
  expect(flags.carried(r)).not.toBeNull();
  expect(lit()).toBe(false);
  race.dispose();
});

test('the match ends after three flags, or when the time is up', () => {
  const end = (score: [number, number], time: number): Flags['won'] => {
    const { race, flags, run } = match();
    [flags.score[0], flags.score[1]] = score;
    race.time = time;
    run();
    const { won } = flags;
    if (won === 1) expect(teamOf(race.standings[0].id)).toBe(1);
    expect(race.racers.every((r) => (r.finishedAt !== null) === (won !== null))).toBe(true);
    race.dispose();
    return won;
  };
  expect(end([3, 1], 60)).toBe(0);
  expect(end([1, 2], 60)).toBeNull();
  expect(end([1, 2], RULES.limit + 0.1)).toBe(1);
  expect(end([1, 1], RULES.limit + 0.1)).toBeNull();
  expect(end([1, 2], RULES.limit + 9)).toBe(1);
  expect(end([1, 1], RULES.limit + RULES.extra + 0.1)).toBe('draw');
});

test('the clock stands still once the match is over', () => {
  const end = (score: [number, number], time: number): [number, number] => {
    const { race, flags, run } = match();
    [flags.score[0], flags.score[1]] = score;
    race.time = time;
    run();
    const at = flags.left;
    run(1);
    const later = flags.left;
    race.dispose();
    return [at, later];
  };
  // Whoever leads when the time is up has won, so there are no two minutes more.
  expect(end([1, 2], RULES.limit - DT / 2)).toEqual([0, 0].map((n) => expect.closeTo(n, 1)));
  const [at, later] = end([3, 1], 60);
  expect(at).toBeCloseTo(RULES.limit - 60, 0);
  expect(later).toBe(at);
});

test('a fresh page does not tell old news, but it does tell what comes after', () => {
  const [server, page] = [match(), match()];
  Object.assign(server.flags.lives[0], { scored: 1 });
  server.flags.score[0] = 1;
  Object.assign(server.flags.flags[0], { by: 1, home: false });
  page.race.judge = false;
  page.flags.hear(server.flags.state);
  page.run();
  expect([page.said(), page.flags.score]).toEqual([[], [1, 0]]);
  Object.assign(server.flags.lives[2], { scored: 1 });
  server.flags.score[0] = 2;
  page.flags.hear(server.flags.state);
  page.run();
  expect(page.said()).toEqual(['scored 1 by 2']);
  server.race.dispose();
  page.race.dispose();
});

test('friends in a room see the match that the server sees, also after they come back', () => {
  const { net, friends: [a, b] } = racing([HOME, WIFI], 'ember');
  const server = (): Flags => [...net.rooms.values()][0]['race']!.flags!;
  const agree = (): void => {
    const s = server();
    for (const f of [a, b]) {
      const own = f.race!.flags!;
      expect(own.score).toEqual(s.score);
      expect(own.won).toBe(s.won);
      expect(own.flags.map((x) => [x.by, x.home])).toEqual(s.flags.map((x) => [x.by, x.home]));
      own.lives.forEach((l, i) => {
        expect(Math.abs(l.health - s.lives[i].health)).toBeLessThan(2);
        expect([l.out > 0, l.scored, l.sent, l.broke]).toEqual([s.lives[i].out > 0, s.lives[i].scored, s.lives[i].sent, s.lives[i].broke]);
      });
    }
  };
  /** News takes a moment, so this waits for a quiet one. */
  const settle = (): void => {
    for (let i = 0; ; i++) {
      try {
        return agree();
      } catch (e) {
        if (i > 40) throw e;
        net.run(0.1);
      }
    }
  };
  expect(a.race!.racers).toHaveLength(10);
  expect([teamOf(a.you), teamOf(b.you)]).toEqual([0, 1]);
  net.run(25);
  settle();
  // The server breaks somebody, and the page follows it to the base.
  const s = server();
  // The match may have broken them itself, so this waits until they drive again.
  while (s.lives[0].out) net.run(0.1);
  s.lives[0].safe = 0;
  s.bombed(s['race'].racers[0], 2.5, s['race'].racers[1]);
  net.run(1);
  expect(a.race!.flags!.out(a.race!.racers[0])).toBe(true);
  net.run(4);
  expect(a.race!.flags!.out(a.race!.racers[0])).toBe(false);
  const { pos } = a.race!.racers[0].vehicle;
  expect(Math.hypot(pos.x - blue.x, pos.z - blue.z)).toBeLessThan(70);
  // Somebody loses the connection, misses a score, and hears about it afterwards.
  b.cut();
  s.score[0] = 2;
  net.run(3);
  settle();
  s.score[1] = 3;
  net.run(1);
  settle();
  expect(b.race!.flags!.won).toBe(1);
  expect(b.race!.racers.every((r) => r.finishedAt !== null)).toBe(true);
  const before = [a.ended, b.ended];
  net.run(16);
  expect([a.ended, b.ended]).toEqual(before.map((n) => n + 1));
});
