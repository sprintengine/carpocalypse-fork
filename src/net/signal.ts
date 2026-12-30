/** From these on, in milliseconds there and back, a connection is only fair, and then poor. */
const FAIR = 90;
const POOR = 180;
export type Signal = 'good' | 'fair' | 'poor' | 'none';

/** How good a connection with this ping is. It is null for somebody whose connection has gone quiet. */
export const signalOf = (ping: number | null): Signal => (ping === null ? 'none' : ping < FAIR ? 'good' : ping < POOR ? 'fair' : 'poor');

/** Whoever drives hears of a lost connection only after so many seconds. The race goes on here meanwhile, and nearly every break is over sooner. */
const BLIP = 5;

/** Says when a lost connection is worth a word. */
export class Alarm {
  private since = 0;

  /** Call this once per frame. `dt` is in seconds. A page that nobody sees does not call it, so sleeping does not count. */
  tick(lost: boolean, driving: boolean, dt: number): boolean {
    this.since = lost ? this.since + dt : 0;
    return lost && (!driving || this.since > BLIP);
  }
}
