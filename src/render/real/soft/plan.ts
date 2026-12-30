// @ts-nocheck The numbers below come from the test page, where every one of them was tuned.
// The other vehicles as webs of points and struts. The skin of each part has its points where Blender put them; the frame, the engine and the wheels are laid out here.
import { POINTS } from './points';
/** Size, weight and pace of each one. The weights stand to each other as in the game, and so do the speed, the pull and the grip. */
export const KINDS = {
  reaper: { name: 'Reaper', file: 'car', mass: 1408, top: 33.6, pull: 10.6, grip: 1, arm: 0.45, far: 3.7 },
  warhound: { name: 'Warhound', file: 'jeep', points: 'jeep', mass: 2070, top: 34, pull: 10.5, grip: 0.97, arm: -0.2, far: 3.8, wheel: { r: 0.55, x: 0.98, wide: 0.44 }, axles: [[1.3, 1], [-1.3, 0]], rail: { x: 0.42, y: 0.86, z: [1.66, 1.2, 0.7, 0.15, -0.45, -1.1, -1.6] }, low: 0.72, reach: 1.02,
    engine: { x: 0.2, y: [0.98, 1.34], z: [0.95, 1.5], rad: 1.68, m: 230 }, share: { bonnet: 22, wingL: 12, wingR: 12, flareL: 12, flareR: 12, doorL: 26, doorR: 26, roof: 90, ram: 70, rear: 34, spare: 48, pipeL: 9, pipeR: 9 } },
  goliath: { name: 'Goliath', file: 'truck', points: 'truck', mass: 4000, top: 30.6, pull: 8.9, grip: 0.92, arm: -0.14, far: 4.8, wheel: { r: 0.68, x: 1.17, wide: 0.6 }, axles: [[1.62, 1], [-0.86, 0], [-2.22, 0]], rail: { x: 0.42, y: 1.26, z: [2.3, 1.6, 0.75, 0.1, -0.55, -1.6, -2.5] }, low: 0.95, reach: 1.22,
    engine: { x: 0.3, y: [1.45, 2.0], z: [1.05, 1.85], rad: 2.15, m: 520 }, share: { bonnet: 40, wingL: 34, wingR: 34, doorL: 40, doorR: 40, ram: 230, bumper: 170, pipeL: 26, pipeR: 26, bedL: 70, bedR: 70, gate: 90, drumA: 60, drumB: 60, crate: 50 } },
  juggernaut: { name: 'Juggernaut', file: 'tanker', points: 'tanker', mass: 5190, top: 29.3, pull: 8.2, grip: 0.92, arm: -0.3, far: 5.6, wheel: { r: 0.68, x: 1.17, wide: 0.6 }, axles: [[2.25, 1], [-1.24, 0], [-2.7, 0]], hind: 0.5, rail: { x: 0.42, y: 1.26, z: [2.9, 2.1, 1.1, 0.4, -0.5, -1.8, -3.0] }, low: 0.95, reach: 1.3,
    engine: { x: 0.3, y: [1.5, 2.0], z: [1.85, 2.7], rad: 2.95, m: 560 }, share: { tank: 760, wingL: 34, wingR: 34, doorL: 44, doorR: 44, ram: 260, pipeL: 30, pipeR: 30, sideL: 60, sideR: 60, drumL: 60, drumR: 60, valve: 80 } },
  banshee: { name: 'Banshee', file: 'bike', points: 'bike', mass: 252, top: 36.5, pull: 11.6, grip: 0.98, arm: 0, far: 2.6, two: true, wheel: { r: 0.42, x: 0, wide: 0.24 }, axles: [[0.8, 1], [-0.74, 0]], rail: { x: 0.13, y: 0.72, z: [0.42, 0.3, 0.18, 0.0, -0.2, -0.36, -0.52] }, low: 0.42, reach: 0.62,
    engine: { x: 0.09, y: [0.6, 0.95], z: [-0.12, 0.16], rad: 0.3, m: 62 }, share: { tank: 12, tail: 6, fork: 16 } },
};

