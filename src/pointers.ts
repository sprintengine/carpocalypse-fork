import * as THREE from 'three';
import { screenNow } from './screen';
import type { V3 } from './sim/vec';
import { TEXT } from './text';

const set = (e: Element, text: string): void => {
  if (e.textContent !== text) e.textContent = text;
};

/** Signs on the picture that point at something: from right above it, or from the edge of the screen when it is out of sight. */
export class Pointers {
  readonly all: { e: HTMLElement; arrow: HTMLElement; far: HTMLElement; /** Where it is on the screen, in pixels from the left and from the top. */ x: number; y: number }[];
  private readonly at = new THREE.Vector3();

  /** There is one for each of the `icons`. */
  constructor(icons: string[]) {
    this.all = icons.map((icon) => {
      const e = document.createElement('div');
      e.innerHTML = `<i></i>${icon}<span></span>`;
      return { e, arrow: e.children[0] as HTMLElement, far: e.children[2] as HTMLElement, x: 0, y: 0 };
    });
    document.querySelector('#tags')!.replaceChildren(...this.all.map((p) => p.e));
  }

  dispose(): void {
    document.querySelector('#tags')!.replaceChildren();
  }

  /** Points at `to`, `lift` metres above the height `y`, for somebody who is at `me`. An endless `lift` hides the sign. `edge` is how far to the side it can go, where 1 is the edge of the screen. The sign says how far away the place is, or `words`. It says whether the place is out of sight. */
  point(i: number, me: V3, to: { x: number; y?: number; z: number }, lift: number, camera: THREE.PerspectiveCamera, edge = 0.92, y = to.y ?? 0, words?: string): boolean {
    const { e, arrow, far } = this.all[i];
    e.hidden = lift === Infinity;
    if (e.hidden) return false;
    const metres = Math.hypot(to.x - me.x, to.z - me.z);
    set(far, words ?? (metres > 25 ? TEXT.race.metres(Math.round(metres / 5) * 5) : ''));
    this.at.set(to.x, y + lift, to.z).applyMatrix4(camera.matrixWorldInverse);
    const behind = this.at.z > -1;
    if (behind) this.at.z = -1;
    this.at.applyMatrix4(camera.projectionMatrix);
    if (behind) this.at.y = Math.min(this.at.y, -1);
    const off = behind || Math.abs(this.at.x) > edge + 0.04 || this.at.y > 0.8 || this.at.y < -0.8;
    e.classList.toggle('off', off);
    if (off) {
      // The score and the map are at the top.
      const over = Math.max(Math.abs(this.at.x) / edge, this.at.y / 0.15, -this.at.y / 0.5);
      arrow.style.rotate = `${Math.atan2(-this.at.y * screenNow.high, this.at.x * screenNow.wide)}rad`;
      this.at.multiplyScalar(1 / over);
    }
    this.all[i].x = (this.at.x * 0.5 + 0.5) * screenNow.wide;
    this.all[i].y = (0.5 - this.at.y * 0.5) * screenNow.high;
    e.style.translate = `calc(${this.all[i].x.toFixed(1)}px - 50%) calc(${this.all[i].y.toFixed(1)}px - 50%)`;
    return off;
  }
}
