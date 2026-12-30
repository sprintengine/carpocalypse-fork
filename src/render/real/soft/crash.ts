import { Car, DT, Tree } from './body';

interface World { ground: (x: number, z: number, out: number[]) => number[]; boxes: object[]; trees: object[] }
/** The web of points and struts in body.ts: points have a place `p`, a speed `v` and a `mass`, and each strut runs from point `a` to point `b`. */
interface Soft {
  n: number;
  m: number;
  p: Float64Array;
  v: Float64Array;
  rest: Float64Array;
  mass: Float64Array;
  total: number;
  a: Uint16Array;
  b: Uint16Array;
  /** How long a strut wants to be, how hard it can be pushed before it gives, and whether it is still whole. */
  l0: Float64Array;
  y: Float64Array;
  whole: Uint8Array;
  damage: Float32Array;
  hard: Uint8Array | null;
  strong: number;
  broken: number;
  glass: number;
  setsAt: number;
  stopsAt: number;
  pressed: number;
  thrown: number;
  shocks: { dv: Float32Array; t: number; for: number }[];
  events: { type: string; at: number[] }[];
  spec: { two?: boolean };
  plan: { nodes: { part: string }[]; beams: { a: number; b: number; kind: string; y?: number }[]; parts: Record<string, number[]>; doors: [name: string, ...rest: number[]][] };
  left: number[];
  up: number[];
  fwd: number[];
  vel: number[];
  place: (x: number, z: number, yaw: number) => void;
  sense: () => void;
  run: (steps: number) => void;
  open: (part: string) => boolean;
  jointsOf: (part: string) => number[];
}
const SoftCar = Car as unknown as new (world: World, kind: string) => Soft;

/** What the game calls each vehicle, and what the web of its metal is called. */
export const METAL = { buggy: 'reaper', jeep: 'warhound', truck: 'goliath', tanker: 'juggernaut', bike: 'banshee' } as const;
export type MetalKind = keyof typeof METAL;
type Three = [number, number, number];

/** Something that bends a vehicle. All of it is told the way that the vehicle sees it: x to its left, y up from the road, and z ahead. */
export type Blow =
  /** It runs into something, or something runs into it. */
  | {
    type: 'hit';
    at: Three;
    /** The way out of whatever it hit, and how fast it went against that, in m/s. */
    way: Three;
    speed: Three;
    /** Half as wide as what it hit, and how high up that goes. A trunk is round, and only as thick as its radius says. */
    wide: number;
    low: number;
    high: number;
    trunk: number;
  }
  /** A bomb or a missile. 1 is a bomb right beside it. */
  | { type: 'blast'; at: Three; power: number }
  /** Something heavy drives over it. */
  | { type: 'crush' };

/** What has come off. It lay still inside the vehicle's own frame when it did, but for `speed` and `turn`. */
export interface Piece { nodes: number[]; mid: Three; speed: Three; turn: Three; reach: number }
/** How it looks after another sixtieth of a second. */
export interface Shown {
  /** Five times four numbers for every point: how it is turned and moved, how bent it is, and the lump that it belongs to. */
  bones: Float32Array;
  glass: number;
  /** Where metal tore or scraped, and how hard. */
  sparks: number[];
  tears: number;
  /** Only with the last one. */
  pieces: Piece[] | null;
}
/** Numbers for every point in the picture of the bones. */
export const WIDE = 20;

type Quat = { x: number; y: number; z: number; w: number };
const cross = (a: number[], b: number[]): Three => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const turn = (q: Quat, v: number[]): Three => {
  const u = [q.x, q.y, q.z];
  const t = cross(u, v).map((n) => n * 2);
  const c = cross(u, t);
  return [0, 1, 2].map((k) => v[k] + q.w * t[k] + c[k]) as Three;
};
const back = (q: Quat, v: number[]): Three => turn({ x: -q.x, y: -q.y, z: -q.z, w: q.w }, v);
const FAR_BELOW = -1000;
/** How strong the metal of a bike and of a light vehicle is, next to that of a lorry. A crash has to show, also at the pace of a race. */
const SOFTER = { bike: 0.3, light: 0.6 };

