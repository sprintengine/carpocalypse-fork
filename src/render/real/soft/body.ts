// @ts-nocheck The numbers below come from the test page, where every one of them was tuned.
// A vehicle as a web of points and struts. Struts give, bend for good, and tear.
// Axes are those of the game: x to the left, y up, z forward. Units are metres, kilograms and newtons.
import { KINDS, lay } from './plan';
export const DT = 1 / 2000;
/** The game's own gravity, for a crash as well. */
export const G = 19.2;
/** How much of a hard push is left at this speed: all of it going in, hardly any coming out. */
const giveBack = (v) => (v <= 0 ? 1 : v >= 0.45 ? 0.08 : 1 - v * 2.044);
export const WHEEL = { r: 0.43, x: 0.86, y: 0.43, front: 1.5, rear: -1.4 };
/** What each kind of ground does: grip, how it slides, how much it slows a wheel down, and how rough it is. */
export const SURF = {
  tarmac: { mu: 1.72, peak: 1, drag: 0.012 },
  grass: { mu: 1.2, peak: 1.3, drag: 0.04 },
  dirt: { mu: 1.4, peak: 1.45, drag: 0.02 },
  mud: { mu: 0.85, peak: 1.7, drag: 0.05 },
  water: { mu: 1.0, peak: 1.3, drag: 0.05 },
};
export const SURFS = Object.keys(SURF);

/** Points and struts of a Reaper that has never been hit. */
export function blueprint() {
  const nodes = [], beams = [], parts = {}, seen = new Set();
  const node = (part, x, y, z, m, tag) => { nodes.push({ part, p: [x, y, z], m, tag }); (parts[part] ??= []).push(nodes.length - 1); return nodes.length - 1; };
  const dist = (a, b) => Math.hypot(...nodes[a].p.map((v, i) => v - nodes[b].p[i]));
  const beam = (a, b, o) => {
    const key = a < b ? a * 1000 + b : b * 1000 + a;
    if (a === b || seen.has(key)) return -1;
    seen.add(key); beams.push({ a, b, l: dist(a, b), ...o }); return beams.length - 1;
  };
  const near = (from, to, n, o) => { for (const a of [from].flat()) [...to].filter((b) => b !== a).sort((p, q) => dist(a, p) - dist(a, q)).slice(0, n).forEach((b) => beam(a, b, o)); };
  const web = (list, reach, o) => { for (const a of list) for (const b of list) if (a < b && dist(a, b) < reach) beam(a, b, typeof o === 'function' ? o(a, b) : o); };
  const both = (f) => [1, -1].map(f);
  const C = 'chassis';

  // The frame, the sills, the inner wings, the tail, and the cabin above them.
  const rails = [[2.12, 9], [1.5, 14], [0.85, 15], [0.2, 15], [-0.45, 15], [-1.4, 15], [-2.2, 10]];
  for (const [z, m] of rails) both((s) => node(C, s * 0.42, 0.5, z, m));
  for (const z of [0.85, 0.2, -0.45]) both((s) => node(C, s * 0.86, 0.5, z, 10));
  for (const [x, y, z, m] of [[0.55, 0.92, 2.1, 5], [0.55, 0.97, 1.5, 7], [0.78, 1.02, 0.84, 9], [0.8, 1.0, -0.46, 9], [0.88, 1.06, -0.95, 7], [0.95, 1.0, -1.45, 7], [0.9, 0.98, -1.9, 5], [0.8, 0.95, -2.28, 5], [0.86, 0.6, -2.15, 5], [0.92, 0.55, -0.8, 5]]) both((s) => node(C, s * x, y, z, m));
  for (const [x, y, z, m] of [[0.57, 1.53, 0.18, 6], [0.6, 1.55, -0.32, 6], [0.55, 1.53, -0.78, 6]]) both((s) => node(C, s * x, y, z, m));
  for (const [y, z, m] of [[1.06, 0.88, 7], [1.6, 0.2, 3], [1.61, -0.32, 3], [1.56, -0.78, 3], [1.1, -1.55, 6], [0.8, -2.34, 6], [0.8, 0.84, 8], [0.46, -1.0, 55], [0.46, -0.1, 45], [0.46, 0.5, 14], [0.5, -1.85, 45]]) node(C, 0, y, z, m);
  const cabin = (i) => { const [, y, z] = nodes[i].p; return z < 0.95 && z > -1.0 && y > 0.4; };
  web(parts[C], 1.12, (a, b) => {
    const top = nodes[a].p[1] > 1.3 || nodes[b].p[1] > 1.3, safe = cabin(a) && cabin(b);
    return { k: top ? 1e6 : safe ? 1.7e6 : 1.2e6, d: top ? 340 : 500, y: top ? 30000 : safe ? 42000 : 17500, t: 0.35, kind: 'frame' };
  });
  for (const y of [1.0, 0.5]) { const at = (x, z) => parts[C].reduce((a, b) => (Math.hypot(nodes[a].p[0] - x, nodes[a].p[1] - y, nodes[a].p[2] - z) < Math.hypot(nodes[b].p[0] - x, nodes[b].p[1] - y, nodes[b].p[2] - z) ? a : b)); for (const z of [0.85, -0.46]) beam(at(0.82, z), at(-0.82, z), { k: 1.6e6, d: 500, y: 40000, t: 0.5, kind: 'frame' }); }

  // The engine is one hard lump that hangs in four mounts, with the radiator in front of it.
  const lump = [];
  for (const x of [0.2, -0.2]) for (const y of [0.6, 0.92]) for (const z of [1.15, 1.7]) lump.push(node('engine', x, y, z, 27));
  web(lump, 2, { k: 2.2e6, d: 900, y: 2e5, t: 0.6, kind: 'hard' });
  const rad = [node('engine', 0.35, 0.78, 1.95, 4, 'rad'), node('engine', -0.35, 0.78, 1.95, 4, 'rad')];
  near(rad, lump, 4, { k: 2e5, d: 90, y: 5000, t: 0.6, kind: 'skin' }); beam(rad[0], rad[1], { k: 3e5, d: 90, y: 9000, t: 0.6, kind: 'skin' });
  near(rad, parts[C], 3, { k: 2e5, d: 90, y: 6000, t: 0.3, kind: 'mount' });
  lump.forEach((n) => near(n, parts[C], 3, { k: 9e5, d: 500, y: 26000, t: 0.35, kind: 'mount' }));

  /** Holds one point of a part at `n` points of the body. When one strut of a joint tears, all of it does. */
  let joints = 0;
  const joint = (a, n, o, to = parts[C]) => { const group = ++joints; near(a, to, n, { d: 60, ...o, group }); return group; };
  const skin = { k: 1.5e5, d: 45, y: 3600, t: 0.24, kind: 'skin' };

  for (const [s, L] of [[1, 'L'], [-1, 'R']]) {
    const wing = 'wing' + L, door = 'door' + L, pipe = 'pipe' + L, w = [], frame = parts[C].filter((i) => nodes[i].p[0] * s > -0.1);
    for (const [x, y, z] of [[0.86, 1.02, 0.9], [0.92, 0.8, 0.88], [0.88, 0.55, 0.9], [0.9, 1.05, 1.22], [0.97, 1.0, 1.5], [0.68, 1.06, 1.3], [0.68, 1.06, 1.75], [0.9, 1.02, 1.82], [0.93, 0.8, 2.08], [0.82, 0.96, 2.2], [0.88, 0.58, 2.15], [0.64, 1.0, 2.15]]) w.push(node(wing, s * x, y, z, 1.7));
    web(w, 0.85, skin);
    for (const i of [0, 2, 5, 6, 9, 10, 11]) joint(w[i], 4, { k: 2.2e5, y: 7500, t: 0.10, tear: 9000, kind: 'joint' }, frame);
    const d = [], v = [];
    for (const z of [0.76, 0.19, -0.38]) for (const [x, y] of [[0.86, 0.62], [0.92, 0.82], [0.84, 1.0]]) d.push(node(door, s * x, y, z, 2.6));
    for (const z of [0.7, -0.32]) for (const y of [0.65, 0.97]) v.push(node(door, s * 0.78, y, z, 2.4));
    web([...d, ...v], 0.95, { ...skin, k: 2.2e5, y: 5200 });
    // Two hinges at the front, and a lock at the back that gives way first.
    for (const i of [0, 2]) joint(d[i], 4, { k: 3e5, y: 16000, t: 0.13, tear: 17000, kind: 'hinge', d: 90 }, frame);
    for (const i of [7]) joint(d[i], 4, { k: 2.6e5, y: 9000, t: 0.06, tear: 6200, kind: 'lock' }, frame);
    const p = [];
    for (const z of [0.85, 0.35, -0.2, -0.68]) p.push(node(pipe, s * 0.94, 0.41, z, 2.2));
    for (const z of [0.6, -0.4]) p.push(node(pipe, s * 0.86, 0.47, z, 1.6));
    web(p, 1.2, { k: 2.5e5, d: 60, y: 6000, t: 0.6, kind: 'skin' });
    for (const i of [0, 3, 4, 5]) joint(p[i], 4, { k: 1.6e5, y: 7000, t: 0.2, tear: 7000, kind: 'joint' }, frame);
  }

  const hood = [];
  for (const z of [0.98, 1.35, 1.75, 2.13]) for (const x of [0.62, 0, -0.62]) hood.push(node('bonnet', x, x ? 1.05 : 1.1, z, x ? 1.3 : 1.7));
  for (const z of [1.15, 1.9]) for (const x of [0.4, -0.4]) hood.push(node('bonnet', x, 0.985, z, 1.2));
  web(hood, 0.95, { ...skin, k: 1.4e5, y: 3000 });
  for (const i of [0, 2]) joint(hood[i], 4, { k: 1.6e5, y: 8000, t: 0.12, tear: 9000, kind: 'hinge' });
  for (const i of [9, 11]) joint(hood[i], 4, { k: 1.4e5, y: 4500, t: 0.08, tear: 3600, kind: 'lock' });
  const boot = [];
  for (const z of [-1.64, -1.95, -2.27]) for (const x of [0.62, 0, -0.62]) boot.push(node('boot', x, x ? 1.06 : 1.1, z, 1.5));
  for (const x of [0.35, -0.35]) boot.push(node('boot', x, 0.98, -1.95, 1.5));
  web(boot, 0.95, { ...skin, k: 1.4e5, y: 3000 });
  for (const i of [0, 2]) joint(boot[i], 4, { k: 1.6e5, y: 8000, t: 0.3, tear: 9000, kind: 'hinge' });
  joint(boot[7], 5, { k: 1.4e5, y: 4500, t: 0.10, tear: 1500, kind: 'lock' });

  const nose = [];
  for (const x of [0.8, 0.4, 0, -0.4, -0.8]) for (const y of [0.6, 0.92]) nose.push(node('nose', x, y, 2.25 - 0.1 * x * x, 1.6));
  web(nose, 0.9, { ...skin, y: 3200 });
  for (const i of [0, 1, 2, 3, 6, 7, 8, 9]) joint(nose[i], 4, { k: 1.6e5, y: 5000, t: 0.14, tear: 8500, kind: 'joint' });
  const ram = [], bend = (x) => 2.5 - 0.17 * (x / 0.9) ** 2;
  for (const x of [0.88, 0.6, 0.3, 0, -0.3, -0.6, -0.88]) ram.push(node('ram', x, 0.58, Math.abs(x) > 0.8 ? 2.25 : bend(x), 6));
  for (const [x, y, z] of [[0.48, 0.95, 2.42], [0, 0.98, 2.43], [-0.48, 0.95, 2.42], [0.45, 0.36, 2.34], [-0.45, 0.36, 2.34]]) ram.push(node('ram', x, y, z, 3.5));
  web(ram, 1.0, { k: 9e5, d: 230, y: 16000, t: 0.6, kind: 'frame' });
  for (const i of [1, 2, 4, 5]) joint(ram[i], 5, { k: 5e5, d: 200, y: 26000, t: 0.25, tear: 40000, kind: 'joint' });
  const back = [];
  for (const x of [0.92, 0.4, 0, -0.4, -0.92]) back.push(node('rear', x, 0.65, Math.abs(x) > 0.8 ? -2.2 : -2.44, 4));
  back.push(node('rear', 0.36, 0.7, -2.3, 3), node('rear', -0.36, 0.7, -2.3, 3));
  web(back, 1.0, { k: 6e5, d: 160, y: 11000, t: 0.6, kind: 'frame' });
  for (const i of [1, 3, 5, 6]) joint(back[i], 4, { k: 4e5, d: 150, y: 15000, t: 0.3, tear: 20000, kind: 'joint' });

  // The wheels hang on two arms each, with a spring, and a rod that steers them or keeps them straight.
  const wheels = [];
  for (const front of [true, false]) for (const s of [1, -1]) {
    const z = front ? WHEEL.front : WHEEL.rear, id = 'hub' + wheels.length, own = [];
    for (const [x, y, dz, m] of [[0.2, 0.3, 0.26, 7], [0.2, 0.3, -0.26, 7], [0.3, 0.61, 0.22, 5], [0.3, 0.61, -0.22, 5], [0.5, 0.92, 0, 6], [0.235, 0.41, front ? -0.17 : -0.24, 5]]) own.push(node(C, s * x, y, z + dz, m, 'mount'));
    web(own, 1, { k: 1.4e6, d: 420, y: 30000, t: 0.6, kind: 'frame' });
    // Both sides hold on to each other below the floor, or the wheels would steer themselves.
    if (s < 0) web([...own, ...wheels.at(-1).own], 0.95, { k: 1.4e6, d: 420, y: 30000, t: 0.6, kind: 'frame' });
    const body = parts[C].filter((i) => !own.includes(i) && nodes[i].p[0] * s > -0.5);
    near(own, body, 6, { k: 1.2e6, d: 420, y: 24000, t: 0.6, kind: 'frame' });
    const U = node(id, s * 0.66, 0.6, z, 9), D = node(id, s * 0.67, 0.27, z, 12), O = node(id, s * 0.93, 0.43, z, 14), T = node(id, s * 0.66, 0.4, z - (front ? 0.17 : 0.24), 7);
    web([U, D, O, T], 1, { k: 4.5e6, d: 2200, y: 4e5, t: 1, kind: "hub" });
    const arm = { k: 1.1e6, d: 1700, y: 52000, t: 0.18, tear: 80000, kind: 'arm', group: ++joints };
    const arms = [beam(D, own[0], arm), beam(D, own[1], arm), beam(U, own[2], { ...arm, group: joints + 1 }), beam(U, own[3], { ...arm, group: ++joints })];
    const rod = beam(T, own[5], { ...arm, k: 9e5, d: 1300, y: 42000, tear: 64000, t: 0.7, group: ++joints });
    const spring = beam(D, own[4], { k: 0, d: 0, y: 1e9, t: 9, kind: 'spring', group: ++joints });
    wheels.push({ front, side: s, z, n: [U, D, O, T], arms, rod, spring, own, tower: own[4], home: [s * WHEEL.x, WHEEL.y, z], r: WHEEL.r, wide: 0.31, load0: 1, gain: -0.172 * s, share: front ? 0.4 : 0.6, hind: 0 });
  }
  return { nodes, beams, parts, wheels, joints: joints + 1, spec: KINDS.reaper, doors: [['bonnet', 0, 2, 1, 0, 1.75], ['boot', 0, 2, -1, 0, 1.45], ['doorL', 0, 2, -1, 1, 1.2], ['doorR', 0, 2, -1, -1, 1.2]] };
}

