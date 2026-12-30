import * as THREE from 'three';
import type { V3 } from '../sim/vec';
import { noiseTile } from './rock';
import { keepWarm } from './warm';

const GRAVITY = 13;
/** How long a piece lies on the road before it is gone, and how long that takes, in seconds. */
const [LIFE, SHRINK] = [7, 0.6];
/** How many pieces fly off one wheel. */
const EACH = [5, 11];

interface Shred { p: THREE.Vector3; v: THREE.Vector3; turn: THREE.Quaternion; axis: THREE.Vector3; pace: number; size: THREE.Vector3; age: number; lies: boolean }

const RUBBER = new THREE.MeshStandardMaterial({ color: '#19181a', roughness: 0.9, side: THREE.DoubleSide });
/** A bent strip of tread with three blocks across it, one metre in size. */
function strip(): THREE.BufferGeometry {
  const g = new THREE.CylinderGeometry(0.8, 0.8, 0.55, 9, 4, true, -0.65, 1.3).translate(0, 0, -0.72);
  const at = g.attributes.position;
  for (let i = 0; i < at.count; i++) {
    // The edges are ragged, and every second row stands out like tread.
    const [col, row] = [i % 10, Math.floor(i / 10)];
    if (row % 4 === 0) at.setY(i, at.getY(i) * (0.62 + 0.6 * Math.abs(Math.sin(col * 2.6 + row))));
    if (col % 2) at.setZ(i, at.getZ(i) + 0.09);
  }
  g.computeVertexNormals();
  return g;
}
keepWarm([RUBBER]);

/** Cracks in burning rubber that glow and get wider. `uBurnt` runs from 0 to 1. */
const EMBERS = new THREE.ShaderMaterial({
  transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2,
  uniforms: { uTile: { value: noiseTile() }, uBurnt: { value: 0 } },
  vertexShader: /* glsl */ `
    varying vec3 vP;
    void main(){ vP = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
  fragmentShader: /* glsl */ `
    uniform sampler2D uTile; uniform float uBurnt; varying vec3 vP;
    void main(){
      vec2 at = vec2(atan(vP.y, vP.z) * 0.32, vP.x * 0.9 + length(vP.yz) * 0.7);
      float n = texture2D(uTile, at).r * 0.6 + texture2D(uTile, at * 2.7 + 0.4).g * 0.4;
      float hot = smoothstep(0.72 - uBurnt * 0.34, 0.86 - uBurnt * 0.26, n);
      if (hot < 0.02) discard;
      gl_FragColor = vec4(mix(vec3(0.8, 0.05, 0.0), vec3(1.0, 0.5, 0.08), hot), hot * min(1.0, 0.35 + uBurnt));
      #include <colorspace_fragment>
    }`,
});
keepWarm([EMBERS]);
/** The glow on a tyre of `r` metres that is `wide`. It has a look of its own, because every tyre burns by itself. */
export function embers(r: number, wide: number, rim: number): THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial> {
  const h = wide / 2;
  const line = [[rim, -0.9], [0.8, -1.12], [0.95, -1.02], [1.01, -0.7], [1.01, 0.7], [0.95, 1.02], [0.8, 1.12], [rim, 0.9]].map(([far, x]) => new THREE.Vector2(far * r, x * h));
  const mesh = new THREE.Mesh(new THREE.LatheGeometry(line, 24).rotateZ(Math.PI / 2), EMBERS.clone());
  mesh.material.uniforms.uTile = EMBERS.uniforms.uTile;
  return mesh;
}

/** The rubber of tyres that have popped. It flies off, bounces, and lies on the road for a while. Nobody can drive into it. */
export class Shreds {
  readonly mesh: THREE.InstancedMesh;
  private list: Shred[] = [];
  private readonly m = new THREE.Matrix4();
  private readonly q = new THREE.Quaternion();

  /** `floor` gives the height of the ground or of a bridge. */
  constructor(private readonly few: boolean, private readonly floor: (x: number, y: number, z: number) => number) {
    this.mesh = new THREE.InstancedMesh(strip(), RUBBER, few ? 40 : 160);
    this.mesh.count = 0;
    this.mesh.frustumCulled = false;
    this.mesh.castShadow = this.mesh.receiveShadow = !few;
  }

  /** A wheel of `r` metres goes off at `at`. `speed` is how fast it goes, and `out` points away from the vehicle. */
  add(at: V3, r: number, speed: V3, out: THREE.Vector3): void {
    const some = (much: number): number => (Math.random() - 0.5) * 2 * much;
    for (let i = EACH[this.few ? 0 : 1]; i > 0; i--) {
      if (this.list.length >= this.mesh.instanceMatrix.count) this.list.shift();
      const size = r * (0.35 + Math.random() ** 2 * 0.95);
      this.list.push({
        p: new THREE.Vector3(at.x + some(r * 0.6), at.y + some(r * 0.6), at.z + some(r * 0.6)),
        v: new THREE.Vector3(speed.x * 0.75 + some(4), 3.5 + Math.random() * 5.5, speed.z * 0.75 + some(4)).addScaledVector(out, 1 + Math.random() * 4),
        turn: new THREE.Quaternion().random(), axis: new THREE.Vector3().randomDirection(), pace: 6 + Math.random() * 14,
        size: new THREE.Vector3(size, size * (0.5 + Math.random() * 0.5), size), age: 0, lies: false,
      });
    }
  }

  tick(dt: number): void {
    if (!this.list.length && !this.mesh.count) return;
    const step = Math.min(dt, 0.05);
    this.list = this.list.filter((s) => (s.age += step) < LIFE);
    this.list.forEach((s, i) => {
      if (!s.lies) {
        s.v.y -= GRAVITY * step;
        s.p.addScaledVector(s.v, step);
        s.turn.premultiply(this.q.setFromAxisAngle(s.axis, s.pace * step));
        const ground = this.floor(s.p.x, s.p.y, s.p.z) + 0.04;
        if (s.p.y < ground) {
          s.p.y = ground;
          s.v.set(s.v.x * 0.5, Math.abs(s.v.y) * 0.35, s.v.z * 0.5);
          s.pace *= 0.5;
          s.lies = s.v.length() < 1.2;
          // It comes to rest on its back or its belly.
          if (s.lies) s.turn.setFromEuler(new THREE.Euler(s.pace > 2 ? -Math.PI / 2 : Math.PI / 2, 0, Math.random() * 6));
        }
      }
      const left = Math.min(1, (LIFE - s.age) / SHRINK);
      this.mesh.setMatrixAt(i, this.m.compose(s.p, s.turn, s.size).scale(new THREE.Vector3(left, left, left)));
    });
    this.mesh.count = this.list.length;
    this.mesh.instanceMatrix.needsUpdate = true;
  }
}
