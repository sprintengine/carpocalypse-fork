import type * as THREE from 'three';
import { Pointers } from './pointers';
import type { Kind } from './sim/arena';
import { BOX } from './sim/cranes';
import type { Race } from './sim/race';

export const $ = <T extends HTMLElement>(q: string): T => document.querySelector<T>(q)!;
export const svg = (path: string): string => `<svg viewBox="0 0 48 48" aria-hidden="true">${path}</svg>`;
export function set(e: Element, text: string): void {
  if (e.textContent !== text) e.textContent = text;
}
export const write = (q: string, text: string): void => set($(q), text);
/** Seconds as minutes and seconds. */
export const minutes = (s: number): string => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;

/** The time of a race. The tenths are rounded first, or 59.96 seconds would read as 60.0. */
export const clock = (t: number): string => {
  const tenths = Math.round(t * 10);
  return `${Math.floor(tenths / 600)}:${((tenths % 600) / 10).toFixed(1).padStart(4, '0')}`;
};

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

/** Says in words what each of those pictures means. */
export function legend(heads: HTMLElement[]): HTMLElement {
  return row('legend', ...heads.map((h) => {
    const s = document.createElement('span');
    s.innerHTML = h.innerHTML;
    s.append(h.title);
    return s;
  }));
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

/** What every game on an arena shows on top of the picture: a small map, and arrows to what matters. */
export abstract class ArenaHud {
  private readonly pointers: Pointers;
  private readonly field: HTMLCanvasElement;

  /** `kind` is the class of the page meanwhile, and there is an arrow for each of the `icons`. */
  constructor(protected readonly race: Race, protected readonly mine: number, protected readonly nameOf: (id: number) => string, private readonly kind: string, icons: string[]) {
    document.body.classList.add('arena', kind);
    this.pointers = new Pointers(icons);
    this.field = this.paint();
  }

  protected get points(): Pointers['all'] {
    return this.pointers.all;
  }

  dispose(): void {
    document.body.classList.remove('arena', this.kind);
    this.pointers.dispose();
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
    // What the cranes move is drawn in every frame, so it is left out here.
    const kindAt = (x: number, z: number): Kind => (arena.cranes ? arena.kind(x, z) : nav.kindAt(x, z));
    const sand = { ...hot, open: '#d6ab6c', ramp: '#8a5a34' };
    // Nothing burns there, so the hole under a jump is only dark.
    const red = { ...sand, open: '#d98a52', ramp: '#f0cd9a', gap: '#5e2f1e' };
    const dock = { ...hot, open: '#6f7768', ramp: '#e0a326', lava: '#123a33' };
    const colours = arena.look === 'harbour' ? dock : !arena.look ? hot : arena.look === 'ice' ? cold : arena.look === 'gulch' ? red : sand;
    for (let i = 0; i < e.width; i += 2) {
      for (let j = 0; j < e.height; j += 2) {
        const colour = colours[kindAt((i / e.width - 0.5) * 2 * halfX, (j / e.height - 0.5) * 2 * halfZ)];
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
    const size = width / 2 / halfX;
    const [x, y] = [(p: { x: number }): number => left + width / 2 + p.x * size, (p: { z: number }): number => top + height / 2 + p.z * size];
    for (const box of this.race.dock?.now ?? []) {
      const put = (at: { x: number; z: number; yaw: number }, colour: string): void => {
        pen.save();
        pen.translate(x(at), y(at));
        pen.rotate(-at.yaw);
        pen.fillStyle = colour;
        pen.fillRect(-BOX.long * size, -1.5, BOX.long * 2 * size, 3);
        pen.restore();
      };
      // Red is where it will come down.
      if (box.warns) put({ ...box.to, yaw: box.to.turned ? Math.PI / 2 : 0 }, '#ff3b1c');
      put(box, '#ffd21f');
    }
    return { x, y };
  }

  /** How far to the side an arrow can go, where 1 is the edge of the screen. */
  protected get edge(): number {
    return 0.92;
  }

  /** Points at something: from right above it, or from the edge of the screen when it is out of sight. Says whether it is. */
  protected point(i: number, to: { x: number; y?: number; z: number }, lift: number, camera: THREE.PerspectiveCamera, y = to.y ?? 0): boolean {
    return this.pointers.point(i, this.race.racers[this.mine].vehicle.pos, to, lift, camera, this.edge, y);
  }
}
