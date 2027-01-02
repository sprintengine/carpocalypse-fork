import * as THREE from 'three';
import type { MapId } from '../sim/maps';
import { drawGrain, GROUNDS, HUE_RANGE, type Grain, type GroundKind } from './grain';

/** The close-up textures, which grain.ts draws. Each is one layer of a single picture, so a new map can add its own without costing a texture slot. */
export const LAYER = Object.fromEntries(GROUNDS.map((kind, i) => [kind, i])) as Record<GroundKind, number>;

/** What each map shows. The game waits for these and not for the rest. One that is missing here stays flat and grey. */
const SHOWN: Record<MapId, GroundKind[]> = {
  canyon: ['rock', 'earth', 'sand', 'grass'], gulch: ['rock', 'earth', 'sand', 'grass'], jungle: ['rock', 'earth', 'basalt', 'sand', 'grass'],
  snowpark: ['gravel', 'rock', 'earth', 'snow'], frost: ['rock', 'earth', 'snow'], cauldron: ['gravel', 'basalt', 'sand', 'rock', 'earth'], ember: ['gravel', 'basalt', 'sand'],
  stormcoast: ['gravel', 'basalt', 'grass'], carnival: ['tar', 'basalt', 'rock', 'grass', 'earth'], runaway: ['gravel', 'rock', 'earth', 'sand'],
  dunes: ['rock', 'earth', 'sand'], harbour: ['tar', 'rock', 'earth'], scrapyard: ['rock', 'earth', 'sand'], yard: ['rock', 'earth', 'sand', 'grass'], drift: ['earth', 'sand', 'gravel'],
  killard: ['gravel', 'rock', 'grass', 'sand', 'earth', 'tar'], killardloop: ['gravel', 'rock', 'grass', 'sand', 'earth', 'tar'],
  turini: ['gravel', 'rock', 'earth', 'snow', 'grass'], vargasen: ['rock', 'earth', 'snow', 'gravel', 'grass'], dunesea: ['rock', 'earth', 'sand'],
};

/** Phones get smaller pictures. Set this before the first material is drawn. */
export const quality = { size: 512, sharp: 8, fine: true, film: false, relief: 0, fire: 0, leaves: 1, /** The realistic look, which real/load.ts has to load first. */ real: false };
/** The smallest pictures do without a colour of their own. */
const coloured = (): boolean => quality.size > 256;
/** Leaves a hint in the alpha of the ground about how wet it is, which the passes in film.ts read. */
export const wetness = (s: { fragmentShader: string }, wet: string): void => {
  if (quality.film) s.fragmentShader = s.fragmentShader.replace('#include <dithering_fragment>', `#include <dithering_fragment>\ngl_FragColor.a = 1.0 - clamp(${wet}, 0.0, 1.0);`);
};

function picture(N: number): THREE.DataArrayTexture {
  // This is flat and neither light nor dark, and for the other picture it is no colour.
  const t = new THREE.DataArrayTexture(new Uint8Array(N * N * 4 * GROUNDS.length).fill(128), N, N, GROUNDS.length);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.magFilter = THREE.LinearFilter;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.generateMipmaps = true;
  t.anisotropy = quality.sharp;
  return t;
}
/** `form` holds the height, which way it slopes, and how light or dark it is. `hue` is the colour. */
interface Made {
  form: THREE.DataArrayTexture;
  hue: THREE.DataArrayTexture;
  /** The grounds that are drawn, and those among them that the graphics card has or gets next. */
  drawn: Set<GroundKind>;
  sent: Set<GroundKind>;
  /** What the map on the screen shows. */
  wanted: GroundKind[];
  /** The pictures that the graphics card has made room for. */
  there: Set<THREE.Texture>;
  /** Sends the workers away. It is null when there are none, because they are done or have failed. */
  dismiss: (() => void) | null;
  /** Everybody who waits for what the map shows. */
  waits: (() => void)[];
}
let made: Made | null = null;

/** Both pictures, for a material. They are flat and grey until `drawSurfaces` is done. */
export function surfaces(): Made {
  return (made ??= begin());
}

