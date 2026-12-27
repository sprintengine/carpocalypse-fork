import * as THREE from 'three';

/** What goes over nothing but itself is drawn first, then the ground, and then the sky. So nobody works out ground or sky that something else covers. */
export const ORDER = { ground: 1, sky: 2 };

/** The inside of a huge ball around the camera. `fragmentShader` gets the way that it looks in `vD`. It is behind everything, however far away that is. */
export function dome(fragmentShader: string, uniforms: Record<string, THREE.IUniform> = {}): THREE.Mesh {
  const mesh = new THREE.Mesh(new THREE.SphereGeometry(1500, 32, 16), new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false, uniforms, fragmentShader,
    vertexShader: 'varying vec3 vD; void main(){ vD = normalize(position); gl_Position = (projectionMatrix * modelViewMatrix * vec4(position, 1.0)).xyww; }',
  }));
  mesh.renderOrder = ORDER.sky;
  return mesh;
}
