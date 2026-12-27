import type { Sound } from './audio';
import type { Playing } from './playing';
import { clamp, smoothstep } from './sim/noise';
import { frontAt, onBeach, WAVE, waveAt, washed } from './sim/surf';
import { WATER_Y } from './sim/track';

/** People who are this many metres before the fork can still choose the dry road. */
const BEFORE = 170;

/** Tells this player in words and with a rumble that a wave is coming, for as long as they can still do something about it. */
export class SeaSign {
  /** The last wave that each beach has warned of. */
  private readonly told = new Map<string, number>();
  private loud = false;

  constructor(private readonly sound: Sound, private readonly shout: (words: string, warning: boolean) => void) {}

  /** Another race begins, and its waves start from the first one again. */
  clear(): void {
    this.told.clear();
  }

  tick({ stage, race, mine, eye, demo }: Playing): void {
    const { shore, net } = stage.track.map;
    if (!shore || !net || demo) return;
    const { time } = race;
    let rumble = 0;
    for (const b of shore.beaches) {
      const { state, since } = waveAt(b, time);
      const seen = race.racers[eye];
      const [along, side] = onBeach(b, seen.vehicle.pos.x, seen.vehicle.pos.z);
      const off = Math.hypot(along - clamp(along, 0, b.long), side - frontAt(b, since));
      if (state) rumble = Math.max(rumble, clamp(1 - off / 150, 0, 1) * smoothstep(-WAVE.warn, -0.5, since) * (1 - smoothstep(0.3, 2, since)));
      const me = race.racers[mine];
      const wave = Math.floor((time + b.ahead) / WAVE.every);
      if (state !== 1 || me.finishedAt !== null || this.told.get(b.fork) === wave) continue;
      const fork = net.places[b.fork];
      if (me.s < fork - BEFORE || me.s > b.to - 20 || time <= 0) continue;
      const chooses = me.s < fork;
      // Whoever is up on the dry road does not have to know.
      if (!chooses && me.vehicle.pos.y > WATER_Y + 5) continue;
      this.told.set(b.fork, wave);
      this.shout(chooses ? 'Wave! Take the high road' : 'Wave coming!', true);
      this.sound.beep(0.4);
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