/** The metal of one vehicle. It keeps its dents from one crash to the next, until somebody mends it. */
export class Wreck {
  readonly n: number;
  private readonly car: Soft;
  private readonly world: World;
  private readonly rest: Float64Array;
  /** Where every point sits, as the vehicle sees it. */
  private readonly shape: Float64Array;
  /** Which points are still bolted on. */
  private held: Uint8Array;
  private readonly part: string[];
  private readonly hub: Uint8Array;
  private readonly hard: Uint8Array;
  private readonly near: number[][];
  private readonly turns: Float64Array;
  private left = 0;
  private floor = FAR_BELOW;

  constructor(kind: MetalKind) {
    this.world = { ground: (_x, _z, out) => Object.assign(out, [this.floor, 0, 1, 0, 0]), boxes: [], trees: [] };
    const car = (this.car = new SoftCar(this.world, METAL[kind]));
    const { plan } = car;
    this.n = car.n;
    this.rest = car.rest;
    this.shape = Float64Array.from(car.rest);
    this.held = new Uint8Array(car.n).fill(1);
    this.part = plan.nodes.map((q) => q.part);
    this.hub = Uint8Array.from(this.part, (p) => +p.startsWith('hub'));
    // The rules of the game say when a wheel comes off, so no crash takes one here.
    this.hard = Uint8Array.from(plan.beams, (b) => +(this.hub[b.a] || this.hub[b.b] || this.part[b.a] === 'engine' || this.part[b.b] === 'engine' || ['spring', 'arm'].includes(b.kind)));
    // The turn of a point follows from its neighbours in the same piece.
    const near: number[][] = plan.nodes.map(() => []);
    for (const b of plan.beams) if (this.part[b.a] === this.part[b.b]) {
      near[b.a].push(b.b);
      near[b.b].push(b.a);
    }
    const apart = (a: number, b: number): number => Math.hypot(...[0, 1, 2].map((k) => car.rest[a * 3 + k] - car.rest[b * 3 + k]));
    this.near = near.map((l, i) => l.sort((a, b) => apart(i, a) - apart(i, b)).slice(0, 12));
    this.turns = new Float64Array(car.n * 4);
    this.renew();
  }

  /** As good as new. */
  renew(): void {
    this.shape.set(this.rest);
    this.fix(0);
    this.car.damage.fill(0);
    for (let i = 0; i < this.n; i++) this.turns.set([0, 0, 0, 1], i * 4);
  }
  /** Bolts everything on again, with so much of the dents left. */
  fix(left: number): void {
    const { car, shape, rest } = this;
    for (let i = 0; i < this.n; i++) {
      const e = [0, 1, 2].map((k) => shape[i * 3 + k] - rest[i * 3 + k]);
      const far = Math.hypot(...e);
      const most = 0.45 * left;
      const part = far * left > most ? most / far : left;
      for (let k = 0; k < 3; k++) shape[i * 3 + k] = rest[i * 3 + k] + e[k] * part;
      car.damage[i] *= left;
    }
    car.whole.fill(1);
    car.y.set(car.plan.beams.map((q) => q.y ?? 0));
    car.broken = 0;
    if (!left) car.glass = 0;
    this.held.fill(1);
    this.settle();
  }
  /** The struts are as long as they are now, so nothing springs back. */
  private settle(): void {
    const { car, shape } = this;
    for (let i = 0; i < car.m; i++) {
      const [a, b] = [car.a[i] * 3, car.b[i] * 3];
      if (car.plan.beams[i].kind !== 'spring') car.l0[i] = Math.hypot(shape[a] - shape[b], shape[a + 1] - shape[b + 1], shape[a + 2] - shape[b + 2]);
    }
  }

