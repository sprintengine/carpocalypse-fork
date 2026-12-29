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
  dunes: ['rock', 'earth', 'sand'], scrapyard: ['rock', 'earth', 'sand'], yard: ['rock', 'earth', 'sand', 'grass'],
};

/** Phones get smaller pictures. Set this before the first material is drawn. */
export const quality = { size: 512, sharp: 8, fine: true, film: false, relief: 0, fire: 0, leaves: 1 };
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
  /** The grounds that nobody draws yet, those that are drawn, and those among them that the graphics card has or gets next. */
  todo: GroundKind[];
  drawn: Set<GroundKind>;
  sent: Set<GroundKind>;
  /** What the map on the screen shows. */
  wanted: GroundKind[];
  /** The pictures that the graphics card has made room for. */
  there: Set<THREE.Texture>;
  /** How many workers have failed at a ground. */
  failed: Map<GroundKind, number>;
  /** How many workers are drawing, and how to wake those that have nothing to do or to send them away. */
  busy: number;
  /** Whether there is still a worker to start after all others have gone. */
  spare: boolean;
  idle: { wake: () => void; end: () => void }[];
  waits: { kinds: GroundKind[]; ready: () => void }[];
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
  return { form, hue, todo: [...GROUNDS], drawn: new Set(), sent: new Set(), wanted: [], there, failed: new Map(), busy: 0, spare: true, idle: [], waits: [] };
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
 * It gives null when all of that is there. Otherwise wait for it before anything is drawn, or draw it again then. What no
 * map has shown yet does not go to the graphics card, because that would hold up a race.
 */
export function drawSurfaces(map: MapId): Promise<void> | null {
  const first = !made;
  const m = surfaces();
  const kinds = SHOWN[map];
  m.wanted = kinds;
  // What is there already does not wait for the rest.
  if (m.there.size) send(m);
  if (kinds.every((kind) => m.drawn.has(kind))) {
    send(m);
    return null;
  }
  m.todo.sort((a, b) => Number(kinds.includes(b)) - Number(kinds.includes(a)));
  const done = new Promise<void>((ready) => m.waits.push({ kinds, ready }));
  if (first) {
    // Each of them needs hundreds of megabytes for the largest pictures.
    const most = quality.size > 1024 ? 3 : quality.size > 512 ? 4 : GROUNDS.length;
    const cores = Math.min(most, Math.max(1, (globalThis.navigator?.hardwareConcurrency ?? 2) - 1));
    for (let i = 0; i < cores; i++) work(m);
  }
  // Not at once, because the caller has a map to build.
  setTimeout(wake, 0, m);
  return done;
}

/** Without a picture the ground stays flat and grey, which is better than a game that never begins. */
function put(m: Made, kind: GroundKind, g: Grain | null): void {
  const N = quality.size;
  if (g) {
    (m.form.image.data as Uint8Array).set(g.form, LAYER[kind] * N * N * 4);
    if (coloured()) (m.hue.image.data as Uint8Array).set(g.hue, LAYER[kind] * N * N);
  }
  m.drawn.add(kind);
  const over = m.waits.filter(({ kinds }) => kinds.every((k) => m.drawn.has(k)));
  if (!over.length) return;
  m.waits = m.waits.filter((w) => !over.includes(w));
  // All at once, because the smaller copies of every ground are made again each time.
  send(m);
  for (const { ready } of over) ready();
}

/** After this many workers have failed at a ground, no other one tries it. */
const TRIES = 2;
const mayTry = (m: Made, kind: GroundKind): boolean => (m.failed.get(kind) ?? 0) < TRIES;
const isWaited = (m: Made, kind: GroundKind): boolean => m.waits.some(({ kinds }) => kinds.includes(kind));

/**
 * Where no worker is left, the page draws what a map waits for, with a pause after each. The rest can wait until a map shows
 * it. It never does so beside a worker, because both together might need more memory than there is.
 */
function alone(m: Made): void {
  if (m.busy) return;
  const kind = m.todo.find((k) => isWaited(m, k));
  if (!kind) {
    // Another worker may do the rest, so that the next map does not have to wait for the page.
    if (m.spare && m.todo.some((k) => mayTry(m, k))) {
      m.spare = false;
      work(m);
    }
    return;
  }
  m.todo.splice(m.todo.indexOf(kind), 1);
  let g: Grain | null = null;
  try {
    g = drawGrain(kind, quality.size);
  } catch (e) {
    console.error(e);
  }
  put(m, kind, g);
  setTimeout(alone, 0, m);
}

/** What a worker does next. While a map waits, that is only what it waits for, so that nothing else holds it up. */
function pick(m: Made): GroundKind | undefined {
  const kind = m.todo.find((k) => mayTry(m, k) && (!m.waits.length || isWaited(m, k)));
  if (kind) m.todo.splice(m.todo.indexOf(kind), 1);
  return kind;
}
/** Those with nothing to do look again. They stay for as long as another one might fail, and go when nobody draws any more. */
function wake(m: Made): void {
  for (const { wake } of m.idle.splice(0)) wake();
  if (m.busy) return;
  for (const { end } of m.idle.splice(0)) end();
  alone(m);
}

/** After twice this many milliseconds without an answer a worker counts as dead. The slowest ground needs about two seconds at the largest size. */
const PATIENCE = 12_000;
/** One worker, which takes the next ground whenever it is done with one. */
function work(m: Made): void {
  let worker: Worker;
  try {
    worker = new Worker(new URL('./grainworker.ts', import.meta.url), { type: 'module' });
  } catch {
    return;
  }
  let now: GroundKind | undefined;
  let late = 0;
  const end = (): void => {
    worker.onmessage = worker.onerror = null;
    worker.terminate();
  };
  const next = (): void => {
    now = pick(m);
    if (!now) return void m.idle.push({ wake: next, end });
    m.busy++;
    worker.postMessage({ kind: now, size: quality.size });
    // A browser that runs out of memory may stop a worker without a word. After a computer has slept every clock has run out,
    // so an answer that is there already gets its turn first.
    // The second one to try the same has less time, because it is likely to end like the first.
    const time = m.failed.has(now) ? PATIENCE / 3 : PATIENCE;
    late = Number(setTimeout(() => (late = Number(setTimeout(fail, time))), time));
  };
  /** Nothing takes its place, because a lack of memory is the likeliest reason. */
  const fail = (): void => {
    clearTimeout(late);
    end();
    if (now) {
      m.busy--;
      m.failed.set(now, (m.failed.get(now) ?? 0) + 1);
      m.todo.push(now);
    } else m.idle = m.idle.filter((w) => w.end !== end);
    wake(m);
  };
  worker.onmessage = ({ data }: MessageEvent<Grain & { kind: GroundKind }>) => {
    clearTimeout(late);
    m.busy--;
    put(m, data.kind, data);
    next();
    wake(m);
  };
  worker.onerror = fail;
  next();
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
