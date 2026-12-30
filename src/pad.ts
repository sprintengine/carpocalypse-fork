/** The buttons of a gamepad in the browser's standard order. The names are the ones on an Xbox pad. */
export const BUTTON = { A: 0, B: 1, X: 2, Y: 3, LB: 4, RB: 5, LT: 6, RT: 7, VIEW: 8, MENU: 9, LS: 10, RS: 11, UP: 12, DOWN: 13, LEFT: 14, RIGHT: 15 } as const;
export type Make = 'xbox' | 'sony' | 'nintendo';
type Raw = Pick<Gamepad, 'id' | 'index' | 'connected' | 'axes' | 'buttons'> & { mapping?: string };

const REST = 0.12;
/** The right stick only looks around, so it may rest a little further out, and it is all the way out before its edge. */
const LOOK = { rest: 0.2, full: 0.9 };
/** How long a direction is held before it repeats, and how often it repeats then, in milliseconds. */
const [WAIT, AGAIN] = [380, 110];

export function makeOf(id: string): Make {
  if (/054c|playstation|dualshock|dualsense|sony/i.test(id)) return 'sony';
  return /057e|nintendo|joy-con|^pro controller/i.test(id) ? 'nintendo' : 'xbox';
}

/** Reads the gamepads once per frame. The one that was used last drives. */
export class Pad {
  /** Whether the player is on the gamepad now, and not on the keyboard, the mouse or the screen. */
  on = false;
  make: Make = 'xbox';
  /** The buttons that went down in this frame. */
  readonly hits = new Set<number>();
  /** One step in a menu, from the stick or the cross. It repeats while it is held. */
  readonly step = { x: 0, y: 0 };
  private readonly was = new Map<number, boolean[]>();
  private raw: Raw | null = null;
  /** Buttons that were pressed for something else, and that count as up until somebody lets go of them. */
  private readonly spent = new Set<number>();
  /** The buttons that steer beside the stick. */
  cross: { left: number; right: number } = { left: BUTTON.LEFT, right: BUTTON.RIGHT };
  private held = '';
  private next = 0;

  poll(list: readonly (Raw | null)[], now: number): void {
    this.hits.clear();
    // Some keyboards and headsets say that they are gamepads, but they have few buttons.
    const pads = list.filter((p): p is Raw => !!p?.connected && p.buttons.length >= 8);
    for (const i of this.was.keys()) if (!pads.some((p) => p.index === i)) this.was.delete(i);
    // Browsers hand out a new object in every frame.
    this.raw = pads.find((p) => p.index === this.raw?.index) ?? null;
    if (!this.raw) this.on = false;
    for (const b of this.spent) if (!this.raw?.buttons[b]?.pressed) this.spent.delete(b);
    for (const p of pads) {
      const down = p.buttons.map((b) => b.pressed || b.value > 0.5);
      // The stick counts as one more button. It has to move, so a worn one that hangs to a side takes over nothing.
      const pushed = Math.hypot(p.axes[0] ?? 0, p.axes[1] ?? 0) > 0.5;
      const before = this.was.get(p.index);
      const fresh = down.flatMap((d, i) => (d && !before?.[i] ? [i] : []));
      this.was.set(p.index, [...down, pushed]);
      if (!fresh.length && !(before && pushed && !before[down.length])) continue;
      this.raw = p;
      this.make = makeOf(p.id);
      this.on = true;
      // Browsers hide a gamepad until a button is pressed, so the first press only says hello.
      if (before) for (const i of fresh) this.hits.add(i);
    }
    this.walk(now);
  }

  private walk(now: number): void {
    const { step } = this;
    step.x = step.y = 0;
    let x = this.value(BUTTON.RIGHT) - this.value(BUTTON.LEFT) || (this.raw?.axes[0] ?? 0);
    let y = this.value(BUTTON.DOWN) - this.value(BUTTON.UP) || (this.raw?.axes[1] ?? 0);
    if (Math.abs(x) >= Math.abs(y)) y = 0;
    else x = 0;
    [x, y] = [x, y].map((v) => (Math.abs(v) > 0.5 ? Math.sign(v) : 0));
    const way = x || y ? `${x} ${y}` : '';
    if (way && (way !== this.held || now >= this.next)) {
      this.next = now + (way === this.held ? AGAIN : WAIT);
      Object.assign(step, { x, y });
    }
    this.held = way;
  }

  /** Whether a gamepad is there, even while the player is on something else. */
  get here(): boolean {
    return !!this.raw;
  }

  /** Uses up what was pressed in this frame, so that it does nothing else, however long it is held. */
  spend(): void {
    for (const b of this.hits) this.spent.add(b);
    this.hits.clear();
    this.step.x = this.step.y = 0;
  }

  /** How far a button is pressed, from 0 to 1. */
  value(button: number): number {
    const b = this.raw?.buttons[button];
    return b && !this.spent.has(button) ? Math.max(b.value, b.pressed ? 1 : 0) : 0;
  }

  /** Where the right stick looks, in radians to the right of straight ahead: up is ahead, right is right, and down is behind. */
  get look(): number {
    // On a gamepad that the browser does not know, these may be the triggers.
    if (this.raw?.mapping !== 'standard') return 0;
    const [, , x = 0, y = 0] = this.raw.axes;
    const far = Math.min(1, Math.max(0, Math.hypot(x, y) - LOOK.rest) / (LOOK.full - LOOK.rest));
    return far && Math.atan2(x, -y) * far;
  }

  /** How far the right stick is to the right, from -1 to 1. */
  get turn(): number {
    const x = this.raw?.mapping === 'standard' ? (this.raw.axes[2] ?? 0) : 0;
    return Math.sign(x) * Math.min(1, Math.max(0, Math.abs(x) - LOOK.rest) / (LOOK.full - LOOK.rest));
  }

  /** Where the stick or the buttons steer, from -1 on the left to 1 on the right. */
  get steer(): number {
    const cross = this.value(this.cross.right) - this.value(this.cross.left);
    if (cross) return cross;
    const x = this.raw?.axes[0] ?? 0;
    return Math.sign(x) * Math.min(1, Math.max(0, Math.abs(x) - REST) / (1 - REST));
  }
}