const inv3 = (m) => {
  const [a, b, c, d, e, f, g, h, i] = m, A = e * i - f * h, B = f * g - d * i, D = d * h - e * g, q = 1 / (a * A + b * B + c * D);
  return [A * q, (c * h - b * i) * q, (b * f - c * e) * q, B * q, (a * i - c * g) * q, (c * d - a * f) * q, D * q, (b * g - a * h) * q, (a * e - b * d) * q];
};
/** The four shares of a point in a block of four points. They work outside of the block, too. */
function shares(P, at) {
  const [o, a, b, c] = P, e = [a, b, c].map((q) => q.map((v, i) => v - o[i]));
  const m = inv3([e[0][0], e[1][0], e[2][0], e[0][1], e[1][1], e[2][1], e[0][2], e[1][2], e[2][2]]), r = at.map((v, i) => v - o[i]);
  const s = [0, 1, 2].map((k) => m[k * 3] * r[0] + m[k * 3 + 1] * r[1] + m[k * 3 + 2] * r[2]);
  return [1 - s[0] - s[1] - s[2], ...s];
}
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
/** Three quarters of the grip at small slips, a peak, and a little less beyond it. */
const curve = (s) => Math.sin(1.55 * Math.atan(1.35 * s));

export class Car {
  /** `world` has ground(x, z, out) with out = [height, nx, ny, nz, surface], a list of `boxes` and a list of `trees`. */
  constructor(world, kind = 'reaper') {
    this.world = world; this.kind = kind; this.spec = KINDS[kind];
    const b = (this.plan = kind === 'reaper' ? blueprint() : lay(kind)), n = (this.n = b.nodes.length), m = (this.m = b.beams.length);
    this.rest = new Float64Array(b.nodes.flatMap((q) => q.p));
    this.mass = new Float64Array(b.nodes.map((q) => q.m)); this.total = this.mass.reduce((x, y) => x + y);
    [this.p, this.v, this.f] = [0, 1, 2].map(() => new Float64Array(n * 3));
    this.a = new Uint16Array(b.beams.map((q) => q.a)); this.b = new Uint16Array(b.beams.map((q) => q.b));
    const col = (k, z = 0) => new Float64Array(b.beams.map((q) => q[k] ?? z));
    this.l0 = col('l'); this.k = col('k'); this.d = col('d'); this.y = col('y'); this.t = col('t'); this.tear = col('tear', 1e12);
    this.group = new Uint16Array(b.beams.map((q) => q.group ?? 0)); this.len = new Float64Array(m);
    this.whole = new Uint8Array(m); this.force = new Float32Array(m);
    this.damage = new Float32Array(n); this.blood = new Float32Array(n); this.floor = new Float64Array(n * 5);
    this.hubNode = new Uint8Array(n); b.wheels.forEach((w) => w.n.forEach((i) => (this.hubNode[i] = 1)));
    this.groups = Array.from({ length: b.joints }, () => []); b.beams.forEach((q, i) => q.group && this.groups[q.group].push(i));
    // What a trunk can catch on: every strut on the outside.
    this.edges = b.beams.map((q, i) => i).filter((i) => ['skin', 'frame', 'hard'].includes(b.beams[i].kind) && b.beams[i].l < (kind === 'reaper' ? 0.75 : 1.1));
    this.wheels = b.wheels.map((w) => {
      const P = w.n.map((i) => b.nodes[i].p), c = shares(P, w.home), o = shares(P, [w.home[0] + 1, w.home[1], w.home[2]]);
      return { ...w, c, ax: o.map((v, i) => v - c[i]), low: null, spin: 0, angle: 0, on: true, flat: false, load: 0, slip: 0, surf: 0, pos: [0, 0, 0], axis: [1, 0, 0], vel: [0, 0, 0], ground: false, lock: 0, inv: null };
    });
    this.hard = null; this.strong = 1; this.tmp = [0, 0, 0, 0, 0]; this.events = []; this.t0 = 0;
    this.input = { gas: 0, brake: 0, steer: 0, hand: 0 }; this.shocks = [];
    this.place(0, 0, 0, 0);
  }

