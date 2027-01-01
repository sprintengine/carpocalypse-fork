import { rng } from '../sim/noise';
import type { Sky } from '../sim/weather';

/** How many pixels the picture has. It lies stretched over the whole screen, and ice may be a little soft. */
const [WIDE, HIGH] = [960, 540];
/** How far the ice reaches in from each side, as a part of the height, and from the corners. The middle of the view always stays clear. */
const REACH = { side: 0.13, corner: 0.34 };
/** How strongly it is seen when it is there in full. */
const SEEN = { rain: 0.55, snow: 0.18 };

/** How near a place is to the edge of the screen: 0 where the view is clear, and 1 right at the edge. */
function rim(x: number, y: number): number {
  const [dx, dy] = [Math.min(x, WIDE - x) / HIGH, Math.min(y, HIGH - y) / HIGH];
  // Corners fill up further than sides.
  const d = Math.min(dx, dy) - (REACH.corner - REACH.side) * Math.max(0, 1 - Math.max(dx, dy) / 0.4) * 0.5;
  return Math.min(1, Math.max(0, 1 - d / REACH.side));
}

/** One needle of ice, with smaller ones that leave it on both sides like the parts of a feather. */
function needle(g: CanvasRenderingContext2D, r: () => number, x: number, y: number, way: number, long: number, deep: number): void {
  const step = 5;
  for (let at = 0; at < long; at += step) {
    const left = 1 - at / long;
    const [nx, ny] = [x + Math.cos(way) * step, y + Math.sin(way) * step];
    g.lineWidth = 0.4 + left * (deep ? 0.6 : 1.3);
    g.strokeStyle = `rgb(255 255 255 / ${(0.12 + 0.5 * left) * rim(x, y) ** 0.7})`;
    g.beginPath();
    g.moveTo(x, y);
    g.lineTo(nx, ny);
    g.stroke();
    [x, y] = [nx, ny];
    way += (r() - 0.5) * 0.12;
    if (deep < 2 && at > step) for (const side of [-1, 1]) if (r() < 0.62) needle(g, r, x, y, way + side * (0.95 + r() * 0.15), long * left * (0.2 + r() * 0.22), deep + 1);
  }
}

/**
 * What the weather leaves at the edges of the screen: ice in the snow, and a thin wet haze in the rain. It never moves, because
 * things that move on the screen make some people feel sick. It is one still picture, so showing it costs next to nothing.
 */
export class Rime {
  private readonly picture = document.createElement('canvas');
  private shown = 0;

  constructor(private readonly what: Sky) {
    const { picture } = this;
    picture.id = 'rime';
    [picture.width, picture.height] = [WIDE, HIGH];
    const g = picture.getContext('2d')!;
    const image = g.createImageData(WIDE, HIGH);
    const r = rng(7);
    const colour = what === 'snow' ? [226, 240, 252] : [196, 210, 220];
    for (let y = 0; y < HIGH; y++) for (let x = 0; x < WIDE; x++) {
      const at = rim(x, y);
      if (at) image.data.set([...colour, 255 * at ** 2 * (what === 'snow' ? 0.62 + r() * 0.1 : 0.42)], (y * WIDE + x) * 4);
    }
    g.putImageData(image, 0, 0);
    if (what === 'snow') {
      g.lineCap = 'round';
      for (let i = 0; i < 150; i++) {
        const along = r() * (WIDE + HIGH) * 2;
        const [x, y, way] = along < WIDE ? [along, 0, 1] : along < WIDE * 2 ? [along - WIDE, HIGH, 3] : along < WIDE * 2 + HIGH ? [0, along - WIDE * 2, 0] : [WIDE, along - WIDE * 2 - HIGH, 2];
        needle(g, r, x, y, (way * Math.PI) / 2 + (r() - 0.5) * 1.5, 30 + r() * 80, 0);
      }
    }
    document.querySelector('#hud')!.prepend(picture);
  }

  /** How much of it there is, from 0 to 1. */
  show(much: number): void {
    const to = Math.round(much * SEEN[this.what] * 100) / 100;
    if (to === this.shown) return;
    this.shown = to;
    this.picture.style.opacity = String(to);
  }

  dispose(): void {
    this.picture.remove();
  }
}
