import { screenNow } from './screen';

/** Pictures from real races, for the starting screen. Each one is there twice, large and small. */
const FILES = import.meta.glob<string>('./assets/shots/*.webp', { eager: true, query: '?url', import: 'default' });
const NAMES = [...new Set(Object.keys(FILES).map((f) => /([a-z]+)(-small)?\.webp$/.exec(f)?.[1] ?? ''))];
/** How long each of them stays, in milliseconds. */
const STAYS = 8000;

/** Puts them in another order. The first one is never `last`, so nobody sees the same one twice in a row. */
export function shuffled<T>(all: readonly T[], last?: T, dice = Math.random): T[] {
  const out = [...all];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(dice() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  if (out.length > 1 && out[0] === last) out.push(out.shift()!);
  return out;
}

/** The size that fits this screen. A phone has more pixels than anybody can see from where they hold it. */
export const sizeFor = (wide: number, sharp: number): '' | '-small' => (wide * Math.min(sharp, 1.5) > 1300 ? '' : '-small');

/** Goes through the pictures behind the starting screen. The next one is only loaded shortly before it comes. */
export class Shots {
  private readonly box = document.querySelector<HTMLElement>('#shots')!;
  private left: string[] = [];
  private last: string | undefined;

  constructor(private readonly calm: boolean) {
    void this.next();
  }

  private async next(): Promise<void> {
    // Nobody sees it, for example during a race.
    if (document.hidden || (this.last && !this.box.offsetWidth)) return this.later();
    if (!this.left.length) this.left = shuffled(NAMES, this.last);
    const name = this.left.shift();
    if (!name) return;
    const img = new Image();
    img.alt = '';
    if (!this.last) img.fetchPriority = 'high';
    img.src = FILES[`./assets/shots/${name}${sizeFor(Math.max(screenNow.wide, screenNow.high), devicePixelRatio)}.webp`];
    try {
      await img.decode();
    } catch {
      // The connection may be gone for a moment. The one before stays until another one is there, and without one it tries the next at once.
      return this.later(this.last ? STAYS : 500);
    }
    this.last = name;
    const old = [...this.box.children];
    this.box.append(img);
    // The new one fades in over the old one, which can go once nobody sees it any more.
    void img.animate([{ opacity: 0 }, { opacity: 1 }], { duration: old.length && !this.calm ? 1400 : 300, easing: 'ease-in-out' }).finished.then(() => old.forEach((o) => o.remove()), () => {});
    // Whoever asks for less movement keeps the first one.
    if (!this.calm) this.later();
  }

  private later(ms = STAYS): void {
    setTimeout(() => void this.next(), ms);
  }
}