function begin(): Made {
  const [form, hue] = [picture(quality.size), picture(coloured() ? quality.size / 2 : 1)];
  // Nobody sees colours as sharply as light and dark, and this is most of what they cost.
  hue.anisotropy = Math.max(1, quality.sharp / 4);
  const there = new Set<THREE.Texture>();
  for (const t of [form, hue]) t.onUpdate = () => void there.add(t);
  return { form, hue, drawn: new Set(), sent: new Set(), wanted: [], there, dismiss: null, waits: [] };
}

/** Sends what the map shows and the graphics card does not have yet. What has room there already only gets the new ones. */
function send(m: Made): void {
  for (const kind of m.wanted) {
    if (!m.drawn.has(kind) || m.sent.has(kind)) continue;
    m.sent.add(kind);
    for (const t of [m.form, m.hue]) {
      if (m.there.has(t)) t.addLayerUpdate(LAYER[kind]);
      t.needsUpdate = true;
    }
  }
}

/** The graphics card has forgotten everything, so it needs all of it again. */
export function resendSurfaces(): void {
  if (!made) return;
  made.there.clear();
  for (const t of [made.form, made.hue]) {
    t.clearLayerUpdates();
    t.needsUpdate = true;
  }
}

/**
 * Draws every ground on the other cores of the processor, while the page does something else, and what `map` shows first.
 * It gives null when all of that is there. Otherwise wait for it before anything is drawn. What no
 * map has shown yet does not go to the graphics card, because that would hold up a race.
 */
export function drawSurfaces(map: MapId): Promise<void> | null {
  const first = !made;
  const m = surfaces();
  m.wanted = SHOWN[map];
  if (first) hire(m);
  // Without workers the page draws what is missing right here, where a map is being built anyway.
  if (!m.dismiss) finish(m);
  if (isThere(m)) {
    send(m);
    return null;
  }
  // What is there already does not wait for the rest.
  if (m.there.size) send(m);
  return new Promise((ready) => m.waits.push(ready));
}
const isThere = (m: Made): boolean => m.wanted.every((kind) => m.drawn.has(kind));

function put(m: Made, kind: GroundKind, g: Grain): void {
  const N = quality.size;
  (m.form.image.data as Uint8Array).set(g.form, LAYER[kind] * N * N * 4);
  if (coloured()) (m.hue.image.data as Uint8Array).set(g.hue, LAYER[kind] * N * N);
  m.drawn.add(kind);
}

/** Tells everybody who waits, as soon as everything that the map shows is there. */
function tell(m: Made): void {
  if (!isThere(m) || !m.waits.length) return;
  // All at once, because the smaller copies of every ground are made again each time.
  send(m);
  for (const ready of m.waits.splice(0)) ready();
}

/** The page itself draws what the map shows and nobody has drawn. */
function finish(m: Made): void {
  for (const kind of m.wanted) {
    if (m.drawn.has(kind)) continue;
    try {
      put(m, kind, drawGrain(kind, quality.size));
    } catch (e) {
      // Flat and grey ground is better than a game that never begins.
      console.error(e);
      m.drawn.add(kind);
    }
  }
}

/** For how many seconds all workers together may say nothing. While they draw, each of them gives a sign of life twice a second. */
const PATIENCE = 10;
/**
 * Lets workers draw everything. When one of them fails or none answers any more, all of them go, and from then on the page
 * draws each ground when a map shows it. What stops one worker is most likely a lack of memory, and stops the others too.
 */