  /** A new car, at a place, that points `yaw` and rolls at `speed`. */
  place(x, z, yaw, speed = 0, up = 0, roll = 0) {
    const { rest, p, v, n } = this, g = this.tmp; this.world.ground(x, z, g);
    const [c, s] = [Math.cos(yaw), Math.sin(yaw)], [cr, sr] = [Math.cos(roll), Math.sin(roll)];
    // It stands on the slope, not flat.
    const ny = [g[1], g[2], g[3]]; let fw = [s, 0, c]; const dt = fw[0] * ny[0] + fw[2] * ny[2]; fw = [fw[0] - ny[0] * dt, -ny[1] * dt, fw[2] - ny[2] * dt];
    const fl = Math.hypot(...fw); fw = fw.map((q) => q / fl); const lf = [ny[1] * fw[2] - ny[2] * fw[1], ny[2] * fw[0] - ny[0] * fw[2], ny[0] * fw[1] - ny[1] * fw[0]];
    for (let i = 0; i < n; i++) {
      const [X0, Y0, Z] = [rest[i * 3], rest[i * 3 + 1] - 0.7, rest[i * 3 + 2]], X = X0 * cr - Y0 * sr, Y = X0 * sr + Y0 * cr + 0.7;
      for (let k = 0; k < 3; k++) { p[i * 3 + k] = lf[k] * X + ny[k] * Y + fw[k] * Z + [x, g[0] + up, z][k]; v[i * 3 + k] = fw[k] * speed; }
    }
    for (let i = 0; i < this.m; i++) this.l0[i] = this.len[i] = this.plan.beams[i].l;
    this.whole.fill(1); this.damage.fill(0); this.force.fill(0);
    for (const w of this.wheels) { w.spin = speed / w.r; w.on = true; w.flat = false; w.angle = 0; w.load = 0; w.turned = 0; w.slip = 0; w.rod0 = this.l0[w.rod]; w.spring0 = this.l0[w.spring]; }
    this.engine = { rpm: 900, gear: 1, health: 1, heat: 0, on: true, shift: 0 }; this.steer = 0; this.input = { gas: 0, brake: 0, steer: 0, hand: 0 };
    this.glass = 0; this.shocks = []; this.thrown = this.pressed = 0; this.fallen = false; this.leanTo = 0; this.head = undefined; this.dull = this.soak = this.bump = this.blow = this.push = this.scrape = 0; this.events.length = 0; this.steps = 0; this.hit = 0; this.worst = 0; this.broken = 0; this.setsAt = this.stopsAt = -1; this.reverse = false; this.engineAt = undefined; this.y.set(this.plan.beams.map((q) => q.y ?? 0)); this.sense(); this.blood.fill(0); if (this.game) this.game.start(x, z, yaw, speed, up, roll);
  }

  /** Where it is and where it points, from the part that bends least. */
  sense() {
    const { p, v, plan } = this, c = plan.parts.chassis; let [x, y, z, vx, vy, vz, m] = [0, 0, 0, 0, 0, 0, 0];
    for (const i of c) { const w = this.mass[i]; m += w; x += p[i * 3] * w; y += p[i * 3 + 1] * w; z += p[i * 3 + 2] * w; vx += v[i * 3] * w; vy += v[i * 3 + 1] * w; vz += v[i * 3 + 2] * w; }
    this.pos = [x / m, y / m, z / m]; this.vel = [vx / m, vy / m, vz / m];
    // Two rails of the cabin floor: 4 and 5 at the front, 8 and 9 at the back.
    const at = (i) => [p[i * 3], p[i * 3 + 1], p[i * 3 + 2]], sub = (a, b) => a.map((q, i) => q - b[i]), nor = (a) => { const l = Math.hypot(...a) || 1; return a.map((q) => q / l); };
    const [a, b2, d, e] = [4, 5, 8, 9].map(at); this.fwd = nor(sub(a.map((q, i) => q + b2[i]), d.map((q, i) => q + e[i])));
    const l = nor(sub(a.map((q, i) => q + d[i]), b2.map((q, i) => q + e[i]))), f = this.fwd; this.left = l; this.up = nor([f[1] * l[2] - f[2] * l[1], f[2] * l[0] - f[0] * l[2], f[0] * l[1] - f[1] * l[0]]);
    this.speed = this.vel[0] * f[0] + this.vel[1] * f[1] + this.vel[2] * f[2];
  }

  snap(i) {
    if (this.hard?.[i]) return;
    const g = this.group[i];
    for (const q of g ? this.groups[g] : [i]) if (this.whole[q]) {
      this.whole[q] = 0; this.force[q] = 0;
    }
    this.broken++;
    const b = this.plan.beams[i], a = this.a[i];
    this.events.push({ type: 'tear', kind: b.kind, part: this.plan.nodes[a].part, at: [this.p[a * 3], this.p[a * 3 + 1], this.p[a * 3 + 2]], v: [this.v[a * 3], this.v[a * 3 + 1], this.v[a * 3 + 2]] });
  }


  run(count) {
    const was = [...this.vel]; this.torque = this.braking = 0; this.idle = false;
    for (let s = 0; s < count; s++) this.step(s);
    this.sense(); this.after(count * DT, was);
  }

  /** Pedals, wheel and gears. This needs no more than one look per frame. */


