import * as THREE from 'three';
import { screenNow } from './screen';
import type { Race } from './sim/race';

export const $ = <T extends HTMLElement>(q: string): T => document.querySelector<T>(q)!;
export const svg = (path: string): string => `<svg viewBox="0 0 48 48" aria-hidden="true">${path}</svg>`;
export function set(e: Element, text: string): void {
  if (e.textContent !== text) e.textContent = text;
}
export const write = (q: string, text: string): void => set($(q), text);
/** Seconds as minutes and seconds. */
export const minutes = (s: number): string => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;

/** A line of the list on the screen after a match. */
export function row(kind: string, ...cells: (string | HTMLElement)[]): HTMLElement {
  const li = document.createElement('li');
  li.className = kind;
  li.append(...cells.map((c) => {
    if (typeof c !== 'string') return c;
    const s = document.createElement('span');
    s.textContent = c;
    return s;
  }));
  return li;
}
/** A picture at the top of a column of that list. */
export function icon(html: string, label: string): HTMLElement {
  const s = document.createElement('span');
  s.innerHTML = html;
  s.role = 'img';
  s.ariaLabel = s.title = label;
  return s;
}

/** Somebody on the small map: an arrow for this player, and a dot for everybody else. */
export function arrow(pen: CanvasRenderingContext2D, x: number, y: number, fwd: { x: number; z: number }, own: boolean, colour: string, edge = own ? '#1c1c20' : '#fff'): void {
  pen.save();
  pen.translate(x, y);
  pen.rotate(Math.atan2(fwd.z, fwd.x));
  pen.beginPath();
  if (own) {
    pen.moveTo(12, 0);
    pen.lineTo(-8, 8);
    pen.lineTo(-4, 0);
    pen.lineTo(-8, -8);
    pen.closePath();
  } else pen.arc(0, 0, 5, 0, 7);
  pen.fillStyle = colour;
  pen.fill();
  pen.lineWidth = own ? 3 : 2;
  pen.strokeStyle = edge;
  pen.stroke();
  pen.restore();
}

/** What every game on an arena shows on top of the picture: a small map, arrows to what matters, and news. */
export abstract class ArenaHud {
  protected readonly points: { e: HTMLElement; arrow: HTMLElement; far: HTMLElement }[];
  private readonly field: HTMLCanvasElement;
  private readonly at = new THREE.Vector3();

  /** `kind` is the class of the page meanwhile, and there is an arrow for each of the `icons`. */
  constructor(protected readonly race: Race, protected readonly mine: number, protected readonly nameOf: (id: number) => string, private readonly kind: string, icons: string[]) {
    document.body.classList.add('arena', kind);
    this.points = icons.map((icon) => {
      const e = document.createElement('div');
      e.innerHTML = `<i></i>${icon}<span></span>`;
      return { e, arrow: e.children[0] as HTMLElement, far: e.children[2] as HTMLElement };
    });
    $('#tags').replaceChildren(...this.points.map((p) => p.e));
    this.field = this.paint();
  }

  dispose(): void {
    document.body.classList.remove('arena', this.kind);
    $('#tags').replaceChildren();
    $('#told').textContent = '';
  }

  /** Draws the small map. */
  abstract map(pen: CanvasRenderingContext2D): void;
  /** Call this once per frame, after the camera has moved. */
  abstract draw(camera: THREE.PerspectiveCamera): void;
  /** What stands in big letters once the match is over. */
  abstract get result(): string;
  /** Fills the list on the screen after a match. */
  abstract results(list: HTMLElement): void;

