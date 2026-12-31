import { actionOf, bindingsFrom, isButton, isKey, keyOf, type Action, type Bindings } from './bindings';
import { Pad, type Make } from './pad';
import { rush, type Controls } from './sim/vehicle';
import { Tilt } from './tilt';

/** How long the mouse lies still before a player on a gamepad stops seeing its pointer, in milliseconds. */
const STILL = 1000;

/** Keyboard, gamepad and touch, all turned into the same set of controls. */
export class Input {
  private readonly keys = new Set<string>();
  private readonly wheel: SVGElement;
  /** The pedals that are down. */
  private pedals = new Set<string>();
  /** The finger that has tapped twice and stays down, which is the boost, too. */
  private twice = -1;
  private steerTouch = 0;
  private steer = 0;
  readonly pad = new Pad();
  /** Whether the player is looking behind, which lasts for as long as the button is held. */
  behind = false;
  /** Whether they want to see the list of everybody, which lasts for as long as the button is held as well. */
  board = false;
  /** The finger or the mouse that is on the bars of the connection, which show it too. */
  private thumb = -1;
  throttle = 0;
  /** Somebody has pressed the button for a bomb since the last frame. */
  private lob = false;
  /** And the one for the special move. */
  private trick = false;
  onReset: () => void = () => {};
  /** Somebody wants the next one of the camera views. */
  onView: () => void = () => {};
  /** Where the right stick looks, in radians to the right of straight ahead. */
  look = 0;
  /** Lets go of everything, for when the controls go away under a thumb. */
  release: () => void = () => {};
  readonly touch = matchMedia('(pointer: coarse)').matches;
  /** Somebody drives with the keys, until they touch the screen again. */
  private keyed = false;
  private easy = this.touch && localStorage.getItem('gas') === 'auto';
  /** Tilting the phone, which steers in place of the thumbs. */
  readonly tilt = new Tilt(this.touch);
  bindings: Bindings = bindingsFrom(localStorage.getItem('controls'));
  /** Whether there is a keyboard. A phone has one only when somebody presses a key on it. */
  typed = !this.touch;
  /** The make of the gamepad, if there is one. */
  make: Make | null = null;
  /** Tilting the phone has begun to steer, or no longer does. */
  onTilt: () => void = () => {};
  /** A keyboard or a gamepad has turned up or gone away. */
  onDevice: () => void = () => {};
  /** Whoever waits for the next key or button. */
  private asker: ((to: string | number | null) => void) | null = null;
  /** The key that answered, until somebody lets go of it. */
  private answer = '';
  private idle = false;
  /** When the mouse last moved. */
  private mouse = -Infinity;
  /** Something was pressed since the last frame, and the fingers that are on the screen. */
  private pressed = false;
  private readonly fingers = new Set<number>();
  /** Whether somebody does anything at all in this frame. The gas that a phone holds down by itself does not count. */
  busy = false;