  /** One small step. */
  step(s) {
    const { p, v, f, n, m, a, b, l0, len, k, d, y, t, tear, whole, force, mass } = this;
    // Driving alone never bends anything, however hard. Only a blow does, to the body or from the ground under it, and the harder it is the more the metal gives.
    const blow = Math.max(this.push, this.scrape); if (blow > this.blow) { this.blow = blow; this.bump = 800; } else if (this.bump > 0) this.bump--; else this.blow = 0; const strong = this.strong * (this.pressed > 0 ? (this.pressed--, 0.5) : 1) * (4 - 3 * clamp((this.blow / Math.max(1, this.total / 1408) ** 0.8 - 6e4) / 9e4, 0, 1));
    const beams = this.plan.beams, hard = this.hard; f.fill(0);
    for (let i = 0; i < m; i++) {
      if (!whole[i]) continue;
      const A = a[i] * 3, B = b[i] * 3, x = p[B] - p[A], Y = p[B + 1] - p[A + 1], z = p[B + 2] - p[A + 2], l = Math.sqrt(x * x + Y * Y + z * z) + 1e-9, r = 1 / l;
      len[i] = l; if (k[i] === 0) continue;
      let F = k[i] * (l - l0[i]); const top = hard && hard[i] ? 1e12 : y[i] * strong;
      if (F > top || F < -top) {
        const orig = beams[i].l, thin = F < 0 && l0[i] < orig * 0.42;
        if ((F > tear[i] * strong || l0[i] > orig * (1 + t[i]))) { this.snap(i); continue; }
        if (!thin) {
          // It gives, and stays that way. What bends gets a little harder.
          const go = F > 0 ? (F - top) / k[i] : (F + top) / k[i]; l0[i] += go;
          const w = Math.abs(go) / orig; this.damage[a[i]] += w; this.damage[b[i]] += w; y[i] *= 1 + w * 0.6; F = F > 0 ? top : -top;
        }
      }
      force[i] = F;
      F += d[i] * ((v[B] - v[A]) * x + (v[B + 1] - v[A + 1]) * Y + (v[B + 2] - v[A + 2]) * z) * r;
      const fx = F * r * x, fy = F * r * Y, fz = F * r * z;
      f[A] += fx; f[A + 1] += fy; f[A + 2] += fz; f[B] -= fx; f[B + 1] -= fy; f[B + 2] -= fz;
    }
    this.springs(); if (this.spec.two) this.guide(DT); this.solids(s); if (this.world.foes) for (const o of this.world.foes) o.press(this, s); if (this.shocks.length) this.shock(); if (s % 2 === 0) { this.calm(2 * DT); this.stops(2 * DT); }
    if (s % 8 === 0) { const g = this.tmp, h = this.floor; for (let i = 0; i < n; i++) { this.world.ground(p[i * 3], p[i * 3 + 2], g); h.set(g, i * 5); h[i * 5] = g[0] + (g[1] * p[i * 3] + g[3] * p[i * 3 + 2]) / g[2]; } }
    const h = this.floor, sq = 0.05 / (DT * DT);
    let scrape = 0;
    for (let i = 0; i < n; i++) {
      const I = i * 3, ma = mass[i]; f[I + 1] -= G * ma;
      if (!this.hubNode[i] || !this.wheelOf(i)) {
        const q = i * 5, nx = h[q + 1], ny = h[q + 2], nz = h[q + 3], pen = (h[q] - (nx * p[I] + nz * p[I + 2]) / ny - p[I + 1] + 0.02) * ny;
        if (pen > 0) {
          const vn = v[I] * nx + v[I + 1] * ny + v[I + 2] * nz, N = Math.max(0, ma * (sq * Math.min(pen, 0.1) * giveBack(vn) - (vn < 0 ? 420 : 90) * vn)), tx = v[I] - vn * nx, ty = v[I + 1] - vn * ny, tz = v[I + 2] - vn * nz, vt = Math.sqrt(tx * tx + ty * ty + tz * tz) + 1e-6;
          const R = (Math.min(N * (this.pressed > 0 ? 1.1 : h[q + 4] === 0 ? 0.42 : 0.6), (ma * vt) / DT * 0.4)) / vt;
          f[I] += N * nx - R * tx; f[I + 1] += N * ny - R * ty; f[I + 2] += N * nz - R * tz;
          if (vt > 3 && N > 200) { scrape += N; if (s === 0 && this.events.length < 60) this.events.push({ type: 'scrape', at: [p[I], p[I + 1], p[I + 2]], v: [v[I], v[I + 1], v[I + 2]], surf: h[q + 4], pace: vt }); }
        }
      }
    }
    this.scrape = scrape;
    this.tyres();
    // A hard landing on the wheels: for a moment the car takes in what the bent springs and the frame would throw it back up with. A ramp never sets this off.
    let down = scrape; for (const w of this.wheels) down += w.load; const N0 = h[4 * 5 + 1], N1 = h[4 * 5 + 2], N2 = h[4 * 5 + 3];
    if (this.thrown > 0) { this.thrown -= DT; this.soak = 0; } else if (down > this.total * 70 && this.up[0] * N0 + this.up[1] * N1 + this.up[2] * N2 > 0.7) { this.soak = 0.16; this.soakOn = [N0, N1, N2]; }
    if (this.soak > 0) { this.soak -= DT; const [x, y, z] = this.soakOn; let q = 0; for (let i = 0; i < n; i++) q += (v[i * 3] * x + v[i * 3 + 1] * y + v[i * 3 + 2] * z) * mass[i]; q = (q / this.total - 0.7) * 30 * DT; if (q > 0) for (let i = 0; i < n; i++) { v[i * 3] -= x * q; v[i * 3 + 1] -= y * q; v[i * 3 + 2] -= z * q; } }
    const air = 0.55 / this.total, sx = this.vel[0], sy = this.vel[1], sz = this.vel[2], q = Math.hypot(sx, sy, sz) * air;
    for (let i = 0; i < n; i++) {
      const w = DT / mass[i], I = i * 3; v[I] += f[I] * w - v[I] * q * DT; v[I + 1] += f[I + 1] * w - v[I + 1] * q * DT; v[I + 2] += f[I + 2] * w - v[I + 2] * q * DT;
      p[I] += v[I] * DT; p[I + 1] += v[I + 1] * DT; p[I + 2] += v[I + 2] * DT;
    }
    // Loose sheets catch the wind, which lifts a bonnet that has come open.
    this.steps++;
  }
  /** Which points still hang together: first within each part, then all that is bolted to each other. */
  pieces() {
    const { n, m, a, b, whole, plan, hubNode } = this, find = (U, i) => { while (U[i] !== i) i = U[i] = U[U[i]]; return i; };
    const P = Int32Array.from({ length: n }, (_, i) => i), Q = P.slice();
    for (let i = 0; i < m; i++) { if (!whole[i] || hubNode[a[i]] || hubNode[b[i]]) continue; Q[find(Q, a[i])] = find(Q, b[i]); if (plan.nodes[a[i]].part === plan.nodes[b[i]].part) P[find(P, a[i])] = find(P, b[i]); }
    const sets = (U) => { const S = new Map(); for (let i = 0; i < n; i++) if (!hubNode[i]) { const r = find(U, i); if (!S.has(r)) S.set(r, []); S.get(r).push(i); } return [...S.values()].filter((l) => l.length > 3); };
    // What hangs on a hinge may swing, so it is held back far less than what is still bolted on.
    const swing = new Set(plan.doors.map(([q]) => q).filter((q) => this.open(q))), hang = new Set(Object.keys(plan.parts).filter((q) => q !== 'chassis' && q !== 'engine' && !q.startsWith('hub') && !swing.has(q) && this.open(q)));
    this.sets = [...sets(P).map((l) => [l, l.map(() => 140)]), ...sets(Q).map((l) => [l, l.map((i) => (swing.has(plan.nodes[i].part) ? 5 : hang.has(plan.nodes[i].part) ? 20 : 70))])]; this.setsAt = this.broken;
  }
  /** Metal does not ring on like a bell. Takes small shaking out of each piece, but leaves its speed and its spin as they are. */
  calm(dt, held = null) {
    if (this.setsAt !== this.broken) this.pieces();
    const { p, v, mass } = this, W = (this.wt ??= new Float64Array(this.n)), U = (this.shook ??= new Float64Array(this.n));
    for (const [l, rate] of this.sets) {
      if (held && l.some((i) => held[i])) continue;
      let M = 0, x = 0, y = 0, z = 0, vx = 0, vy = 0, vz = 0;
      for (let k = 0; k < l.length; k++) { const i = l[k], I = i * 3, u = U[i], w = (W[i] = mass[i] * (rate[k] / (1 + u * u * 2.8))); M += w; x += p[I] * w; y += p[I + 1] * w; z += p[I + 2] * w; vx += v[I] * w; vy += v[I + 1] * w; vz += v[I + 2] * w; }
      x /= M; y /= M; z /= M; vx /= M; vy /= M; vz /= M; let a = 0, b = 0, c = 0, d = 0, e = 0, f = 0, X = 0, Y = 0, Z = 0;
      for (const i of l) { const I = i * 3, w = W[i], q = p[I] - x, r = p[I + 1] - y, s = p[I + 2] - z, g = v[I] - vx, h = v[I + 1] - vy, o = v[I + 2] - vz; a += w * (r * r + s * s); d += w * (q * q + s * s); f += w * (q * q + r * r); b -= w * q * r; c -= w * q * s; e -= w * r * s; X += w * (r * o - s * h); Y += w * (s * g - q * o); Z += w * (q * h - r * g); }
      const t = (a + d + f) * 1e-6 + 1e-9; a += t; d += t; f += t; const A = d * f - e * e, B = c * e - b * f, C = b * e - c * d, D = 1 / (a * A + b * B + c * C);
      const ox = (A * X + B * Y + C * Z) * D, oy = (B * X + (a * f - c * c) * Y + (b * c - a * e) * Z) * D, oz = (C * X + (b * c - a * e) * Y + (a * d - b * b) * Z) * D;
      for (const i of l) { const I = i * 3, k = (W[i] / mass[i]) * dt, q = p[I] - x, r = p[I + 1] - y, s = p[I + 2] - z, g = v[I] - vx - (oy * s - oz * r), h = v[I + 1] - vy - (oz * q - ox * s), o = v[I + 2] - vz - (ox * r - oy * q); U[i] = Math.sqrt(g * g + h * h + o * o); v[I] -= g * k; v[I + 1] -= h * k; v[I + 2] -= o * k; }
    }
  }
  /** Bonnet, boot and doors swing between shut and wide open, and stop there. */
  stops(dt) {
    const { p, v, mass, plan, whole } = this, main = plan.parts.chassis;
    this.doors ??= plan.doors.map(([name, h, g, along, side, most]) => { const l = plan.parts[name]; return { name, l, h: l[h], g: l[g], along, side, most, held: this.jointsOf(name).filter((i) => plan.beams[i].kind === 'hinge') }; });
    if (this.stopsAt !== this.broken) { this.stopsAt = this.broken; for (const d of this.doors) d.free = this.open(d.name) && d.held.some((i) => whole[i]); }
    const F = this.fwd;
    for (const d of this.doors) {
      if (!d.free) continue; const O = d.side ? this.left.map((q) => q * d.side) : this.up, H = [0, 1, 2].map((k) => (p[d.h * 3 + k] + p[d.g * 3 + k]) / 2), V = [0, 1, 2].map((k) => (v[d.h * 3 + k] + v[d.g * 3 + k]) / 2);
      let x = 0, y = 0, sw = 0, I = 0; for (const i of d.l) { let a = 0, o = 0, va = 0, vo = 0; for (let k = 0; k < 3; k++) { const r = p[i * 3 + k] - H[k], u = v[i * 3 + k] - V[k]; a += r * F[k] * d.along; o += r * O[k]; va += u * F[k] * d.along; vo += u * O[k]; } x += a * mass[i]; y += o * mass[i]; sw += mass[i] * (a * vo - o * va); I += mass[i] * (a * a + o * o); }
      const at = Math.atan2(y, x), rate = sw / I, over = at > d.most ? at - d.most : at < -0.03 ? at + 0.03 : 0; if (!over) continue;
      // Bent far past its stop, a hinge lets go.
      if (Math.abs(over) > 0.75) { for (const i of this.jointsOf(d.name)) if (whole[i]) this.snap(i); d.free = false; continue; }
      // Past the stop it is pushed back, and loses most of its swing. The body takes the same push the other way.
      const turn = -clamp(over, -0.5, 0.5) * 900 * dt - (rate * over > 0 ? rate * Math.min(1, 120 * dt) : 0); const sum = [0, 0, 0];
      for (const i of d.l) { let a = 0, o = 0; for (let k = 0; k < 3; k++) { const r = p[i * 3 + k] - H[k]; a += r * F[k] * d.along; o += r * O[k]; } for (let k = 0; k < 3; k++) { const j = turn * (a * O[k] - o * F[k] * d.along); v[i * 3 + k] += j; sum[k] += j * mass[i]; } }
      const M = (this.bodyMass ??= main.reduce((q, i) => q + mass[i], 0)); for (const i of main) for (let k = 0; k < 3; k++) v[i * 3 + k] -= sum[k] / M;
    }
  }
  wheelOf(i) { return this.hubNode[i]; }

