/** Below this many degrees nothing turns, because no hand is quite still. */
const REST = 1.5;
/** How far it has to tilt for all the way, in degrees, with the slider at each end. */
const MOST = 40;
const LEAST = 14;
/** Whoever tilts it by this much is there, and not a table, in degrees. */
const STIR = 2;
/** Where the slider stands until somebody moves it. */
const USUAL = 50;

/**
 * How far the right side of the screen is lower than the left one, in degrees, however far the screen leans back. `beta` and
 * `gamma` are the angles that the browser tells, and `turned` is how far the page is turned on the screen: 90 when the top of the
 * phone points to the left.
 */
export function leanOf(beta: number, gamma: number, turned: number): number {
  const [b, g, t] = [beta, gamma, turned].map((d) => (d * Math.PI) / 180);
  // The way up as the phone sees it, along its short side and its long side.
  const x = -Math.cos(b) * Math.sin(g);
  const y = Math.sin(b);
  const right = x * Math.cos(t) - y * Math.sin(t);
  return (-Math.asin(Math.min(1, Math.max(-1, right))) * 180) / Math.PI;
}

/** Where that puts the wheel, from -1 for left to 1 for right. `sharp` is where the slider stands, from 0 to 100. */
export function wheelOf(lean: number, sharp: number): number {
  const full = MOST * (LEAST / MOST) ** (sharp / 100);
  const t = Math.min(1, Math.max(0, (Math.abs(lean) - REST) / (full - REST)));
  return Math.sign(lean) * t ** 1.25;
}

/** Where the slider stands, whatever the browser has kept. */
export function sharpFrom(kept: string | null): number {
  const n = kept?.trim() ? Number(kept) : NaN;
  return n >= 0 && n <= 100 ? n : USUAL;
}

type Asks = { requestPermission?: () => Promise<PermissionState> };

/** Steers by tilting the phone. */
export class Tilt {
  private wanted: boolean;
  private strength = sharpFrom(localStorage.getItem('tilt'));
  /** The player, or the phone, does not let the page know how it is held. */
  refused = false;
  /** Some browsers ask the player first, as Safari does, and only after a tap. */
  private asked = false;
  private granted = false;
  /** The last news, or null while there are none. A computer with a touch screen never has any. */
  private lean: number | null = null;
  /** Where it was when somebody last tilted it. */
  private was = 0;
  private stirred = false;
  /** It has begun to steer, or no longer does. */
  onChange: () => void = () => {};

  /** `able` is whether this is a phone or a tablet. */
  constructor(private readonly able: boolean) {
    this.wanted = able && localStorage.getItem('steering') !== 'swipe';
    if (!able) return;
    addEventListener('deviceorientation', this.hear);
  }

  private readonly hear = (e: DeviceOrientationEvent): void => {
    if (e.beta === null || e.gamma === null) return;
    const fresh = this.lean === null;
    // Safari has known this one for longer than `screen.orientation`. It is -90 where that says 270.
    this.lean = leanOf(e.beta, e.gamma, window.orientation ?? screen.orientation?.angle ?? 0);
    if (fresh) {
      this.was = this.lean;
      this.refused = false;
      this.onChange();
    } else if (Math.abs(this.lean - this.was) > STIR) {
      this.was = this.lean;
      this.stirred = true;
    }
  };

  /** Whether the player wants to steer this way. */
  get on(): boolean {
    return this.wanted;
  }
  set on(on: boolean) {
    this.wanted = this.able && on;
    localStorage.setItem('steering', on ? 'tilt' : 'swipe');
    if (on) {
      this.asked = false;
      this.ask();
    }
    this.onChange();
  }

  /** Whether it steers. Until the phone tells how it is held, swiping does. */
  get live(): boolean {
    return this.wanted && this.lean !== null;
  }

  /** It should steer by now, and nothing has come. A browser that has not asked the player yet is only waiting for that. */
  get silent(): boolean {
    return this.wanted && this.lean === null && (this.granted || !(globalThis.DeviceOrientationEvent as Asks | undefined)?.requestPermission);
  }

  get sharp(): number {
    return this.strength;
  }
  set sharp(to: number) {
    this.strength = to;
    localStorage.setItem('tilt', String(to));
  }

  get wheel(): number {
    return this.live ? wheelOf(this.lean!, this.strength) : 0;
  }

  /** Asks for leave where that is needed, once in every visit. This has to come right after a tap. */
  ask(): void {
    const { requestPermission } = (globalThis.DeviceOrientationEvent ?? {}) as Asks;
    if (!this.wanted || this.asked || this.lean !== null || !requestPermission) return;
    this.asked = true;
    requestPermission.call(DeviceOrientationEvent).then((says) => {
      this.refused = says === 'denied';
      this.granted = says === 'granted';
      // They have not answered.
      if (says === 'prompt') this.asked = false;
      if (this.granted) {
        // A browser may have given up on whoever listened before.
        removeEventListener('deviceorientation', this.hear);
        addEventListener('deviceorientation', this.hear);
      }
      this.onChange();
      // Somebody pressed the button with a gamepad, which does not count as a tap.
    }, () => (this.asked = false));
  }

  /** Whether somebody has tilted it since the last time that this was asked. */
  stir(): boolean {
    const { stirred } = this;
    this.stirred = false;
    return stirred && this.live;
  }
}
