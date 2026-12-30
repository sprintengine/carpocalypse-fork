import * as THREE from 'three';
import { noise, rng } from '../sim/noise';
import { WATER_Y, type Track } from '../sim/track';
import { blades, grassy } from './plants';
import type { Shade } from './rock';

/** The side of a square of grass in metres. */
const SIDE = 10;
/** For every number of plants that a player can pick: how many tufts a square has at most, how far away the last of them stand, how many blades a tuft has, and how wide those are. */
const THICK = [{ most: 0, reach: 0, blades: 0, wide: 0 }, { most: 170, reach: 42, blades: 12, wide: 0.026 }, { most: 380, reach: 56, blades: 16, wide: 0.018 }, { most: 900, reach: 62, blades: 14, wide: 0.014 }];
/** Near ones cast shadows, as far as anybody can see them. */
const CASTS = 34;

/** Thick grass on everything green around the camera. It is laid square by square as the camera moves along, in the same way at the same place, so a long map costs no more than a small one. `thick` is the number of plants that the player has picked, and only the fastest graphics cards get all of it. */
export class Turf {
  readonly group = new THREE.Group();
  private readonly laid = new Map<string, THREE.InstancedMesh | null>();
  private readonly spare: THREE.InstancedMesh[] = [];
  private readonly geo: THREE.BufferGeometry;
  private readonly mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9, side: THREE.DoubleSide });
  private readonly time = { value: 0 };
  private started = false;
  private readonly most: number;
  private readonly reach: number;
  private readonly casts: number;

  constructor(private readonly track: Track, private readonly shade: Shade, low: string, high: string, thick = 3) {
    const { most, reach, blades: n, wide } = THICK[thick];
    [this.most, this.reach, this.casts] = [most, reach, thick > 2 ? CASTS : 0];
    this.geo = blades(n, 0.42, wide, 0.75, low, high, 12, thick > 2 ? 0.32 : 0.48);
    this.mat.customProgramCacheKey = () => `turf${reach}`;
    this.mat.onBeforeCompile = (s) => {
      grassy(s);
      s.uniforms.uT = this.time;
      s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nuniform float uT;').replace('#include <begin_vertex>', /* glsl */ `#include <begin_vertex>
        vec2 root = instanceMatrix[3].xz;
        // The last ones grow out of the ground, so that nobody sees them appear.
        transformed *= smoothstep(${reach.toFixed(1)}, ${(reach * 0.6).toFixed(1)}, distance(root, cameraPosition.xz));
        transformed.xz += vec2(sin(uT * 1.9 + root.x * 0.35 + root.y * 0.2), cos(uT * 1.5 + root.y * 0.4)) * 0.16 * position.y * position.y;`);
    };
    this.group.add(this.sample());
  }

  /** One that nobody sees, so that the shader for all of them is made while the game loads. */
  private sample(): THREE.InstancedMesh {
    const mesh = new THREE.InstancedMesh(this.geo, this.mat, 1);
    mesh.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(3), 3);
    mesh.receiveShadow = mesh.castShadow = true;
    mesh.visible = false;
    return mesh;
  }

  tick(eye: THREE.Vector3, t: number): void {
    this.time.value = t;
    const [cx, cz] = [Math.floor(eye.x / SIDE), Math.floor(eye.z / SIDE)];
    const far = (x: number, z: number): number => Math.hypot((x + 0.5) * SIDE - eye.x, (z + 0.5) * SIDE - eye.z);
    for (const [key, p] of this.laid) {
      const [x, z] = key.split(',').map(Number);
      const d = far(x, z);
      if (p) p.castShadow = d < this.casts;
      if (d < this.reach + SIDE * 1.5) continue;
      this.laid.delete(key);
      if (!p) continue;
      this.group.remove(p);
      this.spare.push(p);
    }
    // All of them at once would make the picture stutter, except before the first one. After a jump to another place it may take a little longer.
    const until = performance.now() + (this.started ? (this.laid.has(`${cx},${cz}`) ? 3 : 9) : Infinity);
    this.started = true;
    const n = Math.ceil(this.reach / SIDE);
    const want: [d: number, x: number, z: number][] = [];
    for (let x = cx - n; x <= cx + n; x++) for (let z = cz - n; z <= cz + n; z++) if (far(x, z) < this.reach + SIDE / 2 && !this.laid.has(`${x},${z}`)) want.push([far(x, z), x, z]);
    for (const [, x, z] of want.sort((a, b) => a[0] - b[0])) {
      this.laid.set(`${x},${z}`, this.lay(x, z));
      if (performance.now() > until) return;
    }
  }

  private lay(cx: number, cz: number): THREE.InstancedMesh | null {
    const { track, shade, most } = this;
    const { halfX, halfZ } = track.world;
    const r = rng(Math.abs(cx * 7919 + cz * 104729) + 5);
    const mesh = this.spare.pop() ?? new THREE.InstancedMesh(this.geo, this.mat, most);
    mesh.instanceColor ??= new THREE.InstancedBufferAttribute(new Float32Array(most * 3), 3);
    const [place, tone] = [mesh.instanceMatrix.array, mesh.instanceColor.array];
    const [x0, z0] = [cx * SIDE, cz * SIDE];
    // The shade is the same for tufts that stand together.
    const light = Array.from({ length: 16 }, (): number | null => null);
    let [n, low, high] = [0, Infinity, -Infinity];
    for (let i = 0; i < most; i++) {
      const [u, v, size, turn] = [r(), r(), 0.55 + r() * 0.75, r() * 6.283];
      const [x, z] = [x0 + u * SIDE, z0 + v * SIDE];
      if (Math.abs(x) > halfX - 3 || Math.abs(z) > halfZ - 3) continue;
      if (track.maskAt(x, z, 2) < 0.42 + r() * 0.22 || track.maskAt(x, z, 0) > 0.3) continue;
      const y = track.heightAt(x, z);
      if (y < WATER_Y + 0.15 || Math.abs(track.heightAt(x + 1, z) - y) > 1.1 || Math.abs(track.heightAt(x, z + 1) - y) > 1.1) continue;
      const k = Math.floor(u * 4) * 4 + Math.floor(v * 4);
      const bright = (light[k] ??= 0.3 + 0.45 * shade.sun(x, y, z) + 0.35 * shade.sky(x, y, z)) * (0.8 + r() * 0.35);
      const [c, s] = [Math.cos(turn) * size, Math.sin(turn) * size];
      place.set([c, 0, -s, 0, 0, size * (0.8 + r() * 0.5), 0, 0, s, 0, c, 0, x, y - 0.03, z, 1], n * 16);
      // Some of it is dry, in patches.
      const dry = Math.min(1, Math.max(0, noise(x * 0.09, z * 0.09) * 1.4 + 0.35 + (r() - 0.5) * 0.7));
      tone.set([bright * (0.80 + dry * 0.34), bright * (0.96 + dry * 0.05), bright * (0.80 + dry * 0.12)], n++ * 3);
      [low, high] = [Math.min(low, y), Math.max(high, y)];
    }
    if (!n) {
      this.spare.push(mesh);
      return null;
    }
    mesh.count = n;
    mesh.instanceMatrix.needsUpdate = mesh.instanceColor.needsUpdate = true;
    mesh.boundingSphere = new THREE.Sphere(new THREE.Vector3(x0 + SIDE / 2, (low + high) / 2, z0 + SIDE / 2), Math.hypot(SIDE * 0.75, (high - low) / 2 + 1));
    mesh.receiveShadow = true;
    mesh.matrixAutoUpdate = false;
    this.group.add(mesh);
    return mesh;
  }

  /** The ones on the land go away with it. */
  dispose(): void {
    for (const mesh of this.spare) mesh.dispose();
    this.geo.dispose();
    this.mat.dispose();
  }
}