  springs() {
    const { p, v, f, wheels, len, whole } = this;
    const two = this.spec.two;
    for (let ax = 0; ax < wheels.length; ax += two ? 1 : 2) {
      const L = wheels[ax], R = two ? L : wheels[ax + 1], roll = whole[L.spring] && whole[R.spring] ? (len[L.spring] - len[R.spring]) * 16000 : 0;
      for (const w of two ? [L] : [L, R]) {
        const i = w.spring; if (!whole[i]) continue;
        const A = this.a[i] * 3, B = this.b[i] * 3, l = len[i] || 0.6, x = (p[B] - p[A]) / l, y = (p[B + 1] - p[A + 1]) / l, z = (p[B + 2] - p[A + 2]) / l;
        const go = (v[B] - v[A]) * x + (v[B + 1] - v[A + 1]) * y + (v[B + 2] - v[A + 2]) * z, squeeze = w.spring0 - l;
        const most = 12600 / Math.max(1, w.load0); let F = (3350 + squeeze * 33000) * (G / 9.81) - go * Math.min(most, go < 0 ? 2300 + (squeeze > 0.11 ? 8000 : 0) : 3600 + 9000 * clamp((squeeze - 0.05) * 14, 0, 1)) + (w === L ? -roll : roll);
        // The rubber stop and the ground take a landing in, and give little of it back: they push far less on the way out than on the way in.
        if (squeeze > 0.11) F += (squeeze - 0.11) * 320000 * giveBack(go); else if (squeeze < -0.12) F += (squeeze + 0.12) * 320000;
        // A fast squeeze alone never breaks it. Only being pressed far past its stop, or pulled apart, does.
        if ((squeeze > 0.4 || l > w.spring0 + 0.4)) { this.snap(i); continue; } F = clamp(F, -95000, 95000);
        F *= w.load0 * (two ? 1.45 : 1); this.force[i] = -F; f[A] -= F * x; f[A + 1] -= F * y; f[A + 2] -= F * z; f[B] += F * x; f[B + 1] += F * y; f[B + 2] += F * z;
      }
    }
  }

  /**
   * A fork and a swing arm: each wheel of a motorbike stays in the plane of the bike, turned by the bars, and only moves up and
   * down as far as the fork lets it, however hard it lands.
   */
  guide(dt) {
    const { p, v, mass, plan, rest } = this, L = this.left, F = this.fwd, U = this.up, c = plan.parts.chassis; if (!L) return;
    const A = [L, U, F], mid = [0, 0, 0], slip = [0, 0, 0], home = [0, 0, 0]; let m = 0;
    for (const i of c) { const w = mass[i], k = i * 3; m += w; for (let a = 0; a < 3; a++) { const X = A[a]; mid[a] += w * (p[k] * X[0] + p[k + 1] * X[1] + p[k + 2] * X[2]); slip[a] += w * (v[k] * X[0] + v[k + 1] * X[1] + v[k + 2] * X[2]); home[a] += w * rest[k + a]; } }
    for (let a = 0; a < 3; a++) { mid[a] /= m; slip[a] /= m; home[a] /= m; }
    for (const w of this.wheels) {
      if (!w.on) continue; const sum = [0, 0, 0], s = w.front ? this.steer : 0, cs = Math.cos(s), sn = Math.sin(s), ax = L.map((l, k) => l * cs - F[k] * sn), at = [0, 1, 2].map((k) => (p[w.n[0] * 3 + k] + p[w.n[1] * 3 + k]) / 2), go = [0, 1, 2].map((k) => (v[w.n[0] * 3 + k] + v[w.n[1] * 3 + k]) / 2);
      const off = [0, 1, 2].map((a) => at[0] * A[a][0] + at[1] * A[a][1] + at[2] * A[a][2] - mid[a] - ((rest[w.n[0] * 3 + a] + rest[w.n[1] * 3 + a]) / 2 - home[a])), pace = [0, 1, 2].map((a) => go[0] * A[a][0] + go[1] * A[a][1] + go[2] * A[a][2] - slip[a]);
      // The ends of the fork, then how far the wheel may go forward and back.
      const up = off[1] > 0.13 ? off[1] - 0.13 : off[1] < -0.12 ? off[1] + 0.12 : 0, along = Math.abs(off[2]) > 0.05 ? off[2] - Math.sign(off[2]) * 0.05 : 0, H = w.n.reduce((q, i) => q + mass[i], 0);
      const y = up ? clamp(-H * (up * 6e4 + pace[1] * (up * pace[1] > 0 ? 420 : 60)), -60000, 60000) : 0, z = along ? clamp(-H * (along * 6e4 + pace[2] * 300), -40000, 40000) : 0;
      for (const i of w.n) {
        const k = i * 3, out = (p[k] - at[0]) * ax[0] + (p[k + 1] - at[1]) * ax[1] + (p[k + 2] - at[2]) * ax[2] - rest[k], move = v[k] * L[0] + v[k + 1] * L[1] + v[k + 2] * L[2] - slip[0];
        const N = clamp(-mass[i] * ((out + off[0]) * 9e4 + move * 420), -9000, 9000), Y = (y * mass[i]) / H, Z = (z * mass[i]) / H; sum[0] += N; sum[1] += Y; sum[2] += Z;
        for (let q = 0; q < 3; q++) v[k + q] += ((N * L[q] + Y * U[q] + Z * F[q]) * dt) / mass[i];
      }
      let M = 0; for (const i of w.own) M += mass[i]; for (const i of w.own) for (let q = 0; q < 3; q++) v[i * 3 + q] -= ((sum[0] * L[q] + sum[1] * U[q] + sum[2] * F[q]) * dt) / M;
    }
  }

