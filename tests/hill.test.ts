import { beforeAll, expect, test, vi } from 'vitest';
import { Hall } from '../src/net/hall';
import type { Send } from '../src/net/room';
import { address, readNews, writeNews, type Ask, type Tell } from '../src/net/wire';
import { HILL, points, type Hill } from '../src/sim/hill';
import type { Keepers } from '../src/sim/keepers';
import { trackOf } from '../src/sim/maps';
import { DT, initPhysics, Race, type RaceEvent } from '../src/sim/race';
import { FIGHT, PAINT, teamOf } from '../src/sim/teams';
import { PACE, type VehicleKind } from '../src/sim/vehicle';
import { HOME, racing, WIFI } from './network';

vi.setConfig({ testTimeout: 120_000 });
beforeAll(async () => {
  vi.spyOn(Math, 'random').mockReturnValue(0.42);
  await initPhysics();
});

/** A match in which nobody drives, and the test puts everybody where it wants them. Odd ids are purple. */
function match(kinds: VehicleKind[] = ['jeep', 'jeep', 'jeep', 'jeep']) {
  const race = new Race(trackOf('ember'), kinds, 3, undefined, undefined, undefined, 'hill');
  race.racers.forEach((r) => (r.bot = false));
  const hill = race.hill!;
  const run = (seconds = DT * 2): RaceEvent[] => {
    const all: RaceEvent[] = [];
    for (let t = 0; t < seconds - 1e-6; t += DT) {
      race.step();
      all.push(...race.events);
      race.events = [];
    }
    return all;
  };
  /** Next to the middle of the ring, or so many metres away from it. */
  const enter = (id: number, far = 3): void => {
    const [x, z] = [hill.spot.x + (id % 2 ? far : -far), hill.spot.z + (id > 1 ? 3 : -3) * +(far < 5)];
    race.racers[id].vehicle.place({ x, y: race.track.heightAt(x, z) + 1, z }, 0, 0);
  };
  const leave = (id: number): void => {
    const b = trackOf('ember').map.arena!.bases[teamOf(id)];
    race.racers[id].vehicle.place({ x: b.x, y: race.track.heightAt(b.x, b.z) + 1, z: b.z }, b.yaw, 0);
  };
  race.time = 0.01;
  hill.lives.forEach((l) => (l.safe = 0));
  return { race, hill, run, enter, leave };
}
/** What the bots of a team do now. */
const rolesOf = (race: Race, team: 0 | 1): string[] => (race['pilot'] as unknown as Keepers).roles(team);
const said = (all: RaceEvent[]): string[] => all.flatMap((e) => (e.type === 'hill' ? [`${e.what} ${e.team}`] : []));

test('two teams of five start at their own bases, in the colours of their team', () => {
  const race = new Race(trackOf('frost'), ['bike', 'truck'], 3, undefined, undefined, undefined, 'hill');
  expect(race.racers).toHaveLength(10);
  expect([race.flags, race.teams]).toEqual([null, race.hill]);
  for (const r of race.racers) {
    const b = race.track.map.arena!.bases[teamOf(r.id)];
    expect(Math.hypot(r.vehicle.pos.x - b.x, r.vehicle.pos.z - b.z)).toBeLessThan(b.radius);
  }
  expect(PAINT).toHaveLength(2);
  race.dispose();
});

test('a team gets a point a second while it is in the ring alone, and however many it has in there', () => {
  const { race, hill, run, enter, leave } = match();
  run(1);
  expect(hill.score).toEqual([0, 0]);
  enter(0);
  let all = run(3 * PACE);
  expect(hill.score[0]).toBeCloseTo(3, 1);
  enter(2);
  all = [...all, ...run(3 * PACE)];
  expect(hill.score[0]).toBeCloseTo(6, 1);
  expect([hill.holder, hill.owner, hill.score[1]]).toEqual([0, 0, 0]);
  expect(said(all)).toEqual(['taken 0']);
  // Both are in it, so nobody gets anything, and it still looks like theirs.
  enter(1);
  all = run(2);
  expect(points(hill.score[0])).toBe(6);
  expect([hill.fought, hill.holder, hill.owner, said(all)]).toEqual([true, null, 0, []]);
  leave(0);
  leave(2);
  all = run(2 * PACE);
  expect([hill.fought, hill.holder, hill.owner, said(all)]).toEqual([false, 1, 1, ['taken 1']]);
  expect(hill.score[1]).toBeCloseTo(2, 1);
  race.dispose();
});

