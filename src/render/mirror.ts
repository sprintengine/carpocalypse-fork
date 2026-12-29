import * as THREE from 'three';
import { WATER_Y, type Track } from '../sim/track';

/** A picture of the world upside down, which the river shows on its surface. It is drawn only while the river is in view. */
export class Mirror {
  /** The slower machines do without it. */
  on = true;
  /** For the water: the picture, how to find a place in it, and whether it is fresh. */
  readonly uniforms = { uMirror: { value: null as THREE.Texture | null }, uMirrorAt: { value: new THREE.Matrix4() }, uMirrorOn: { value: 0 } };
  private readonly target = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType });
  private readonly eye = new THREE.PerspectiveCamera();
  private readonly flip = new THREE.Matrix4().makeScale(1, -1, 1).setPosition(0, WATER_Y * 2, 0);
  private readonly spots: THREE.Vector3[];
  private readonly size = new THREE.Vector2();
  private readonly cone = new THREE.Frustum();
  private seen = 0;

  /** `river` is the middle of it. `hidden` are the things that are too small to matter in the water, and the water itself. */
  constructor(private readonly track: Track, river: { x: number; z: number }[], private readonly hidden: THREE.Object3D[]) {
    this.uniforms.uMirror.value = this.target.texture;
    this.spots = river.filter((_, i) => i % 4 === 0).map((p) => new THREE.Vector3(p.x, WATER_Y + 0.4, p.z));
  }

  /** Whether any part of the river is near, on the screen, and not behind a hill. */
  private visible(camera: THREE.PerspectiveCamera): boolean {
    this.cone.setFromProjectionMatrix(this.eye.projectionMatrix.copy(camera.projectionMatrix).multiply(camera.matrixWorldInverse));
    const from = camera.position;
    return this.spots.some((p) => {
      const far = from.distanceTo(p);
      if (far > 190) return false;
      if (far < 30) return true;
      // The river is about 20 metres wide, so its banks can show when its middle does not.
      if (!this.cone.intersectsSphere(new THREE.Sphere(p, 14))) return false;
      for (let t = 0.1; t < 0.9; t += 6 / far) {
        if (this.track.heightAt(from.x + (p.x - from.x) * t, from.z + (p.z - from.z) * t) > from.y + (p.y - from.y) * t + 1.5) return false;
      }
      return true;
    });
  }

  /** `size` is that of the picture that the river is in. */
  draw(renderer: THREE.WebGLRenderer, scene: THREE.Scene, camera: THREE.PerspectiveCamera, size: { width: number; height: number }): void {
    camera.updateMatrixWorld();
    // It stays on a little longer, so that it does not flicker at the edge of a hill.
    this.seen = this.on && camera.position.y > WATER_Y + 0.1 ? (this.visible(camera) ? 20 : this.seen - 1) : 0;
    this.uniforms.uMirrorOn.value = this.seen > 0 ? 1 : 0;
    if (this.seen <= 0) return;
    this.size.set(size.width, size.height).multiplyScalar(0.5).floor();
    if (this.target.width !== this.size.x || this.target.height !== this.size.y) this.target.setSize(this.size.x, this.size.y);

    // The eye goes below the water. A mirrored eye would turn every shape inside out, so its picture is turned upside down as well.
    const { eye } = this;
    eye.matrixAutoUpdate = false;
    eye.matrix.multiplyMatrices(this.flip, camera.matrixWorld).multiply(new THREE.Matrix4().makeScale(1, -1, 1));
    eye.matrix.decompose(eye.position, eye.quaternion, eye.scale);
    eye.updateMatrixWorld(true);
    eye.far = camera.far;
    const m = eye.projectionMatrix.copy(camera.projectionMatrix);
    m.elements[9] *= -1;
    this.uniforms.uMirrorAt.value.set(0.5, 0, 0, 0.5, 0, 0.5, 0, 0.5, 0, 0, 0.5, 0.5, 0, 0, 0, 1).multiply(m).multiply(eye.matrixWorldInverse);
    // Cut off everything below the water, by laying the near plane along its surface.
    const p = new THREE.Plane(new THREE.Vector3(0, 1, 0), -WATER_Y + 0.05).applyMatrix4(eye.matrixWorldInverse);
    const cut = new THREE.Vector4(p.normal.x, p.normal.y, p.normal.z, p.constant);
    const e = m.elements;
    const q = new THREE.Vector4((Math.sign(cut.x) + e[8]) / e[0], (Math.sign(cut.y) + e[9]) / e[5], -1, (1 + e[10]) / e[14]);
    cut.multiplyScalar(2 / cut.dot(q));
    [e[2], e[6], e[10], e[14]] = [cut.x, cut.y, cut.z + 1, cut.w];
    eye.projectionMatrixInverse.copy(m).invert();

    const was = this.hidden.map((o) => o.visible);
    for (const o of this.hidden) o.visible = false;
    const { autoUpdate } = renderer.shadowMap;
    // The shadows are the ones from the last frame, which is close enough for moving water.
    renderer.shadowMap.autoUpdate = false;
    renderer.setRenderTarget(this.target);
    renderer.clear();
    renderer.render(scene, eye);
    renderer.setRenderTarget(null);
    renderer.shadowMap.autoUpdate = autoUpdate;
    this.hidden.forEach((o, i) => (o.visible = was[i]));
  }

  dispose(): void {
    this.target.dispose();
  }
}