  /** A blast, or the flipper: speed that every point gets within a short time. */
  shock() {
    const { v } = this; this.push = Math.max(this.push, 2e5);
    for (const q of this.shocks) { const h = Math.min(DT, q.for - q.t) / q.for; q.t += DT; for (let i = 0; i < q.dv.length; i++) v[i] += q.dv[i] * h; } this.shocks = this.shocks.filter((q) => q.t < q.for - 1e-9);
  }

  /** Walls and trunks. */
  solids(s, held = null) {
    const { p, v, f, mass, n } = this, [cx, , cz] = this.pos, sq = 0.09 / (DT * DT);
    let push = 0; const D = (this.away ??= [0, 0]); D[0] = D[1] = 0;
    for (const B of this.world.boxes) {
      const dx = cx - B.x, dz = cz - B.z; if (dx * dx + dz * dz > (B.reach + 9) ** 2) continue;
      const c = Math.cos(B.yaw), sn = Math.sin(B.yaw);
      for (let i = 0; i < n; i++) {
        if (held && held[i]) continue; const I = i * 3, x = p[I] - B.x, z = p[I + 2] - B.z, lx = x * c - z * sn, lz = x * sn + z * c, r = this.hubNode[i] ? 0.1 : 0.02;
        const px = B.hx + r - Math.abs(lx), pz = B.hz + r - Math.abs(lz), py = B.y + B.h + r - p[I + 1]; if (px <= 0 || pz <= 0 || py <= 0) continue;
        let nx = 0, ny = 0, nz = 0, pen; if (py < px && py < pz) { ny = 1; pen = py; } else if (px < pz) { nx = Math.sign(lx) * c; nz = -Math.sign(lx) * sn; pen = px; } else { nx = Math.sign(lz) * sn; nz = Math.sign(lz) * c; pen = pz; }
        const vn = v[I] * nx + v[I + 1] * ny + v[I + 2] * nz, N = Math.max(0, mass[i] * (sq * Math.min(pen, 0.12) - 160 * vn)); push += N; D[0] += N * nx; D[1] += N * nz;
        const tx = v[I] - vn * nx, ty = v[I + 1] - vn * ny, tz = v[I + 2] - vn * nz, vt = Math.hypot(tx, ty, tz) + 1e-6, R = Math.min(N * 0.4, (mass[i] * vt) / DT * 0.4) / vt;
        f[I] += N * nx - R * tx; f[I + 1] += N * ny - R * ty; f[I + 2] += N * nz - R * tz;
        if (s % 12 === 0 && this.events.length < 60 && vt + Math.abs(vn) > 3) this.events.push({ type: 'scrape', at: [p[I], p[I + 1], p[I + 2]], v: [v[I], v[I + 1], v[I + 2]], surf: 9, pace: vt + Math.abs(vn) });
      }
      for (const w of this.wheels) {
        if (held && w.on) continue; const [X, Y, Z] = w.pos, x = X - B.x, z = Z - B.z, lx = x * c - z * sn, lz = x * sn + z * c, qx = clamp(lx, -B.hx, B.hx), qz = clamp(lz, -B.hz, B.hz), ex = qx - lx, ez = qz - lz;
        if (Math.abs(ex) + Math.abs(ez) > w.r + 0.2 || Y > B.y + B.h + 0.2) continue;
        const pen = this.inside(w, ex * c + ez * sn, 0, -ex * sn + ez * c, 0), o = this.way; if (pen > 0) { const N = this.shove(w, o[0], o[1], o[2], pen, 0.35); push += N; D[0] += N * o[0]; D[1] += N * o[2]; }
      }
    }
    for (const T of this.world.trees) {
      const [bx, by, bz] = T.foot, dx = T.head[0] - bx, dy = T.head[1] - by, dz = T.head[2] - bz, L2 = dx * dx + dy * dy + dz * dz;
      let q = clamp(((cx - bx) * dx + (this.pos[1] - by) * dy + (cz - bz) * dz) / L2, 0, 1); if ((bx + dx * q - cx) ** 2 + (bz + dz * q - cz) ** 2 + (by + dy * q - this.pos[1]) ** 2 > this.spec.far ** 2) { T.near = false; continue; }
      T.near = true;
      const hitAt = (F, x, y, z, q) => { const [fx, fy, fz] = [F * x, F * y, F * z]; T.push[0] -= fx; T.push[1] -= fy; T.push[2] -= fz; T.turn[0] -= fx * q; T.turn[1] -= fy * q; T.turn[2] -= fz * q; push += F; D[0] += fx; D[1] += fz; };
      for (const e of this.edges) {
        if (!this.whole[e]) continue;
        const A = this.a[e] * 3, B = this.b[e] * 3, ux = p[B] - p[A], uy = p[B + 1] - p[A + 1], uz = p[B + 2] - p[A + 2], wx = p[A] - bx, wy = p[A + 1] - by, wz = p[A + 2] - bz;
        if (wx * wx + wz * wz > 9 && !T.loose) continue;
        const aa = ux * ux + uy * uy + uz * uz, bb = ux * dx + uy * dy + uz * dz, dd = ux * wx + uy * wy + uz * wz, ee = dx * wx + dy * wy + dz * wz, den = aa * L2 - bb * bb;
        let g = den > 1e-6 ? clamp((bb * ee - L2 * dd) / den, 0, 1) : 0.5; q = clamp((bb * g + ee) / L2, 0, 1); g = clamp((bb * q - dd) / aa, 0, 1);
        let x = wx + ux * g - dx * q, Y = wy + uy * g - dy * q, z = wz + uz * g - dz * q; const far = Math.sqrt(x * x + Y * Y + z * z), pen = T.r * (1 - q * 0.6) + 0.02 - far; if (pen <= 0 || far < 1e-5) continue;
        x /= far; Y /= far; z /= far;
        const ma = mass[A / 3], mb = mass[B / 3], me = 1 / ((1 - g) ** 2 / ma + (g * g) / mb), vx = v[A] * (1 - g) + v[B] * g - T.vel(q, 0), vy = v[A + 1] * (1 - g) + v[B + 1] * g - T.vel(q, 1), vz = v[A + 2] * (1 - g) + v[B + 2] * g - T.vel(q, 2);
        const vn = vx * x + vy * Y + vz * z, N = Math.max(0, me * (0.028 / (DT * DT) * Math.min(pen, 0.2) - 70 * vn)), R = Math.min(N * 0.35, me * 300), tx = vx - vn * x, ty = vy - vn * Y, tz = vz - vn * z, vt = Math.hypot(tx, ty, tz) + 0.01;
        const fx = N * x - (R * tx) / vt, fy = N * Y - (R * ty) / vt, fz = N * z - (R * tz) / vt;
        f[A] += fx * (1 - g); f[A + 1] += fy * (1 - g); f[A + 2] += fz * (1 - g); f[B] += fx * g; f[B + 1] += fy * g; f[B + 2] += fz * g; hitAt(N, x, Y, z, q);
        if (s % 16 === 0 && N > 900 && this.events.length < 60) this.events.push({ type: 'bark', at: [p[A] * (1 - g) + p[B] * g, p[A + 1] * (1 - g) + p[B + 1] * g, p[A + 2] * (1 - g) + p[B + 2] * g], v: [vx, vy, vz], pace: Math.abs(vn) + vt, tree: T });
      }
      for (const w of this.wheels) {
        const [X, Y, Z] = w.pos; q = clamp(((X - bx) * dx + (Y - by) * dy + (Z - bz) * dz) / L2, 0, 1);
        const x = X - bx - dx * q, y = Y - by - dy * q, z = Z - bz - dz * q, r = T.r * (1 - q * 0.6); if (x * x + y * y + z * z > (r + w.r + 0.1) ** 2) continue;
        const pen = this.inside(w, -x, -y, -z, r), o = this.way; if (pen > 0) hitAt(this.shove(w, o[0], o[1], o[2], pen, 0.3), o[0], o[1], o[2], q);
      }
      T.step(DT);
    }
    // Bent metal gives hardly any of a blow back, so nothing bounces off a wall.
    const A = Math.hypot(D[0], D[1]); if (A > this.total * 40) { this.dull = 0.2; this.dullOn = [D[0] / A, D[1] / A]; }
    if (!held && this.dull > 0) { this.dull -= DT; const [x, z] = this.dullOn; let q = 0; for (let i = 0; i < n; i++) q += (v[i * 3] * x + v[i * 3 + 2] * z) * mass[i]; q = (q / this.total - 0.5) * 45 * DT; if (q > 0) for (let i = 0; i < n; i++) { v[i * 3] -= x * q; v[i * 3 + 2] -= z * q; } }
    this.push = push; if (push > this.hit) this.hit = push;
  }

