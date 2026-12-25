import type * as THREE from 'three';
import { ArenaHud, arrow } from './arenahud';
import type { Actors } from './render/actors';
import { livery } from './render/models';
import { Guides } from './render/yard';
import { headed, pointed, slide } from './sim/foresee';
import { FIELDS, REACH, SURFACES, WIDE } from './sim/maps/yard';
import type { Mood, Practice } from './sim/practice';
import type { Race } from './sim/race';
import { v3, type V3 } from './sim/vec';
import { KINDS, PACE, type VehicleKind } from './sim/vehicle';

const VEHICLES: Record<VehicleKind, string> = { jeep: 'Jeep', bike: 'Bike', buggy: 'Buggy', truck: 'Truck' };
const FOES: Record<Mood, string> = { attacks: 'Attacker', chases: 'Chaser', flees: 'Runner', parked: 'Parked car' };
/** How far ahead the lines reach, in seconds. */
const AHEAD = 1.4;
/** Whether the lines are on. It outlasts a change of vehicle. */
let lines = true;

/** Everything over the picture in the test yard: what can be changed, what the tyres do, and the lines on the ground. */
export class YardHud extends ArenaHud {
  private readonly game: Practice;
  private readonly guides = new Guides();
  private readonly bar = document.createElement('div');
  private readonly says = document.createElement('p');
  /** The last jump. It stays until the next one. */
  private readonly flew = document.createElement('p');
  private readonly keys = new Map<string, HTMLButtonElement>();

  constructor(race: Race, private readonly actors: Actors, private readonly scene: THREE.Scene, swap: (kind: VehicleKind) => void) {
    super(race, 0, () => '', 'yard', []);
    this.game = race.practice!;
    scene.add(this.guides.group);
    this.bar.id = 'yard';
    const mine = this.game.me.vehicle.kind;
    this.row(KINDS.map((k) => [VEHICLES[k], () => k !== mine && swap(k), k === mine]));
    this.row([
      ...(Object.keys(FOES) as Mood[]).map((m): [string, () => void] => [FOES[m], () => void this.game.bring(m)]),
      ['Clear', () => this.game.clear()],
      ['Lines', (b) => b.setAttribute('aria-pressed', String((lines = !lines))), lines],
    ]);
    this.bar.append(this.says, this.flew);
    document.body.append(this.bar);
    addEventListener('keydown', this.press);
  }

  /** The buttons have the number keys, in the order in which they stand there. */
  private row(buttons: [name: string, run: (b: HTMLButtonElement) => void, on?: boolean][]): void {
    const div = document.createElement('div');
    for (const [name, run, on] of buttons) {
      const b = document.createElement('button');
      const key = String((this.keys.size + 1) % 10);
      const small = document.createElement('kbd');
      small.textContent = key;
      b.append(small, name);
      if (on !== undefined) b.ariaPressed = String(on);
      // Otherwise the handbrake key would press it again.
      b.addEventListener('click', () => (b.blur(), run(b)));
      this.keys.set(`Digit${key}`, b);
      div.append(b);
    }
    this.bar.append(div);
  }

  private readonly press = (e: KeyboardEvent): void => {
    if (!e.repeat && !e.ctrlKey && !e.metaKey && !e.altKey && !document.body.classList.contains('settings') && !(e.target instanceof HTMLInputElement)) this.keys.get(e.code)?.click();
  };

  override dispose(): void {
    super.dispose();
    removeEventListener('keydown', this.press);
    this.scene.remove(this.guides.group);
    this.guides.dispose();
    this.bar.remove();
  }

  get result(): string {
    return '';
  }
  results(): void {}

  map(pen: CanvasRenderingContext2D): void {
    const { x, y } = this.land(pen);
    for (const f of FIELDS) {
      const [a, b] = [{ x: f.from - REACH, z: f.z - WIDE }, { x: f.to - REACH, z: f.z + WIDE }];
      pen.fillStyle = SURFACES[f.ground].colour;
      pen.fillRect(x(a), y(a), x(b) - x(a), y(b) - y(a));
    }
    for (const r of this.race.racers) {
      const own = r === this.game.me;
      if (!this.game.out(r)) arrow(pen, x(r.vehicle.pos), y(r.vehicle.pos), r.vehicle.fwd, own, own ? '#fff' : livery(r.colour).paint);
    }
  }

  draw(): void {
    const { game, actors, race } = this;
    race.racers.forEach((r, i) => {
      const { model, under } = actors.list[i];
      if (game.out(r)) model.root.visible = under.visible = false;
      else model.root.visible = true;
    });
    const { track } = race;
    const v = game.me.vehicle;
    const pos = v.pos;
    this.guides.group.visible = lines && !game.me.ragdoll;
    if (this.guides.group.visible) {
      const { path, lands } = headed(v, AHEAD, (x, y, z) => track.floorAt(x, y, z));
      // The lines begin at the nose, so that they do not cover the vehicle.
      const ahead = (p: V3[]): V3[] => p.filter((q) => Math.hypot(q.x - pos.x, q.z - pos.z) > v.spec.half.z);
      const lay = (p: V3[]): V3[] => ahead(p).map(({ x, z }) => v3(x, track.floorAt(x, pos.y + 2, z) + 0.12, z));
      this.guides.draw(v.grounded ? lay(pointed(v, AHEAD)) : [], v.grounded ? lay(path) : ahead(path), lands);
    }
    const ground = track.groundOn(pos.x, pos.y, pos.z);
    const name = Object.values(SURFACES).find((s) => s === ground)?.name ?? 'Dirt';
    const text = v.grounded ? `${name} · grip ${track.tyresAt(pos.x, pos.y, pos.z).grip.toFixed(2)} · slide ${Math.round(slide(v))}°` : 'In the air';
    if (this.says.textContent !== text) this.says.textContent = text;
    const { leap } = game;
    if (leap) {
      game.leap = null;
      this.flew.textContent = `${Math.round(leap.metres)} m far · ${leap.high.toFixed(1)} m high · ${(leap.seconds / PACE).toFixed(1)} s · ${Math.round(leap.speed * 3.6 * PACE)} km/h`;
    }
  }
}
