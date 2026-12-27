import * as THREE from 'three';
import { seen } from '../sim/glide';
import type { Race } from '../sim/race';
import type { Track } from '../sim/track';
import { BARREL, TUNNEL } from '../sim/maps/carnivalwalls';
import { FLOOR } from '../sim/maps/carnival';
import { type Pool, roadPools, routeOf } from './carnival';
import { clown } from './carnivalclown';
import { crowd, kerbs } from './carnivalcrowd';
import { bulbs, Cloth, fairMaterial, raceTime, shines } from './carnivalkit';
import { bumpers, cannon, coaster, type Gather, ghosts, merry, popcorn, roofs } from './carnivalrides';
import { BigWheel } from './carnivalwheel';
import { still } from './coastkit';
import type { Particles } from './fx';
import { livery } from './models';

const { PI } = Math;
/** What `buildScenery` leaves to this file. */
export const RIDES = ['tent', 'stall', 'bumper'];
/** Where the sky is hidden: in the ghost train, in the cannon, and in the head of the clown. */
export const ROOFS = [
  { route: TUNNEL.road, from: TUNNEL.from, to: TUNNEL.to, sky: 0.42 },
  { route: BARREL.road, from: BARREL.from, to: BARREL.to, sky: 0.55 },
];

/** Everything of the fair that is not land, road or sky. */
export interface Works {
  add: THREE.Object3D[];
  small: THREE.Object3D[];
  pools: Pool[];
  /** Follows the clock of the race, so that everybody sees the same as the rules do. */
  timed: (time: number, race: Race | null, eye: THREE.Vector3, fx: Particles) => void;
  /** A bumper has thrown somebody off. */
  bump: (i: number) => void;
}

export function carnivalThings(track: Track, phone: boolean): Works {
  const mat = fairMaterial(true);
  mat.shadowSide = THREE.FrontSide;
  const g: Gather = { k: new Cloth(), lights: [], glows: [], pools: roadPools(track) };
  const fair = track.map.fair!;
  coaster(track, g, phone);
  roofs(track, g);
  const gun = cannon(track, g, phone);
  const train = ghosts(track, g, mat, phone);
  const round = merry(track, g, mat, phone, FLOOR.d);
  const pins = bumpers(track, g, mat, phone);
  const corn = popcorn(track, g, mat, phone);
  const all = crowd(track, g, mat, phone);
  kerbs(track, g, phone);
  const face = clown(track, fair, mat, phone, g.lights);
  const { x, z, tx, tz } = fair.mouth;
  g.pools.push({ x: x - tx * 12, z: z - tz * 12, r: 25, colour: '#ff8a7a', much: 0.55 }, { x: x + tx * 11, z: z + tz * 11, r: 17, colour: '#ff5a5a', much: 0.6 }, { x: x + tx * 33, z: z + tz * 33, r: 18, colour: '#ff9a4a', much: 0.6 });
  const lamps = beams(24);
  const wheel = new BigWheel(track, mat, phone);
  const [hx, hz] = [wheel.stand.position.x, wheel.stand.position.z];
  g.pools.push({ x: hx, z: hz, r: 46, colour: '#ff7ac0', much: 1 }, { x: hx, z: hz, r: 18, colour: '#ffd27a', much: 0.6 });
  // What stands still is a few big pieces, so that the camera only draws the near ones.
  const still1 = parts(g.k, mat);
  const small = [bulbs(g.lights, phone), shines(g.glows), lamps.mesh, ...face.small, ...corn];
  const lip = routeOf(track, BARREL.road);
  const inside = new Set<number>();
  let last = 0;
  return {
    pools: g.pools, small, bump: pins.hit,
    add: [...still1, ...train.add, round.ground, ...round.add, ...pins.add, ...all.add, ...face.add, wheel.stand, wheel.group, ...small],
    timed: (time, race, eye, fx) => {
      const dt = Math.min(0.1, Math.max(0, time - last));
      last = time;
      raceTime.value = time;
      face.timed(time, eye);
      train.tick(time);
      round.tick(time);
      pins.tick(dt);
      all.timed(time, race);
      const since = race?.calamity?.plan.kind === 'wheel' ? race.calamity.since : null;
      const age = since === null ? -1 : time - since;
      wheel.draw(time, age, race);
      lamps.draw(race, eye);
      // The cannon goes off behind whoever flies out of it.
      for (const r of race?.racers ?? []) {
        const { pos } = r.vehicle;
        const ahead = r.route === lip ? (pos.x - gun.at.x) * gun.way.x + (pos.z - gun.at.z) * gun.way.z : -99;
        if (ahead < -1 && ahead > -30) inside.add(r.id);
        else if (inside.delete(r.id) && ahead >= -1 && ahead < 12 && eye.distanceTo(gun.at) < 260) shot(gun, fx, phone);
      }
    },
  };
}

