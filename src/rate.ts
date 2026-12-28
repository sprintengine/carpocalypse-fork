import { TEXT } from './text';

const KEY = 'graphics-rate';

/** Asks the graphics card how long it works on a picture. Not every browser tells. */
class Stopwatch {
  private timer: { TIME_ELAPSED_EXT: number; GPU_DISJOINT_EXT: number } | null;
  private query: WebGLQuery | null = null;
  private running = false;
  /** The last answer in milliseconds, or null while there is none. */
  ms: number | null = null;

  constructor(private readonly gl: WebGL2RenderingContext) {
    this.timer = gl.getExtension('EXT_disjoint_timer_query_webgl2');
    // The browser takes the graphics card away now and then, and the question goes with it. Afterwards it has to be asked for the timer again.
    for (const type of ['webglcontextlost', 'webglcontextrestored']) gl.canvas.addEventListener(type, () => {
      this.timer = type === 'webglcontextlost' ? null : gl.getExtension('EXT_disjoint_timer_query_webgl2');
      this.query = this.ms = null;
      this.running = false;
    });
  }

  start(): void {
    const { gl, timer } = this;
    if (!timer || this.query) return;
    this.query = gl.createQuery();
    if (!this.query) return;
    gl.beginQuery(timer.TIME_ELAPSED_EXT, this.query);
    this.running = true;
  }

  stop(): void {
    const { gl, timer, query } = this;
    if (!timer || !query) return;
    if (this.running) {
      gl.endQuery(timer.TIME_ELAPSED_EXT);
      this.running = false;
      return;
    }
    if (!gl.getQueryParameter(query, gl.QUERY_RESULT_AVAILABLE)) return;
    if (!gl.getParameter(timer.GPU_DISJOINT_EXT)) {
      const now = gl.getQueryParameter(query, gl.QUERY_RESULT) / 1e6;
      this.ms = this.ms === null ? now : this.ms * 0.8 + now * 0.2;
    }
    gl.deleteQuery(query);
    this.query = null;
  }
}

/** Shows how many pictures the game draws each second, how long the graphics card needs for each, and how large they are. Players need it to weigh the graphics options. In a race with friends it shows how good the connection is, in place of the size. */
export class Rate {
  private readonly box = document.querySelector<HTMLElement>('#rate')!;
  private readonly watch: Stopwatch;
  private count = 0;
  private time = 0;
  private worst = 0;
  /** Runs when it is turned on or off. Two buttons do that. */
  readonly told: (() => void)[] = [];

  constructor(gl: WebGL2RenderingContext) {
    this.watch = new Stopwatch(gl);
    this.box.hidden = localStorage.getItem(KEY) === null;
  }

  get on(): boolean {
    return !this.box.hidden;
  }

  set on(on: boolean) {
    this.box.hidden = !on;
    if (on) localStorage.setItem(KEY, 'on');
    else localStorage.removeItem(KEY);
    for (const tell of this.told) tell();
  }

  /** Call this just before a picture is drawn. `busy` is whether somebody else measures it already, because only one can. */
  start(busy: boolean): void {
    if (this.on && !busy) this.watch.start();
  }

  /** Call this once per picture, with the seconds since the one before. */
  tick(dt: number, { width, height }: { width: number; height: number }, net: { ping: number; gap: number } | null = null): void {
    this.watch.stop();
    if (!this.on) return;
    this.count++;
    this.time += dt;
    this.worst = Math.max(this.worst, dt);
    if (this.time < 0.5) return;
    const { ms } = this.watch;
    // The slowest picture says more about how smooth it feels than the average does.
    this.box.textContent = TEXT.rate.line(Math.round(this.count / this.time), Math.round(this.worst * 1000), ms === null ? '' : TEXT.rate.gpu(ms.toFixed(ms < 10 ? 1 : 0)), net ? TEXT.rate.net(net.ping, net.gap) : TEXT.rate.size(width, height));
    this.count = this.time = this.worst = 0;
  }
}
