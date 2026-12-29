import * as THREE from 'three';
import type { Gap, Way } from '../sim/maps/map';
import type { Route, Sample, Track } from '../sim/track';
import type { XYZ } from './kit';
import { noiseTile } from './rock';

/** What the maps with side roads share: how far every place is from a road, what is painted on the roads, and what lies under a roof. */

export const isMain = (r: Route): boolean => r.name.startsWith('main');
export const routeOf = (track: Track, name: string): Route => track.routes.find((r) => r.name === name)!;
/** The place this many metres along a road. */
export const placeOn = (r: Route, d: number): Sample => r.samples[Math.max(0, Math.min(r.samples.length - 1, Math.round(d / r.step)))];

/** All holes in a road that people fly over. */
export const holesOf = (way: Way): Gap[] => [...(way.gap ? [way.gap] : []), ...(way.gaps ?? [])];

export type Where = { x: number; y: number; z: number; tx: number; tz: number; tilt?: number };
/** A place in the space of a road: X is to its left, and Z goes along it. */
export const onto = (p: Where, y = p.y): THREE.Matrix4 => new THREE.Matrix4().makeRotationY(Math.atan2(p.tx, p.tz)).setPosition(p.x, y, p.z);
/** A place `right` metres beside a point of a road and `up` metres above it. */
export const off = (p: Where, right: number, up: number): XYZ => [p.x - p.tz * right, p.y + up + right * (p.tilt ?? 0), p.z + p.tx * right];

/** Calls `f` for every corner of the land in a square around a place. */
export function around(track: Track, x: number, z: number, r: number, f: (k: number, dx: number, dz: number) => void): void {
  const { nx, nz, cell, halfX, halfZ } = track.world;
  for (let ix = Math.max(0, Math.ceil((x - r + halfX) / cell)); ix <= Math.min(nx, (x + r + halfX) / cell); ix++) {
    for (let iz = Math.max(0, Math.ceil((z - r + halfZ) / cell)); iz <= Math.min(nz, (z + r + halfZ) / cell); iz++) f(ix * (nz + 1) + iz, ix * cell - halfX - x, iz * cell - halfZ - z);
  }
}

/** Beyond this many metres nobody asks how far a road is. */
export const REACH = 9;
/** For every corner of the land: how far it is from the edge of the nearest road of each of four kinds. Between the corners that gives lines as sharp as the picture. `put` adds a round place to one of them. */
export function roadEdges(track: Track, channelOf: (r: Route) => number): { out: Float32Array; put: (channel: number, x: number, z: number, half: number) => void } {
  const out = new Float32Array(track.heights.length * 4).fill(REACH);
  const put = (channel: number, x: number, z: number, half: number, ok?: (dx: number, dz: number) => boolean): void =>
    around(track, x, z, half + REACH, (k, dx, dz) => {
      const e = Math.hypot(dx, dz) - half;
      if (e < out[k * 4 + channel] && (!ok || ok(dx, dz))) out[k * 4 + channel] = e;
    });
  for (const r of track.routes) {
    const channel = channelOf(r);
    const on = (p?: Sample): boolean => !p || (p.solid && !p.deck);
    r.samples.forEach((p, i) => {
      if (!on(p)) return;
      const [from, to] = [on(r.samples[i - 1]) ? -99 : -0.6, on(r.samples[i + 1]) ? 99 : 0.6];
      put(channel, p.x, p.z, p.half, from > -9 || to < 9 ? (dx, dz) => { const a = dx * p.tx + dz * p.tz; return a > from && a < to; } : undefined);
    });
  }
  return { out, put };
}

/** Whether a place is under a roof, where neither the moon nor much of the sky gets to. */
export function roofShade(track: Track, roofs: { route: string; from: number; to: number; sky: number }[]): { sun: Float32Array; sky: Float32Array } {
  const [sun, sky] = [new Float32Array(track.heights.length).fill(1), new Float32Array(track.heights.length).fill(1)];
  for (const { route, from, to, sky: open } of roofs) for (const p of routeOf(track, route).samples) {
    if (p.d < from || p.d > to) continue;
    around(track, p.x, p.z, p.half + 2.5, (k, dx, dz) => {
      if (Math.hypot(dx, dz) > p.half + 2.5) return;
      sun[k] = 0;
      sky[k] = Math.min(sky[k], open);
    });
  }
  return { sun, sky };
}