/** Every vehicle lights up the road before it, and glows below in the colour of its racer, so that people find each other in the dark. All of it is one draw call. */
function beams(most: number): { mesh: THREE.InstancedMesh; draw: (race: Race | null, eye: THREE.Vector3) => void } {
  const mat = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -30,
    vertexShader: /* glsl */ `varying vec2 vU; varying vec3 vC; varying float vB;
      void main(){
        vec4 m = modelViewMatrix * instanceMatrix * vec4(position, 1.0);
        vU = uv; vC = instanceColor; vB = smoothstep(210.0, 120.0, -m.z); gl_Position = projectionMatrix * m;
      }`,
    fragmentShader: /* glsl */ `varying vec2 vU; varying vec3 vC; varying float vB;
      void main(){
        // The vehicle stands at 0, 0.28 in this picture and looks up.
        vec2 p = vec2((vU.x - 0.5) * 2.0, vU.y); float y = (p.y - 0.36) / 0.64;
        float under = max(0.0, 1.0 - length(vec2(p.x * 1.6, (p.y - 0.27) * 3.6))); under = smoothstep(0.0, 0.8, under);
        float wide = 0.16 + 0.42 * max(y, 0.0), cone = 0.0;
        for (float s = -1.0; s < 2.0; s += 2.0) { float q = (p.x - s * (0.17 + 0.16 * max(y, 0.0))) / wide; cone += exp(-q * q * 2.6); }
        cone *= smoothstep(0.0, 0.10, y) * pow(max(0.0, 1.0 - y), 1.5);
        vec3 c = vC * under * 0.75 + vec3(1.0,0.80,0.50) * cone * 0.6;
        gl_FragColor = vec4(c * vB * smoothstep(1.0, 0.8, abs(p.x)), 1.0);
        #include <colorspace_fragment>
      }`,
  });
  const mesh = new THREE.InstancedMesh(new THREE.PlaneGeometry(1, 1).rotateX(-PI / 2).rotateY(PI), mat, most);
  for (let i = 0; i < most; i++) mesh.setColorAt(i, new THREE.Color('#ffffff'));
  mesh.frustumCulled = false;
  mesh.renderOrder = 2;
  const [m, x, y, z, c] = [new THREE.Matrix4(), new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3(), new THREE.Color()];
  return {
    mesh,
    draw: (race, eye) => {
      let n = 0;
      for (const r of race?.racers ?? []) {
        const { fwd, spec } = r.vehicle;
        const { pos } = seen(r);
        const l = Math.hypot(fwd.x, fwd.z);
        if (n >= most || r.gone || r.ragdoll || l < 0.5 || (pos.x - eye.x) ** 2 + (pos.z - eye.z) ** 2 > 210 ** 2) continue;
        const [fx, fz] = [fwd.x / l, fwd.z / l];
        const at = (d: number): number => race!.track.floorAt(pos.x + fx * d, pos.y + 1, pos.z + fz * d);
        const [low, back, front] = [at(0), at(-3), at(8)];
        // Whoever flies has no light on the ground, and nobody shines over the edge of a high road.
        if (pos.y - low > 3 || Math.abs(front - low) > 2.5 || Math.abs(back - low) > 2) continue;
        const long = 15;
        const mid = 0.22 * long;
        z.set(fx, (front - back) / 11, fz).normalize();
        x.set(fz, 0, -fx);
        y.crossVectors(z, x);
        m.makeBasis(x.multiplyScalar(spec.half.x * 2 + 4.6), y, z.multiplyScalar(long)).setPosition(pos.x + fx * mid, low + 0.14 + (mid * (front - back)) / 11, pos.z + fz * mid);
        mesh.setMatrixAt(n, m);
        mesh.setColorAt(n++, c.set(livery(r.colour).paint));
      }
      mesh.count = n;
      mesh.instanceMatrix.needsUpdate = true;
      mesh.instanceColor!.needsUpdate = true;
    },
  };
}

/** Cuts all still things into blocks of the map, and each block is one draw call. */
function parts(k: Cloth, mat: THREE.Material): THREE.Mesh[] {
  const out = new Map<string, Cloth>();
  for (const g of k.list) {
    g.computeBoundingBox();
    const c = g.boundingBox!.getCenter(new THREE.Vector3());
    const key = `${Math.floor(c.x / 230)}|${Math.floor(c.z / 230)}`;
    if (!out.has(key)) out.set(key, new Cloth());
    out.get(key)!.list.push(g);
  }
  return [...out.values()].map((c) => still(c.build(mat)));
}

/** A flash, a ball of pink and white smoke, and paper in all colours. */
function shot({ at, way }: { at: THREE.Vector3; way: THREE.Vector3 }, fx: Particles, phone: boolean): void {
  const few = phone ? 0.45 : 1;
  const any = (n: number): number => (Math.random() - 0.5) * 2 * n;
  for (let i = 0; i < 26 * few; i++) {
    const a = Math.random() * 6.3;
    const [s, u] = [Math.cos(a) * 6.5, Math.sin(a) * 6.5];
    const p = { x: at.x - way.z * s, y: at.y + u, z: at.z + way.x * s };
    const push = 5 + Math.random() * 9;
    fx.emit(p, { x: way.x * push - way.z * s * 0.9, y: u * 0.7 + 2, z: way.z * push + way.x * s * 0.9 }, { colour: ['#f3e6ff', '#cdb4f2', '#ffd0ea'][i % 3], size: 2.6, life: 1.6, alpha: 0.6, grow: 2.2 });
    if (i % 2) fx.emit(p, { x: way.x * push * 1.5, y: u * 0.8 + 3, z: way.z * push * 1.5 }, { kind: 'glow', colour: i % 4 === 1 ? '#ffb23a' : '#ff5fb0', size: 1.6, life: 0.35, alpha: 1, grow: 0.6 });
  }
  for (let i = 0; i < 40 * few; i++) fx.emit(at, { x: way.x * 16 + any(9), y: 7 + Math.random() * 9, z: way.z * 16 + any(9) }, { kind: 'drop', colour: ['#ff4fa0', '#38e1ee', '#ffd23c', '#ffffff'][i % 4], size: 0.3, life: 2.4, alpha: 1, gravity: 8, grow: 0, spread: 2 });
}