  /** Begins a crash. After this, call `next` until it is over. */
  start(blow: Blow): void {
    const { car, world, shape, n } = this;
    const { damage, whole, y, broken, glass } = car;
    const kept = { damage: damage.slice(), whole: whole.slice(), y: y.slice(), l0: car.l0.slice(), broken, glass };
    this.floor = FAR_BELOW;
    world.boxes = [];
    world.trees = [];
    car.place(0, 0, 0);
    car.p.set(shape);
    car.v.fill(0);
    car.damage.set(kept.damage);
    car.whole.set(kept.whole);
    car.y.set(kept.y);
    car.l0.set(kept.l0);
    [car.broken, car.glass, car.hard] = [kept.broken, kept.glass, this.hard];
    car.setsAt = car.stopsAt = -1;
    car.events = [];
    car.strong = car.spec.two ? SOFTER.bike : car.total < 3000 ? SOFTER.light : 1;
    this.left = 21;
    if (blow.type === 'hit') this.run(blow);
    else if (blow.type === 'blast') this.blast(blow.at, blow.power);
    else {
      this.fall([0, -1, 0], [0, 13, 0]);
      car.pressed = 400;
      this.left = 26;
    }
    // What has come off before this lies somewhere on the road.
    for (let i = 0; i < n; i++) if (!this.held[i]) for (let k = 0; k < 3; k++) car.v[i * 3 + k] = 0;
    car.sense();
  }
  private push(v: Three): void {
    const l = Math.hypot(...v);
    const part = l > 32 ? 32 / l : 1;
    for (let i = 0; i < this.n; i++) for (let k = 0; k < 3; k++) this.car.v[i * 3 + k] = v[k] * part;
  }
  private run({ at, way, speed, wide, low, high, trunk }: Extract<Blow, { type: 'hit' }>): void {
    if (Math.abs(way[1]) > 0.62) return this.fall(way, speed);
    const { p } = this.car;
    const flat = Math.hypot(way[0], way[2]);
    const [nx, nz] = [way[0] / flat, way[2] / flat];
    // How far aside the middle of it is. It stands right in front of the first piece of metal that would touch it.
    const aside = at[0] * nz - at[2] * nx;
    let far = -Infinity;
    for (let i = 0; i < this.n; i++) {
      const [x, y, z] = [p[i * 3], p[i * 3 + 1], p[i * 3 + 2]];
      if (y < low || y > high || Math.abs(x * nz - z * nx - aside) > wide + trunk + 0.25 || !this.held[i]) continue;
      far = Math.max(far, -(x * nx + z * nz) + (this.hub[i] ? 0.35 : 0));
    }
    if (far === -Infinity) return;
    const [x, z] = [aside * nz - nx * far, -aside * nx - nz * far];
    if (trunk) this.world.trees = [new Tree({ x: x - nx * (trunk + 0.05), z: z - nz * (trunk + 0.05), y: low, r: trunk, high: 9, strength: 1e12 })];
    else this.world.boxes = [{ x: x - nx * 1.05, z: z - nz * 1.05, hx: wide, hz: 1, y: low, h: high - low, yaw: Math.atan2(nx, nz), reach: Math.hypot(wide, 1) }];
    this.push(speed);
  }
  /** Comes down on the ground, which is always below here. So the vehicle is turned instead. */
  private fall(way: Three, speed: Three): void {
    const { p } = this.car;
    const axis = cross(way, [0, 1, 0]);
    const w = 1 + way[1];
    const l = Math.hypot(...axis, w);
    const q: Quat = l < 0.02 ? { x: 0, y: 0, z: 1, w: 0 } : { x: axis[0] / l, y: axis[1] / l, z: axis[2] / l, w: w / l };
    let low = Infinity;
    for (let i = 0; i < this.n; i++) {
      p.set(turn(q, [p[i * 3], p[i * 3 + 1], p[i * 3 + 2]]), i * 3);
      if (this.held[i]) low = Math.min(low, p[i * 3 + 1] - (this.hub[i] ? 0.3 : 0));
    }
    this.floor = low - 0.02;
    this.push(turn(q, speed));
  }
  private blast(at: Three, power: number): void {
    const { car } = this;
    const { p, mass, n } = car;
    const dv = new Float32Array(n * 3);
    const rough = Math.sqrt(power * car.total) / 37.5;
    for (let i = 0; i < n; i++) {
      const e = [0, 1, 2].map((k) => p[i * 3 + k] - at[k]);
      const far = Math.hypot(...e) + 0.05;
      const hard = (Math.min(46, 34 / (0.35 + far * far)) * rough * (car.spec.two ? 0.35 : 1)) / Math.sqrt(Math.max(1, mass[i] / 22));
      for (let k = 0; k < 3; k++) dv[i * 3 + k] = (e[k] / far) * hard;
    }
    car.shocks.push({ dv, t: 0, for: 0.008 });
    car.thrown = 0.4;
  }

