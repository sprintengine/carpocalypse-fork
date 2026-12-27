import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

/** The slots of the table below, each with the number of a corner plus 1. It grows with the largest shape. */
let table = new Int32Array(1 << 12);

/**
 * Lets triangles share the corners that are the same to the last bit. The picture does not change, but the graphics card
 * works out each corner once, instead of once for every triangle around it.
 */
export function weld(geo: THREE.BufferGeometry): THREE.BufferGeometry {
  if (geo.index) return geo;
  const names = Object.keys(geo.attributes);
  const n = geo.attributes.position.count;
  // Every attribute of a shape is made of whole words of four bytes, so they can be compared as numbers.
  const words = names.map((name) => {
    const { array: a } = geo.attributes[name] as THREE.BufferAttribute;
    return new Uint32Array(a.buffer, a.byteOffset, a.byteLength / 4);
  });
  const sizes = words.map((w) => w.length / n);
  let slots = 64;
  while (slots < n * 2) slots *= 2;
  if (slots > table.length) table = new Int32Array(slots);
  else table.fill(0, 0, slots);
  const index = new Uint32Array(n);
  /** Where each corner that stays came from. */
  const from = new Uint32Array(n);
  let kept = 0;
  for (let i = 0; i < n; i++) {
    let h = 0;
    for (let k = 0; k < words.length; k++) {
      const w = words[k];
      const size = sizes[k];
      for (let j = i * size; j < (i + 1) * size; j++) h = Math.imul(h ^ w[j], 0x9e3779b1) ^ (h >>> 15);
    }
    let slot = (h ^ (h >>> 16)) & (slots - 1);
    for (; table[slot]; slot = (slot + 1) & (slots - 1)) if (same(words, sizes, from[table[slot] - 1], i)) break;
    if (!table[slot]) {
      from[kept] = i;
      table[slot] = ++kept;
    }
    index[i] = table[slot] - 1;
  }
  const out = new THREE.BufferGeometry();
  names.forEach((name, k) => {
    const old = geo.attributes[name] as THREE.BufferAttribute;
    const size = sizes[k];
    const to = new Uint32Array(kept * size);
    for (let i = 0; i < kept; i++) for (let j = 0; j < size; j++) to[i * size + j] = words[k][from[i] * size + j];
    const Kind = old.array.constructor as new (b: ArrayBuffer) => THREE.TypedArray;
    out.setAttribute(name, new THREE.BufferAttribute(new Kind(to.buffer), old.itemSize, old.normalized));
  });
  return out.setIndex(new THREE.BufferAttribute(kept > 65535 ? index : new Uint16Array(index), 1));
}

function same(words: Uint32Array[], sizes: number[], a: number, b: number): boolean {
  for (let k = 0; k < words.length; k++) {
    const w = words[k];
    const size = sizes[k];
    for (let j = 0; j < size; j++) if (w[a * size + j] !== w[b * size + j]) return false;
  }
  return true;
}

/** Makes one shape out of several, whether or not their triangles share corners already. */
export const join = (parts: THREE.BufferGeometry[]): THREE.BufferGeometry => mergeGeometries(parts.map(weld));
