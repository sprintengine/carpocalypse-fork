import RAPIER from '@dimforge/rapier3d-compat';
import { beforeAll, expect, it } from 'vitest';
import { DT, initPhysics, Race } from '../src/sim/race';
import { RIDE } from '../src/sim/ride';
import type { Track } from '../src/sim/track';
import { v3 } from '../src/sim/vec';
import { G_WORLD, GRAVITY, Vehicle, type Controls, type VehicleKind } from '../src/sim/vehicle';
import { isDouble } from '../src/sim/boosts';
import { trackOf } from '../src/sim/maps';
import { HEFT, LIGHT, PARTS, SADDLE, weigh, type Part, type Weight } from '../src/sim/weight';

beforeAll(initPhysics);
const CARS = ['jeep', 'buggy', 'truck', 'tanker'] as const;
const MIXES: Part[][] = [[], ...PARTS.map((p) => [p]), [...PARTS]];

/** Along a lane of the road, with the gas down and without the boost. */
function follow(v: Vehicle, controls: Controls, samples: Track['main']['samples'], lane: number): void {
  const near = samples.reduce((a, p, k) => (Math.hypot(p.x - v.pos.x, p.z - v.pos.z) < Math.hypot(samples[a].x - v.pos.x, samples[a].z - v.pos.z) ? k : a), 0);
  const aim = samples[Math.min(samples.length - 1, near + 7)];
  const [dx, dz] = [aim.x - aim.tz * lane - v.pos.x, aim.z + aim.tx * lane - v.pos.z];
  Object.assign(controls, { throttle: 1, steer: Math.max(-1, Math.min(1, -2 * Math.atan2(v.fwd.z * dx - v.fwd.x * dz, v.fwd.x * dx + v.fwd.z * dz))) });
}

function drive(kind: VehicleKind, on: Part[], fast: number) {
  const world = new RAPIER.World(v3(0, -GRAVITY, 0));
  world.timestep = DT;
  world.createCollider(RAPIER.ColliderDesc.cuboid(3000, 1, 3000).setTranslation(0, 9, 0).setCollisionGroups(G_WORLD));
  const flat = { map: { arena: {} }, lavaAt: () => -99, heightAt: () => 10, deckAt: () => null, maskAt: (_x: number, _z: number, i: number) => (i ? 0 : 1), tyresAt: () => ({ grip: 1, top: 1 }) };
  const v = new Vehicle(RAPIER, world, flat as unknown as Track, kind, v3(0, 11, 0), 0);
  v.pro = true;
  v.weight = weigh(on);
  const go = (seconds: number, c: Partial<Controls>, each: () => void = () => {}): void => {
    for (let i = 0; i < Math.round(seconds * 60); i++) {
      v.step(DT, { throttle: 0, brake: 0, steer: 0, handbrake: false, ...c });
      world.step();
      v.after(DT);
      each();
    }
  };
  go(1.5, {});
  const rest = v.pos.y;
  v.place(v.pos, 0, fast);
  go(0.1, { throttle: fast ? 1 : 0 });
  return { v, go, rest };
}

/** Everything that a switch should change, measured. */
function measure(kind: VehicleKind, on: Part[]) {
  const pull = drive(kind, on, 0);
  let to20 = 0;
  for (; pull.v.speed < 20 && to20 < 12; to20 += 0.1) pull.go(0.1, { throttle: 1 });
  const coast = drive(kind, on, 25);
  coast.go(2, {});
  const bend = drive(kind, on, 20);
  let [early, lean, up, most] = [0, 0, 1, 0];
  let n = 0;
  bend.go(2.5, { throttle: 1, steer: -1 }, () => {
    if (++n === 12) early = bend.v.body.angvel().y;
    lean = Math.max(lean, Math.asin(Math.min(1, Math.hypot(bend.v.up.x, bend.v.up.z))) * 57.3);
    up = Math.min(up, bend.v.up.y);
    most = Math.max(most, Math.abs(bend.v.askew) * 57.3);
  });
  const rate = bend.v.body.angvel().y * Math.hypot(bend.v.body.linvel().x, bend.v.body.linvel().z);
  const dropped = drive(kind, on, 0);
  dropped.v.place(v3(0, dropped.rest + 2, 0), 0, 0);
  let [air, bob, t] = [0, 0, 0];
  dropped.go(3, {}, () => {
    t += DT;
    if (!air && dropped.v.grounded) air = t;
    // How far it comes back up beyond where it stands.
    if (air && t > air + 0.1) bob = Math.max(bob, dropped.v.pos.y - dropped.rest);
  });
  return { rest: dropped.rest, to20, coast: coast.v.speed, early, lean, up, most, side: rate, air, bob };
}

