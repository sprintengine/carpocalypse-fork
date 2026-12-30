/** Writes down the land, the roads and what stands on it, for the page that shows what the driver learned. */
import { writeFileSync } from 'node:fs';
import { trackOf } from '../src/sim/maps';
import { buildProps } from '../src/sim/props';
import { WATER_Y } from '../src/sim/track';

const track = trackOf('canyon');
const { halfX, halfZ } = track.world;
const step = 4;
const [nx, nz] = [Math.floor((halfX * 2) / step), Math.floor((halfZ * 2) / step)];
const r1 = (x: number): number => Math.round(x * 10) / 10;
const heights: number[] = [];
for (let j = 0; j <= nz; j++) for (let i = 0; i <= nx; i++) heights.push(r1(track.heightAt(-halfX + i * step, -halfZ + j * step)));
const kinds: Record<string, number[][]> = {};
for (const p of buildProps(track)) (kinds[p.kind] ??= []).push([r1(p.x), r1(p.y), r1(p.z), r1(p.scale)]);
console.log(track.length, nx, nz);
writeFileSync(process.argv[2], JSON.stringify({ halfX, halfZ, step, nx, nz, water: WATER_Y, startS: track.startS, length: track.length, heights, props: kinds,
  roads: track.routes.map((o) => ({ name: o.name, closed: o.closed, at: o.samples.map((p) => [r1(p.x), r1(p.y), r1(p.z), r1(p.half), p.solid ? 1 : 0]) })) }));