  /** Pushes a wheel as a whole. */
  shove(w, x, y, z, pen, mu) {
    const { v, f } = this, V = w.vel, vn = V[0] * x + V[1] * y + V[2] * z, N = w.load0 * Math.max(0, 4.5e5 * Math.min(pen, 0.2) - 1800 * vn);
    for (let i = 0; i < 4; i++) { const I = w.n[i] * 3, c = w.c[i]; f[I] += c * (N * x - mu * N * Math.tanh(V[0] - vn * x)); f[I + 1] += c * N * y; f[I + 2] += c * (N * z - mu * N * Math.tanh(V[2] - vn * z)); }
    w.spin *= 0.999; 
    return N;
  }

  tyres(off = false) {
    const { p, v, f } = this, g = this.tmp;
    // Tall vehicles slide before they tip over in a bend. A blow can still throw them on their side.
    let safe = 1; if (this.kind !== 'reaper' && !this.spec.two) { let l = 0, r = 0; for (const w of this.wheels) if (w.side > 0) l += w.load; else r += w.load; this.lift = (this.lift ?? 0.5) + ((l + r > 0 ? Math.min(l, r) / (l + r) : 0.5) - (this.lift ?? 0.5)) * 0.02; if (this.blow === 0) safe = clamp((this.lift - 0.02) / 0.12, 0.25, 1); }
    for (const w of this.wheels) {
      if (off && w.on) continue; const N4 = w.n, c = w.c, ax = w.ax; let [X, Y, Z, ux, uy, uz, vx, vy, vz] = [0, 0, 0, 0, 0, 0, 0, 0, 0];
      for (let i = 0; i < 4; i++) { const I = N4[i] * 3, q = c[i], o = ax[i]; X += p[I] * q; Y += p[I + 1] * q; Z += p[I + 2] * q; ux += p[I] * o; uy += p[I + 1] * o; uz += p[I + 2] * o; vx += v[I] * q; vy += v[I + 1] * q; vz += v[I + 2] * q; }
      const ul = 1 / Math.sqrt(ux * ux + uy * uy + uz * uz); ux *= ul; uy *= ul; uz *= ul;
      w.pos[0] = X; w.pos[1] = Y; w.pos[2] = Z; w.axis[0] = ux; w.axis[1] = uy; w.axis[2] = uz; w.vel[0] = vx; w.vel[1] = vy; w.vel[2] = vz;
      this.world.ground(X, Z, g); const nx = g[1], ny = g[2], nz = g[3], r = w.flat ? w.r * 0.826 : w.r, Q = w.load0, un = ux * nx + uy * ny + uz * nz;
      let dx = ux * un - nx, dy = uy * un - ny, dz = uz * un - nz; const dl = Math.sqrt(dx * dx + dy * dy + dz * dz) + 1e-6; dx /= dl; dy /= dl; dz /= dl;
      const lean = clamp(un * -5, -1, 1) * 0.12, Px = X + dx * r + ux * lean, Py = Y + dy * r + uy * lean, Pz = Z + dz * r + uz * lean, pen = (g[0] - Py) * ny - (Px - X) * nx - (Pz - Z) * nz;
      w.surf = g[4]; const S = SURF[SURFS[g[4]]]; let T = !w.on || Math.abs(w.spin) > 170 ? 0 : this.torque * w.share; let Fx = 0; w.ground = pen > 0; w.pen = pen;
      if (pen > 0) {
        // The force takes hold above the road, so the car leans in a bend but does not fall over. Speeds count where the forces act, or a hub would shake itself to pieces.
        const rx = Px - X, ry = Py - Y, rz = Pz - Z, L = this.lever(w, rx * this.spec.arm, ry * this.spec.arm, rz * this.spec.arm); let hx = 0, hy = 0, hz = 0;
        for (let i = 0; i < 4; i++) { const I = N4[i] * 3, e = c[i] + L[i]; hx += v[I] * e; hy += v[I + 1] * e; hz += v[I + 2] * e; }
        const stop = this.braking > 0.05 || (!w.front && this.input.hand) ? 1 : 0;
        const vn = hx * nx + hy * ny + hz * nz, stiff = w.flat ? 420000 : 260000, N = Q * Math.max(0, Math.min(pen, 0.05) * stiff + Math.max(0, pen - 0.05) * stiff * giveBack(vn) + (pen > 0.13 ? (pen - 0.13) * 9e5 * giveBack(vn) : 0) - vn * 4600);
        let fx = uy * nz - uz * ny, fy = uz * nx - ux * nz, fz = ux * ny - uy * nx; const fl = 1 / (Math.sqrt(fx * fx + fy * fy + fz * fz) + 1e-6); fx *= fl; fy *= fl; fz *= fl;
        const lx = ny * fz - nz * fy, ly = nz * fx - nx * fz, lz = nx * fy - ny * fx, va = stop ? hx * fx + hy * fy + hz * fz : vx * fx + vy * fy + vz * fz, vl = hx * lx + hy * ly + hz * lz, low = Math.max(Math.abs(va), 4);
        const sx = (w.spin * r - va) / low / (0.11 * S.peak), sy = (-vl / low / (0.13 * S.peak)), sl = Math.sqrt(sx * sx + sy * sy) + 1e-6, mu = S.mu * (w.flat ? 0.55 : 1) * (w.front ? 0.97 : 1.13) * (1.08 - (N / Q) * 1.2e-5) * this.spec.grip, F = Math.max(0.2, mu) * N * curve(sl);
        Fx = (F * sx) / sl; const Fy = ((F * sy) / sl) * safe, wade = w.on ? 1 : 1; w.load = N; w.slip = Math.hypot(w.spin * r - va, vl); w.sx = sx; w.sy = sy;
        // Soft ground holds the wheel back.
        const mire = N * S.drag * Math.tanh(va * 0.6) * wade, tx = (Fx - mire) * fx, ty = (Fx - mire) * fy, tz = (Fx - mire) * fz, qx = N * nx + Fy * lx, qy = N * ny + Fy * ly, qz = N * nz + Fy * lz;
        // The road pushes at the bottom of the tyre, and what turns the wheel only pushes at its middle.
        for (let i = 0; i < 4; i++) { const I = N4[i] * 3, e = c[i] + L[i], o = stop ? e : c[i]; f[I] += e * qx + o * tx; f[I + 1] += e * qy + o * ty; f[I + 2] += e * qz + o * tz; }
      } else { w.load = 0; w.slip = 0; }
      const big = Q * (w.r / WHEEL.r) ** 2, inertia = (w.front ? 2.3 : 3.2) * big; let B = w.on ? this.braking * (w.front ? 3300 : 1900) + (this.idle ? 250 : 0) + (!w.front && this.input.hand ? 5200 : 0) + 6 : 2; B *= Q * (w.r / WHEEL.r);
      // A bent wheel rubs, and the drive holds back when it would only spin.
      if (w.on && T > 0 && w.sx > 0.9) T *= Math.max(0.12, 1 - (w.sx - 0.9) * (this.input.hand ? 0.2 : 0.5));
      if (w.rub) B += w.rub;
      w.spin += ((T - Fx * r) / inertia) * DT; const hold = (B / inertia) * DT; w.spin = Math.abs(w.spin) < hold ? 0 : w.spin - Math.sign(w.spin) * hold; w.angle += w.spin * DT;
    }
  }
  /** Six times the room between four points, as they were built. */
  bulk(l) {
    const P = this.rest, [A, B, C] = [1, 2, 3].map((q) => [0, 1, 2].map((k) => P[l[q] * 3 + k] - P[l[0] * 3 + k]));
    return A[0] * (B[1] * C[2] - B[2] * C[1]) + A[1] * (B[2] * C[0] - B[0] * C[2]) + A[2] * (B[0] * C[1] - B[1] * C[0]);
  }
  /** How far a round thing at (x, y, z) from the middle of a wheel reaches into the tyre, which is tall but narrow. Leaves the way out in `way`. */
  inside(w, x, y, z, r) {
    const u = w.axis, a = x * u[0] + y * u[1] + z * u[2], px = x - a * u[0], py = y - a * u[1], pz = z - a * u[2], W = 1 / (w.wide * 0.4 + r) ** 2, H = 1 / (w.r * 0.95 + r) ** 2, f = Math.sqrt(a * a * W + (px * px + py * py + pz * pz) * H); if (f >= 1 || f < 1e-3) return 0;
    const gx = a * u[0] * W + px * H, gy = a * u[1] * W + py * H, gz = a * u[2] * W + pz * H, g = Math.hypot(gx, gy, gz), o = (this.way ??= [0, 0, 0]); o[0] = -gx / g; o[1] = -gy / g; o[2] = -gz / g;
    return Math.min(((1 - f) * f) / g, 0.3);
  }
  /** How a push away from the middle of a wheel spreads over the four points that hold it. */
  lever(w, x, y, z) {
    // The points move and bend, so the shares come from where they are now.
    const { p } = this, [o, a, b, c] = w.n, O = o * 3, A = a * 3, B = b * 3, C = c * 3, L = (w.out ??= [0, 0, 0, 0]);
    const ax = p[A] - p[O], ay = p[A + 1] - p[O + 1], az = p[A + 2] - p[O + 2], bx = p[B] - p[O], by = p[B + 1] - p[O + 1], bz = p[B + 2] - p[O + 2], cx = p[C] - p[O], cy = p[C + 1] - p[O + 1], cz = p[C + 2] - p[O + 2];
    const X = by * cz - bz * cy, Y = bz * cx - bx * cz, Z = bx * cy - by * cx, now = ax * X + ay * Y + az * Z, full = (w.full ??= this.bulk(w.n));
    // Pressed flat, the four points have no hold on a turn at all, and the shares would grow without end.
    const det = Math.sign(full) / Math.max(now * Math.sign(full), Math.abs(full) * 0.5);
    L[1] = (x * X + y * Y + z * Z) * det; L[2] = (x * (cy * az - cz * ay) + y * (cz * ax - cx * az) + z * (cx * ay - cy * ax)) * det; L[3] = (x * (ay * bz - az * by) + y * (az * bx - ax * bz) + z * (ax * by - ay * bx)) * det; L[0] = -L[1] - L[2] - L[3]; return L;
  }