function hire(m: Made): void {
  const todo = [...GROUNDS].sort((a, b) => Number(m.wanted.includes(b)) - Number(m.wanted.includes(a)));
  const team: Worker[] = [];
  let quiet = 0;
  // It counts seconds and does not look at the time, because a computer that has slept or was busy did not wait.
  const clock = setInterval(() => ++quiet > PATIENCE && fail(), 1000);
  m.dismiss = () => {
    clearInterval(clock);
    for (const w of team) {
      w.onmessage = w.onerror = null;
      w.terminate();
    }
    m.dismiss = null;
  };
  const fail = (): void => {
    m.dismiss?.();
    finish(m);
    tell(m);
  };
  const next = (w: Worker): void => {
    // Whatever a map that was picked meanwhile shows comes first.
    const kind = todo.find((k) => m.wanted.includes(k)) ?? todo[0];
    if (!kind) return;
    todo.splice(todo.indexOf(kind), 1);
    w.postMessage({ kind, size: quality.size });
  };
  // Each of them needs hundreds of megabytes for the largest pictures.
  const most = quality.size > 1024 ? 3 : quality.size > 512 ? 4 : GROUNDS.length;
  const cores = Math.min(most, Math.max(1, (globalThis.navigator?.hardwareConcurrency ?? 2) - 1));
  try {
    for (let i = 0; i < cores; i++) {
      const w = new Worker(new URL('./grainworker.ts', import.meta.url), { type: 'module' });
      team.push(w);
      w.onmessage = ({ data }: MessageEvent<(Grain & { kind: GroundKind }) | null>) => {
        quiet = 0;
        if (!data) return;
        put(m, data.kind, data);
        if (m.drawn.size === GROUNDS.length) m.dismiss?.();
        else next(w);
        tell(m);
      };
      w.onerror = fail;
      next(w);
    }
  } catch {
    m.dismiss();
  }
}

/**
 * Follows the view down into the ground until it meets a stone, so that near ones hide what lies behind them. From there it
 * goes on towards the sun, to see whether another stone is in the way. `slant` is how far the view moves to the side for each
 * step down, and how much of all this there is, which is less far away. `measure` sets it for a ground, and `rockFace` for a wall.
 * With half of the relief it takes fewer steps, and looks at each of them only once instead of up to 16 times.
 */
const deepGlsl = (sun: THREE.Vector3, full = quality.relief >= 1): string => /* glsl */ `
#define LOOK(at) ${full ? 'textureGrad(uSurface, vec3(at, layer), dx, dy).x' : 'textureLod(uSurface, vec3(at, layer), lod).x'}
const float DEPTH = 0.045;
#define SUN_STEPS ${full ? 8 : 5}
vec3 slant = vec3(0.0);
// The same towards the sun, and whether it shines on this side at all.
vec3 sunward = vec3(${(sun.x / sun.y).toFixed(3)}, ${(sun.z / sun.y).toFixed(3)}, 1.0);
// How far to the side the view met the ground, for whatever else is read there.
vec2 met = vec2(0.0);
vec4 deep(float layer, vec2 p, vec2 dx, vec2 dy){
  float deepest = DEPTH * slant.z, steps = mix(${full ? '10.0, 28.0' : '7.0, 16.0'}, min(1.0, length(slant.xy) * 0.3)) * (0.4 + 0.6 * slant.z);
  ${full ? '' : `float lod = max(0.0, log2(${quality.size}.0) + 0.25 * log2(max(dot(dx, dx) * dot(dy, dy), 1e-20)));`}
  float each = 1.0 / steps, down = 0.0, was = 0.0, high = 1.0, before = 1.0;
  vec2 way = slant.xy * deepest;
  for (int i = 0; i < ${full ? 30 : 17}; i++) {
    before = high;
    high = LOOK(p - way * down) - (1.0 - down);
    if (high >= 0.0 || down >= 1.0) break;
    was = down;
    down = min(1.0, down + each);
  }
  // The view met the ground between the last two steps.
  if (high >= 0.0 && down > 0.0) down = mix(was, down, clamp(-before / max(high - before, 1e-4), 0.0, 1.0));
  vec2 at = p - way * down;
  met = at - p;
  float shade = 0.0, top = 1.0 - down;
  for (int i = 1; i <= SUN_STEPS; i++) {
    float up = float(i) / float(SUN_STEPS) * 0.5;
    shade = max(shade, (LOOK(at + sunward.xy * deepest * up) - top - up - 0.03) * (1.0 - up * 1.6));
  }
  vec4 all = surfaceOf(textureGrad(uSurface, vec3(at, layer), dx, dy), ${quality.fine ? 'textureGrad(uSurface, vec3(TURNED * at + 0.37, layer), TURNED * dx, TURNED * dy)' : 'vec4(0.0)'});
  // Right in front of the eye, the picture alone would look blurred, so a smaller copy adds the grit.
  float close = slant.z * slant.z;
  vec4 grit = textureGrad(uSurface, vec3(at * 4.7 + 0.21, layer), dx * 4.7, dy * 4.7) * 2.0 - 1.0;
  all.yz += grit.yz * 0.55 * close;
  all.w = clamp(all.w + grit.w * 0.4 * close - min(shade * 5.0, 0.5) * slant.z * sunward.z, -0.62, 0.8);
  return all;
}
`;