  constructor(pad: HTMLElement) {
    document.body.classList.toggle('easy', this.easy);
    this.tilt.onChange = () => {
      document.body.classList.toggle('tilt', this.tilt.live);
      this.onTilt();
    };
    // This one comes first, because a key that somebody picks for the controls must not do anything else.
    addEventListener('keydown', (e) => {
      if (!this.asker) return;
      e.preventDefault();
      e.stopImmediatePropagation();
      if (e.repeat) return;
      const key = keyOf(e.code);
      if (key !== 'Escape' && !isKey(key)) return;
      this.answer = e.code;
      this.tell(key === 'Escape' ? null : key);
    }, true);
    addEventListener('keyup', (e) => {
      // Otherwise the space bar would press the button that has the focus.
      if (e.code === this.answer) e.preventDefault();
      this.answer = '';
    }, true);
    addEventListener('keydown', (e) => {
      // Somebody who types a name or a code is not driving. Somebody who has a hand on a slider may be.
      if (e.target instanceof HTMLInputElement && e.target.type !== 'range') return;
      if (e.code && !this.typed) {
        this.typed = true;
        this.onDevice();
      }
      if (this.idle) return;
      const action = actionOf(this.bindings.keys, e.code);
      // Keys such as Tab and / do something in the browser as well. Reloading the page still has to work.
      const ours = action && document.body.classList.contains('race') && !(e.ctrlKey || e.metaKey || e.altKey);
      if ((ours || ['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(e.code)) && !(e.target instanceof HTMLButtonElement)) e.preventDefault();
      if (e.repeat) return;
      this.keys.add(e.code);
      if (action) this.keyed = true;
      if (action === 'reset') this.onReset();
      if (action === 'view') this.onView();
      if (action === 'bomb') this.lob = true;
      if (action === 'move') this.trick = true;
    });
    addEventListener('keyup', (e) => this.keys.delete(e.code));
    addEventListener('blur', () => {
      this.keys.clear();
    });
    const pedals = [...pad.querySelectorAll<HTMLElement>('[data-pedal]')];
    // Which pedal each finger is on.
    const feet = new Map<number, string>();
    const press = (): void => {
      this.pedals = new Set(feet.values());
      for (const p of pedals) p.classList.toggle('on', this.pedals.has(p.dataset.pedal!) || (this.twice >= 0 && p.dataset.pedal === 'boost'));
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
    /** The thumbs that could steer, with where each one has its middle. The first one does, and when it goes away, the next one takes over from there. */
    const hands = new Map<number, { x0: number; x: number }>();
    /** This far from the middle is all the way, in points. */
    const full = 85;
    /** The last short tap beside the buttons, and when and where each finger came down. */
    let tapped = { at: -1e9, x: 0, y: 0 };
    const downs = new Map<number, { at: number; x: number; y: number }>();
    const turn = (): void => {
      const [hand] = hands.values();
      const t = hand ? (hand.x - hand.x0) / full : 0;
      this.steerTouch = Math.sign(t) * Math.abs(t) ** 1.25;
      pad.classList.toggle('steering', !!hand);
    };
    const lift = (): void => {
      hands.clear();
      downs.clear();
      this.twice = -1;
      turn();
      this.thumb = -1;
      feet.clear();
      press();
    };
    addEventListener('blur', lift);
    const bars = document.querySelector<HTMLElement>('#signal')!;
    bars.addEventListener('pointerdown', (e) => {
      bars.setPointerCapture(e.pointerId);
      this.thumb = e.pointerId;
    });
    // The browser would give it the focus, and then the handbrake key would press it.
    bars.addEventListener('mousedown', (e) => e.preventDefault());
    // A long press opens a menu on some phones.
    bars.addEventListener('contextmenu', (e) => e.preventDefault());
    for (const type of ['pointerup', 'pointercancel', 'lostpointercapture'] as const) bars.addEventListener(type, (e) => e.pointerId === this.thumb && (this.thumb = -1));
    addEventListener('blur', () => this.fingers.clear());
    addEventListener('keydown', () => (this.pressed = true), true);
    addEventListener('pointerdown', (e) => {
      this.pressed = true;
      this.fingers.add(e.pointerId);
    }, true);
    for (const type of ['pointerup', 'pointercancel'] as const) addEventListener(type, (e) => this.fingers.delete(e.pointerId), true);
    this.release = lift;
    // This stops the browser from zooming, scrolling, or going back a page when a thumb slides in from the edge.
    pad.addEventListener('touchstart', (e) => e.preventDefault(), { passive: false });
    pad.addEventListener('pointerdown', (e) => {
      if ((e.target as Element).closest('[data-reset]')) {
        this.onReset();
        return;
      }
      if ((e.target as Element).closest('[data-bomb]')) {
        this.lob = true;
        return;
      }
      if ((e.target as Element).closest('[data-move]')) {
        this.trick = true;
        return;
      }
      pad.setPointerCapture(e.pointerId);
      const pedal = under(e.clientX, e.clientY, 34);
      if (pedal) {
        feet.set(e.pointerId, pedal);
        press();
      } else {
        // Any other place on the screen steers, starting from wherever the thumb lands. While tilting does that, it only takes the two taps of the boost.
        hands.set(e.pointerId, { x0: e.clientX, x: e.clientX });
        turn();
        const down = { at: e.timeStamp, x: e.clientX, y: e.clientY };
        downs.set(e.pointerId, down);
        if (down.at - tapped.at < 260 && Math.hypot(down.x - tapped.x, down.y - tapped.y) < 70) {
          this.twice = e.pointerId;
          press();
        }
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
      } else {
        const hand = hands.get(e.pointerId);
        if (!hand) return;
        hand.x = e.clientX;
        // The middle follows a long swipe, so that turning back works at once.
        hand.x0 = Math.min(hand.x + full, Math.max(hand.x - full, hand.x0));
        turn();
      }
    });
    const end = (e: PointerEvent): void => {
      const down = downs.get(e.pointerId);
      downs.delete(e.pointerId);
      if (e.pointerId === this.twice) {
        this.twice = -1;
        press();
      } else if (down && e.type === 'pointerup' && e.timeStamp - down.at < 220 && Math.hypot(e.clientX - down.x, e.clientY - down.y) < 20) tapped = { at: e.timeStamp, x: e.clientX, y: e.clientY };
      if (feet.delete(e.pointerId)) {
        press();
      } else {
        const [first, next] = hands.entries();
        if (!hands.delete(e.pointerId)) return;
        // The other thumb goes on with the bend where this one leaves it.
        if (next && first[0] === e.pointerId) next[1].x0 = next[1].x - (first[1].x - first[1].x0);
        turn();
      }
    };
    pad.addEventListener('pointerup', end);
    pad.addEventListener('pointercancel', end);
    // Whoever touches the screen or a key is not on the gamepad any more, until they press something on it again.
    addEventListener('pointerdown', () => (this.pad.on = this.keyed = false), true);
    // Some phones send a nameless key for a gamepad button.
    addEventListener('keydown', (e) => (this.pad.on &&= !e.code), true);
    // Browsers also send a move when only the page under the mouse has changed.
    addEventListener('mousemove', (e) => {
      if (!e.movementX && !e.movementY) return;
      this.mouse = e.timeStamp;
      document.body.classList.remove('mouseless');
    }, true);
    this.wheel = pad.querySelector<SVGElement>('.wheel g')!;
  }

  /** On a phone the gas can always be down, unless somebody brakes. Then there is no pedal for it. */
  get auto(): boolean {
    return this.easy;
  }
  set auto(on: boolean) {
    this.easy = on;
    this.release();
    document.body.classList.toggle('easy', on);
    localStorage.setItem('gas', on ? 'auto' : 'pedal');
  }

  /** Reads the gamepads. Call this once per frame, before `read`. */
  poll(now: number): void {
    const { pad } = this;
    const before = pad.on;
    pad.poll(navigator.getGamepads?.() ?? [], now);
    // The pedals go away on a phone, and a thumb may still be on one.
    if (pad.on && !before) this.release();
    document.body.classList.toggle('mouseless', pad.on && now - this.mouse > STILL);
    const make = pad.here ? pad.make : null;
    if (make !== this.make) {
      this.make = make;
      this.onDevice();
    }
    if (!this.asker) return;
    const [button] = pad.hits;
    pad.spend();
    // The two buttons that nobody can pick say no.
    if (button !== undefined) this.tell(isButton(button) ? button : null);
  }

  /** Hands the next key or button to `asker`, and to nobody else. It gets null when the player thinks better of it. */
  ask(asker: (to: string | number | null) => void): void {
    this.asker?.(null);
    this.asker = asker;
  }

  /** Answers whoever is waiting, if anybody is. */
  tell(to: string | number | null): void {
    const { asker } = this;
    this.asker = null;
    asker?.(to);
  }

  /** While the player is busy with something else, nothing drives. A key that is still held has to be pressed again after that. */
  rest(on: boolean): void {
    this.idle = on;
    this.keys.clear();
    this.lob = this.trick = false;
    this.release();
    this.pad.spend();
  }

  /** How far the wheel is turned now, from -1 for left to 1 for right. */
  get wheelAt(): number {
    return Math.abs(this.steer) < 0.01 ? 0 : this.steer;
  }

  /** `pace` is how fast they are going, in m/s. */
  read(dt: number, out: Controls, pace: number): void {
    const { pad, bindings: { pad: button } } = this;
    pad.cross = button;
    const held = [button.go, button.brake, button.handbrake, button.boost, button.behind, button.board].some((b) => pad.value(b) > 0.1);
    this.busy = this.pressed || this.keys.size > 0 || this.fingers.size > 0 || pad.hits.size > 0 || pad.steer !== 0 || pad.look !== 0 || held || this.tilt.stir();
    this.pressed = false;
    if (this.idle) {
      this.steer = this.throttle = 0;
      this.behind = this.board = false;
      this.look = 0;
      Object.assign(out, { steer: 0, throttle: 0, brake: 0, handbrake: false, boost: false });
      return;
    }
    const actions = new Set([...this.keys].map((c) => actionOf(this.bindings.keys, c)));
    const k = (action: Action): boolean => actions.has(action);
    let target = (k('right') ? 1 : 0) - (k('left') ? 1 : 0);
    // A tablet on a stand may stand at an angle, so it does not steer for whoever plays with a keyboard or a gamepad.
    if (!target && !(this.tilt.live && (this.keyed || pad.on))) target = this.tilt.live ? this.tilt.wheel : this.steerTouch;
    let brake = k('brake') || this.pedals.has('stop') ? 1 : 0;
    // Whoever plays with a keyboard or a gamepad on their phone has a gas of their own.
    const auto = this.easy && !this.keyed && !this.pad.on && !brake;
    let throttle = auto || k('go') || this.pedals.has('go') || this.pedals.has('boost') || this.twice >= 0 ? 1 : 0;
    let hand = k('handbrake') || this.pedals.has('hand');
    // The boost of a phone holds down the gas as well.
    out.boost = k('boost') || this.pedals.has('boost') || this.twice >= 0 || this.pad.value(button.boost) > 0.5;
    this.behind = k('behind');
    target = pad.steer || target;
    throttle = Math.max(throttle, pad.value(button.go));
    brake = Math.max(brake, pad.value(button.brake));
    hand ||= pad.value(button.handbrake) > 0.5;
    this.behind ||= pad.value(button.behind) > 0.5;
    this.board = k('board') || this.thumb >= 0 || pad.value(button.board) > 0.5;
    this.look = pad.look;
    if (pad.hits.has(button.reset)) this.onReset();
    if (pad.hits.has(button.view)) this.onView();
    // The race takes it back once it has seen it, because some frames have no step of the race in them.
    if (this.lob || pad.hits.has(button.bomb)) out.bomb = true;
    if (this.trick || pad.hits.has(button.move)) out.move = true;
    this.lob = this.trick = false;
    // At high speed it takes longer to turn the wheel, so that a tap on a key is a small correction. Letting go works at once.
    const more = !hand && target * this.steer >= 0 && Math.abs(target) > Math.abs(this.steer);
    this.steer += (target - this.steer) * Math.min(1, dt * 11 * (more ? 1 - 0.55 * rush(pace) : 1));
    if (this.touch) this.wheel.style.transform = `rotate(${(this.steer * 115).toFixed(1)}deg)`;
    out.steer = this.wheelAt;
    this.throttle = throttle;
    out.throttle = throttle;
    out.brake = brake;
    out.handbrake = hand;
  }
}