it.each(CARS)('each switch gives a %s the weight that it promises', (kind) => {
  const [light, fall, springs, turning, tyres, pulling] = MIXES.map((on) => measure(kind, on));
  expect(fall.air).toBeLessThan(light.air * 0.85);
  // The tyres hold as well as before, and the car stands as high.
  expect(Math.abs(fall.side - light.side)).toBeLessThan(1);
  expect(Math.abs(fall.rest - light.rest)).toBeLessThan(0.02);
  expect(springs.lean).toBeGreaterThan(light.lean * 1.1);
  expect(springs.bob).toBeLessThan(light.bob / 2);
  expect(turning.early).toBeLessThan(light.early * 0.8);
  expect(tyres.side).toBeGreaterThan(light.side * 1.1);
  expect(pulling.to20).toBeLessThan(light.to20 * 0.9);
  // All of it together may not make the car slower to get away.
  expect(measure(kind, [...PARTS]).to20).toBeLessThan(light.to20);
  expect(pulling.coast).toBeGreaterThan(light.coast + 1.5);
});

it.each(CARS)('a %s stays on its wheels and does not spin round with any of them', (kind) => {
  for (const on of MIXES) {
    const { up, most } = measure(kind, on);
    expect(up, on.join()).toBeGreaterThan(0.95);
    expect(most, on.join()).toBeLessThan(53);
  }
});

it.each(CARS)('a %s reverses quickly and straight', (kind) => {
  const { v, go } = drive(kind, [], 0);
  go(4, { brake: 1 });
  expect(v.speed).toBeLessThan(-12);
  expect(Math.abs(v.body.angvel().y)).toBeLessThan(0.05);
});

it('in a race the cars and bikes are heavy, whoever drives them', () => {
  const race = new Race(trackOf('canyon'), ['truck', 'bike'], 1);
  race.step();
  for (const { bot, vehicle: v } of race.racers) expect(v.weight, `${v.kind}, bot: ${bot}`).toMatchObject(v.kind === 'bike' ? SADDLE : { fall: HEFT.fall, damp: HEFT.damp });
  race.dispose();
});

it.each([...CARS, 'bike'] as const)('a %s clears every jump on the canyon from a standstill where people are put back', (kind) => {
  const track = trackOf('canyon');
  for (const { name, samples } of track.branches.filter((b) => !b.start)) for (const lane of [-3, 0, 3]) {
    const gap = samples.findIndex((p) => !p.solid);
    const land = samples.find((p, i) => i > gap && p.solid)!;
    const start = samples.filter((p) => p.d <= samples[gap - 1].d - 60).pop()!;
    const race = new Race(track, [kind], 1, 9, 1);
    // Nobody drives before the start.
    while (race.time < 0.1) race.step();
    const { vehicle: v, controls } = Object.assign(race.racers[0], { s: start.s, route: track.branches.find((b) => b.name === name)! });
    v.place(v3(start.x - start.tz * lane, start.y + 1, start.z + start.tx * lane), Math.atan2(start.tx, start.tz), 0);
    const past = (): number => (v.pos.x - land.x) * land.tx + (v.pos.z - land.z) * land.tz;
    for (let i = 0; i < 600 && past() < 1; i++) {
      follow(v, controls, samples, lane);
      race.step();
    }
    expect(past(), `${name}, lane ${lane}`).toBeGreaterThanOrEqual(1);
    expect(v.pos.y, `${name}, lane ${lane}`).toBeGreaterThan(land.y - 1);
    race.dispose();
  }
});