export function lay(kind) {
  const S = KINDS[kind], P = POINTS[S.points], q = S.mass / 1408, nodes = [], beams = [], parts = {}, seen = new Set(), C = 'chassis';
  const node = (part, x, y, z, m, tag) => { nodes.push({ part, p: [x, y, z], m, tag }); (parts[part] ??= []).push(nodes.length - 1); return nodes.length - 1; };
  const dist = (a, b) => Math.hypot(...nodes[a].p.map((v, i) => v - nodes[b].p[i]));
  const beam = (a, b, o) => { const key = a < b ? a * 1000 + b : b * 1000 + a; if (a === b || seen.has(key)) return -1; seen.add(key); beams.push({ a, b, l: dist(a, b), ...o }); return beams.length - 1; };
  const near = (from, to, n, o) => { for (const a of [from].flat()) [...to].filter((b) => b !== a).sort((p, r) => dist(a, p) - dist(a, r)).slice(0, n).forEach((b) => beam(a, b, o)); };
  const web = (list, reach, o) => { for (const a of list) for (const b of list) if (a < b && dist(a, b) < reach) beam(a, b, typeof o === 'function' ? o(a, b) : o); };
  // The heavy frame lies low: two rails, and what stands on them between them. The skin of the cab hangs round it.
  const hubs = S.two ? 24 : 42 * (S.mass / S.axles.length / 2 / 352) * S.axles.length * 2, mounts = S.two ? 14 : 35 * q ** 0.8 * S.axles.length, given = Object.values(S.share).reduce((a, b) => a + b) + S.engine.m + hubs + mounts;
  const rest = S.mass - given, R = S.rail; for (const z of R.z) for (const s of [1, -1]) node(C, s * R.x, R.y, z, (rest * 0.42) / 14);
  if (!S.two) for (const z of R.z.slice(1, -1)) node(C, 0, R.y - 0.02, z, (rest * 0.26) / 5);
  const skin = P.chassis.filter(([, y]) => y > S.low).filter(([x, y, z]) => !nodes.some((n) => Math.hypot(n.p[0] - x, n.p[1] - y, n.p[2] - z) < (S.two ? 0.09 : 0.2))); for (const [x, y, z] of skin) node(C, x, y, z, (rest * (S.two ? 0.58 : 0.32)) / skin.length);
  // A point must never be lighter than the struts on it can bear.
  const K = (S.two ? 1.3e5 : 1.35e6) * Math.min(1.5, q ** 0.5), Y = (S.two ? 2600 : 21000) * (S.two ? 1 : q);
  web(parts[C], S.reach, (a, b) => { const top = Math.max(nodes[a].p[1], nodes[b].p[1]) > R.y + 0.75, low = Math.max(nodes[a].p[1], nodes[b].p[1]) < R.y + 0.2; return { k: K * (top ? 0.8 : 1.1), d: S.two ? 60 : 480 * q ** 0.5, y: Y * (low ? 1.6 : top ? 1.2 : 1), t: 0.4, kind: 'frame' }; });
  for (const i of parts[C]) { const n = beams.filter((o) => o.a === i || o.b === i).length; if (n < 7) near(i, parts[C], 8, { k: K * 0.8, d: S.two ? 60 : 420, y: Y, t: 0.4, kind: 'frame' }); }

  const E = S.engine, lump = []; for (const x of [E.x, -E.x]) for (const y of E.y) for (const z of E.z) lump.push(node('engine', x, y, z, E.m / 8));
  web(lump, 3, { k: S.two ? 3e5 : 2.4e6, d: S.two ? 150 : 1000, y: 2e5 * q, t: 0.6, kind: 'hard' }); for (const i of lump) near(i, parts[C], S.two ? 5 : 3, { k: S.two ? 1.2e5 : 9e5, d: S.two ? 60 : 520, y: (S.two ? 5000 : 26000) * (S.two ? 1 : q), t: 0.35, kind: 'mount' });
  if (!S.two) { const rad = [1, -1].map((s) => node('engine', s * 0.34, E.y[0] + 0.2, E.rad, 5, 'rad')); near(rad, lump, 4, { k: 2e5, d: 90, y: 5000, t: 0.6, kind: 'skin' }); near(rad, parts[C], 3, { k: 2e5, d: 90, y: 6000, t: 0.3, kind: 'mount' }); beam(...rad, { k: 3e5, d: 90, y: 9000, t: 0.6, kind: 'skin' }); }

  // Everything that is bolted on. How firmly depends on what it is.
  let joints = 0; const doors = [];
  const HOLD = { wing: [6, 7500, 9500], flare: [5, 7000, 8500], bonnet: [2, 9000, 10000], door: [2, 17000, 18000], roof: [8, 14000, 17000], ram: [6, 28000, 44000], rear: [5, 16000, 21000], spare: [4, 11000, 12500], pipe: [4, 7000, 7600], bumper: [6, 26000, 38000], bed: [6, 11000, 13000], gate: [5, 12000, 14000], drum: [3, 5200, 5600], crate: [3, 4200, 4600], tank: [16, 30000, 42000], side: [6, 9000, 10500], valve: [5, 12000, 14000], tail: [4, 2200, 2800], fork: [6, 7000, 9500], rider: [6, 900, 1250] };
  for (const [name, m] of Object.entries(S.share)) {
    let pts = P[name].slice(); const base = name.replace(/[LRAB]$/, ''), [n, y, tear] = S.two && name === 'tank' ? [5, 2600, 3300] : HOLD[base], s = name.endsWith('R') ? -1 : 1, swings = base === 'door' || (base === 'bonnet');
    if (swings) {
      // The two hinges come first and third, as the stops expect it.
      const h = pts.slice().sort((a, b) => (base === 'door' ? b[2] - a[2] : a[2] - b[2])).slice(0, base === 'door' ? 4 : 4), k = base === 'door' ? 1 : 0, lo = h.reduce((a, b) => (b[k] < a[k] ? b : a)), hi = h.reduce((a, b) => (b[k] > a[k] ? b : a)); pts = pts.filter((q0) => q0 !== lo && q0 !== hi); pts = [hi, pts[0], lo, ...pts.slice(1)];
      doors.push(base === 'door' ? [name, 0, 2, -1, s, 1.2] : [name, 0, 2, 1, 0, 1.6]);
    }
    const l = pts.map(([x, yy, z]) => node(name, x, yy, z, m / pts.length)), one = m / pts.length;
    // A flat part gets a second layer a little inside, or it would fold up like paper.
    const flat = [0, 1, 2].find((k) => { const v = pts.map((o) => o[k]); return Math.max(...v) - Math.min(...v) < 0.14; });
    if (flat !== undefined) { const c = pts.reduce((a, o) => a.map((v, k) => v + o[k] / pts.length), [0, 0, 0]), mid = [0, 1, 2].map((k) => (k === flat ? (flat === 0 ? -Math.sign(c[0]) * 0.12 : flat === 1 ? -0.1 : c[2] > 0 ? -0.1 : 0.1) : 0)); for (const o of pts.filter((_, i) => i % 3 === 1)) l.push(node(name, ...o.map((v, k) => v + mid[k] + (k !== flat ? (c[k] - v) * 0.25 : 0)), one)); }
    const hard = ['ram', 'bumper'].includes(base) ? 5 : base === 'tank' && !S.two ? 4 : ['drum', 'spare', 'fork', 'roof', 'valve'].includes(base) ? 2.5 : 1, k = Math.min(S.two ? 9e4 : 1.7e5 * hard, one * 1.4e5), size = Math.max(...l.flatMap((a) => l.map((b) => dist(a, b))));
    const o = { k, d: Math.min(260, 45 * hard), y: (S.two ? 1500 : 3800) * hard * (base === 'tank' && !S.two ? 0.9 : 1), t: hard > 2 ? 0.5 : 0.26, kind: hard > 2 ? 'frame' : 'skin' };
    web(l, Math.max(size * (l.length > 20 ? 0.32 : 0.5), 0.3), o); for (const i of l) near(i, l, Math.min(9, l.length - 1), o);
    const to = (S.two && name === 'rider' ? [...parts[C], ...parts.tail] : parts[C]).filter((i) => nodes[i].p[0] * s > -0.1 || base === name), gap = (i) => Math.min(...to.map((b) => dist(i, b)));
    const hold = (i, J) => { const group = ++joints; near(i, to, 4, { d: S.two ? 30 : 80, k: Math.min(3e5 * (hard > 2 ? 1.6 : 1), one * 1.5e5 + 4e4) * (S.two ? 0.35 : 1), y, tear, t: base === 'tank' ? 0.3 : hard > 2 ? 0.25 : 0.13, kind: 'joint', ...J, group }); };
    if (swings) { for (const i of [l[0], l[2]]) hold(i, { kind: 'hinge' }); const c = l.slice(3, pts.length).sort((a, b) => (base === 'door' ? nodes[a].p[2] - nodes[b].p[2] : nodes[b].p[2] - nodes[a].p[2])); for (const i of c.slice(0, base === 'door' ? 1 : 2)) hold(i, { kind: 'lock', y: y * 0.5, tear: tear * 0.36, t: 0.07 }); }
    else { // The joints lie as far apart as they can among the points that are close to the frame.
      const close = l.slice().sort((a, b) => gap(a) - gap(b)).slice(0, Math.max(n, Math.ceil(l.length * 0.6))), pick = [close[0]]; while (pick.length < Math.min(n, close.length)) pick.push(close.filter((i) => !pick.includes(i)).reduce((a, b) => (Math.min(...pick.map((r) => dist(r, a))) >= Math.min(...pick.map((r) => dist(r, b))) ? a : b))); for (const i of pick) hold(i); }
  }

  // Wheels. Every axle carries its share of the weight.
  const wheels = [], W = S.wheel, fine = S.wheel.r / 0.43, com = nodes.reduce((a, n) => a + n.p[2] * n.m, 0) / nodes.reduce((a, n) => a + n.m, 0), F = S.axles[0][0], B = S.axles.slice(1).reduce((a, [z]) => a + z, 0) / (S.axles.length - 1), front = (com - B) / (F - B);
  for (const [z, lead] of S.axles) for (const s of S.two ? [1] : [1, -1]) {
    const id = 'hub' + wheels.length, own = [], load = (S.mass * (lead ? front : (1 - front) / (S.axles.length - 1))) / (S.two ? 1 : 2) / 352, y0 = W.r; let n, arms, rod, spring, gain;
    if (S.two) {
      // Two links reach back to the frame from above and from below the axle, and a rod beside them turns the wheel.
      const c = Math.sign(z), f = (x, y, zz, m) => own.push(node(C, x, y, zz, m, 'mount'));
      const zz = z - c * 0.44; f(0.2, y0 - 0.13, zz, 1.2); f(-0.2, y0 - 0.13, zz, 1.2); f(0.2, y0 + 0.17, zz, 1.2); f(-0.2, y0 + 0.17, zz, 1.2); f(0, y0 + 0.72, z - c * 0.12, 1.5); f(-0.21, y0 + 0.02, zz, 1.2);
      const fr = { k: 1.3e5, d: 60, y: 7000, t: 0.6, kind: 'frame' }; web(own, 1, fr); near(own, parts[C].filter((i) => !own.includes(i)), 7, fr);
      const U = node(id, 0, y0 + 0.15, z, 4), D = node(id, 0, y0 - 0.13, z, 4), O = node(id, 0.2, y0, z + c * 0.1, 2.4), T = node(id, -0.2, y0, z + c * 0.1, 2.4); n = [U, D, O, T]; web(n, 1, { k: 9e5, d: 450, y: 1e5, t: 1, kind: 'hub' });
      const arm = { k: 2.4e5, d: 600, y: 15000, t: 0.25, tear: 21000, kind: 'arm', group: ++joints }, up = { ...arm, group: ++joints }; arms = [beam(D, own[0], arm), beam(D, own[1], arm), beam(U, own[2], up), beam(U, own[3], up)]; rod = beam(T, own[5], { ...arm, k: 2.4e5, d: 900, group: ++joints }); if (!lead) beam(O, own[0], { ...arm, d: 900, group: joints }); spring = beam(U, own[4], { k: 0, d: 0, y: 1e9, t: 9, kind: 'spring', group: ++joints }); gain = lead ? 0.2 : 0;
    } else {
      const m = q ** 0.8, w = W.wide / 0.31, X = W.x / 0.86;
      for (const [x, y, dz, mm] of [[0.2, 0.3, 0.26, 7], [0.2, 0.3, -0.26, 7], [0.3, 0.61, 0.22, 5], [0.3, 0.61, -0.22, 5], [0.5, 0.92, 0, 6], [0.235, 0.41, lead ? -0.17 : -0.24, 5]]) own.push(node(C, s * x * X, y * fine, z + dz * fine, mm * m, 'mount'));
      const fr = { k: 1.5e6 * Math.min(1.5, m ** 0.5), d: 480 * m ** 0.5, y: 32000 * q, t: 0.6, kind: 'frame' }; web(own, 1.6, fr); if (s < 0) web([...own, ...wheels.at(-1).own], 1.15 * X, fr);
      near(own, parts[C].filter((i) => !own.includes(i) && nodes[i].p[0] * s > -0.5 && nodes[i].tag !== 'mount'), 6, { ...fr, y: 26000 * q });
      const at = (x, y, dz, mm) => node(id, s * (W.x - x * Math.min(1.35, w)), y * fine, z + dz * fine, mm * load), U = at(0.2, 0.6, 0, 9), D = at(0.19, 0.27, 0, 12), O = at(-0.07, 0.43, 0, 14), T = at(0.2, 0.4, lead ? -0.17 : -0.24, 7); n = [U, D, O, T];
      web(n, 2, { k: 4.5e6 * load, d: 2200 * load, y: 4e5 * load, t: 1, kind: 'hub' });
      const arm = { k: 1.1e6 * load, d: 1700 * load, y: 52000 * load, t: 0.18, tear: 80000 * load, kind: 'arm', group: ++joints }, up = { ...arm, group: ++joints }; arms = [beam(D, own[0], arm), beam(D, own[1], arm), beam(U, own[2], up), beam(U, own[3], up)];
      rod = beam(T, own[5], { ...arm, k: 9e5 * load, d: 1300 * load, y: 42000 * load, tear: 64000 * load, t: 0.7, group: ++joints }); spring = beam(D, own[4], { k: 0, d: 0, y: 1e9, t: 9, kind: 'spring', group: ++joints }); gain = -0.172 * fine * s;
    }
    wheels.push({ front: !!lead, side: s, z, n, arms, rod, spring, own, tower: own[4], home: [s * W.x, y0, z], r: W.r, wide: W.wide, load0: load, gain, share: lead ? 0.4 : 1.2 / (S.axles.length - 1) / 1, hind: !lead && S.hind && z === S.axles.at(-1)[0] ? S.hind : 0 });
  }
  return { nodes, beams, parts, wheels, joints: joints + 1, doors, spec: S };
}
