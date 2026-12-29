import * as THREE from 'three';
import { clear, onMain, ZONE } from '../sim/maps/scrapyard';
import { PORTAL, SHELTER } from '../sim/maps/scraps';
import type { Prop } from '../sim/props';
import { mat, type XYZ } from './kit';
import { bar, made } from './scrap';
import { GREEN } from './scrapland';
import { join } from './weld';

/** Where the lamps beside the last straight begin, and how far they are apart, in metres along the main road. */
const LAMPS = { from: 2130, every: 20 };

/** The evacuation zone: a gate and a shelter with green light, lamps that lead there, and a beam that people see from far away. */
export function buildGoal(props: Prop[], floor: number, material: THREE.Material, phone: boolean): { add: THREE.Object3D[]; glow: THREE.Object3D[]; tick: (t: number) => void } {
  const find = (kind: string): Prop => props.find((p) => p.kind === kind)!;
  const [solid, light]: THREE.BufferGeometry[][] = [[], []];
  const stand = (p: Prop): THREE.Matrix4 => mat([p.x, floor, p.z], [0, p.yaw, 0]);
  const box = (on: THREE.Matrix4, size: XYZ, at: XYZ, skin: 'paint' | 'stripes' | 'bare', colour?: string): void => void solid.push(made(new THREE.BoxGeometry(...size).translate(...at).applyMatrix4(on), skin, colour));
  const lamp = (on: THREE.Matrix4, size: XYZ, at: XYZ): void => void light.push(new THREE.BoxGeometry(...size).translate(...at).applyMatrix4(on));

  const gate = stand(find('portal'));
  const { half, high, thick } = PORTAL;
  for (const side of [-1, 1]) {
    box(gate, [thick * 2, high + 1.6, thick * 2], [side * half, (high - 1.6) / 2, 0], 'paint', '#7d4a2a');
    lamp(gate, [0.3, high - 1.4, 0.3], [side * (half - thick - 0.05), high / 2, -thick]);
  }
  box(gate, [half * 2 + 2.6, 1.7, 1.4], [0, high + 0.7, 0], 'paint', '#7d4a2a');
  lamp(gate, [half * 2 - 1, 0.55, 0.2], [0, high + 0.7, -0.76]);

  // The shelter is a dark hall with a wide door, and all the light is behind it.
  const hall = stand(find('shelter'));
  const { half: w, high: h, thick: d } = SHELTER;
  const door = { half: 10, high: 9.5 };
  for (const side of [-1, 1]) box(hall, [w - door.half, h + 1.6, d * 2], [(side * (w + door.half)) / 2, (h - 1.6) / 2, 0], 'paint', '#6d5a4a');
  box(hall, [door.half * 2, h - door.high, d * 2], [0, (h + door.high) / 2, 0], 'paint', '#6d5a4a');
  for (const side of [-1, 1]) box(hall, [0.9, door.high, 0.4], [side * (door.half + 0.45), door.high / 2, -d], 'stripes');
  const inside = new THREE.Mesh(new THREE.PlaneGeometry(door.half * 2, door.high + 0.6).rotateY(Math.PI).translate(0, door.high / 2 - 0.3, -d + 1.4).applyMatrix4(hall), new THREE.ShaderMaterial({
    vertexShader: 'varying vec2 vU; void main(){ vU = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: /* glsl */ `varying vec2 vU;
      void main(){
        float x = abs(vU.x - 0.5) * 2.0, slats = 0.86 + 0.14 * step(0.12, fract(vU.y * 14.0));
        vec3 c = mix(vec3(0.62, 1.0, 0.72), vec3(0.02, 0.62, 0.22), smoothstep(0.0, 1.0, length(vec2(x, vU.y * 0.9))));
        gl_FragColor = vec4(c * slats * 1.15, 1.0);
        #include <colorspace_fragment>
      }`,
  }));

  for (let s = LAMPS.from; s < ZONE.s + 50; s += LAMPS.every) {
    const p = onMain(s);
    for (const side of [-1, 1]) {
      const [x, z] = [p.x - p.tz * side * 10.4, p.z + p.tx * side * 10.4];
      if (clear(x, z) < 0.8) continue;
      solid.push(bar([x, floor - 0.6, z], [x, floor + 1.9, z], 0.2, '#4a2c1c'));
      light.push(new THREE.BoxGeometry(0.42, 0.5, 0.42).translate(x, floor + 2.1, z));
    }
  }

  // A shaft of light stands on the zone. It is wide enough to be seen over the heaps from the other end of the city.
  const beam = new THREE.Mesh(new THREE.CylinderGeometry(7, 5, 130, phone ? 16 : 28, 1, true).translate(0, 65, 0), new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, uniforms: { uT: { value: 0 } },
    vertexShader: 'varying vec2 vU; varying vec3 vN, vV; void main(){ vU = uv; vec4 p = modelViewMatrix * vec4(position, 1.0); vN = normalMatrix * normal; vV = p.xyz; gl_Position = projectionMatrix * p; }',
    fragmentShader: /* glsl */ `varying vec2 vU; varying vec3 vN, vV; uniform float uT;
      void main(){
        // It is thick in its middle, and fades out at its edges, at the top, and right in front of the camera.
        float edge = pow(abs(dot(normalize(vN), normalize(vV))), 1.6);
        float a = edge * pow(max(1.0 - vU.y, 0.0), 1.5) * (0.80 + 0.20 * sin(uT * 2.2)) * smoothstep(14.0, 60.0, length(vV));
        gl_FragColor = vec4(vec3(0.05, 1.0, 0.36) * a * 0.55, 1.0);
      }`,
  }));
  const zone = onMain(ZONE.s);
  beam.position.set(zone.x, floor, zone.z);
  beam.renderOrder = 3;

  const iron = new THREE.Mesh(join(solid), material);
  iron.castShadow = iron.receiveShadow = true;
  const lamps = new THREE.Mesh(join(light), new THREE.MeshBasicMaterial({ color: GREEN, toneMapped: false }));
  for (const mesh of [iron, inside, lamps, beam]) {
    mesh.updateMatrix();
    mesh.matrixAutoUpdate = false;
  }
  return { add: [iron, inside, lamps, beam], glow: [beam], tick: (t) => ((beam.material as THREE.ShaderMaterial).uniforms.uT.value = t) };
}