it.each(CARS)('a %s that comes down in the river on the canyon drives out of it', (kind) => {
  const track = trackOf('canyon');
  const route = track.branches[0];
  const gap = route.samples.findIndex((p) => !p.solid);
  const lip = route.samples[gap - 1];
  const land = route.samples.find((p, i) => i > gap && p.solid)!;
  const race = new Race(track, [kind], 1, 9, 1);
  while (race.time < 0.1) race.step();
  const { vehicle: v, controls } = Object.assign(race.racers[0], { s: lip.s, route });
  v.place(v3(lip.x, lip.y + 1, lip.z), Math.atan2(lip.tx, lip.tz), 11);
  let wet = false;
  let reset = false;
  const past = (): number => (v.pos.x - land.x) * land.tx + (v.pos.z - land.z) * land.tz;
  for (let i = 0; i < 480 && past() < 3; i++) {
    controls.throttle = 1;
    race.step();
    wet ||= v.inWater;
    reset ||= race.events.some((e) => e.type === 'reset');
    race.events = [];
  }
  expect(past()).toBeGreaterThanOrEqual(3);
  expect([wet, reset]).toEqual([true, false]);
  race.dispose();
});

it.each([...CARS, 'bike' as const].flatMap((kind) => ['the big jump', 'before the breach'].map((name) => [kind, name] as const)))('a %s with chains clears the gap of the cauldron on %s in every lane', (kind, name) => {
  const track = trackOf('cauldron');
  const route = [track.main, ...track.branches].find((b) => b.name === name)!;
  const gap = route.samples.findIndex((p) => !p.solid);
  const land = route.samples.find((p, i) => i > gap && p.solid)!;
  const start = route.samples.filter((p) => p.d <= route.samples[gap - 1].d - 60).pop()!;
  for (const lane of [-4, -2.5, 0, 2.5, 4]) {
    const race = new Race(track, [kind], 1, 9, 1);
    race.equip(0, { tyres: 'chained' });
    while (race.time < 0.1) race.step();
    const { vehicle: v, controls } = Object.assign(race.racers[0], { s: start.s, route });
    v.place(v3(start.x - start.tz * lane, start.y + 1, start.z + start.tx * lane), Math.atan2(start.tx, start.tz), 25);
    const past = (): number => (v.pos.x - land.x) * land.tx + (v.pos.z - land.z) * land.tz;
    for (let i = 0; i < 400 && past() < 1; i++) {
      follow(v, controls, route.samples, lane);
      race.step();
    }
    expect(past(), `lane ${lane}`).toBeGreaterThanOrEqual(1);
    expect(v.pos.y, `lane ${lane}`).toBeGreaterThan(land.y - 1);
    race.dispose();
  }
});

it('in a race everybody feels the strips before the river on the canyon, because everybody is heavy', () => {
  const track = trackOf('canyon');
  for (const [kind, bot] of [['jeep', false], ['jeep', true], ['bike', false], ['bike', true]] as const) {
    const race = new Race(track, [kind], 1, 9, 1);
    while (race.time < 0.1) race.step();
    const [r] = race.racers;
    r.bot = bot;
    const b = race.boosts.find((q) => q.heavy && q.route === track.branches[0])!;
    r.vehicle.place(v3(b.x, b.y + 0.9, b.z), Math.atan2(b.tx, b.tz), 15);
    let burst = 0;
    for (let i = 0; i < 20; i++) {
      race.step();
      burst = Math.max(burst, r.vehicle.nitro);
    }
    expect(burst, `${kind}, bot: ${bot}`).toBeGreaterThan(0);
    race.dispose();
  }
});

it('a double strip gives a heavy car far more than a normal one, and a light car no more than that', () => {
  const track = trackOf('yard');
  const gain = (double: boolean, weight: Weight): number => {
    const race = new Race(track, ['jeep'], 1, undefined, undefined, undefined, 'test');
    const v = race.racers[0].vehicle;
    v.pro = true;
    v.weight = weight;
    const b = race.boosts.find((q) => isDouble(q.top) === double)!;
    v.place(v3(b.x - b.tx * 6, b.y + 0.9, b.z - b.tz * 6), Math.atan2(b.tx, b.tz), 24);
    let best = 0;
    for (let i = 0; i < 50; i++) {
      race.racers[0].controls.throttle = 1;
      race.step();
      best = Math.max(best, v.speed);
    }
    race.dispose();
    return best - 24;
  };
  expect(gain(true, HEFT)).toBeGreaterThan(gain(false, HEFT) * 1.3);
  expect(gain(true, LIGHT)).toBeLessThan(gain(true, HEFT));
});

