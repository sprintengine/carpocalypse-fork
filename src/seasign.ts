import type { Sound } from './audio';
import type { Playing } from './playing';
import { clamp, smoothstep } from './sim/noise';
import type { Race } from './sim/race';
import { catches, frontAt, onBeach, WAVE, waveAt, washed } from './sim/surf';

/** From when on people are told before a fork, in seconds. */
const EARLY = 8;
/** Whoever stands or crawls is expected to pick up speed again, in metres per second. */
const CRAWL = 16;

/** The beach with a wave that would catch this racer at the pace at which they drive, or null. */
export function warning(race: Race, id: number): string | null {
  const { shore, net } = race.track.map;
  const me = race.racers[id];
  if (!shore || !net || me.finishedAt !== null || race.time <= 0) return null;
  const pace = Math.max(CRAWL, me.vehicle.speed);
  for (const b of shore.beaches) {
    const left = (net.places[b.fork] - me.s) / pace;
    if (left > EARLY || me.s > b.to || !catches(b, race.time, me.s, pace)) continue;
    if (left > 0) return b.fork;
    // Whoever is up on the dry road does not have to know, and nobody else before they can see it.
    if (me.route.name.startsWith('main') && waveAt(b, race.time).state === 1) return b.fork;
  }
  return null;
}

/** Announces a big wave to whoever it would catch, once for each beach, and lets it rumble. */
export class SeaSign {
  /** The beaches whose wave was announced already. */
  private readonly told = new Set<string>();
  private loud = false;

  constructor(private readonly sound: Sound, private readonly announce: () => void) {}

  /** Another race begins, with all of its waves. */
  clear(): void {
    this.told.clear();
  }

  tick({ stage, race, mine, eye, demo, after }: Playing): void {
    const { shore } = stage.track.map;
    if (!shore || demo) return;
    const { time } = race;
    const say = after ? null : warning(race, mine);
    if (say && !this.told.has(say)) {
      this.told.add(say);
      this.announce();
      this.sound.beep(0.4);
    }
    let rumble = 0;
    for (const b of shore.beaches) {
      const { state, since } = waveAt(b, time);
      const { pos } = race.racers[eye].vehicle;
      const [along, side] = onBeach(b, pos.x, pos.z);
      const off = Math.hypot(along - clamp(along, 0, b.long), side - frontAt(b, since));
      if (state) rumble = Math.max(rumble, clamp(1 - off / 150, 0, 1) * smoothstep(-WAVE.warn, -0.5, since) * (1 - smoothstep(0.3, 2, since)));
    }
    if (rumble > 0 || this.loud) this.sound.quake(rumble * 0.75);
    this.loud = rumble > 0;
  }

  /** Whether somebody stands in the water of a wave now. */
  static wet({ stage, race }: Playing, id: number): boolean {
    const { x, y, z } = race.racers[id].vehicle.pos;
    return !!stage.track.map.shore?.beaches.some((b) => washed(b, race.time, x, y, z));
  }
}