  /** Works out the next sixtieth of a second. */
  next(): { shown: Shown; done: boolean } {
    const { car } = this;
    car.run(Math.round(1 / 60 / DT));
    this.left--;
    const done = this.left <= 0;
    const { q, o } = this.over();
    const held = done ? this.stuck() : this.held;
    const now = new Float64Array(this.n * 3);
    for (let i = 0; i < this.n; i++) {
      const I = i * 3;
      const x = back(q, [car.p[I] - o[0], car.p[I + 1] - o[1], car.p[I + 2] - o[2]]);
      const e = [0, 1, 2].map((k) => x[k] - this.rest[I + k]);
      const far = Math.hypot(...e);
      const name = this.part[i];
      const most = this.hub[i] ? 0 : name === 'engine' ? 0.05 : name === 'chassis' ? 0.3 : !this.held[i] || !held[i] || car.open(name) ? Infinity : 0.45;
      const part = far > most ? most / far : 1;
      for (let k = 0; k < 3; k++) now[I + k] = this.rest[I + k] + e[k] * part;
    }
    const sparks: number[] = [];
    let tears = 0;
    for (const e of car.events.splice(0)) {
      if (e.type === 'tear') tears++;
      if ((e.type === 'scrape' || e.type === 'tear' || e.type === 'bark') && sparks.length < 30) sparks.push(...back(q, [0, 1, 2].map((k) => e.at[k] - o[k])));
    }
    const pieces = done ? this.fallen(held, q) : null;
    if (done) {
      this.shape.set(now);
      for (let i = 0; i < this.n; i++) if (this.part[i] === 'engine' || this.part[i] === 'chassis') held[i] = 1;
      this.held = held;
    }
    return { shown: { bones: this.bones(now), glass: car.glass, sparks, tears, pieces }, done };
  }

  /** Where the vehicle is and how it is turned, from the whole frame as it lies now. */
  private over(): { q: Quat; o: Three } {
    const { car, rest } = this;
    const list: number[] = car.plan.parts.chassis;
    const weight = list.map((i) => car.mass[i] / (1 + (car.damage[i] * 8) ** 2));
    const all = weight.reduce((a, b) => a + b);
    const [c, r] = [car.p, rest].map((from) => [0, 1, 2].map((a) => list.reduce((s, i, k) => s + from[i * 3 + a] * weight[k], 0) / all));
    let q = basis(car.left, car.up, car.fwd);
    for (let k = 0; k < 12; k++) {
      let t = [0, 0, 0];
      let s = 1e-6;
      list.forEach((i, j) => {
        const e = turn(q, [rest[i * 3] - r[0], rest[i * 3 + 1] - r[1], rest[i * 3 + 2] - r[2]]);
        const d = [car.p[i * 3] - c[0], car.p[i * 3 + 1] - c[1], car.p[i * 3 + 2] - c[2]];
        const x = cross(e, d);
        t = t.map((v, a) => v + x[a] * weight[j]);
        s += (e[0] * d[0] + e[1] * d[1] + e[2] * d[2]) * weight[j];
      });
      const [x, y, z] = t.map((v) => v / s / 2);
      const m = { x: x * q.w + y * q.z - z * q.y + q.x, y: y * q.w + z * q.x - x * q.z + q.y, z: z * q.w + x * q.y - y * q.x + q.z, w: q.w - x * q.x - y * q.y - z * q.z };
      const l = Math.hypot(m.x, m.y, m.z, m.w);
      q = { x: m.x / l, y: m.y / l, z: m.z / l, w: m.w / l };
    }
    const at = turn(q, r);
    return { q, o: [c[0] - at[0], c[1] - at[1], c[2] - at[2]] };
  }