test('whoever is wrecked, safe, in the air or outside does not hold the ring', () => {
  const { race, hill, run, enter } = match();
  const [r] = race.racers;
  enter(0);
  run();
  expect(hill.holds(r)).toBe(true);
  hill.lives[0].safe = 1;
  expect(hill.holds(r)).toBe(false);
  hill.lives[0].safe = 0;
  enter(0, HILL.radius + 1);
  expect(hill.holds(r)).toBe(false);
  enter(0);
  const { x, y, z } = r.vehicle.pos;
  r.vehicle.place({ x, y: y + HILL.high + 1, z }, 0, 0);
  expect(hill.holds(r)).toBe(false);
  enter(0);
  hill.bombed(r, 3, race.racers[1]);
  run();
  expect([hill.out(r), hill.holds(r), hill.inside]).toEqual([true, false, [false, false]]);
  expect(hill.lives[1].broke).toBe(1);
  // They start again at their own base.
  run(FIGHT.wait);
  const b = race.track.map.arena!.bases[0];
  expect(Math.hypot(r.vehicle.pos.x - b.x, r.vehicle.pos.z - b.z)).toBeLessThan(b.radius);
  race.dispose();
});

test('the ring moves every 40 seconds, the next place shows for the last 8, and it belongs to nobody there', () => {
  const { race, hill, run, enter } = match();
  const [first, second] = hill.round;
  enter(0);
  race.time = 30 * PACE;
  run(1.5 * PACE);
  expect([hill.spot, hill.next, hill.owner]).toEqual([first, null, 0]);
  run(1 * PACE);
  expect(hill.next).toBe(second);
  race.time = 39.9 * PACE;
  const all = run(0.3 * PACE);
  expect([hill.spot, hill.next, hill.owner, hill.holder]).toEqual([second, null, null, null]);
  expect(said(all)).toEqual(['moves null']);
  // After the last place it starts again from the first.
  race.time = 40 * 8 * PACE + 1;
  expect(hill.spot).toBe(first);
  race.dispose();
});

test('the match ends at 90 points, or when the time is up and one team has more', () => {
  const end = (score: [number, number], time: number): [Hill['won'], number] => {
    const { race, hill, run } = match();
    [hill.score[0], hill.score[1]] = score;
    race.time = time;
    run();
    const { won, left } = hill;
    run(0.5);
    // The clock stands still once it is over.
    if (won !== null) expect(hill.left).toBe(left);
    if (won === 0 || won === 1) expect(teamOf(race.standings[0].id)).toBe(won);
    expect(race.racers.every((r) => (r.finishedAt !== null) === (won !== null))).toBe(true);
    race.dispose();
    return [won, left];
  };
  const { goal, limit, extra } = HILL;
  expect(end([goal, 3], 60)[0]).toBe(0);
  expect(end([goal - 0.5, 3], 60)[0]).toBeNull();
  expect(end([10, 30], limit - 1)[0]).toBeNull();
  const [won, left] = end([10, 30], limit - DT / 2);
  expect(won).toBe(1);
  expect(left).toBeCloseTo(0, 1);
  // Nobody loses with the same number on the screen, and then the next point wins.
  const [level, more] = end([30.2, 30.9], limit + 0.1);
  expect(level).toBeNull();
  expect(more).toBeGreaterThan(extra - 1);
  expect(end([31, 30.9], limit + 9)[0]).toBe(0);
  expect(end([30, 30], limit + extra + 0.1)[0]).toBe('draw');
});

test('whoever stands around gets nothing, also when their team wins', () => {
  const { race, hill, run, enter } = match();
  hill.lives[2].broke = 1;
  enter(0);
  run(5 * PACE);
  expect(hill.lives[0].held).toBeCloseTo(5, 1);
  hill.score[0] = HILL.goal;
  run();
  const [a, b, c] = [0, 2, 4].map((id) => race.racers[id]);
  expect([a, b, c].map((r) => hill.worth(r))).toEqual([expect.closeTo(0.25, 1), expect.closeTo(0.3, 1), 0]);
  // Whoever did the most for the winners is first.
  expect(race.standings[0]).toBe(b);
  race.dispose();
});

