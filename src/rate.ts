const KEY = 'graphics-rate';

/** Shows how many pictures the game draws each second, and how large they are. Players need it to weigh the graphics options. In a race with friends it shows how good the connection is, in place of the size. */
export class Rate {
  private readonly box = document.querySelector<HTMLElement>('#rate')!;
  private count = 0;
  private time = 0;
  private worst = 0;

  constructor() {
    this.box.hidden = localStorage.getItem(KEY) === null;
  }

  get on(): boolean {
    return !this.box.hidden;
  }

  set on(on: boolean) {
    this.box.hidden = !on;
    if (on) localStorage.setItem(KEY, 'on');
    else localStorage.removeItem(KEY);
  }

  /** Call this once per picture, with the seconds since the one before. */
  tick(dt: number, { width, height }: { width: number; height: number }, net: { ping: number; gap: number } | null = null): void {
    if (!this.on) return;
    this.count++;
    this.time += dt;
    this.worst = Math.max(this.worst, dt);
    if (this.time < 0.5) return;
    // The slowest picture says more about how smooth it feels than the average does.
    this.box.textContent = `${Math.round(this.count / this.time)} fps · slowest ${Math.round(this.worst * 1000)} ms · ${net ? `ping ${net.ping} · gap ${net.gap} ms` : `${width} × ${height}`}`;
    this.count = this.time = this.worst = 0;
  }
}