  /** The land as it looks on the small map. It never changes, so it is drawn only once. */
  private paint(): HTMLCanvasElement {
    const { halfX, halfZ } = this.race.track.world;
    const e = document.createElement('canvas');
    [e.width, e.height] = [284, Math.round((284 * halfZ) / halfX)];
    const pen = e.getContext('2d')!;
    const hot = { open: '#7d655b', ramp: '#e8d8b0', lava: '#ff6a1c', gap: '#ff6a1c', flood: '#c78a5a', bridge: '#e8d8b0', cave: '#4d3d38', ice: '', wall: '' };
    const cold = { ...hot, open: '#a9bccf', ramp: '#c9804e', lava: '#12395a', gap: '#12395a', cave: '#3f9fc4', ice: '#6cc3dc' };
    const { arena, nav } = this.race.contest!;
    const sand = { ...hot, open: '#d6ab6c', ramp: '#8a5a34' };
    // Nothing burns there, so the hole under a jump is only dark.
    const red = { ...sand, open: '#d98a52', ramp: '#f0cd9a', gap: '#5e2f1e' };
    const colours = !arena.look ? hot : arena.look === 'ice' ? cold : arena.look === 'gulch' ? red : sand;
    for (let i = 0; i < e.width; i += 2) {
      for (let j = 0; j < e.height; j += 2) {
        const colour = colours[nav.kindAt((i / e.width - 0.5) * 2 * halfX, (j / e.height - 0.5) * 2 * halfZ)];
        if (!colour) continue;
        pen.fillStyle = colour;
        pen.fillRect(i, j, 2, 2);
      }
    }
    return e;
  }

  /** Draws the land on the small map, and says where things go on it. */
  protected land(pen: CanvasRenderingContext2D): Record<'x' | 'y', (p: { x: number; z: number }) => number> {
    const { halfX } = this.race.track.world;
    const { width, height } = this.field;
    const [left, top] = [8, (220 - height) / 2];
    pen.clearRect(0, 0, 300, 220);
    pen.globalAlpha = 0.8;
    pen.drawImage(this.field, left, top);
    pen.globalAlpha = 1;
    return { x: (p) => left + width / 2 + (p.x / halfX) * (width / 2), y: (p) => top + height / 2 + (p.z / halfX) * (width / 2) };
  }

  /** How far to the side an arrow can go, where 1 is the edge of the screen. */
  protected get edge(): number {
    return 0.92;
  }

  /** Points at something: from right above it, or from the edge of the screen when it is out of sight. Says whether it is. */
  protected point(i: number, to: { x: number; y?: number; z: number }, lift: number, camera: THREE.PerspectiveCamera, y = to.y ?? 0): boolean {
    const { e, arrow, far } = this.points[i];
    e.hidden = lift === Infinity;
    if (e.hidden) return false;
    const me = this.race.racers[this.mine].vehicle.pos;
    const metres = Math.hypot(to.x - me.x, to.z - me.z);
    set(far, metres > 25 ? `${Math.round(metres / 5) * 5} m` : '');
    this.at.set(to.x, y + lift, to.z).applyMatrix4(camera.matrixWorldInverse);
    const behind = this.at.z > -1;
    if (behind) this.at.z = -1;
    this.at.applyMatrix4(camera.projectionMatrix);
    if (behind) this.at.y = Math.min(this.at.y, -1);
    const { edge } = this;
    const off = behind || Math.abs(this.at.x) > edge + 0.04 || this.at.y > 0.8 || this.at.y < -0.8;
    e.classList.toggle('off', off);
    if (off) {
      // The score and the map are at the top.
      const over = Math.max(Math.abs(this.at.x) / edge, this.at.y / 0.15, -this.at.y / 0.5);
      arrow.style.rotate = `${Math.atan2(-this.at.y * screenNow.high, this.at.x * screenNow.wide)}rad`;
      this.at.multiplyScalar(1 / over);
    }
    e.style.translate = `calc(${((this.at.x * 0.5 + 0.5) * screenNow.wide).toFixed(1)}px - 50%) calc(${((0.5 - this.at.y * 0.5) * screenNow.high).toFixed(1)}px - 50%)`;
    return off;
  }

  /** Says something in the middle of the screen for a few seconds. `loud` is for what this player should not miss. */
  tell(text: string, good: boolean, loud = false, stays = 3200): void {
    const e = $('#told');
    e.textContent = text;
    e.className = `${good ? 'good' : 'bad'}${loud ? ' loud' : ''}`;
    e.getAnimations().forEach((a) => a.cancel());
    e.animate([{ opacity: 0, translate: '0 -8px' }, { opacity: 1, translate: '0 0', offset: 0.06 }, { opacity: 1, offset: 0.85 }, { opacity: 0 }], { duration: stays });
  }
}
