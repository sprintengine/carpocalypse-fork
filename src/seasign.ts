import type { Sound } from './audio';
import type { Playing } from './playing';
import { clamp, smoothstep } from './sim/noise';
import type { Race } from './sim/race';
import { catches, frontAt, onBeach, WAVE, waveAt, washed } from './sim/surf';

/** From when on people are told before a fork, in seconds, and when it is too late for them to choose. */
const [EARLY, LATE] = [8, 1.2];
/** Whoever stands or crawls is expected to pick up speed again, in metres per second. */
const CRAWL = 16;
export const WORDS = { fork: 'Wave! Take the high road', road: 'Wave coming! Hold on' };

/**
 * What this racer should hear about the waves now, and of which beach. It speaks only of a wave that would catch them at the
 * pace at which they drive, and tells them to leave the low road only where they still can.
 */
export function warning(race: Race, id: number): { fork: string; words: string } | null {
  const { shore, net } = race.track.map;
  const me = race.racers[id];
  if (!shore || !net || me.finishedAt !== null || race.time <= 0) return null;
  const pace = Math.max(CRAWL, me.vehicle.speed);
  for (const b of shore.beaches) {
    const left = (net.places[b.fork] - me.s) / pace;
    if (left > EARLY || me.s > b.to || !catches(b, race.time, me.s, pace)) continue;
    if (left > LATE) return { fork: b.fork, words: WORDS.fork };
    // Whoever is up on the dry road does not have to know, and nobody else before they can see it.
    const low = left > 0 || me.route.name.startsWith('main');
    if (low && waveAt(b, race.time).state === 1) return { fork: b.fork, words: WORDS.road };
  }
  return null;
}

/** Tells this player in words and with a rumble that a wave is coming, for as long as they can still do something about it. */
export class SeaSign {
  /** What has been said about each beach already. */
  private readonly told = new Set<string>();
  private loud = false;

  constructor(private readonly sound: Sound, private readonly shout: (words: string, warning: boolean) => void) {}

  /** Another race begins, with all of its waves. */
  clear(): void {
    this.told.clear();
  }

  tick({ stage, race, mine, eye, demo, after }: Playing): void {
    const { shore } = stage.track.map;
    if (!shore || demo) return;
    const { time } = race;
    const say = after ? null : warning(race, mine);
    if (say && !this.told.has(say.fork + say.words)) {
      this.told.add(say.fork + say.words);
      this.shout(say.words, true);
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