  /** Which points are still bolted to the frame, or hang on it by a hinge. */
  private stuck(): Uint8Array {
    const { car, n } = this;
    const up = Int32Array.from({ length: n }, (_, i) => i);
    const find = (i: number): number => {
      while (up[i] !== i) i = up[i] = up[up[i]];
      return i;
    };
    // By a single joint, only a door stays on for long.
    const swings = new Set<string>(car.plan.doors.map(([name]) => name));
    const weak = new Set(Object.keys(car.plan.parts).filter((p) => p !== 'chassis' && p !== 'engine' && !p.startsWith('hub') && !swings.has(p) && car.open(p) && car.jointsOf(p).filter((i) => car.whole[i]).length < car.jointsOf(p).length * 0.5));
    for (let i = 0; i < car.m; i++) {
      const [a, b] = [car.a[i], car.b[i]];
      if (car.whole[i] && ((!weak.has(this.part[a]) && !weak.has(this.part[b])) || this.part[a] === this.part[b])) up[find(a)] = find(b);
    }
    const main = find(4);
    return Uint8Array.from({ length: n }, (_, i) => +(!!this.hub[i] || find(i) === main));
  }
  /** Everything that has come off in this crash, piece by piece. */
  private fallen(held: Uint8Array, q: Quat): Piece[] {
    const { car, n } = this;
    const up = Int32Array.from({ length: n }, (_, i) => i);
    const find = (i: number): number => {
      while (up[i] !== i) i = up[i] = up[up[i]];
      return i;
    };
    const off = (i: number): boolean => !held[i] && !!this.held[i] && this.part[i] !== 'chassis' && this.part[i] !== 'engine';
    for (let i = 0; i < car.m; i++) if (car.whole[i] && off(car.a[i]) && off(car.b[i])) up[find(car.a[i])] = find(car.b[i]);
    const sets = new Map<number, number[]>();
    for (let i = 0; i < n; i++) if (off(i)) sets.get(find(i))?.push(i) ?? sets.set(find(i), [i]);
    const { o } = this.over();
    return [...sets.values()].map((nodes) => {
      const [mid, speed, spin] = [[0, 0, 0], [0, 0, 0], [0, 0, 0]];
      let all = 0;
      for (const i of nodes) {
        const m = car.mass[i];
        all += m;
        for (let k = 0; k < 3; k++) {
          mid[k] += car.p[i * 3 + k] * m;
          speed[k] += car.v[i * 3 + k] * m;
        }
      }
      for (let k = 0; k < 3; k++) [mid[k], speed[k]] = [mid[k] / all, speed[k] / all];
      let [turning, reach] = [1e-6, 0];
      for (const i of nodes) {
        const r = [0, 1, 2].map((k) => car.p[i * 3 + k] - mid[k]);
        const x = cross(r, [0, 1, 2].map((k) => car.v[i * 3 + k] - speed[k]));
        for (let k = 0; k < 3; k++) spin[k] += x[k] * car.mass[i];
        const far = Math.hypot(...r);
        turning += far * far * car.mass[i] * 0.7;
        reach = Math.max(reach, far);
      }
      return { nodes, mid: back(q, mid.map((v, k) => v - o[k])), speed: back(q, speed.map((v, k) => v - car.vel[k])), turn: back(q, spin.map((v) => v / turning)), reach };
    });
  }

