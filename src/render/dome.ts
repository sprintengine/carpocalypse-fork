import * as THREE from 'three';

/** What goes over nothing but itself is drawn first, then the ground, and then the sky. So nobody works out ground or sky that something else covers. */
export const ORDER = { ground: 1, sky: 2 };

/** How grey the white clouds of the sky are, from 0 to 1. Rain and snow change it. */
export const GREY = { value: 0 };
/** How wet the glass in front of the camera is at the edges, from 0 to 1. It blurs the picture there. */
export const DAMP = { value: 0 };

/** For names and signs that go along with a vehicle. They look like anything else that is see-through, but for film.ts they count as vehicles, so they do not streak past like the land behind them. */
export const PINNED = {
  transparent: true, blending: THREE.CustomBlending, blendSrc: THREE.SrcAlphaFactor, blendDst: THREE.OneMinusSrcAlphaFactor, blendSrcAlpha: THREE.OneFactor, blendDstAlpha: THREE.OneFactor,
} as const;

/** The inside of a huge ball around the camera. `fragmentShader` gets the way that it looks in `vD`. It is behind everything, however far away that is. */
export function dome(fragmentShader: string, uniforms: Record<string, THREE.IUniform> = {}): THREE.Mesh {
  const mesh = new THREE.Mesh(new THREE.SphereGeometry(1500, 32, 16), new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false, uniforms, fragmentShader,
    vertexShader: 'varying vec3 vD; void main(){ vD = normalize(position); gl_Position = (projectionMatrix * modelViewMatrix * vec4(position, 1.0)).xyww; }',
  }));
  mesh.renderOrder = ORDER.sky;
  return mesh;
}