test('the news about a match survives the trip, and says nothing about another game', () => {
  const { race, hill, run, enter } = match();
  enter(0);
  run(3);
  hill.lives[3].health = 40;
  hill.score[1] = 61.25;
  const read = (r: Race) => readNews(address(writeNews(r), 1, 2, 3).buffer as ArrayBuffer);
  const { hold, match: flags } = read(race);
  expect(flags).toBeUndefined();
  expect(hold!.score[0]).toBeCloseTo(hill.score[0], 1);
  expect(hold!.score[1]).toBeCloseTo(61.25, 1);
  expect([hold!.inside, hold!.won]).toEqual([[true, false], null]);
  expect(hold!.lives).toHaveLength(10);
  expect(hold!.lives[0].held).toBeCloseTo(hill.lives[0].held, 0);
  expect(hold!.lives[3].health).toBeCloseTo(40, 0);
  const other = new Race(trackOf('ember'), [], 3, undefined, undefined, undefined, 'flags');
  expect(read(other).hold).toBeUndefined();
  for (const won of [0, 1, 'draw'] as const) {
    hill.won = won;
    expect(read(race).hold!.won).toBe(won);
  }
  race.dispose();
  other.dispose();
});

test('a fresh page does not tell old news, but it does tell what comes after', () => {
  const [server, page] = [match(), match()];
  page.race.judge = false;
  server.race.time = page.race.time = 50 * PACE;
  server.enter(1);
  server.run(1);
  page.hill.hear(server.hill.state);
  expect(said(page.run(1))).toEqual([]);
  expect([page.hill.owner, page.hill.holder]).toEqual([1, 1]);
  expect(page.hill.score).toEqual(server.hill.score);
  server.leave(1);
  server.enter(0);
  server.run(1);
  page.hill.hear(server.hill.state);
  expect(said(page.run(1))).toEqual(['taken 0']);
  // Only the server counts.
  expect(page.hill.score).toEqual(server.hill.score);
  server.race.dispose();
  page.race.dispose();
});

test('two bots hold the ring, the others hunt, and one goes to the next place early', () => {
  const race = new Race(trackOf('gulch'), [], 4, undefined, undefined, undefined, 'hill');
  const hill = race.hill!;
  race.time = 0.01;
  const count = (team: 0 | 1): Record<string, number> => {
    const n: Record<string, number> = {};
    for (const role of rolesOf(race, team)) n[role] = (n[role] ?? 0) + 1;
    return n;
  };
  const run = (until: number): void => {
    while (race.time < until) race.step();
  };
  run(3);
  // Nobody can be out so soon.
  expect([count(0), count(1)]).toEqual([{ hold: 2, hunt: 3 }, { hold: 2, hunt: 3 }]);
  while (!hill.next) race.step();
  // Whoever is out comes back at once, with a new vehicle.
  hill.lives.forEach((l) => (l.out = Math.min(l.out, 0.01)));
  run(race.time + 1.2);
  for (const team of [0, 1] as const) expect(rolesOf(race, team).filter((r) => r === 'early')).toHaveLength(1);
  race.dispose();
});

test('bots leave the ring to people who hold it, and take the next place when a person does not', () => {
  const { race, hill, run, enter } = match(['jeep', 'jeep', 'jeep', 'jeep', 'jeep', 'jeep', 'jeep', 'jeep', 'jeep', 'jeep']);
  const blue = race.racers.filter((r) => teamOf(r.id) === 0);
  blue.slice(2).forEach((r) => (r.bot = true));
  const roles = (): string[] => [...rolesOf(race, 0)].sort();
  run(1.5);
  // The two people wait at the base, so bots do all of it.
  expect(roles()).toEqual(['hold', 'hold', 'hunt']);
  enter(0);
  run(1.5);
  expect(roles()).toEqual(['hold', 'hunt', 'hunt']);
  enter(2);
  run(1.5);
  expect(roles()).toEqual(['hunt', 'hunt', 'hunt']);
  race.time = HILL.stays - HILL.shows + 0.1;
  run(1.5);
  expect(roles()).toEqual(['early', 'hunt', 'hunt']);
  // A person is at the next place already.
  const { x, z } = hill.next!;
  race.racers[2].vehicle.place({ x, y: race.track.heightAt(x, z) + 1, z }, 0, 0);
  run(1.5);
  expect(roles()).toEqual(['hold', 'hunt', 'hunt']);
  race.dispose();
});

