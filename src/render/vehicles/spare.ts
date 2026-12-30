import * as THREE from 'three';
import type { Frame } from '../../sim/gear';
import { KINDS, type VehicleKind } from '../../sim/vehicle';
import { Kit, mat, type XYZ } from '../kit';
import { addWheel, IRON, PIPE, wheelOf } from './parts';

/** The rim of a spare wheel that is worth a life. It has the same colour on every vehicle, and nothing else there is as bright. */
const RIM = '#ffc81f';

/**
 * Where the spare wheel is, always at the back, where the camera of its owner and whoever follows see it: how large it is,
 * its middle, how far it leans back, and the bars that hold it. The bars stay when the wheel is gone.
 */
const FIT: Record<VehicleKind | Exclude<Frame, 'black'>, { r: number; at: XYZ; lean: number; bars: XYZ[][] }> = {
  jeep: { r: 0.53, at: [0, 0.76, -1.88], lean: 0, bars: [[[0, 0.76, -1.64], [0, 0.76, -1.8]]] },
  buggy: { r: 0.46, at: [0, 1.04, -1.62], lean: 0.7, bars: [[[-0.3, 0.8, -1.5], [0, 0.92, -1.54], [0.3, 0.8, -1.5]]] },
  truck: { r: 0.6, at: [0, 1.3, -2.84], lean: 0.12, bars: [[[-0.3, 1.0, -2.6], [0, 1.3, -2.66], [0.3, 1.0, -2.6]]] },
  tanker: { r: 0.6, at: [0, 1.72, -3.56], lean: 0.12, bars: [[[-0.24, 1.6, -3.1], [0, 1.72, -3.4], [0.24, 1.6, -3.1]]] },
  bike: { r: 0.33, at: [0, 0.86, -1.24], lean: 0.25, bars: [[[-0.1, 0.56, -0.7], [-0.08, 0.7, -1.06], [0, 0.86, -1.14]], [[0.1, 0.56, -0.7], [0.08, 0.7, -1.06], [0, 0.86, -1.14]]] },
  // Behind the backrest, which holds it.
  chopper: { r: 0.33, at: [0, 0.62, -1.62], lean: 0.12, bars: [[[-0.18, 0.56, -1.3], [0, 0.62, -1.52], [0.18, 0.56, -1.3]]] },
  superbike: { r: 0.33, at: [0, 0.5, -1.5], lean: 0.25, bars: [[[-0.12, 0.42, -0.86], [-0.06, 0.5, -1.2], [0, 0.5, -1.42]], [[0.12, 0.42, -0.86], [0.06, 0.5, -1.2], [0, 0.5, -1.42]]] },
  warhog: { r: 0.33, at: [0, 0.3, -1.66], lean: 0.2, bars: [[[-0.2, 0.26, -1.2], [0, 0.32, -1.58], [0.2, 0.26, -1.2]]] },
  hellhound: { r: 0.33, at: [0, 0.38, -1.58], lean: 0.2, bars: [[[-0.12, 0.2, -1.05], [0, 0.38, -1.5], [0.12, 0.2, -1.05]]] },
};

type Holder = keyof typeof FIT;
const isBike = (h: Holder): h is Exclude<Holder, Exclude<VehicleKind, 'bike'>> => h === 'bike' || !(KINDS as string[]).includes(h);
export const spareRadius = (kind: VehicleKind): number => FIT[kind].r;

/** The wheel by itself, with its axle along the X axis like every other wheel, so that it can roll away. */
export function spareWheel(kind: Holder, k = new Kit(true)): Kit {
  const { r } = FIT[kind];
  // All of them are car wheels, because one that is thin and has spokes is hard to see from the back.
  const from = isBike(kind) ? 'jeep' : kind;
  const part = r / wheelOf(from);
  addWheel(k, from, new THREE.Matrix4().makeScale(part * 0.72, part, part));
  const across: XYZ = [0, 0, Math.PI / 2];
  for (const x of [-1, 1]) {
    k.cyl(r * 0.5, 0.03, [x * r * 0.27, 0, 0], RIM, 'paint', across, 20);
    k.cyl(r * 0.16, 0.05, [x * r * 0.29, 0, 0], IRON, 'iron', across, 10);
    for (let i = 0; i < 5; i++) {
      const a = (i / 5) * Math.PI * 2;
      k.cyl(r * 0.075, 0.035, [x * r * 0.28, Math.cos(a) * r * 0.33, Math.sin(a) * r * 0.33], '#17141a', 'matte', across, 8);
    }
  }
  return k;
}

/** What holds it. */
export function spareMount(kind: Holder, k = new Kit(true)): Kit {
  for (const bar of FIT[kind].bars) k.tube(bar, isBike(kind) ? 0.025 : 0.05, PIPE, 'iron', 0.05);
  return k;
}

/** Turns a wheel so that it hangs on the back of the vehicle. */
export const hang = (kind: Holder): THREE.Matrix4 => mat(FIT[kind].at, [FIT[kind].lean, Math.PI / 2, 0]);
