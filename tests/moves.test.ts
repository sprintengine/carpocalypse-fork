import { beforeAll, expect, test, vi } from 'vitest';
import { readMine, writeMine } from '../src/net/wire';
import { RULES } from '../src/sim/flags';
import { trackOf } from '../src/sim/maps';
import { FIRE, MOVES, OIL } from '../src/sim/moves';
import { landmarks } from '../src/sim/props';
import { RIDE } from '../src/sim/ride';
import { DT, initPhysics, Race, type RaceEvent, type Racer } from '../src/sim/race';
import { WATER_Y } from '../src/sim/track';
import { add, v3 } from '../src/sim/vec';
import { KINDS } from '../src/sim/vehicle';
import { MOBILE, racing, WIFI } from './network';
import { pair } from './pair';

vi.setConfig({ testTimeout: 60_000 });
beforeAll(initPhysics);

const harmed = (seen: RaceEvent[], id: number): boolean => seen.some((e) => (e.type === 'wheel' || e.type === 'thrown') && e.id === id);

test.each(KINDS)('a %s uses its move once, and has to wait for the next one', (kind) => {
  const { race, a, seen, run, press } = pair(kind, 'jeep', 60);
  a.charge = 0.9;
  a.controls.move = true;
  run(0.1);
  expect(seen.filter((e) => e.type === 'move')).toHaveLength(0);
  press();
  run(0.1);
  a.controls.move = true;
  run(MOVES[kind].again - 1, () => (a.controls.move = true));
  expect(seen.filter((e) => e.type === 'move')).toMatchObject([{ id: 0, move: MOVES[kind].move }]);
  race.dispose();
});

test.each(KINDS)('a missile from the jeep hits a %s ahead, and takes a wheel', (kind) => {
  const { race, a, b, seen, run, press, struck } = pair('jeep', kind, 35, 18, 3);
  expect(race.moves.target(a)?.id).toBe(1);
  press();
  run(2.5);
  expect(struck()).toMatchObject([{ id: 1, by: 0, move: 'missile' }]);
  expect(seen.filter((e) => e.type === 'wheel')).toMatchObject([{ id: b.id }]);
  expect(seen).toContainEqual(expect.objectContaining({ type: 'blast', id: a.id }));
  expect(harmed(seen, a.id)).toBe(false);
  expect(race.moves.missiles).toHaveLength(0);
  expect(seen).toContainEqual({ type: 'style', id: 0, way: 'move' });
  race.dispose();
});

test('a bike jumps over a missile that is after it, and over a truck', () => {
  const { race, b, run, press, struck, seen } = pair('jeep', 'bike', 45);
  press();
  run(DT, undefined);
  // It is 45 m away at first, and gets closer by 20 to 30 m in a second.
  while (race.moves.missiles.length && Math.hypot(race.moves.missiles[0].pos.x - b.vehicle.pos.x, race.moves.missiles[0].pos.z - b.vehicle.pos.z) > 12) run(DT);
  press(b);
  run(2);
  expect(struck()).toHaveLength(0);
  expect(harmed(seen, 1)).toBe(false);
  race.dispose();

  const over = pair('bike', 'truck', 16, 20);
  over.b.vehicle.place(over.b.vehicle.pos, Math.atan2(over.b.vehicle.fwd.x, over.b.vehicle.fwd.z), 4);
  over.b.controls.throttle = 0;
  over.press();
  expect(over.flies(over.a, 0.9)).toBeGreaterThan(3);
  over.run(1.5);
  expect(over.seen.some((e) => e.type === 'thrown')).toBe(false);
  // The jets do the work, so nobody is paid for it.
  expect(over.seen.some((e) => e.type === 'style' && e.way === 'air')).toBe(false);
  over.race.dispose();
});

