import * as THREE from 'three';
import { expect, test } from 'vitest';
import type { Race } from '../src/sim/race';
import { SPECS } from '../src/sim/vehicle';
import { Tracks } from '../src/render/tracks';

/** One jeep on flat ground. */
function drive(look = 'canyon', level = 2) {
  const s = SPECS.jeep;
  const wheels = [[-1, 1], [1, 1], [-1, -1], [1, -1]].map(([x, z]) => ({ local: { x, y: s.wheelY, z }, front: z > 0, drop: s.travel, ground: true }));
  const vehicle = { kind: 'jeep', spec: s, wheels, sliding: 0, lost: 0, inWater: false, ghost: false };
  const track = { map: { look }, floorAt: () => 0, deckAt: () => null, surfaceAt: () => 'dirt', maskAt: (_x: number, _z: number, channel: number) => Number(channel === 0) };
  const tracks = new Tracks({ racers: [{ vehicle }], track } as unknown as Race, level);
  const root = new THREE.Object3D();
  const eye = new THREE.Vector3();
  let z = 0;
  /** Goes this far and says how many new pieces there are. */
  const go = (metres: number, step = 0.5): number => {
    const { drawRange } = tracks.mesh.geometry;
    const was = drawRange.count;
    for (let i = 0; i < metres / step; i++) {
      root.position.set(0, s.wheelR - s.wheelY, (z += step));
      tracks.tick(0.016);
      tracks.mark(0, root, eye);
    }
    return (drawRange.count - was) / 6;
  };
  return { vehicle, go, tracks };
}

test('both back wheels leave a track, but not through the air, in water or far away', () => {
  const { vehicle, go } = drive();
  expect(go(20)).toBe(38);
  for (const w of vehicle.wheels) w.ground = false;
  expect(go(20)).toBe(0);
  for (const w of vehicle.wheels) w.ground = true;
  // The first mark after a jump is not joined to the last one before it.
  expect(go(1)).toBe(0);
  vehicle.inWater = true;
  expect(go(10)).toBe(0);
  vehicle.inWater = false;
  go(200);
  expect(go(20)).toBe(0);
});

test('the ground neither turns black nor clean where everybody drives', () => {
  const { go, tracks } = drive('canyon', 1);
  const { position, aMark } = tracks.mesh.geometry.attributes;
  /** How much light all the pieces on one spot take away together. */
  const dark = (): number => {
    const now = tracks.mesh.material.uniforms.uNow.value;
    let all = 0;
    for (let k = 0; k < tracks.mesh.geometry.drawRange.count / 6; k++) {
      const [from, to] = [position.getZ(k * 4), position.getZ(k * 4 + 2)].sort((a, b) => a - b);
      if (position.getX(k * 4) < 0 && from <= 10.2 && to > 10.2 && now - aMark.getZ(k * 4) < 8) all += aMark.getW(k * 4);
    }
    return all;
  };
  // All tracks share one clock, and this sets it.
  go(1);
  for (const minutes of [0.1, 0.5, 1]) {
    while (tracks.mesh.material.uniforms.uNow.value < minutes * 60) {
      go(20);
      go(-20, -0.5);
    }
    expect(dark(), `${minutes}`).toBeGreaterThan(0.4);
    expect(dark(), `${minutes}`).toBeLessThan(2.5);
  }
});

test('on tar only a slide leaves something', () => {
  const { vehicle, go, tracks } = drive('coast');
  expect(go(20)).toBe(0);
  // Whoever only rolled there takes nothing away from the skid.
  go(-20, -0.5);
  vehicle.sliding = 1;
  expect(go(20)).toBeGreaterThan(30);
  expect(tracks.mesh.geometry.attributes.aMark.getW(40)).toBeCloseTo(1.1);
});

test('new tracks take the room of the oldest', () => {
  const { go, tracks } = drive('canyon', 1);
  for (let i = 0; i < 100; i++) {
    go(60);
    go(-120, -0.5);
    go(60);
  }
  expect(tracks.mesh.geometry.drawRange.count).toBe(8000 * 6);
});