test('a bot that has the ring to itself stays in it', () => {
  for (const kind of ['jeep', 'bike', 'truck'] as const) {
    const { race, hill, run } = match([kind]);
    race.racers[0].bot = true;
    while (!hill.inside[0] && race.time < 30) run(DT);
    const at = hill.lives[0].held;
    run(8);
    expect(hill.lives[0].held - at, kind).toBeGreaterThan(6.5 / PACE);
    race.dispose();
  }
});

test('bots play a match to its end on every arena, and nobody has to help them', () => {
  for (const id of ['ember', 'frost', 'gulch'] as const) {
    const race = new Race(trackOf(id), [], 7, undefined, undefined, undefined, 'hill');
    const hill = race.hill!;
    const visited = new Set<number>();
    while (!hill.over && race.time < HILL.limit + HILL.extra + 5) {
      race.step();
      race.events = [];
      if (hill.inside.some(Boolean)) visited.add(hill.turn);
    }
    expect(hill.won, id).not.toBeNull();
    expect(race.time / PACE, id).toBeGreaterThan(150);
    // The last place may have come only just before the end.
    expect(visited.size, id).toBeGreaterThanOrEqual(hill.turn);
    race.dispose();
  }
});

/** A hall on a clock that the test moves. */
function hall(mode: 'hill' | 'flags' = 'hill') {
  let now = 1000;
  const h = new Hall(() => now, { races: 20 });
  const run = (seconds: number): void => {
    for (let t = 0; t < seconds; t += 0.05) {
      now += 50;
      h.tick();
    }
  };
  const come = (code?: string) => {
    const told: Tell[] = [];
    const send: Send = (d) => void (typeof d === 'string' && told.push(JSON.parse(d) as Tell));
    h.join(send, { t: 'join', kind: 'jeep', code, map: 'ember', mode }, 'home');
    const last = <T extends Tell['t']>(t: T) => told.filter((m): m is Extract<Tell, { t: T }> => m.t === t).at(-1)!;
    return {
      last,
      ask: (ask: Exclude<Ask, { t: 'join' }>) => {
        h.hear(send, ask);
        // An open match begins with any game.
        if (ask.t === 'find') for (const r of h.rooms.values()) if (r.open && !r.racing) r.play({ mode, map: 'ember' });
      },
    };
  };
  return { h, run, come };
}

test('a party stays on one side, and whoever comes late or quits leaves the teams even', () => {
  const { h, run, come } = hall();
  const two = [come('PARTYA'), come('PARTYA')];
  const others = [come('PARTYB'), come('PARTYC')];
  for (const p of [two[0], ...others]) p.ask({ t: 'find' });
  for (const p of [...two, ...others]) p.ask({ t: 'ready' });
  run(8);
  const race = [...h.rooms.values()][0]['race']!;
  expect(race.hill).not.toBeNull();
  const team = (p: { last: (t: 'start') => { you: number } }): number => teamOf(p.last('start').you);
  expect(team(two[0])).toBe(team(two[1]));
  expect(others.map(team)).toEqual([1 - team(two[0]), 1 - team(two[0])]);
  const people = (): number[] => [0, 1].map((t) => race.racers.filter((r) => !r.bot && teamOf(r.id) === t).length);
  // Somebody quits, and whoever comes next gets the place in the team that is one short.
  others[0].ask({ t: 'back' });
  run(0.2);
  const late = come('PARTYD');
  late.ask({ t: 'find' });
  expect(team(late)).toBe(1 - team(two[0]));
  expect(Math.abs(people()[0] - people()[1])).toBeLessThanOrEqual(1);
  // Once a team has nearly won, nobody else can come in.
  const last = come('PARTYD');
  expect(last.last('room').late).toBe(true);
  race.hill!.score[0] = HILL.goal - HILL.nearly + 1;
  run(2);
  expect(last.last('room').late).toBe(false);
});

