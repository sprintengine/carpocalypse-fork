import type * as THREE from 'three';
import { $, svg, write } from './arenahud';
import { portraitOf } from './faces';
import { cash } from './garage';
import type { Playing } from './playing';
import { Pointers } from './pointers';
import { livery } from './render/models';
import { beaten, RIVAL, rivalOf } from './rival';
import { racing } from './sim/out';
import type { Race } from './sim/race';
import { PACE } from './sim/vehicle';
import { TEXT } from './text';

const { hunt: WORDS, race: RACE } = TEXT;
/** Two flags that cross for the rival, and a cross-hair for whoever has a price on their head. */
const FLAGS = svg('<path d="M12 43L33 9M36 43L15 9" /><path class="cloth" d="M33 9l10 3-6 10-10-3zM15 9L5 12l6 10 10-3z" />');
const TARGET = svg('<circle cx="24" cy="24" r="14" /><path d="M24 4v12M24 32v12M4 24h12M32 24h12" />');
/** Their signs hang this many metres above them, over their names, and only as far away as `far`. Right behind them they would hide the road. */
const SIGN = { lift: 4.2, near: 9, far: 260 };
/** For so many seconds after the start the rival is announced. */
const SAID = 3 * PACE;

/** The pit lane is announced so many metres before it. */
const AHEAD = 420;

/** Shows this player their rival, who has a price on their head, and what the weather will do. */
export class HuntHud {
  readonly rival: number | null;
  private readonly pointers = new Pointers([FLAGS, TARGET]);
  private said = false;

  constructor(race: Race, private readonly mine: number, seed: number, private readonly nameOf: (id: number) => string, faceOf: (id: number) => string) {
    this.rival = rivalOf(race, mine, seed);
    this.pointers.all[0].e.className = 'rival';
    this.pointers.all[1].e.className = 'wanted';
    document.body.classList.add('hunt');
    if (this.rival === null) return;
    const face = portraitOf(faceOf(this.rival)) ?? document.createElement('i');
    const { paint } = livery(race.racers[this.rival].colour);
    if (face instanceof HTMLImageElement) face.style.setProperty('--paint', paint);
    else face.style.background = paint;
    $('#rival i, #rival img').replaceWith(face);
    write('#rival small', WORDS.rival);
  }

  dispose(): void {
    this.pointers.dispose();
    document.body.classList.remove('hunt');
    $('#rival').hidden = $('#wanted').hidden = $('#sky').hidden = $('#pit').hidden = true;
  }

  /** Call this once per frame, after the camera has moved. `shout` puts words in the middle of the screen. */
  tick({ race, eye, actors, after }: Playing, camera: THREE.PerspectiveCamera, shout: (words: string) => void): void {
    const { rival, mine } = this;
    const { wanted, price } = race.bounty!;
    const me = race.racers[mine];
    const shown = eye === mine && !after && racing(me);
    $('#rival').hidden = rival === null || !shown;
    if (rival !== null) {
      const them = race.racers[rival];
      write('#rival b', this.nameOf(rival));
      write('#rival span', race.time < 0 ? cash(RIVAL) : them.outAt !== null ? RACE.out : `${them.place}${RACE.ending(them.place)}`);
      $('#rival').classList.toggle('ahead', them.place < me.place);
      if (!this.said && race.time > 0.6 * PACE) {
        this.said = true;
        if (race.time < SAID) shout(WORDS.beat(this.nameOf(rival), cash(RIVAL)));
      }
    }
    const { weather } = race;
    $('#sky').hidden = !weather || !shown;
    if (weather) {
      const { name, lastLap, later, slippery } = TEXT.weather;
      $('#sky').classList.toggle('now', weather.since !== null);
      write('#sky small', name[weather.what]);
      write('#sky b', weather.since !== null ? slippery : race.track.round && race.laps > 1 ? lastLap : later);
    }
    this.pit(race, me, shown);
    $('#wanted').hidden = wanted === null || !shown;
    $('#wanted').classList.toggle('me', wanted === mine);
    if (wanted !== null) {
      write('#wanted b', wanted === mine ? WORDS.onYou : this.nameOf(wanted));
      write('#wanted span', cash(price));
    }
    this.sign(0, rival === wanted ? null : rival, '', race, actors, camera, shown);
    this.sign(1, wanted, cash(price), race, actors, camera, shown);
  }

  /** Tells whoever has a spare on which side of the road the pit lane is, a while before they get there. */
  private pit({ pits, track }: Race, me: Race['racers'][number], shown: boolean): void {
    const { pit } = me.vehicle.fit;
    const ways = shown && pit && pits ? pits.lanes.filter(({ samples: q }) => track.apart(me.s, q[0].s) < AHEAD && track.apart(me.s, q[q.length - 1].s) > 0) : [];
    const next = ways.find((l) => l.route === me.route) ?? ways[0];
    $('#pit').hidden = !next;
    if (!next) return;
    const { name, left, right, fitting } = TEXT.pit;
    write('#pit small', name);
    write('#pit b', (pits!.busy(me) ? fitting : next.lane > 0 ? right : left)(TEXT.addons[pit!].name));
  }

  private sign(i: number, id: number | null, words: string, race: Race, actors: Playing['actors'], camera: THREE.PerspectiveCamera, shown: boolean): void {
    const { e } = this.pointers.all[i];
    const at = id === null ? null : actors.list[id].model.root.position;
    const far = at ? at.distanceTo(camera.position) : 0;
    const there = shown && at && id !== this.mine && racing(race.racers[id!]) && far > SIGN.near && far < SIGN.far;
    // Nobody has to drive back for them, so there is no sign at the edge of the screen.
    if (this.pointers.point(i, camera.position, at ?? { x: 0, z: 0 }, there ? SIGN.lift : Infinity, camera, undefined, undefined, words)) e.hidden = true;
  }

  /** What this player got on top of the money for their place, in dollars, and what for. */
  paid(race: Race): { dollars: number; says: string[] } {
    const bounty = race.bounty!.earned(this.mine);
    const won = beaten(race, this.mine, this.rival) ? RIVAL : 0;
    const says = [won ? WORDS.beaten(cash(won), this.nameOf(this.rival!)) : '', bounty ? WORDS.bounties(cash(bounty)) : ''];
    return { dollars: bounty + won, says: says.filter(Boolean) };
  }
}
