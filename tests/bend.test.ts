import { RealBody } from '../src/render/real/vehicle';
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { Kit } from '../src/render/kit';
import { cut, shellOf, skinOf } from '../src/render/real/shell';
import { bike } from '../src/render/vehicles/bike';
import { car } from '../src/render/vehicles/car';
import { dress } from '../src/render/vehicles/gear';
import { jeep } from '../src/render/vehicles/jeep';
import { livery } from '../src/render/vehicles/livery';
import { RIDES } from '../src/render/vehicles/rides';
import { tanker } from '../src/render/vehicles/tanker';
import { truck } from '../src/render/vehicles/truck';

const MAKE = { bike, buggy: car, jeep, truck, tanker };
const meshes = (g: THREE.Object3D): THREE.Mesh[] => {
  const out: THREE.Mesh[] = [];
  g.traverse((o) => void (o instanceof THREE.Mesh && out.push(o)));
  return out;
};
const area = (g: THREE.BufferGeometry): number => {
  const p = g.attributes.position as THREE.BufferAttribute;
  const i = g.index!.array;
  let sum = 0;
  const t = new THREE.Triangle();
  for (let k = 0; k < i.length; k += 3) sum += t.setFromAttributeAndIndices(p, i[k], i[k + 1], i[k + 2]).getArea();
  return sum;
};

describe('vehicles that bend', () => {
  it('cuts long edges and keeps the shape', () => {
    const g = new THREE.BoxGeometry(3, 1, 0.2);
    const c = cut(g, 0.4);
    expect(area(c)).toBeCloseTo(area(g), 5);
    const p = c.attributes.position as THREE.BufferAttribute;
    const i = c.index!.array;
    const [a, b] = [new THREE.Vector3(), new THREE.Vector3()];
    for (let k = 0; k < i.length; k += 3) for (let e = 0; e < 3; e++) expect(a.fromBufferAttribute(p, i[k + e]).distanceTo(b.fromBufferAttribute(p, i[k + ((e + 1) % 3)]))).toBeLessThanOrEqual(0.4);
  });

  it.each(Object.keys(MAKE) as (keyof typeof MAKE)[])('hangs every corner of a %s on its web of metal, and the picture stays the same', (kind) => {
    const look = livery(0);
    const make = (): Kit => MAKE[kind](look, dress(new Kit(true), kind, { front: 'plough', sides: 'chains', top: 'flag', trophy: 'horns' }, look).gear(), true);
    const [plain, soft] = [make().build(), make().build(true, skinOf(kind, 0.6))].map(meshes);
    expect(soft.length).toBe(plain.length);
    const many = shellOf(kind).plan.nodes.length;
    soft.forEach((m, k) => {
      expect(area(m.geometry)).toBeCloseTo(area(plain[k].geometry), 2);
      const { aI, aW } = m.geometry.attributes;
      for (let i = 0; i < aI.count; i++) {
        expect(aW.getX(i) + aW.getY(i) + aW.getZ(i) + aW.getW(i)).toBeCloseTo(1, 4);
        expect(aI.getX(i)).toBeLessThan(many);
      }
    });
  });

  it.each(Object.keys(RIDES) as (keyof typeof RIDES)[])('does the same for the %s, and its fork', (name) => {
    const look = livery(0);
    for (const [part, make] of [[undefined, RIDES[name].body], ['fork', RIDES[name].fork]] as const) {
      const [plain, soft] = [make(look, new Kit(true)).build(), make(look, new Kit(true)).build(true, skinOf('bike', 0.6, undefined, part))].map(meshes);
      soft.forEach((m, k) => {
        expect(area(m.geometry)).toBeCloseTo(area(plain[k].geometry), 2);
        expect(m.geometry.attributes.aI.count).toBe(m.geometry.attributes.position.count);
      });
    }
  });

  it('is whole before anybody drives it, as in the garage', () => {
    const body = new RealBody('jeep', { wheelR: 0.6, wheelY: -0.2 });
    body.shell.plan.nodes.forEach((_, i) => body.at(i).toArray().forEach((v, k) => expect(v).toBeCloseTo(body.shell.rest[i * 3 + k], 4)));
  });

  it('keeps a flag in one piece with the sheet that it stands on', () => {
    const look = livery(0);
    const all: THREE.BufferGeometry[] = [];
    const own = skinOf('buggy', 0.6);
    car(look, dress(new Kit(true), 'buggy', { top: 'flag' }, look).gear()).build(true, (shapes) => {
      const out = own(shapes);
      shapes.forEach(({ of }, i) => void (of === 'gear' && all.push(out[i])));
      return out;
    });
    expect(all.length).toBeGreaterThan(1);
    const held = new Set(all.flatMap((g) => Array.from({ length: g.attributes.aI.count }, (_, i) => [0, 1, 2, 3].map((k) => g.attributes.aI.getComponent(i, k)).join())));
    expect(held.size).toBe(1);
  });
});
