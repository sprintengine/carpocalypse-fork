import * as THREE from 'three';
import { portraitOf } from './faces';
import type { Menu } from './menu';
import type { Particles } from './render/fx';
import type { VehicleModel } from './render/models';
import { screenNow } from './screen';
import { CREWS } from './sim/crew';
import type { Gear } from './sim/gear';
import type { Race } from './sim/race';
import { SPECS } from './sim/vehicle';

/** The first, the second and the third: how high they stand, how far to the side, and what colour the step has. */
const STEPS = [{ high: 1.7, lane: 0, colour: '#ffc81f' }, { high: 1.05, lane: 5.4, colour: '#cfd6dc' }, { high: 0.55, lane: -5.4, colour: '#c47a3c' }];
/** The five of the best team in a convoy, all as high as each other. The last one of them decided it, so that one is in the middle. */
const CREW = [-4.7, 4.7, -9.4, 9.4, 0].map((lane) => ({ high: 1, lane, colour: '' }));
const PAPER = ['#ffd21f', '#ff4a6a', '#3fc8ff', '#7be04a', '#ffffff'];
const FALL = 0.55;

interface Winner {
  id: number;
  model: VehicleModel;
  name: HTMLElement;
  /** When they come down onto their step, in seconds since the podium opened. */
  at: number;
  down: boolean;
}

/**
 * The end of a race: the first three drop onto a podium at the start line, each as soon as they have finished, or all at once when the match is over without that. With
 * `standing`, whoever has finished by now stands there already.
 */
export class Podium {
  readonly group = new THREE.Group();
  readonly focus = new THREE.Vector3();
  onLand: (place: number) => void = () => {};
  private readonly steps: typeof STEPS;
  private readonly winners: (Winner | null)[];
  private readonly names = document.querySelector<HTMLElement>('#winners')!;
  private readonly ground: number;
  private time = 0;

  constructor(private readonly race: Race, private readonly menu: Menu, private readonly camera: THREE.PerspectiveCamera, private readonly fx: Particles, private readonly wears: (id: number) => Gear, private standing = false) {
    const { spot } = menu;
    this.focus.set(spot.x, spot.y, spot.z);
    this.ground = spot.y;
    const { crew } = race;
    this.steps = crew ? CREW.map((s) => ({ ...s, colour: CREWS[crew.side[race.standings[0].id]].colour })) : STEPS;
    this.winners = this.steps.map(() => null);
    for (const s of this.steps) {
      // It goes down into the ground a little, because the road is not quite level.
      const box = new THREE.Mesh(new THREE.BoxGeometry(crew ? 4.7 : 5, s.high + 1, 6), new THREE.MeshStandardMaterial({ color: s.colour, roughness: 0.55 }));
      box.position.copy(this.place(s.lane)).setY(this.ground + (s.high - 1) / 2);
      box.rotation.y = Math.atan2(spot.tx, spot.tz);
      box.castShadow = box.receiveShadow = true;
      this.group.add(box);
    }
  }

  private place(lane: number): THREE.Vector3 {
    const { spot } = this.menu;
    return new THREE.Vector3(spot.x - spot.tz * lane, 0, spot.z + spot.tx * lane);
  }

  private remove(w: Winner): void {
    this.menu.drop(w.model, this.group);
    w.name.remove();
  }

  dispose(): void {
    for (const w of this.winners) if (w) this.remove(w);
    for (const o of this.group.children) {
      const { geometry, material } = o as THREE.Mesh<THREE.BufferGeometry, THREE.Material>;
      geometry.dispose();
      material.dispose();
    }
  }

  /** Call this once per frame. */
  frame(dt: number): void {
    this.time += dt;
    const { camera, menu } = this;
    const { spot } = menu;
    const yaw = Math.atan2(spot.tx, spot.tz);
    const portrait = screenNow.wide < screenNow.high;
    const wide = this.race.crew ? 1.6 : 1;
    const far = Math.max(24, 27 / camera.aspect) * wide;
    camera.position.set(spot.x + Math.sin(yaw + 0.1) * far, this.ground + 3.6 * wide, spot.z + Math.cos(yaw + 0.1) * far);
    camera.lookAt(spot.x, this.ground + 2, spot.z);
    camera.fov = 40;
    // The list is on the left, the awards are above, and the vote is below.
    camera.setViewOffset(screenNow.wide, screenNow.high, portrait ? 0 : -screenNow.wide * 0.155, screenNow.high * (portrait ? -0.1 : 0.05), screenNow.wide, screenNow.high);
    camera.updateProjectionMatrix();
    camera.updateMatrixWorld();

    this.steps.forEach((step, i) => {
      const r = this.race.standings[i];
      let w = this.winners[i];
      if (w && w.id !== r?.id) {
        this.remove(w);
        w = this.winners[i] = null;
      }
      if (!w) {
        if (!r || (r.finishedAt === null && !this.race.settled)) return;
        const name = document.createElement('span');
        name.append(...[portraitOf(menu.faceOf(r.id))].filter((f) => f !== null), menu.nameOf(r.id));
        this.names.append(name);
        const model = menu.build(r.vehicle.kind, r.colour, this.wears(r.id));
        this.group.add(model.root);
        // The winner comes last, unless somebody is still on the way.
        w = this.winners[i] = { id: r.id, model, name, at: this.standing ? -9 : Math.max(this.time, 0.5 + (this.steps.length - 1 - i) * (this.race.crew ? 0.35 : 0.8)) + FALL, down: this.standing };
      }
      const s = SPECS[r.vehicle.kind];
      const t = this.time - w.at;
      const hop = t < 0 ? 11 * (1 - (1 + t / FALL) ** 2) : 0.45 * Math.abs(Math.sin(t * 9)) * Math.exp(-t * 5);
      const { root } = w.model;
      root.visible = t > -FALL;
      root.position.copy(this.place(step.lane)).setY(this.ground + step.high + s.wheelR - s.wheelY + hop);
      root.rotation.y = yaw + 0.3;
      if (t >= 0 && !w.down) {
        w.down = true;
        for (const colour of PAPER) this.fx.burst(root.position, 9, 4.5, 7, { kind: 'drop', colour, size: 0.24, life: 2.6, alpha: 1, gravity: 7, grow: 0, spread: 2 });
        this.onLand(i + 1);
      }
      w.name.hidden = !w.down;
      const at = root.position.clone().setY(root.position.y + s.half.y + s.boxY + 0.9).project(camera);
      w.name.style.translate = `calc(${((at.x * 0.5 + 0.5) * screenNow.wide).toFixed(1)}px - 50%) calc(${((0.5 - at.y * 0.5) * screenNow.high).toFixed(1)}px - 100%)`;
    });
    this.standing = false;
  }
}