/** Strips along the roads, a little above them. Each corner knows how far to the right it is, how far along, what is painted there, and how long the strip is. */
export function roadPaint(track: Track): { lay: (r: Route, from: number, to: number, wide: number, kind: number, lane?: number) => void; mesh: (mat: THREE.Material) => THREE.Mesh } {
  const [pos, how, idx]: number[][] = [[], [], []];
  /** Paints `from` to `to` metres of a road, and `wide` metres to both sides of `lane`. */
  const lay = (r: Route, from: number, to: number, wide: number, kind: number, lane = 0): void => {
    const across = Math.max(1, Math.ceil(wide * 2 / 2.2));
    const along = Math.max(1, Math.ceil((to - from) / 1.6));
    const first = pos.length / 3;
    for (let i = 0; i <= along; i++) {
      const d = from + ((to - from) * i) / along;
      const k = Math.min(r.samples.length - 2, Math.max(0, Math.floor(d / r.step)));
      const [a, b, t] = [r.samples[k], r.samples[k + 1], d / r.step - k];
      const [x, z, tx, tz] = (['x', 'z', 'tx', 'tz'] as const).map((n) => a[n] + (b[n] - a[n]) * t);
      for (let j = 0; j <= across; j++) {
        const u = -wide + (wide * 2 * j) / across;
        const [px, pz] = [x - tz * (lane + u), z + tx * (lane + u)];
        pos.push(px, track.heightAt(px, pz) + 0.045, pz);
        how.push(u, d - from, kind, to - from);
        if (i === along || j === across) continue;
        const q = first + i * (across + 1) + j;
        idx.push(q, q + 1, q + across + 1, q + across + 1, q + 1, q + across + 2);
      }
    }
  };
  return {
    lay,
    mesh: (mat) => {
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
      geo.setAttribute('normal', new THREE.Float32BufferAttribute(pos.map((_, i) => (i % 3 === 1 ? 1 : 0)), 3));
      geo.setAttribute('aPaint', new THREE.Float32BufferAttribute(how, 4));
      geo.setIndex(idx);
      const mesh = new THREE.Mesh(geo, mat);
      mesh.receiveShadow = true;
      mesh.matrixAutoUpdate = false;
      return mesh;
    },
  };
}

/** The material for these strips. `colour` sets `diffuseColor` from `vP`, and `glow`, which is how much the paint shines by itself. */
export function paintMaterial(name: string, colour: string): THREE.MeshStandardMaterial {
  const mat = new THREE.MeshStandardMaterial({ roughness: 0.55, transparent: true, depthWrite: false, side: THREE.DoubleSide, forceSinglePass: true, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -14 });
  mat.customProgramCacheKey = () => name;
  mat.onBeforeCompile = (s) => {
    s.uniforms.uTile = { value: noiseTile() };
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nattribute vec4 aPaint; varying vec4 vP; varying vec3 vW;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvP = aPaint; vW = position;');
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec4 vP; varying vec3 vW; uniform sampler2D uTile;')
      .replace('#include <color_fragment>', colour)
      .replace('#include <emissivemap_fragment>', 'totalEmissiveRadiance += diffuseColor.rgb * glow;');
  };
  return mat;
}

/** The material for the bridges. `colour` changes `diffuseColor`, and may change `glow` and `metal`. It reads `vDeck`: how far to the right, where the edge is or 0 off the road, and the two numbers from `kinds`. */
export function deckMaterial(name: string, colour: string, uniforms: Record<string, THREE.IUniform<number>> = {}): THREE.MeshStandardMaterial {
  const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.5, side: THREE.DoubleSide });
  // Only the bottom casts the shadow, and it is the front of its triangles. With both sides the road would lie in its own.
  mat.shadowSide = THREE.FrontSide;
  mat.customProgramCacheKey = () => name;
  mat.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, uniforms, { uTile: { value: noiseTile() } });
    const more = Object.keys(uniforms).map((k) => ` uniform float ${k};`).join('');
    s.vertexShader = s.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec4 aDeck; varying vec4 vDeck;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvDeck = aDeck;');
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', `#include <common>\nvarying vec4 vDeck; uniform sampler2D uTile;${more}`)
      .replace('#include <color_fragment>', `#include <color_fragment>\n${colour}`)
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = mix(roughnessFactor, 0.28, metal);')
      .replace('#include <emissivemap_fragment>', 'totalEmissiveRadiance += diffuseColor.rgb * glow;');
  };
  return mat;
}
/** How far it still is to the leap from any place on a road, or 999. */
export function lipOf(track: Track): (p: Sample) => number {
  const lips = new Map<Sample, number>();
  for (const r of track.routes) {
    let lip = Infinity;
    for (let i = r.samples.length - 1; i >= 0; i--) {
      const p = r.samples[i];
      if (!p.solid) lip = p.d;
      else lips.set(p, lip - p.d);
    }
  }
  return (p) => Math.min(999, lips.get(p) ?? 999);
}
