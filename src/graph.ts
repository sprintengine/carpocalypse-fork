/** Draws one line over time, with a readout under the pointer. */

export interface Dot { /** Where the line is. */ y: number; /** A mark of its own, such as the time of this one race. */ own?: number; /** What the readout says. The first one is large. */ says: string[]; /** What stands under it. */ on: string }
export interface Plot { dots: Dot[]; /** The ends of the scale, from the bottom to the top. */ from: number; to: number; ticks: number[]; says: (y: number) => string; label: string; /** The line goes down in steps, as a record does. */ steps?: boolean }

const SPACE = { top: 14, right: 16, bottom: 26, left: 52 };
const svg = (tag: string, has: Record<string, string | number>): SVGElement => {
  const e = document.createElementNS('http://www.w3.org/2000/svg', tag);
  for (const [k, v] of Object.entries(has)) e.setAttribute(k, String(v));
  return e;
};

/** Round numbers for a scale, about `n` of them. */
export function ticksOf(low: number, high: number, n: number): number[] {
  const rough = (high - low || 1) / n;
  const ten = 10 ** Math.floor(Math.log10(rough));
  const step = ten * ([1, 2, 5, 10].find((m) => m * ten >= rough) ?? 10);
  const ticks: number[] = [];
  for (let t = Math.ceil(low / step) * step; t <= high + step * 1e-6; t += step) ticks.push(Number(t.toFixed(6)));
  return ticks;
}

export class Graph {
  readonly root = document.createElement('div');
  private plot: Plot | null = null;
  private at = -1;
  private places: { x: number; y: number }[] = [];

  constructor() {
    this.root.className = 'graph';
    this.root.tabIndex = 0;
    this.root.role = 'img';
    new ResizeObserver(() => this.draw()).observe(this.root);
    this.root.addEventListener('pointermove', (e) => this.point(this.nearest(e.clientX - this.root.getBoundingClientRect().left)));
    this.root.addEventListener('pointerdown', (e) => this.point(this.nearest(e.clientX - this.root.getBoundingClientRect().left)));
    for (const type of ['pointerleave', 'blur']) this.root.addEventListener(type, () => this.point(-1));
    this.root.addEventListener('focus', () => this.root.matches(':focus-visible') && this.point(this.places.length - 1));
    this.root.addEventListener('keydown', (e) => {
      const way = { ArrowLeft: -1, ArrowRight: 1 }[e.code];
      if (!way || !this.places.length) return;
      e.preventDefault();
      this.point(Math.max(0, Math.min(this.places.length - 1, (this.at < 0 ? this.places.length : this.at) + way)));
    });
  }

  show(plot: Plot): void {
    this.plot = plot;
    this.at = -1;
    this.root.ariaLabel = plot.label;
    this.draw();
  }

  private nearest(x: number): number {
    let best = -1;
    this.places.forEach((p, i) => {
      if (best < 0 || Math.abs(p.x - x) < Math.abs(this.places[best].x - x)) best = i;
    });
    return best;
  }

  private draw(): void {
    const { plot, root } = this;
    const [w, h] = [root.clientWidth, root.clientHeight];
    if (!plot || !w || !h) return;
    const { dots, from, to, ticks, says } = plot;
    const [x0, x1, y0, y1] = [SPACE.left, w - SPACE.right, h - SPACE.bottom, SPACE.top];
    const px = (i: number): number => (dots.length < 2 ? (x0 + x1) / 2 : x0 + ((x1 - x0) * i) / (dots.length - 1));
    const py = (y: number): number => y0 + ((y1 - y0) * (y - from)) / (to - from || 1);
    const s = svg('svg', { width: w, height: h, 'aria-hidden': 'true' });
    for (const t of ticks) {
      s.append(svg('line', { class: 'grid', x1: x0, x2: x1, y1: py(t), y2: py(t) }));
      const text = svg('text', { x: x0 - 8, y: py(t), 'text-anchor': 'end', 'dominant-baseline': 'central' });
      text.textContent = says(t);
      s.append(text);
    }
    // As many days under it as there is room for, and none of them twice in a row.
    const many = Math.max(1, Math.min(dots.length, Math.floor((x1 - x0) / 110)));
    let was = '';
    for (let k = 0; k < many; k++) {
      const i = many < 2 ? dots.length - 1 : Math.round((k * (dots.length - 1)) / (many - 1));
      if (dots[i].on === was) continue;
      was = dots[i].on;
      const text = svg('text', { x: px(i), y: h - 6, 'text-anchor': dots.length < 2 ? 'middle' : k === 0 ? 'start' : i === dots.length - 1 ? 'end' : 'middle' });
      text.textContent = was;
      s.append(text);
    }
    this.places = dots.map((d, i) => ({ x: px(i), y: py(d.y) }));
    const line = this.places.map((p, i) => (i === 0 ? `M${p.x} ${p.y}` : plot.steps ? `H${p.x}V${p.y}` : `L${p.x} ${p.y}`)).join('');
    const last = this.places.at(-1)!;
    if (dots.length > 1) s.append(svg('path', { class: 'wash', d: `${line}L${last.x} ${y0}L${x0} ${y0}Z` }), svg('path', { class: 'line', d: line }));
    dots.forEach((d, i) => d.own !== undefined && s.append(svg('circle', { class: 'own', cx: px(i), cy: py(d.own), r: dots.length > 120 ? 2.5 : 4 })));
    s.append(svg('circle', { class: 'end', cx: last.x, cy: last.y, r: 5 }));
    root.replaceChildren(s);
    this.point(this.at);
  }

  private point(i: number): void {
    const { root, plot } = this;
    this.at = i;
    root.querySelectorAll('.hair, .tip, .here').forEach((e) => e.remove());
    const p = this.places[i];
    if (!p || !plot) return;
    const s = root.querySelector('svg')!;
    s.append(svg('line', { class: 'hair', x1: p.x, x2: p.x, y1: SPACE.top, y2: root.clientHeight - SPACE.bottom }), svg('circle', { class: 'here', cx: p.x, cy: p.y, r: 5 }));
    const tip = document.createElement('div');
    tip.className = 'tip';
    tip.append(...plot.dots[i].says.map((t, k) => {
      const e = document.createElement(k ? 'span' : 'b');
      e.textContent = t;
      return e;
    }));
    root.append(tip);
    const left = p.x + 14 + tip.offsetWidth > root.clientWidth ? p.x - 14 - tip.offsetWidth : p.x + 14;
    tip.style.left = `${Math.max(0, left)}px`;
  }
}