  /** What a crash has done, once per frame. */
  after(dt, was) {
    const { plan } = this; this.g = Math.hypot(...this.vel.map((q, i) => q - was[i])) / Math.max(dt, 1e-3) / 9.81;
    this.screen ??= this.kind !== 'reaper' ? [] : plan.parts.chassis.filter((i) => { const q = plan.nodes[i].p; return q[2] > 0.1 && q[2] < 0.95 && q[1] > 0.95; });
    const pane = this.screen.reduce((a, i) => a + this.damage[i], 0) / (this.screen.length || 1), glass = pane > 0.17 ? 2 : pane > 0.022 ? 1 : 0;
    if (glass > this.glass) { this.glass = glass; this.events.push({ type: 'glass', level: glass, at: this.screen.reduce((a, i) => a.map((q, k) => q + this.p[i * 3 + k] / this.screen.length), [0, 0, 0]) }); }
  }
  /** Some joint of a part has come undone, and all of them have. */
  open(part) { const J = this.jointsOf(part); return J.some((i) => !this.whole[i]); }
  loose(part) { const J = this.jointsOf(part); return J.length > 0 && J.every((i) => !this.whole[i]); }
  jointsOf(part) { return (this.jl ??= {})[part] ??= this.plan.beams.map((q, i) => i).filter((i) => { const b = this.plan.beams[i], P = [b.a, b.b].map((n) => this.plan.nodes[n].part); return ['joint', 'hinge', 'lock', 'mount'].includes(b.kind) && P.includes(part) && P[0] !== P[1]; }); }
}

/** A tree as a pole in the ground. A light one snaps and falls, and a thick one only shakes. */
export class Tree {
  constructor({ x, z, y, r, high, strength, id = 0 }) {
    Object.assign(this, { x, z, y, r, high, strength, id }); this.weight = 480 * Math.PI * r * r * high * 0.55 + 60; this.push = [0, 0, 0]; this.turn = [0, 0, 0]; this.reset();
  }
  reset() { const { x, y, z, high } = this; this.foot = [x, y, z]; this.head = [x, y + high * 0.8, z]; this.va = [0, 0, 0]; this.vb = [0, 0, 0]; this.sway = [0, 0]; this.swing = [0, 0]; this.loose = false; this.blow = 0; this.age = 0; this.fresh = 0; this.push.fill(0); this.turn.fill(0); this.near = false; this.rest = 0; }
  vel(q, k) { return this.va[k] * (1 - q) + this.vb[k] * q; }
  step(dt) {
    const { push: P, turn: T } = this;
    if (!this.loose) {
      const F = Math.hypot(P[0], P[2]); this.blow = Math.max(this.blow, F); this.fresh += F * dt;
      for (const [i, k] of [[0, 0], [1, 2]]) this.swing[i] += (P[k] * dt) / (this.weight * 6 + 900);
      // A trunk stands a short knock better than a long push.
      this.strain = (this.strain ?? 0) + (F - (this.strain ?? 0)) * Math.min(1, dt * 220);
      if (this.strain > this.strength) { this.loose = true; const w = this.weight, l = Math.hypot(P[0], P[2]) || 1; for (const k of [0, 2]) { this.va[k] = (P[k] / l) * 2.5; this.vb[k] = (P[k] / l) * 1.1; } this.va[1] = 0.4; this.since = 0; this.snapped = true; this.foot[1] += 0.45; void w; }
    } else {
      // Two weights on a stiff pole, with a bushy top that floats and lands softly.
      const m = this.weight / 2, { foot: a, head: b, va, vb } = this;
      for (let k = 0; k < 3; k++) { va[k] += ((P[k] - T[k]) / m) * dt; vb[k] += (T[k] / m) * dt; }
      this.since += dt; if (this.since < 0.4) { const e = 1 - 5 * dt; va[0] *= e; va[2] *= e; } if (va[1] > 1.8) va[1] = 1.8; if (a[1] > this.y + 1.7 && va[1] > 0) va[1] *= 1 - 12 * dt;
      va[1] -= G * dt; vb[1] -= G * dt; const s = Math.hypot(...vb), dr = Math.min(0.9, (0.05 + s * 0.022) * dt * 3); for (let k = 0; k < 3; k++) vb[k] -= vb[k] * dr;
      for (const [q, V, soft, k0] of [[a, va, this.r, 3e4], [b, vb, this.r * 0.4 + 0.55, 500]]) {
        const pen = this.y + soft - q[1]; if (pen > 0) { V[1] += (pen * k0 * 0.05 - V[1] * (k0 > 1e3 ? 40 : 14)) * dt; const e = Math.min(1, dt * 9); V[0] -= V[0] * e; V[2] -= V[2] * e; }
      }
      for (let k = 0; k < 3; k++) { a[k] += va[k] * dt; b[k] += vb[k] * dt; }
      const L = this.high * 0.8, d = [0, 1, 2].map((k) => b[k] - a[k]), l = Math.hypot(...d), u = d.map((q) => q / l), e = (l - L) / 2, w = (vb[0] - va[0]) * u[0] + (vb[1] - va[1]) * u[1] + (vb[2] - va[2]) * u[2];
      for (let k = 0; k < 3; k++) { a[k] += u[k] * e; b[k] -= u[k] * e; va[k] += (u[k] * w) / 2; vb[k] -= (u[k] * w) / 2; }
    }
    P.fill(0); T.fill(0); this.done = true;
  }
  /** Once per frame, for the leaves and the shaking. Trees far from the car still have to fall. */
  frame(dt) {
    if (this.loose && !this.near) for (let i = 0; i < dt * 240; i++) this.step(1 / 240);
    if (!this.near && !this.loose) this.strain = 0;
    this.age += dt; for (const i of [0, 1]) { this.swing[i] += (-this.sway[i] * 42 - this.swing[i] * 1.5) * dt; this.sway[i] = clamp(this.sway[i] + this.swing[i] * dt, -0.16, 0.16); }
    const f = this.fresh; this.fresh = 0; return f;
  }
}