test.each(KINDS)('the bumper of a truck throws a %s in front of it into the air, and nobody further away', (kind) => {
  const near = pair('truck', kind, 6);
  near.press();
  expect(near.flies(near.b, 1.2)).toBeGreaterThan(3.5);
  expect(near.struck()).toMatchObject([{ id: 1, by: 0, move: 'flip' }]);
  near.race.dispose();
  for (const [gap, side] of [[14, 0], [9.5, 0], [0, 4], [-7, 0]]) {
    const far = pair('truck', kind, gap, 18, side);
    far.press();
    far.run(0.4);
    expect(far.struck(), `${gap} m ahead, ${side} m beside`).toHaveLength(0);
    far.race.dispose();
  }
});

test('a car dashes away, and the tyres of whoever drives through its fire burn and then pop', () => {
  const { race, a, b, run, press, struck } = pair('buggy', 'jeep', -14, 24);
  a.controls.throttle = b.controls.throttle = 1;
  press();
  run(FIRE.seconds);
  expect(a.vehicle.speed).toBeGreaterThan(30);
  expect(a.vehicle.scorched).toBe(0);
  expect(race.moves.flames.length).toBeGreaterThan(8);
  run(1);
  expect(b.vehicle.scorched).toBeGreaterThan(0);
  // They burn for a while first, and until then they are as good as ever.
  expect(b.vehicle.speed).toBeGreaterThan(30);
  expect(b.vehicle.flat).toBe(0);
  expect(struck()).toHaveLength(1);
  run(FIRE.pops);
  expect(b.vehicle.flat).toBeGreaterThan(0);
  run(1);
  expect(race.moves.flames).toHaveLength(0);
  expect(b.vehicle.scorched).toBe(0);
  race.dispose();
});

test('a tanker spills oil, and whoever drives into it slides as on ice until it has worn off', () => {
  const { race, a, b, run, press, struck, seen } = pair('tanker', 'jeep', -20, 22);
  press();
  run(OIL.seconds);
  const { length } = race.moves.pools;
  expect(length).toBeGreaterThan(10);
  expect(struck()).toMatchObject([{ id: 1, by: 0, move: 'oil' }]);
  expect(b.vehicle.oiled).toBeGreaterThan(0);
  // It does not matter to the one who spilt it, and it is paid for once.
  expect(a.vehicle.oiled).toBe(0);
  expect(seen.filter((e) => e.type === 'style' && e.way === 'move')).toHaveLength(1);
  run(1);
  expect(race.moves.pools).toHaveLength(length);
  run(OIL.lasts + OIL.slip);
  expect(race.moves.pools).toHaveLength(0);
  expect(b.vehicle.oiled).toBe(0);
  race.dispose();
});

test('oil takes the grip of people and of bots, and the river washes it off', () => {
  for (const [kind, own] of [['jeep', true], ['jeep', false], ['bike', true], ['bike', false]] as const) {
    /** How far the way that somebody goes turns in a second of steering, in radians. */
    const turned = (oiled: number): number => {
      const { race, b } = pair('tanker', kind, 60, 24);
      const v = b.vehicle;
      const from = { ...v.body.linvel() };
      for (let t = 0; t < 60; t++) {
        // Bots that drive as they did before the realistic cars.
        if (!own) v.real = null;
        v.pro = own && kind !== 'bike';
        v.ride = own && kind === 'bike' ? RIDE : null;
        v.oiled = oiled;
        v.step(DT, { throttle: 0, brake: 0, steer: 1, handbrake: false });
        race.world.step();
        v.after(DT);
      }
      const to = v.body.linvel();
      race.dispose();
      return Math.abs(Math.atan2(from.x * to.z - from.z * to.x, from.x * to.x + from.z * to.z));
    };
    expect(turned(1), `${kind} of a ${own ? 'person' : 'bot'}`).toBeLessThan(turned(0) * 0.65);
  }
  const { race, b, run } = pair('tanker', 'jeep', 60);
  const { track } = race;
  const wet = [track.main, ...track.branches].flatMap((r) => r.samples).find((p) => p.solid && track.heightAt(p.x, p.z) < WATER_Y - 0.4)!;
  b.vehicle.place(v3(wet.x, track.heightAt(wet.x, wet.z) + 1, wet.z), 0, 0);
  b.vehicle.oiled = 1;
  run(0.1);
  expect(b.vehicle.inWater).toBe(true);
  expect(b.vehicle.oiled).toBe(0);
  race.dispose();
});

