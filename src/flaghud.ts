import * as THREE from 'three';
import type { Actors } from './render/actors';
import { livery } from './render/models';
import { TEAMS } from './sim/arena';
import { RULES, teamOf, type Flags, type Life, type Team } from './sim/flags';
import type { Race, RaceEvent } from './sim/race';
import { PACE } from './sim/vehicle';

const $ = <T extends HTMLElement>(q: string): T => document.querySelector<T>(q)!;
const svg = (path: string): string => `<svg viewBox="0 0 48 48" aria-hidden="true">${path}</svg>`;
const FLAG = '<path d="M13 44V5h25l-7 9 7 9H16" />';
const ICON = {
  flag: svg(FLAG),
  home: svg('<path d="M6 25L24 8l18 17v17H6z" />'),
  /** A flag that goes back. */
  sent: svg('<path d="M18 8L6 20l12 12v-8h12c6 0 8 4 8 14 6-10 4-22-8-22H18z" />'),
  broke: svg('<path d="M24 3l5 12 12-6-6 12 11 5-12 4 4 12-11-7-7 10-2-13-14 2 10-9L4 15l13 1z" />'),
};
/** How far away the names of friends and foes can be read, in metres. */
const SEEN = { friend: 170, foe: 90 };

/** What people see during a match, on top of the picture: the score, the flags, their own health, and names over the vehicles. */
export class FlagHud {
  private readonly tags: HTMLElement[];
  private readonly points: { e: HTMLElement; arrow: HTMLElement; far: HTMLElement }[];
  private readonly field: HTMLCanvasElement;
  private readonly at = new THREE.Vector3();
  private readonly team: Team;

  constructor(private readonly race: Race, private readonly mine: number, private readonly nameOf: (id: number) => string) {
    this.team = teamOf(mine);
    document.body.classList.add('teams');
    $('#sides').querySelectorAll<HTMLElement>('div').forEach((e, i) => {
      e.style.setProperty('--team', TEAMS[i].colour);
      e.classList.toggle('mine', i === this.team);
    });
    this.tags = race.racers.map((r) => {
      const e = document.createElement('span');
      const friend = teamOf(r.id) === this.team;
      e.className = friend ? 'friend' : 'foe';
      e.style.setProperty('--team', TEAMS[teamOf(r.id)].colour);
      e.textContent = nameOf(r.id);
      return e;
    });
    this.points = [0, 1, 2].map((i) => {
      const e = document.createElement('div');
      e.style.setProperty('--team', TEAMS[i < 2 ? i : this.team].colour);
      e.innerHTML = `<i></i>${i < 2 ? ICON.flag : ICON.home}<span></span>`;
      return { e, arrow: e.children[0] as HTMLElement, far: e.children[2] as HTMLElement };
    });
    $('#tags').replaceChildren(...this.tags, ...this.points.map((p) => p.e));
    this.field = this.paint(race.flags!);
  }

  dispose(): void {
    document.body.classList.remove('teams');
    $('#tags').replaceChildren();
    $('#told').textContent = '';
    set($('#again'), 'Race again');
  }

  /** The land as it looks on the small map. It never changes, so it is drawn only once. */
  private paint(flags: Flags): HTMLCanvasElement {
    const { halfX, halfZ } = this.race.track.world;
    const e = document.createElement('canvas');
    [e.width, e.height] = [284, Math.round((284 * halfZ) / halfX)];
    const pen = e.getContext('2d')!;
    const colours = { open: '#7d655b', ramp: '#e8d8b0', lava: '#ff6a1c', gap: '#ff6a1c', flood: '#c78a5a', bridge: '#e8d8b0', cave: '#4d3d38', wall: '' };
    for (let i = 0; i < e.width; i += 2) {
      for (let j = 0; j < e.height; j += 2) {
        const colour = colours[flags.nav.kindAt((i / e.width - 0.5) * 2 * halfX, (j / e.height - 0.5) * 2 * halfZ)];
        if (!colour) continue;
        pen.fillStyle = colour;
        pen.fillRect(i, j, 2, 2);
      }
    }
    return e;
  }

