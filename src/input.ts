import type { Controls } from './sim/vehicle';

/** Keyboard, gamepad and touch, all turned into the same set of controls. */
export class Input {
  private readonly keys = new Set<string>();
  private readonly wheel: SVGElement;
  private pedal: string | null = null;
  private steerTouch = 0;
  private steer = 0;
  private padReset = false;
  /** The finger that is on the look-behind button. */
  private glance = -1;
  /** Whether the player is looking behind, which lasts for as long as the button is held. */
  behind = false;
  throttle = 0;
  onReset: () => void = () => {};
  /** Lets go of everything, for when the controls go away under a thumb. */
  release: () => void = () => {};
  readonly touch = matchMedia('(pointer: coarse)').matches;

  constructor(pad: HTMLElement) {
    addEventListener('keydown', (e) => {
      if (e.repeat) return;
      this.keys.add(e.code);
      if (e.code === 'KeyR') this.onReset();
      if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(e.code) && !(e.target instanceof HTMLButtonElement)) e.preventDefault();
    });
    addEventListener('keyup', (e) => this.keys.delete(e.code));
    addEventListener('blur', () => {
      this.keys.clear();
    });
    const pedals = [...pad.querySelectorAll<HTMLElement>('[data-pedal]')];
    // Which pedal each finger is on. The newest one counts, and lifting it goes back to the one before.
    const feet = new Map<number, string>();
    const press = (): void => {
      const name = (this.pedal = [...feet.values()].pop() ?? null);
      for (const p of pedals) p.classList.toggle('on', p.dataset.pedal === name);
    };
    /** The pedal under a thumb. The area around the pedals counts too, because nobody looks down while racing. */
    const under = (x: number, y: number, slack: number): string | null => {
      let best: string | null = null;
      let near = slack;
      for (const p of pedals) {
        const r = p.getBoundingClientRect();
        const d = Math.hypot(Math.max(r.left - x, 0, x - r.right), Math.max(r.top - y, 0, y - r.bottom));
        if (d < near) [best, near] = [p.dataset.pedal!, d];
      }
      return best;
    };
    let hand = -1;
    let x0 = 0;
    const eye = pad.querySelector<HTMLElement>('[data-behind]')!;
    const peek = (id: number): void => {
      this.glance = id;
      eye.classList.toggle('on', id >= 0);
    };
    const lift = (): void => {
      hand = -1;
      peek(-1);
      this.steerTouch = 0;
      feet.clear();
      press();
      pad.classList.remove('steering');
    };
    addEventListener('blur', lift);
    this.release = lift;
    // This stops the browser from zooming, scrolling, or going back a page when a thumb slides in from the edge.
    pad.addEventListener('touchstart', (e) => e.preventDefault(), { passive: false });
    pad.addEventListener('pointerdown', (e) => {
      if ((e.target as Element).closest('[data-reset]')) {
        this.onReset();
        return;
      }
      pad.setPointerCapture(e.pointerId);
      // The same thumb can go on steering from here.
      if ((e.target as Element).closest('[data-behind]')) peek(e.pointerId);
      const pedal = under(e.clientX, e.clientY, 34);
      if (pedal) {
        feet.set(e.pointerId, pedal);
        press();
      } else if (hand < 0) {
        // Any other place on the screen steers, starting from wherever the thumb lands.
        hand = e.pointerId;
        x0 = e.clientX;
        pad.classList.add('steering');
      }
    });
    pad.addEventListener('pointermove', (e) => {
      if (feet.has(e.pointerId)) {
        // A thumb can roll from one pedal to the other, and it keeps the last one if it slips off.
        const next = under(e.clientX, e.clientY, 60);
        if (next && next !== feet.get(e.pointerId)) {
          feet.set(e.pointerId, next);
          press();
        }
      } else if (e.pointerId === hand) {
        const full = 85;
        // The middle follows a long swipe, so that turning back works at once.
        x0 = Math.min(e.clientX + full, Math.max(e.clientX - full, x0));
        const t = (e.clientX - x0) / full;
        this.steerTouch = Math.sign(t) * Math.abs(t) ** 1.25;
      }
    });
    const end = (e: PointerEvent): void => {
      if (e.pointerId === this.glance) peek(-1);
      if (feet.delete(e.pointerId)) {
        press();
      } else if (e.pointerId === hand) {
        hand = -1;
        this.steerTouch = 0;
        pad.classList.remove('steering');
      }
    };
    pad.addEventListener('pointerup', end);
    pad.addEventListener('pointercancel', end);
    this.wheel = pad.querySelector<SVGElement>('.wheel g')!;
  }

  read(dt: number, out: Controls): void {
    const k = (...c: string[]): boolean => c.some((x) => this.keys.has(x));
    let target = (k('ArrowRight', 'KeyD') ? 1 : 0) - (k('ArrowLeft', 'KeyA') ? 1 : 0) || this.steerTouch;
    let throttle = k('ArrowUp', 'KeyW') || this.pedal === 'go' ? 1 : 0;
    let brake = k('ArrowDown', 'KeyS') || this.pedal === 'stop' ? 1 : 0;
    let hand = k('Space');
    this.behind = k('KeyC') || this.glance >= 0;
    const g = navigator.getGamepads?.().find((p) => p?.connected && p.mapping === 'standard');
    if (g) {
      if (Math.abs(g.axes[0]) > 0.12) target = g.axes[0];
      throttle = Math.max(throttle, g.buttons[7].value);
      brake = Math.max(brake, g.buttons[6].value);
      hand ||= g.buttons[0].pressed;
      this.behind ||= g.buttons[1].pressed;
      // One press counts once, however long it is held.
      if (g.buttons[3].pressed && !this.padReset) this.onReset();
      this.padReset = g.buttons[3].pressed;
    }
    this.steer += (target - this.steer) * Math.min(1, dt * 11);
    if (this.touch) this.wheel.style.transform = `rotate(${(this.steer * 115).toFixed(1)}deg)`;
    out.steer = Math.abs(this.steer) < 0.01 ? 0 : this.steer;
    this.throttle = throttle;
    out.throttle = throttle;
    out.brake = brake;
    out.handbrake = hand;
  }
}
