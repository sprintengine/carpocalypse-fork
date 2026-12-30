import * as THREE from 'three';
import { quality } from '../surface';

/**
 * The realistic look: models that were built in Blender, and pictures of bark, mud, tar and rust. They weigh a few megabytes,
 * so nothing here is loaded before somebody plays with a setting that shows them.
 */
const FILES = import.meta.glob<string>('../../assets/real/*', { eager: true, query: '?url', import: 'default' });
const urlOf = (file: string): string => FILES[`../../assets/real/${file}`];

/** One part of a model, as Blender wrote it. */
export interface Piece {
  name: string;
  n: number;
  pos: Float32Array;
  nor: Float32Array;
  /** How open to the sky a point is, and how close to an edge. For trees the second number is how much it sways. */
  surf: Float32Array;
  /** The number of its material. */
  mat: Float32Array;
  uv: Float32Array | null;
  idx: Uint32Array;
  /** Shorter lists of triangles over the same points, for further away. */
  lods: Uint32Array[];
}
export type Pieces = Record<string, Piece>;

const WOOD = ['bark_c', 'bark_n', 'leaf'] as const;
const LAND = ['tarmac_c', 'tarmac_n', 'dirt_c', 'dirt_n', 'mud_c', 'mud_n', 'soil_c', 'soil_n', 'marks', 'ripple'] as const;
const WEAR = ['grime'] as const;
export type PictureName = (typeof WOOD)[number] | (typeof LAND)[number] | (typeof WEAR)[number];
export type ModelName = 'car' | 'jeep' | 'truck' | 'tanker' | 'bike' | 'trees';

const pictures = new Map<PictureName, THREE.Texture>();
const models = new Map<ModelName, Pieces>();
const waits = new Map<string, Promise<void>>();

/** A weak connection may drop a file, so each gets a few tries. */
async function get(file: string, tries = 3): Promise<Blob> {
  try {
    const r = await fetch(urlOf(file));
    if (!r.ok) throw new Error(`${file}: ${r.status}`);
    return await r.blob();
  } catch (e) {
    if (!tries) throw e;
    await new Promise((r) => setTimeout(r, 800));
    return get(file, tries - 1);
  }
}
const once = (key: string, load: () => Promise<void>): Promise<void> => {
  let p = waits.get(key);
  // What failed may be asked for again later.
  if (!p) waits.set(key, (p = load().catch((e: unknown) => {
    waits.delete(key);
    throw e;
  })));
  return p;
};

async function loadPicture(name: PictureName): Promise<void> {
  const image = await createImageBitmap(await get(`${name}.webp`), { premultiplyAlpha: 'none', colorSpaceConversion: 'none', imageOrientation: 'flipY' });
  const t = new THREE.Texture(image);
  t.flipY = false;
  t.wrapS = t.wrapT = name === 'leaf' ? THREE.ClampToEdgeWrapping : THREE.RepeatWrapping;
  t.anisotropy = quality.sharp;
  t.needsUpdate = true;
  pictures.set(name, t);
}

/** The file begins with a list of the parts in it. After that come the numbers of each, packed small. */
export function unpack(buf: ArrayBuffer): Pieces {
  const n = new Uint32Array(buf, 0, 1)[0];
  const head = JSON.parse(new TextDecoder().decode(new Uint8Array(buf, 4, n))) as { name: string; at: number; n: number; tris: number; uv?: boolean; short?: boolean; lods: number[]; lo: number[]; size: number[] }[];
  const out: Pieces = {};
  for (const h of head) {
    let at = 4 + n + h.at;
    const take = (bytes: number): number => (at += bytes) - bytes;
    const q = new Uint16Array(buf, take(h.n * 8), h.n * 4);
    const nm = new Int8Array(buf, take(h.n * 4), h.n * 4);
    const s = new Uint8Array(buf, take(h.n * 4), h.n * 4);
    const uv = h.uv ? new Float32Array(buf, take(h.n * 8), h.n * 2) : null;
    const lists = [h.tris, ...h.lods].map((tris) => {
      const n = tris * 3;
      if (!h.short) return new Uint32Array(buf, take(n * 4), n);
      // The next list begins at a multiple of four bytes.
      return Uint32Array.from(new Uint16Array(buf, take(Math.ceil(n / 2) * 4), n));
    });
    const [pos, nor, surf, mat] = [new Float32Array(h.n * 3), new Float32Array(h.n * 3), new Float32Array(h.n * 2), new Float32Array(h.n)];
    for (let i = 0; i < h.n; i++) {
      for (let k = 0; k < 3; k++) {
        pos[i * 3 + k] = h.lo[k] + (q[i * 4 + k] / 65535) * h.size[k];
        nor[i * 3 + k] = nm[i * 4 + k] / 127;
      }
      mat[i] = nm[i * 4 + 3];
      surf[i * 2] = s[i * 4] / 255;
      surf[i * 2 + 1] = s[i * 4 + 1] / 255;
    }
    out[h.name] = { name: h.name, n: h.n, pos, nor, surf, mat, uv, idx: lists[0], lods: lists.slice(1) };
  }
  return out;
}
export function geometryOf(p: Pick<Piece, 'pos' | 'nor' | 'surf' | 'mat' | 'idx'> & { uv?: Float32Array | null }): THREE.BufferGeometry {
  const g = new THREE.BufferGeometry();
  const put = (name: string, v: Float32Array, k: number): void => void g.setAttribute(name, new THREE.BufferAttribute(v, k));
  put('position', p.pos, 3);
  put('normal', p.nor, 3);
  put('aSurf', p.surf, 2);
  put('aMat', p.mat, 1);
  if (p.uv) put('uv', p.uv, 2);
  g.setIndex(new THREE.BufferAttribute(p.idx, 1));
  return g;
}

const model = (name: ModelName): Promise<void> => once(name, async () => void models.set(name, unpack(await (await get(`${name}.bin`)).arrayBuffer())));
const paint = (names: readonly PictureName[]): Promise<void>[] => names.map((name) => once(`${name}.webp`, () => loadPicture(name)));
/** Everything that the land needs: the pictures of the grounds, and the trees. */
export const loadLand = (): Promise<void> => Promise.all([model('trees'), ...paint([...WOOD, ...LAND, ...WEAR])]).then(() => undefined);
/** Everything that a few kinds of vehicle need. The buggy has the parts that others share. */
export const loadVehicles = (kinds: Iterable<ModelName>): Promise<void> => Promise.all([...new Set<ModelName>(['car', 'bike', ...kinds])].map(model).concat(paint(WEAR))).then(() => undefined);

/** These are only there once the promise above is kept. All pictures hold plain numbers, so a shader squares the colours itself. */
export const pictureOf = (name: PictureName): THREE.Texture => pictures.get(name)!;
export const modelOf = (name: ModelName): Pieces => models.get(name)!;
export const hasLand = (): boolean => quality.real && models.has('trees') && [...WOOD, ...LAND, ...WEAR].every((n) => pictures.has(n));
export const hasVehicle = (name: ModelName): boolean => quality.real && (['car', 'bike', name] as const).every((n) => models.has(n)) && pictures.has('grime');