it('burns gold after a double strip and blue after a normal one, in every vehicle, for people and bots', () => {
  for (const kind of [...CARS, 'bike'] as const) for (const bot of [false, true]) for (const double of [false, true]) {
    const race = new Race(trackOf('yard'), [kind], 1, undefined, undefined, undefined, 'test');
    const v = race.racers[0].vehicle;
    if (kind === 'bike') Object.assign(v, { ride: bot ? null : RIDE, weight: bot ? LIGHT : SADDLE });
    else Object.assign(v, { pro: !bot, weight: bot ? LIGHT : HEFT });
    const b = race.boosts.find((q) => !q.heavy && isDouble(q.top) === double)!;
    v.place(v3(b.x - b.tx * 4, b.y + 0.9, b.z - b.tz * 4), Math.atan2(b.tx, b.tz), 24);
    let [boosted, gold] = [0, 0];
    for (let i = 0; i < 100; i++) {
      race.racers[0].controls.throttle = 1;
      race.step();
      boosted += Number(v.boosting);
      gold += Number(v.blazing);
    }
    expect(boosted, `${kind}, bot: ${bot}`).toBeGreaterThan(30);
    expect(gold, `${kind}, bot: ${bot}, double: ${double}`).toBe(double ? boosted : 0);
    expect(v.boosting).toBe(false);
    race.dispose();
  }
});

it('a bike stays in the air for no longer than a jeep over the same jump', () => {
  const track = trackOf('canyon');
  const [route] = track.branches;
  const lip = route.samples[route.samples.findIndex((p) => !p.solid) - 1];
  const start = route.samples.filter((p) => p.d <= lip.d - 60).pop()!;
  const air = (kind: VehicleKind): number => {
    const race = new Race(track, [kind], 1, 9, 1);
    while (race.time < 0.1) race.step();
    const { vehicle: v, controls } = Object.assign(race.racers[0], { s: start.s, route });
    v.place(v3(start.x, start.y + 1, start.z), Math.atan2(start.tx, start.tz), 22);
    let [now, most] = [0, 0];
    for (let i = 0; i < 400; i++) {
      follow(v, controls, route.samples, 0);
      race.step();
      now = v.grounded ? 0 : now + DT;
      most = Math.max(most, now);
    }
    race.dispose();
    return most;
  };
  const [jeep, bike] = [air('jeep'), air('bike')];
  expect(jeep).toBeGreaterThan(1);
  expect(bike).toBeLessThan(jeep * 1.1);
});

it('the hop of a heavy bike is as high as that of a light one, and over sooner', () => {
  const hop = (bot: boolean): { high: number; air: number } => {
    const race = new Race(trackOf('yard'), ['bike'], 1, undefined, undefined, undefined, 'test');
    const [r] = race.racers;
    const v = r.vehicle;
    Object.assign(v, { ride: bot ? null : RIDE, weight: bot ? LIGHT : SADDLE });
    v.place(v3(-200, race.track.heightAt(-200, -8) + 1, -8), Math.PI / 2, 15);
    for (let i = 0; i < 40; i++) race.step();
    r.charge = 1;
    r.controls.move = true;
    const from = v.pos.y;
    let [high, air] = [0, 0];
    for (let i = 0; i < 150; i++) {
      race.step();
      high = Math.max(high, v.pos.y - from);
      air += v.grounded ? 0 : DT;
    }
    race.dispose();
    return { high, air };
  };
  const [light, heavy] = [hop(true), hop(false)];
  expect(light.high).toBeGreaterThan(2);
  expect(Math.abs(heavy.high - light.high), `${heavy.high} and ${light.high}`).toBeLessThan(0.4);
  expect(heavy.air).toBeLessThan(light.air * 0.87);
});
