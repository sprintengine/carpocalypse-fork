import * as THREE from 'three';

/**
 * Three.js throws a shader away together with the last material that uses it, and making it again holds up the picture. So
 * what comes and goes during a race has a material in here that stays. main.ts gets their shaders ready while the game loads.
 */
export const warm = new THREE.Group();
// Nobody sees these, but Three.js makes shaders for hidden things as well.
warm.visible = false;

const plane = new THREE.PlaneGeometry();
/** `shape` has to have the same kinds of attributes as what is drawn with them, or they get another shader than that. */
export function keepWarm(materials: THREE.Material[], shape: THREE.BufferGeometry = plane): void {
  for (const m of materials) warm.add(m instanceof THREE.SpriteMaterial ? new THREE.Sprite(m) : new THREE.Mesh(shape, m));
}