test('everybody hears about a move once, and it hits the one that the player saw', () => {
  const [here, there] = [pair('truck', 'jeep', 6), pair('truck', 'jeep', 6)];
  // On the other computer the jeep is driven there, and it is a little further on than the player saw.
  there.a.remote = true;
  here.b.remote = true;
  const { pos, fwd } = there.b.vehicle;
  there.b.vehicle.body.setTranslation(add(pos, v3(fwd.x * 4, 0, fwd.z * 4)), true);
  here.press();
  for (let i = 0; i < 40; i++) {
    here.run(DT);
    if (i % 4 === 0) there.race.follow(there.a, readMine(writeMine(here.a, 1, 1, 0))!.me, 0);
    there.run(DT);
  }
  expect(there.seen.filter((e) => e.type === 'move')).toHaveLength(1);
  expect(there.struck()).toMatchObject([{ id: 1, by: 0 }]);
  expect(there.b.vehicle.grounded).toBe(0);
  here.race.dispose();
  there.race.dispose();
});

test('a missile does not start behind a board that the jeep stands against', () => {
  const { race, a, run, press } = pair('jeep', 'bike', 60);
  const { track } = race;
  for (const { x, y, z, yaw } of landmarks(track).signs) {
    // The board is 24 cm thick, and the missile leaves 40 cm in front of the nose.
    a.vehicle.place(v3(x - Math.sin(yaw) * 2, y + 1, z - Math.cos(yaw) * 2), yaw, 0);
    a.controls.throttle = 0;
    race.time = 5;
    press();
    let far = 0;
    run(0.5, () => race.moves.missiles.forEach((m) => (far = Math.max(far, (m.pos.x - x) * Math.sin(yaw) + (m.pos.z - z) * Math.cos(yaw)))));
    expect(far).toBeLessThanOrEqual(0);
  }
  race.dispose();
});

test('a car that is put back on the road in the middle of its dash leaves no more fire', () => {
  const { race, a, run, press } = pair('buggy', 'jeep', 60);
  press();
  run(0.4);
  const { length } = race.moves.flames;
  expect(length).toBeGreaterThan(1);
  race.reset(a);
  run(1);
  expect(race.moves.flames).toHaveLength(length);
  race.dispose();
});

test.each([['fire', 'buggy', 'scorched'], ['oil', 'tanker', 'oiled']] as const)('%s counts on every computer, also when the news of it comes late', (move, kind, state) => {
  const [here, there] = [pair(kind, 'jeep', -11, 24), pair(kind, 'jeep', -11, 24)];
  there.a.remote = here.b.remote = true;
  here.press();
  while (!here.struck().length && here.race.time < 8) here.run(DT);
  expect(here.struck()).toHaveLength(1);
  there.race.follow(there.a, readMine(writeMine(here.a, 1, 1, 0))!.me, 0);
  there.b.vehicle.place(add(there.a.vehicle.pos, v3(-there.a.vehicle.fwd.x * 11, 0, -there.a.vehicle.fwd.z * 11)), Math.atan2(there.a.vehicle.fwd.x, there.a.vehicle.fwd.z), 24);
  there.run(1.5);
  expect(there.b.vehicle[state]).toBeGreaterThan(0);
  expect(there.struck()).toMatchObject([{ id: 1, by: 0, move }]);
  here.race.dispose();
  there.race.dispose();
});