  /** The small map shows the bases, the flags and the own team. Where the others are is for people to find out. */
  map(pen: CanvasRenderingContext2D): void {
    const { race, mine } = this;
    const flags = race.flags!;
    const { halfX } = race.track.world;
    const { width, height } = this.field;
    const [left, top] = [8, (220 - height) / 2];
    const x = (p: { x: number }): number => left + width / 2 + (p.x / halfX) * (width / 2);
    const y = (p: { z: number }): number => top + height / 2 + (p.z / halfX) * (width / 2);
    pen.clearRect(0, 0, 300, 220);
    pen.globalAlpha = 0.8;
    pen.drawImage(this.field, left, top);
    pen.globalAlpha = 1;
    flags.arena.bases.forEach((b, i) => {
      pen.beginPath();
      pen.arc(x(b), y(b), 14, 0, 7);
      pen.lineWidth = 4;
      pen.strokeStyle = TEAMS[i].colour;
      pen.stroke();
    });
    for (const r of [...race.racers].reverse()) {
      if (teamOf(r.id) !== this.team || flags.out(r)) continue;
      const own = r.id === mine;
      const { pos, fwd } = r.vehicle;
      pen.save();
      pen.translate(x(pos), y(pos));
      pen.rotate(Math.atan2(fwd.z, fwd.x));
      pen.beginPath();
      if (own) {
        pen.moveTo(12, 0);
        pen.lineTo(-8, 8);
        pen.lineTo(-4, 0);
        pen.lineTo(-8, -8);
        pen.closePath();
      } else pen.arc(0, 0, 5, 0, 7);
      pen.fillStyle = own ? '#fff' : TEAMS[this.team].colour;
      pen.fill();
      pen.lineWidth = own ? 3 : 2;
      pen.strokeStyle = own ? '#1c1c20' : '#fff';
      pen.stroke();
      pen.restore();
    }
    for (const f of flags.flags) {
      pen.save();
      pen.translate(x(f.pos) - 6, y(f.pos) - 21);
      pen.scale(0.5, 0.5);
      const shape = new Path2D('M13 44V5h25l-7 9 7 9H16');
      pen.lineJoin = 'round';
      pen.lineWidth = 9;
      pen.strokeStyle = '#1c1c20';
      pen.stroke(shape);
      pen.lineWidth = 4;
      pen.strokeStyle = '#fff';
      pen.fillStyle = TEAMS[f.team].colour;
      pen.fill(shape);
      pen.stroke(shape);
      pen.restore();
    }
  }

  /** Call this once per frame, after the camera has moved. */
  draw(actors: Actors, camera: THREE.PerspectiveCamera): void {
    const { race, mine } = this;
    const flags = race.flags!;
    const me = race.racers[mine];
    const left = Math.ceil(flags.left / PACE);
    write('#clock', `${Math.floor(left / 60)}:${String(left % 60).padStart(2, '0')}`);
    $('#clock').classList.toggle('late', flags.late || left <= 30);
    $('#sides').querySelectorAll<HTMLElement>('div').forEach((e, i) => {
      const f = flags.flags[i];
      set(e.children[0], String(flags.score[i]));
      set(e.children[1], f.by !== null ? this.nameOf(f.by) : f.home ? '' : `${Math.ceil(f.loose / PACE)}`);
      e.classList.toggle('away', !f.home);
    });
    const { health } = flags.lives[mine];
    document.body.style.setProperty('--health', String(Math.max(0, health) / RULES.health));
    $('#health').classList.toggle('weak', health <= RULES.weak);
    camera.updateMatrixWorld();
    for (const r of race.racers) {
      const e = this.tags[r.id];
      const at = actors.list[r.id].model.root.position;
      const far = at.distanceTo(camera.position);
      const seen = teamOf(r.id) === this.team ? SEEN.friend : SEEN.foe;
      this.at.copy(at).setY(at.y + r.vehicle.spec.half.y + r.vehicle.spec.boxY + 1.1).project(camera);
      e.hidden = r.id === mine || flags.out(r) || far > seen || this.at.z > 1 || Math.abs(this.at.x) > 1.05 || Math.abs(this.at.y) > 1;
      if (!e.hidden) place(e, this.at, '-100%');
    }
    flags.flags.forEach((f, i) => this.point(i, f.pos, f.by === mine ? Infinity : 5.6, camera));
    // Whoever has the flag of the others wants to know the way home, also when their own flag is somewhere else.
    this.point(2, flags.arena.bases[this.team], flags.carried(me) && !flags.flags[this.team].home ? 8 : Infinity, camera, me.vehicle.pos.y);
  }

