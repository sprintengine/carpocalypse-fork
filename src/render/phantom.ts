import * as THREE from 'three';
import type { VehicleModel } from './models';
import { bends, type Bend } from './real/bend';
import { keepWarm } from './warm';

/** The light that a ghost is made of, at its edges and inside, in the colours of the screen. */
const [EDGE, CORE] = ['vec3(0.62, 0.95, 1.0)', 'vec3(0.05, 0.42, 0.62)'];
/** Closer to the camera than the first distance nobody sees it, so that it never hides the road, and beyond the second one it is all there. In metres. */
const [NEAR, WHOLE] = [3, 9];

/** A ghost has one colour wherever people see it from afar, as on the small map. */
export const PALE = '#8feaff';

/** People see through it, and mostly its edges. The bodywork of the realistic look only gets its place from its own shader, so there it needs `bend`. */
function light(bend?: Bend): THREE.MeshLambertMaterial {
  const m = new THREE.MeshLambertMaterial({ transparent: true, depthWrite: false, fog: false, toneMapped: false });
  m.customProgramCacheKey = () => `phantom${!!bend}`;
  m.onBeforeCompile = (s) => {
    if (bend) bends(s, bend, '0.0');
    s.fragmentShader = s.fragmentShader.replace('#include <opaque_fragment>', /* glsl */ `
      float brim = 1.0 - abs(dot(normal, normalize(vViewPosition)));
      outgoingLight = mix(${CORE}, ${EDGE}, brim * brim);
      diffuseColor.a = (0.3 + 0.65 * brim * brim) * smoothstep(${NEAR.toFixed(1)}, ${WHOLE.toFixed(1)}, length(vViewPosition));
      #include <opaque_fragment>`);
  };
  return m;
}
/** What lies nearest to the camera is all that shows, or the engine and the seats would shine through as well. This finds out what that is, before the light is drawn. */
function outside(bend?: Bend): THREE.MeshLambertMaterial {
  const m = new THREE.MeshLambertMaterial({ transparent: true, colorWrite: false });
  m.customProgramCacheKey = () => `phantomdepth${!!bend}`;
  if (bend) m.onBeforeCompile = (s) => bends(s, bend, '0.0');
  return m;
}
const [plain, first] = [light(), outside()];
keepWarm([plain, first]);

/** Turns a vehicle, with whoever sits on it, into a ghost made of light. */
export function haunted({ root, real }: VehicleModel): void {
  const soft = real && [light(real.bend), outside(real.bend)];
  const all: THREE.Mesh[] = [];
  root.traverse((o) => void (o instanceof THREE.Mesh && all.push(o)));
  for (const o of all) {
    const [lit, dark] = soft && o.geometry.hasAttribute('aI') ? soft : [plain, first];
    o.castShadow = o.receiveShadow = false;
    const before = o.clone(false);
    before.position.set(0, 0, 0);
    before.quaternion.identity();
    before.scale.set(1, 1, 1);
    before.renderOrder = -1;
    before.visible = true;
    before.material = dark;
    o.material = lit;
    o.add(before);
  }
}