test('nobody can throw friends, or everybody on the map, or again and again, whatever their browser says', () => {
  const race = new Race(trackOf('ember'), ['truck', 'jeep', 'jeep', 'jeep'], 3);
  race.time = 5;
  for (const l of race.flags!.lives) l.safe = 0;
  const [a, near, friend] = race.racers;
  a.remote = true;
  const { pos, fwd } = a.vehicle;
  const beside = (d: number): void => near.vehicle.place(add(pos, v3(fwd.x * d, 0, fwd.z * d)), 0, 0);
  beside(6);
  const says = (uses: number, whom: number[]): number[] => {
    race.events = [];
    const m = readMine(writeMine(a, 1, 1, 0))!.me;
    race.follow(a, { ...m, move: { uses, whom, seen: 0 } }, 0);
    return race.events.flatMap((e) => (e.type === 'struck' ? [e.id] : []));
  };
  const all = race.racers.map((r) => r.id);
  expect(says(1, all)).toEqual([near.id]);
  expect(friend.vehicle.body.linvel().y).toBeLessThan(1);
  // Counting up or down makes no new move of it, and neither does naming them later.
  for (const uses of [2, 3, 2, 1]) for (const whom of [[], all]) expect(says(uses, whom)).toEqual([]);
  a.used = 5;
  for (const uses of [0, 15]) for (const whom of [[], all]) expect(says(uses, whom)).toEqual([]);
  race.dispose();
});

test('nobody is thrown again by messages from before a bot used the bumper for somebody', () => {
  const race = new Race(trackOf('ember'), ['truck', 'jeep'], 3);
  race.time = 5;
  for (const l of race.flags!.lives) l.safe = 0;
  const [a, old] = race.racers;
  a.remote = true;
  const { pos, fwd } = a.vehicle;
  old.vehicle.place(add(pos, v3(fwd.x * 6, 0, fwd.z * 6)), 0, 0);
  Object.assign(a, { uses: 5, used: 0, whom: [] });
  // The first one must not make the next ones look new.
  for (let i = 0; i < 3; i++) race.moves.hear(a, { uses: 4, whom: [old.id], seen: 0 }, false);
  expect(race.events.filter((e) => e.type === 'struck')).toEqual([]);
  // Somebody else that the last use has caught as well still flies.
  race.moves.hear(a, { uses: 5, whom: [old.id], seen: 0 }, false);
  expect(race.events.filter((e) => e.type === 'struck')).toHaveLength(1);
  race.dispose();
});

test('a move spares friends in capture the flag, and costs foes health', () => {
  const race = new Race(trackOf('ember'), ['truck', 'jeep', 'jeep', 'jeep'], 3);
  race.racers.forEach((r) => (r.bot = false));
  race.time = 0.01;
  const put = (id: number, x: number, z: number): void => race.racers[id].vehicle.place({ x, y: race.track.floorAt(x, 60, z) + 1, z }, 0, 0);
  const { x, z } = trackOf('ember').map.arena!.crossings[0];
  put(0, x, z);
  // One friend and one foe, side by side in front of the truck.
  put(2, x - 1.4, z + 5.5);
  put(1, x + 1.4, z + 5.5);
  for (const l of race.flags!.lives) l.safe = 0;
  Object.assign(race.racers[0], { charge: 1 });
  race.racers[0].controls.move = true;
  race.step();
  expect(race.events.filter((e) => e.type === 'struck')).toMatchObject([{ id: 1, by: 0 }]);
  expect(race.flags!.lives[1].health).toBeLessThan(RULES.health);
  // The two still rub against each other a little.
  expect(race.flags!.lives[2].health).toBeGreaterThan(RULES.health - 1);
  race.dispose();
});