/**
 * `surface` reads a layer at a place in metres. It gives the height, the slope along both directions, and the tone, which
 * is 0 on average. `hue` is its colour, which is 1 on average, to multiply with the colour of the map. A second, bigger and turned copy hides the repeats, and phones do without it. Inside of an `if` it has
 * to be told how far the place moves from one pixel to the next, to the side and up, because it cannot measure that there.
 */
/**
 * With `sun`, near things get the depth of `deep`. That is by far the most work of all, so a ground with several layers says
 * with `seen` which of them can show at this place. The others stay flat below what covers them.
 */
export const surfaceGlsl = (sun?: THREE.Vector3): string => /* glsl */ `
uniform sampler2DArray uSurface, uHue;
const mat2 TURNED = mat2(0.274, 0.167, -0.167, 0.274);
vec4 surfaceOf(vec4 a, vec4 b){
  a.yzw = a.yzw * 2.0 - 1.0;
  ${quality.fine ? /* glsl */ `
  b.yzw = b.yzw * 2.0 - 1.0;
  b.yz = b.yz * mat2(0.854, 0.520, -0.520, 0.854);
  a = vec4(a.x * 0.6 + b.x * 0.4, a.yz * 0.9 + b.yz * 0.4, a.w * 0.8 + b.w * 0.42);` : ''}
  // Never more than about half as dark, because a colour below zero spoils every picture that it gets into.
  a.w = clamp(a.w, -0.6, 0.8);
  return a;
}
${sun ? deepGlsl(sun) : ''}
vec4 surface(float layer, vec2 p, bool seen){
  // Most of the land is too far away for any depth, and this is much the cheapest way to read a picture.
  vec4 even = surfaceOf(texture(uSurface, vec3(p, layer)), ${quality.fine ? 'texture(uSurface, vec3(TURNED * p + 0.37, layer))' : 'vec4(0.0)'});
  ${sun ? `vec2 dx = dFdx(p), dy = dFdy(p);
  if (seen && slant.z > 0.0) return deep(layer, p, dx, dy);` : ''}
  return even;
}
vec4 surface(float layer, vec2 p){ return surface(layer, p, true); }
vec4 surface(float layer, vec2 p, bool seen, out vec3 hue){
  ${sun ? 'met = vec2(0.0); vec2 dx = dFdx(p), dy = dFdy(p);' : ''}
  vec4 d = surface(layer, p, seen);
  hue = ${!coloured() ? 'vec3(1.0)' : `${sun ? `vec3(1.0);
  if (seen) hue = textureGrad(uHue, vec3(p + met, layer), dx, dy).rgb * ${HUE_RANGE.toFixed(1)}` : `texture(uHue, vec3(p, layer)).rgb * ${HUE_RANGE.toFixed(1)}`}`};
  return d;
}
vec3 hueOf(float layer, vec2 p, mat2 d){ return ${coloured() ? `textureGrad(uHue, vec3(p, layer), d[0], d[1]).rgb * ${HUE_RANGE.toFixed(1)}` : 'vec3(1.0)'}; }
vec4 surface(float layer, vec2 p, mat2 d){
  return surfaceOf(textureGrad(uSurface, vec3(p, layer), d[0], d[1]), ${quality.fine ? 'textureGrad(uSurface, vec3(TURNED * p + 0.37, layer), TURNED * d[0], TURNED * d[1])' : 'vec4(0.0)'});
}
`;
