import * as THREE from 'three';

/** Darkens the ground under a vehicle, where the sun's shadow alone leaves it looking as if it floats. */
export const underneath = new THREE.MeshBasicMaterial({ transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -40, color: '#1c0d08' });
{
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const g = c.getContext('2d')!;
  const fade = g.createRadialGradient(32, 32, 4, 32, 32, 32);
  fade.addColorStop(0, 'rgb(255 255 255 / .8)');
  fade.addColorStop(0.55, 'rgb(255 255 255 / .55)');
  fade.addColorStop(1, 'rgb(255 255 255 / 0)');
  g.fillStyle = fade;
  g.fillRect(0, 0, 64, 64);
  underneath.map = new THREE.CanvasTexture(c);
}
export const flat = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