  /** Points at something: from right above it, or from the edge of the screen when it is out of sight. */
  private point(i: number, to: { x: number; y?: number; z: number }, lift: number, camera: THREE.PerspectiveCamera, y = to.y ?? 0): void {
    const { e, arrow, far } = this.points[i];
    e.hidden = lift === Infinity;
    if (e.hidden) return;
    const me = this.race.racers[this.mine].vehicle.pos;
    const metres = Math.hypot(to.x - me.x, to.z - me.z);
    set(far, metres > 25 ? `${Math.round(metres / 5) * 5} m` : '');
    this.at.set(to.x, y + lift, to.z).applyMatrix4(camera.matrixWorldInverse);
    const behind = this.at.z > -1;
    if (behind) this.at.z = -1;
    this.at.applyMatrix4(camera.projectionMatrix);
    if (behind) this.at.y = Math.min(this.at.y, -1);
    const off = behind || Math.abs(this.at.x) > 0.96 || this.at.y > 0.8 || this.at.y < -0.8;
    e.classList.toggle('off', off);
    if (off) {
      // The score and the map are at the top.
      const over = Math.max(Math.abs(this.at.x) / 0.92, this.at.y / 0.15, -this.at.y / 0.5);
      arrow.style.rotate = `${Math.atan2(-this.at.y * innerHeight, this.at.x * innerWidth)}rad`;
      this.at.multiplyScalar(1 / over);
    }
    place(e, this.at, '-50%');
  }

  /** What to say about something that happened, and whether it is good for this player's team. */
  news(e: Extract<RaceEvent, { type: 'flag' }>): { text: string; good: boolean } {
    const own = e.team === this.team;
    const me = e.id === this.mine;
    const who = me ? 'You' : e.id < 0 ? '' : this.nameOf(e.id);
    const flag = own ? 'your flag' : `the ${TEAMS[e.team].name.toLowerCase()} flag`;
    const say = {
      taken: me ? 'You have the flag. Bring it home' : `${who} took ${flag}`,
      dropped: `${who} dropped ${flag}`,
      home: who ? `${who} sent ${flag} home` : `${flag[0].toUpperCase()}${flag.slice(1)} is home again`,
      scored: me ? 'You scored' : `${who} scored for ${TEAMS[1 - e.team].name}`,
    };
    return { text: say[e.what], good: own === (e.what === 'dropped' || e.what === 'home') };
  }

  tell(text: string, good: boolean): void {
    const e = $('#told');
    e.textContent = text;
    e.className = good ? 'good' : 'bad';
    e.getAnimations().forEach((a) => a.cancel());
    e.animate([{ opacity: 0, translate: '0 -8px' }, { opacity: 1, translate: '0 0', offset: 0.06 }, { opacity: 1, offset: 0.85 }, { opacity: 0 }], { duration: 3200 });
  }

  get result(): string {
    const { won } = this.race.flags!;
    return won === null ? '' : won === 'draw' ? 'Draw' : won === this.team ? 'You win' : 'You lose';
  }

  /** Fills the list on the screen after a match: the winners, the score, and what everybody did. */
  results(list: HTMLElement): void {
    set($('#again'), 'Play again');
    const { won, score, lives } = this.race.flags!;
    const rows: HTMLElement[] = [];
    const row = (kind: string, ...cells: (string | HTMLElement)[]): void => {
      const li = document.createElement('li');
      li.className = kind;
      li.append(...cells.map((c) => {
        if (typeof c !== 'string') return c;
        const s = document.createElement('span');
        s.textContent = c;
        return s;
      }));
      rows.push(li);
    };
    const icon = (html: string, label: string): HTMLElement => {
      const s = document.createElement('span');
      s.innerHTML = html;
      s.role = 'img';
      s.ariaLabel = s.title = label;
      return s;
    };
    row('won', won === null ? '' : won === 'draw' ? 'Draw' : `${TEAMS[won].name} wins`);
    row('what', icon(ICON.flag, 'Flags scored'), icon(ICON.sent, 'Flags sent home'), icon(ICON.broke, 'Vehicles broken'));
    for (const team of won === 1 ? [1, 0] : [0, 1]) {
      row('team', TEAMS[team].name, String(score[team]));
      rows.at(-1)!.style.setProperty('--team', TEAMS[team].colour);
      for (const r of this.race.standings) {
        if (teamOf(r.id) !== team) continue;
        const dot = document.createElement('i');
        dot.style.background = livery(r.colour).paint;
        const l: Life = lives[r.id];
        row(r.id === this.mine ? 'me' : '', dot, this.nameOf(r.id), String(l.scored), String(l.sent), String(l.broke));
      }
    }
    list.replaceChildren(...rows);
  }
}

function set(e: Element, text: string): void {
  if (e.textContent !== text) e.textContent = text;
}
const write = (q: string, text: string): void => set($(q), text);
function place(e: HTMLElement, at: THREE.Vector3, up: string): void {
  e.style.translate = `calc(${((at.x * 0.5 + 0.5) * innerWidth).toFixed(1)}px - 50%) calc(${((0.5 - at.y * 0.5) * innerHeight).toFixed(1)}px + ${up})`;
}