test('no move gets lost on a bad connection, and none happens twice', () => {
  const { net, friends: [me, friend] } = racing([MOBILE, WIFI]);
  net.run(5);
  const room = [...net.rooms.values()][0];
  const server = (room as unknown as { race: Race }).race;
  const uses = [server, friend.race!].map((race) => {
    const spy = vi.spyOn(race.moves as unknown as { use: (r: Racer) => void }, 'use');
    return () => spy.mock.calls.filter(([r]) => r.id === me.you).length;
  });
  const own = vi.spyOn(me.race!.moves as unknown as { use: (r: Racer) => void }, 'use');
  const used = (): number => own.mock.calls.filter(([r]) => r.id === me.you).length;
  const r = me.race!.racers[me.you];
  let next = net.now;
  net.run(40, () => {
    r.charge = 0;
    if (net.now < next) return;
    next = net.now + 2500;
    // A bot is at the wheel here, so the test presses the button for it.
    if (r.vehicle.crewed && !r.burn && !r.wait) (me.race!.moves as unknown as { use: (r: Racer, whom: number[]) => void }).use(r, []);
  });
  // The last one gets there as well.
  net.run(2, () => (r.charge = 0));
  expect(used()).toBeGreaterThan(8);
  expect(uses.map((n) => n())).toEqual([used(), used()]);
});

test('a move of a bot that drives for somebody who is away is seen once, and so is one from just before', () => {
  const { net, friends: [me, friend] } = racing([WIFI, WIFI]);
  net.run(5);
  const server = ([...net.rooms.values()][0] as unknown as { race: Race }).race;
  type Inside = { use: (r: Racer, whom: number[]) => void };
  const all = [server, me.race!, friend.race!];
  const spies = all.map((race) => vi.spyOn(race.moves as unknown as Inside, 'use'));
  const seen = (): number[] => spies.map((s) => s.mock.calls.filter(([r]) => r.id === me.you).length);
  const hold = (): void => all.forEach((race) => race.racers.forEach((r) => (r.charge = 0)));
  const use = (race: Race): void => (race.moves as unknown as Inside).use(race.racers[me.you], []);
  const away = me as unknown as { hidden: boolean };
  // The server's bot uses it, and they come back before the server has taken over for good.
  away.hidden = true;
  net.run(1.3, hold);
  expect(server.racers[me.you].remote).toBe(false);
  use(server);
  net.run(0.5, hold);
  away.hidden = false;
  net.run(2, hold);
  expect(seen()).toEqual([1, 0, 1]);
  // They use it themselves, and the page stops at that moment.
  away.hidden = true;
  use(me.race!);
  net.run(1.6, hold);
  away.hidden = false;
  net.run(2, hold);
  expect(seen()).toEqual([2, 1, 2]);
  // A page that was hidden does not see what the others did long ago.
  const late = vi.spyOn(me.race!.moves as unknown as Inside, 'use');
  away.hidden = true;
  net.run(2, hold);
  late.mockClear();
  (server.moves as unknown as Inside).use(server.racers.find((r) => r.id !== me.you && r.id !== friend.you)!, [me.you]);
  net.run(3, hold);
  away.hidden = false;
  net.run(1, hold);
  expect(late).not.toHaveBeenCalled();
});

test('a missile flies over lava and up the other bank, but a wall stops the bumper', () => {
  const race = new Race(trackOf('ember'), ['jeep', 'jeep'], 3, undefined, 2);
  race.time = 0.01;
  const { track } = race;
  const kind = track.map.arena!.kind;
  const [a, b] = race.racers;
  const place = (r: Racer, x: number, z: number, yaw: number): void => r.vehicle.place(v3(x, track.heightAt(x, z) + 1, z), yaw, 0);
  let [shots, hits] = [0, 0];
  for (let i = 0; i < 4000 && shots < 30; i++) {
    const [x, z, yaw] = [((i * 37) % 240) - 120, ((i * 91) % 220) - 110, i * 2.4];
    const at = (d: number): [number, number] => [x + Math.sin(yaw) * d, z + Math.cos(yaw) * d];
    const wet = Array.from({ length: 45 }, (_, d) => track.lavaAt(...at(d)) > track.heightAt(...at(d))).filter(Boolean).length;
    if (wet < 8 || kind(x, z) !== 'open' || kind(...at(45)) !== 'open') continue;
    place(a, x, z, yaw);
    place(b, ...at(45), yaw);
    Object.assign(race.flags!.lives[1], { safe: 0, out: 0, health: 100 });
    b.ragdoll?.remove();
    b.ragdoll = null;
    race.world.step();
    for (const r of [a, b]) r.vehicle.step(0, r.controls);
    if (race.moves.target(a) !== b) continue;
    shots++;
    race.events = [];
    const moves = race.moves as unknown as { use: (r: Racer, whom: number[]) => void; fly: (m: unknown, dt: number) => void };
    moves.use(a, [1]);
    while (race.moves.missiles.length) moves.fly(race.moves.missiles[0], DT);
    if (race.events.some((e) => e.type === 'struck')) hits++;
  }
  expect(shots).toBeGreaterThan(10);
  expect(hits / shots).toBeGreaterThan(0.75);
  race.dispose();
});