  /** How every point is moved and turned, for the graphics card. */
  private bones(p: Float64Array): Float32Array {
    const { rest, near, n, turns: Q, car } = this;
    const B = new Float32Array(n * WIDE);
    const up = Int32Array.from({ length: n }, (_, i) => i);
    const find = (i: number): number => {
      while (up[i] !== i) i = up[i] = up[up[i]];
      return i;
    };
    const apart = (q: ArrayLike<number>, a: number, b: number): number => (q[b * 3] - q[a * 3]) ** 2 + (q[b * 3 + 1] - q[a * 3 + 1]) ** 2 + (q[b * 3 + 2] - q[a * 3 + 2]) ** 2;
    for (let i = 0; i < n; i++) for (const j of near[i]) if (apart(p, i, j) < 4 * apart(rest, i, j) + 0.01) up[find(i)] = find(j);
    for (let i = 0; i < n; i++) {
      const I = i * 3;
      let [a00, a01, a02, a10, a11, a12, a20, a21, a22] = [0, 0, 0, 0, 0, 0, 0, 0, 0];
      for (const j of near[i]) {
        const J = j * 3;
        const [x, y, z, u, v, w] = [p[J] - p[I], p[J + 1] - p[I + 1], p[J + 2] - p[I + 2], rest[J] - rest[I], rest[J + 1] - rest[I + 1], rest[J + 2] - rest[I + 2]];
        if (x * x + y * y + z * z > 5 * (u * u + v * v + w * w)) continue;
        a00 += x * u; a01 += x * v; a02 += x * w; a10 += y * u; a11 += y * v; a12 += y * w; a20 += z * u; a21 += z * v; a22 += z * w;
      }
      let [x, y, z, w] = [Q[i * 4], Q[i * 4 + 1], Q[i * 4 + 2], Q[i * 4 + 3]];
      let r: number[] = [];
      for (let k = 0; ; k++) {
        r = [1 - 2 * (y * y + z * z), 2 * (x * y - w * z), 2 * (x * z + w * y), 2 * (x * y + w * z), 1 - 2 * (x * x + z * z), 2 * (y * z - w * x), 2 * (x * z - w * y), 2 * (y * z + w * x), 1 - 2 * (x * x + y * y)];
        if (k === 6) break;
        // Turns a little further towards how the neighbours lie now.
        const [r00, r01, r02, r10, r11, r12, r20, r21, r22] = r;
        const s = 1 / (Math.abs(r00 * a00 + r10 * a10 + r20 * a20 + r01 * a01 + r11 * a11 + r21 * a21 + r02 * a02 + r12 * a12 + r22 * a22) + 1e-6);
        const wx = (r10 * a20 - r20 * a10 + r11 * a21 - r21 * a11 + r12 * a22 - r22 * a12) * s;
        const wy = (r20 * a00 - r00 * a20 + r21 * a01 - r01 * a21 + r22 * a02 - r02 * a22) * s;
        const wz = (r00 * a10 - r10 * a00 + r01 * a11 - r11 * a01 + r02 * a12 - r12 * a02) * s;
        const t = Math.hypot(wx, wy, wz);
        if (t < 1e-7) continue;
        const h = Math.sin(t / 2) / t;
        const [dx, dy, dz, dw] = [wx * h, wy * h, wz * h, Math.cos(t / 2)];
        const m = [dw * x + dx * w + dy * z - dz * y, dw * y - dx * z + dy * w + dz * x, dw * z + dx * y - dy * x + dz * w, dw * w - dx * x - dy * y - dz * z];
        const l = Math.hypot(...m);
        [x, y, z, w] = m.map((v) => v / l);
      }
      Q.set([x, y, z, w], i * 4);
      const [X, Y, Z] = [rest[I], rest[I + 1], rest[I + 2]];
      const move = [0, 1, 2].map((k) => p[I + k] - (r[k * 3] * X + r[k * 3 + 1] * Y + r[k * 3 + 2] * Z));
      B.set([r[0], r[3], r[6], Math.min(1, car.damage[i]), r[1], r[4], r[7], 0, r[2], r[5], r[8], 0, move[0], move[1], move[2], 0, 0, find(i)], i * WIDE);
    }
    return B;
  }
}

/** The turn that has these three ways as its left, up and front. */
function basis(l: number[], u: number[], f: number[]): Quat {
  const t = l[0] + u[1] + f[2];
  if (t > 0) {
    const s = Math.sqrt(t + 1) * 2;
    return { w: s / 4, x: (u[2] - f[1]) / s, y: (f[0] - l[2]) / s, z: (l[1] - u[0]) / s };
  }
  if (l[0] > u[1] && l[0] > f[2]) {
    const s = Math.sqrt(1 + l[0] - u[1] - f[2]) * 2;
    return { w: (u[2] - f[1]) / s, x: s / 4, y: (u[0] + l[1]) / s, z: (f[0] + l[2]) / s };
  }
  if (u[1] > f[2]) {
    const s = Math.sqrt(1 + u[1] - l[0] - f[2]) * 2;
    return { w: (f[0] - l[2]) / s, x: (u[0] + l[1]) / s, y: s / 4, z: (f[1] + u[2]) / s };
  }
  const s = Math.sqrt(1 + f[2] - l[0] - u[1]) * 2;
  return { w: (l[1] - u[0]) / s, x: (f[0] + l[2]) / s, y: (f[1] + u[2]) / s, z: s / 4 };
}
