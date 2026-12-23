import type { Controls } from './sim/vehicle';

/** Keyboard, gamepad and touch, all turned into the same set of controls. */
export class Input {
  private readonly keys = new Set<string>();
  private readonly held = new Set<string>();
  private steerTouch = 0;
  private steer = 0;
  private padReset = false;
  throttle = 0;
  onReset: () => void = () => {};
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
      this.held.clear();
      this.steerTouch = 0;
    });
    // Left thumb: slide anywhere on the left half to steer.
    const stick = pad.querySelector<HTMLElement>('.stick')!;
    const knob = pad.querySelector<HTMLElement>('.knob')!;
    let id = -1;
    let x0 = 0;
    stick.addEventListener('pointerdown', (e) => {
      id = e.pointerId;
      x0 = e.clientX;
      stick.setPointerCapture(id);
    });
    stick.addEventListener('pointermove', (e) => {
      if (e.pointerId !== id) return;
      this.steerTouch = Math.max(-1, Math.min(1, (e.clientX - x0) / 55));
      knob.style.transform = `translateX(${this.steerTouch * 42}px)`;
    });
    const end = (e: PointerEvent): void => {
      if (e.pointerId !== id) return;
      id = -1;
      this.steerTouch = 0;
      knob.style.transform = '';
    };
    stick.addEventListener('pointerup', end);
    stick.addEventListener('pointercancel', end);
    // Right thumb: pedals.
    for (const b of pad.querySelectorAll<HTMLElement>('[data-hold]')) {
      const name = b.dataset.hold!;
      b.addEventListener('pointerdown', (e) => {
        b.setPointerCapture(e.pointerId);
        this.held.add(name);
        b.classList.add('on');
      });
      const up = (): void => {
        this.held.delete(name);
        b.classList.remove('on');
      };
      b.addEventListener('pointerup', up);
      b.addEventListener('pointercancel', up);
    }
    pad.querySelector('[data-reset]')!.addEventListener('click', () => this.onReset());
  }

  read(dt: number, out: Controls): void {
    const k = (...c: string[]): boolean => c.some((x) => this.keys.has(x));
    let target = (k('ArrowRight', 'KeyD') ? 1 : 0) - (k('ArrowLeft', 'KeyA') ? 1 : 0) || this.steerTouch;
    let throttle = k('ArrowUp', 'KeyW') || this.held.has('go') ? 1 : 0;
    let brake = k('ArrowDown', 'KeyS') || this.held.has('stop') ? 1 : 0;
    let hand = k('Space') || this.held.has('drift');
    const g = navigator.getGamepads?.().find((p) => p?.connected && p.mapping === 'standard');
    if (g) {
      if (Math.abs(g.axes[0]) > 0.12) target = g.axes[0];
      throttle = Math.max(throttle, g.buttons[7].value);
      brake = Math.max(brake, g.buttons[6].value);
      hand ||= g.buttons[0].pressed;
      // One press counts once, however long it is held.
      if (g.buttons[3].pressed && !this.padReset) this.onReset();
      this.padReset = g.buttons[3].pressed;
    }
    this.steer += (target - this.steer) * Math.min(1, dt * 11);
    out.steer = Math.abs(this.steer) < 0.01 ? 0 : this.steer;
    this.throttle = throttle;
    out.throttle = throttle;
    out.brake = brake;
    out.handbrake = hand;
  }
}