test('whoever comes back to a page that slept sees the next move at once, and nobody is burnt twice by one fire', () => {
  const race = new Race(trackOf('canyon'), ['jeep', 'buggy'], 3, 1, 2);
  race.time = 5;
  const [jeep, buggy] = race.racers;
  jeep.remote = buggy.remote = true;
  race.moves.hear(jeep, { uses: 1, whom: [], seen: 0 }, false);
  expect(jeep.used).toBe(0);
  // The page slept for a while, and hardly any of its own time has passed.
  race.moves.hear(jeep, { uses: 1, whom: [], seen: 0 }, true);
  race.events = [];
  race.moves.hear(jeep, { uses: 2, whom: [], seen: 0 }, false);
  expect(race.events.filter((e) => e.type === 'move')).toHaveLength(1);

  race.moves.hear(buggy, { uses: 1, whom: [], seen: 0 }, false);
  buggy.whom.push(jeep.id);
  race.moves.hear(buggy, { uses: 1, whom: [], seen: 0 }, true);
  expect(buggy.whom).toEqual([jeep.id]);
  race.dispose();
});

test.each([['bumper', {}], ['slam', { move: 'other' }]] as const)('the %s of a truck that is far away on your own screen does not throw you, also not once it comes near', (_, fit) => {
  for (const [far, thrown] of [[6, 1], [12, 0], [30, 0]]) {
    const { race, a, b } = pair('truck', 'jeep', far);
    a.remote = true;
    race.equip(0, fit, true);
    const says = (uses: number): number => {
      race.events = [];
      race.moves.hear(a, { uses, whom: [b.id], seen: 0 }, false);
      return race.events.filter((e) => e.type === 'struck').length;
    };
    const { y } = b.vehicle.body.linvel();
    expect(says(1), `${far} m`).toBe(thrown);
    expect(b.vehicle.body.linvel().y > y + 1).toBe(!!thrown);
    // The same news comes with every message.
    const { pos, fwd } = a.vehicle;
    b.vehicle.place(add(pos, v3(fwd.x * 6, 0, fwd.z * 6)), 0, 0);
    expect(says(1)).toBe(0);
    race.dispose();
  }
});

test('the news of a move counts from where the truck is by that news, and not from where it was drawn before', () => {
  for (const [drawn, told, thrown] of [[30, 6, 1], [6, 30, 0]]) {
    const { race, a, b } = pair('truck', 'jeep', drawn);
    a.remote = true;
    const m = readMine(writeMine(a, 1, 1, 0))!.me;
    const { fwd } = a.vehicle;
    const pos = add(b.vehicle.pos, v3(-fwd.x * told, 0, -fwd.z * told));
    race.events = [];
    race.follow(a, { ...m, pos, move: { uses: 1, whom: [b.id], seen: 0 } }, 0);
    expect(race.events.filter((e) => e.type === 'struck')).toHaveLength(thrown);
    race.dispose();
  }
});