test.each(['hill', 'flags'] as const)('whoever comes back to a match of %s gets their own racer only while that keeps the teams even', (mode) => {
  const { h, run, come } = hall(mode);
  const four = ['PARTYA', 'PARTYB', 'PARTYC', 'PARTYD'].map((code) => come(code));
  for (const p of four) p.ask({ t: 'find' });
  for (const p of four) p.ask({ t: 'ready' });
  run(8);
  const you = (p: (typeof four)[number]): number => p.last('start').you;
  const room = [...h.rooms.values()].find((r) => r['race'])!;
  const people = (): number[] => [0, 1].map((t) => room['players'].filter((q) => q.id >= 0 && teamOf(q.id) === t).length);
  const quit = four.filter((p) => teamOf(you(p)) === 0);
  const own = quit.map(you);
  const jump = (p: (typeof four)[number]): void => {
    p.ask({ t: 'jump' });
    run(0.2);
  };
  // Alone, they get their own back.
  quit[0].ask({ t: 'back' });
  jump(quit[0]);
  expect([you(quit[0]), people()]).toEqual([own[0], [2, 2]]);
  // While both are away two strangers take the places on their team.
  quit.forEach((p) => p.ask({ t: 'back' }));
  for (const code of ['PARTYE', 'PARTYF']) {
    const p = come(code);
    p.ask({ t: 'find' });
    run(0.2);
  }
  expect(people()).toEqual([2, 2]);
  quit.forEach(jump);
  expect(people()).toEqual([3, 3]);
  expect(quit.map((p) => teamOf(you(p))).sort()).toEqual([0, 1]);
});

test.each(['hill', 'flags'] as const)('a stranger is not paid for what the bot did before them in a match of %s, and whoever comes back keeps theirs', (mode) => {
  const { h, run, come } = hall(mode);
  const first = come('PARTYA');
  first.ask({ t: 'find' });
  first.ask({ t: 'ready' });
  run(8);
  const race = [...h.rooms.values()].find((r) => r['race'])!['race']!;
  const did = mode === 'hill' ? { broke: 3, held: 30 } : { broke: 3, scored: 2, sent: 1 };
  for (const l of race.teams!.lives) Object.assign(l, did);
  const { you } = first.last('start');
  first.ask({ t: 'back' });
  first.ask({ t: 'jump' });
  expect(first.last('start').you).toBe(you);
  expect(race.teams!.lives[you]).toMatchObject(did);
  const late = come('PARTYB');
  late.ask({ t: 'find' });
  const r = race.racers[late.last('start').you];
  expect(race.teams!.lives[r.id]).toMatchObject(mode === 'hill' ? { broke: 0, held: 0 } : { broke: 0, scored: 0, sent: 0 });
  if (race.hill) expect(race.hill.worth(r)).toBe(0);
});

test('friends in a room see the match that the server sees, also after they come back', () => {
  const { net, friends: [a, b] } = racing([HOME, WIFI], 'ember', undefined, 'hill');
  const server = (): Hill => [...net.rooms.values()][0]['race']!.hill!;
  const agree = (): void => {
    const s = server();
    for (const f of [a, b]) {
      const own = f.race!.hill!;
      expect(own.round).toEqual(s.round);
      expect(own.score.map((n, i) => Math.abs(n - s.score[i])).every((n) => n < 0.4)).toBe(true);
      expect([own.won, own.turn, own.inside, own.owner]).toEqual([s.won, s.turn, s.inside, s.owner]);
      own.lives.forEach((l, i) => {
        expect(Math.abs(l.health - s.lives[i].health)).toBeLessThan(2);
        expect(Math.abs(l.held - s.lives[i].held)).toBeLessThan(1.5);
        expect([l.out > 0, l.broke]).toEqual([s.lives[i].out > 0, s.lives[i].broke]);
      });
    }
  };
  /** News takes a moment, so this waits for a quiet one. */
  const settle = (): void => {
    for (let i = 0; ; i++) {
      try {
        return agree();
      } catch (e) {
        if (i > 60) throw e;
        net.run(0.1);
      }
    }
  };
  expect([teamOf(a.you), teamOf(b.you)]).toEqual([0, 1]);
  net.run(25);
  settle();
  const s = server();
  // Somebody loses the connection, misses points and a move, and hears about it afterwards.
  b.cut();
  s.score[0] += 40;
  net.run(20);
  settle();
  expect(s.turn).toBeGreaterThan(0);
  expect(b.race!.hill!.score[0]).toBeGreaterThan(39);
  s.score[1] = HILL.goal;
  net.run(1);
  settle();
  expect(b.race!.hill!.won).toBe(1);
  expect(b.race!.racers.every((r) => r.finishedAt !== null)).toBe(true);
  const before = [a.ended, b.ended];
  net.run(16);
  expect([a.ended, b.ended]).toEqual(before.map((n) => n + 1));
});
