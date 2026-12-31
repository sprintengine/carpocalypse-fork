/** What the co-driver of a rally says about the road ahead: the next bend, how fast it is, and the one after it. */
import { notesOf, type Note } from './sim/notes';
import type { Racer } from './sim/race';
import type { Track } from './sim/track';
import { TEXT } from './text';

const WORDS = TEXT.codriver;
/** People see a bend so many seconds before it, but at least so many metres before. */
const AHEAD = { seconds: 4.5, metres: 60 };
/** The distance is in steps of so many metres, because nobody can read more in a bend. */
const STEP = 10;

/** The arrow of a note. It turns as far as the road does, and a slow bend turns in less room. */
export function arrow({ side, speed, turn }: Pick<Note, 'side' | 'speed' | 'turn'>): string {
  const head = (x: number, y: number, way: number): string => {
    const at = (forward: number, across: number): string => `${(x + Math.sin(way) * forward + Math.cos(way) * across).toFixed(1)} ${(y - Math.cos(way) * forward + Math.sin(way) * across).toFixed(1)}`;
    return `<path d="M${at(-1, -8)}L${at(9, 0)}L${at(-1, 8)}z" />`;
  };
  if (!side) return '<svg viewBox="0 0 48 48" aria-hidden="true"><path class="way" d="M5 40L22 26" /><path class="way" d="M28 12q8-3 11 6" /><path d="M31 18l9 10 4-13z" /></svg>';
  const angle = Math.min(Math.PI, Math.max(0.5, turn));
  const r = 7 + speed * 2.2;
  // The way in is straight, and then comes a piece of a circle.
  const [x, y] = [r * (1 - Math.cos(angle)), -r * Math.sin(angle)];
  const [low, high] = [16, Math.min(y, angle > Math.PI / 2 ? -r : y)];
  const [midX, midY] = [24 - (side * x) / 2, 24 - (low + high) / 2];
  const [ex, ey] = [midX + side * x, midY + y];
  return `<svg viewBox="0 0 48 48" aria-hidden="true"><path class="way" d="M${midX.toFixed(1)} ${(midY + low).toFixed(1)}V${midY.toFixed(1)}A${r.toFixed(1)} ${r.toFixed(1)} 0 0 ${side > 0 ? 1 : 0} ${ex.toFixed(1)} ${ey.toFixed(1)}" />${head(ex, ey, side * angle)}</svg>`;
}

/** The words below an arrow: what is special about the bend. */
export function words(n: Note): string {
  return [n.side ? (n.speed ? '' : WORDS.hairpin) : WORDS.jump, n.slick !== null && (WORDS.slick[n.slick] ?? WORDS.slippery), n.tightens && WORDS.tightens].filter(Boolean).join(', ');
}

export class CoDriver {
  private readonly notes: Note[];
  private next = 0;
  private said = '';

  constructor(track: Track, private readonly box: HTMLElement) {
    // Only the stages have somebody in the other seat. On the other roads nobody has made notes.
    this.notes = track.map.only === 'rally' ? notesOf(track) : [];
    box.replaceChildren();
    box.hidden = !this.notes.length;
  }

  tick(me: Racer): void {
    const { notes } = this;
    if (!notes.length) return;
    // Somebody who was put back on the road needs an earlier note again.
    while (this.next > 0 && notes[this.next - 1].to > me.s) this.next--;
    while (this.next < notes.length && notes[this.next].to <= me.s) this.next++;
    const n = notes[this.next];
    const far = n ? n.from - me.s : Infinity;
    const shown = me.finishedAt === null && far < Math.max(AHEAD.metres, me.vehicle.speed * AHEAD.seconds);
    const left = Math.max(0, Math.ceil(far / STEP) * STEP);
    const key = shown ? `${this.next} ${left}` : '';
    if (key === this.said) return;
    this.said = key;
    this.box.innerHTML = shown ? this.sign(n, left) + (notes[this.next + 1] ? this.sign(notes[this.next + 1], null) : '') : '';
  }

  private sign(n: Note, left: number | null): string {
    const kind = n.side ? (n.speed < 2 ? 'slow' : n.speed < 4 ? 'middle' : 'fast') : 'jump';
    const more = left === null ? '' : `<span>${left ? WORDS.metres(left) : ''}</span>`;
    const note = words(n);
    return `<div class="${kind}${n.slick === null ? '' : ' slick'}">${arrow(n)}<b>${n.side ? n.speed || '' : ''}</b>${more}${note ? `<small>${note}</small>` : ''}</div>`;
  }
}