test('where the server takes health for a hit, everybody believes it from further away', () => {
  const race = new Race(trackOf('ember'), ['truck', 'jeep'], 3);
  race.time = 5;
  for (const l of race.flags!.lives) l.safe = 0;
  const [a, b] = race.racers;
  a.remote = true;
  for (const [i, [far, struck]] of [[20, 1], [60, 0]].entries()) {
    a.used = 99;
    race.events = [];
    race.moves.hear(a, { uses: i + 1, whom: [b.id], seen: 0 }, false, add(b.vehicle.pos, v3(far, 0, 0)));
    expect(race.events.filter((e) => e.type === 'struck'), `${far} m`).toHaveLength(struck);
  }
  race.dispose();
});

test.each(['last', 'hardcore'] as const)('in %s no hit takes health, so a truck has to be near there as well', (mode) => {
  const race = new Race(trackOf('canyon'), ['truck', 'jeep'], 5, 3, undefined, 'carnage', mode);
  race.time = 60;
  const [a, b] = race.racers;
  a.remote = true;
  for (const [i, [far, struck]] of [[6, 1], [20, 0]].entries()) {
    a.used = 99;
    race.events = [];
    race.moves.hear(a, { uses: i + 1, whom: [b.id], seen: 0 }, false, add(b.vehicle.pos, v3(far, 0, 0)), v3(-1, 0, 0));
    expect(race.events.filter((e) => e.type === 'struck'), `${far} m`).toHaveLength(struck);
  }
  race.dispose();
});

test.each([['bumper', {}], ['slam', { move: 'other' }]] as const)('the %s never throws whoever is beside or behind the truck, whatever its driver saw', (_, fit) => {
  for (const [gap, side] of [[-4.6, 0], [-6, 0], [-4, 2.6], [-2, 2.3], [0, 2.3], [0, 3.5], [1.5, 2.3], [2.8, 2.3]]) {
    const own = pair('truck', 'jeep', gap, 18, side);
    own.race.equip(0, fit);
    own.press();
    own.run(0.3);
    expect(own.struck(), `${gap} m`).toHaveLength(0);
    own.race.dispose();
    const { race, a, b } = pair('truck', 'jeep', gap, 18, side);
    a.remote = true;
    race.equip(0, fit, true);
    race.events = [];
    race.moves.hear(a, { uses: 1, whom: [b.id], seen: 0 }, false);
    expect(race.events.filter((e) => e.type === 'struck'), `${gap} m online`).toHaveLength(0);
    race.dispose();
  }
});

test('a truck that has just turned round throws whoever is in front of it by the news, and not whoever was before', () => {
  for (const [told, thrown] of [[-6, 1], [6, 0]]) {
    // By the news the truck points the other way, so ahead of it is where it was behind before.
    const { race, a, b } = pair('truck', 'jeep', told);
    a.remote = true;
    const m = readMine(writeMine(a, 1, 1, 0))!.me;
    const { x, y, z, w } = m.rot;
    race.events = [];
    // Half a turn around the upright axis.
    race.follow(a, { ...m, rot: { x: z, y: w, z: -x, w: -y }, move: { uses: 1, whom: [b.id], seen: 0 } }, 0);
    expect(race.events.filter((e) => e.type === 'struck'), `${told} m`).toHaveLength(thrown);
    race.dispose();
  }
});

test('the bumper throws somebody who stands across its nose, also with a corner beside the truck', () => {
  for (const [turn, ahead, side, thrown] of [[Math.PI / 4, 3.7, 1.2, 1], [-Math.PI / 4, 4.5, 1.2, 1], [Math.PI / 2, 3.6, 1.5, 1], [Math.PI / 4, 0.5, 3.4, 0]]) {
    const { race, a, b, press, run, struck } = pair('truck', 'jeep', 30, 0);
    const { pos, fwd } = a.vehicle;
    b.vehicle.place(add(pos, v3(fwd.x * ahead - fwd.z * side, 0, fwd.z * ahead + fwd.x * side)), Math.atan2(fwd.x, fwd.z) + turn, 0);
    press();
    run(DT);
    expect(struck(), `${ahead} m ahead, ${side} m beside`).toHaveLength(thrown);
    race.dispose();
  }
});
