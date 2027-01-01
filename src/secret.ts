/** The way into the rally, which nothing in the game tells of: this many presses on the logo of the landing page. */
export const PRESSES = 7;
/** Whoever waits longer than this between two presses begins again, in milliseconds. */
export const PAUSE = 1500;

/** Counts presses. Each call is one of them, at `now` in milliseconds, and is true when it is the last one that was needed. */
export function presses(): (now: number) => boolean {
  let [count, last] = [0, -Infinity];
  return (now) => {
    count = now - last > PAUSE ? 1 : count + 1;
    last = now;
    if (count < PRESSES) return false;
    count = 0;
    return true;
  };
}
