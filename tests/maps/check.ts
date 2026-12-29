import type { Route, Sample, Track } from '../../src/sim/track';

/** Finds the usual mistakes in a map that is made of ways, and says where each of them is. A good map gives an empty list. */
export function mistakes(track: Track): string[] {
  const out: string[] = [];
  const net = track.net!;
  const { routes } = track;
  const worn = new Set(net.ways.filter((w) => w.worn).map((w) => w.name));
  const { halfX, halfZ } = track.world;
  const first = (r: Route): Sample => r.samples[0];
  const last = (r: Route): Sample => r.samples[r.samples.length - 1];
  /** Reports only the first spot of each problem on a road. */
  const said = new Set<string>();
  const say = (r: Route, p: Sample, what: string): void => {
    if (said.has(r.name + what)) return;
    said.add(r.name + what);
    out.push(`${r.name}, ${p.d.toFixed()} m along, at ${p.x.toFixed()}, ${p.z.toFixed()}: ${what}`);
  };

  if (routes[0].s0 !== 0) out.push('the first way has to start at 0');
  if (track.startS < 42 || track.startS > routes[0].s1) out.push('the start line has to be on the first way, with 42 metres of road for the grid behind it');
  if (first(routes[0]).half < 8) out.push('the road at the start is too narrow for the grid');
  for (const r of routes) {
    if (net.loop && r.s1 > net.finish + 0.01) out.push(`${r.name} goes past the end of the lap`);
    if (!r.next!.length && (net.loop || r.s1 < net.finish)) out.push(`${r.name} leads nowhere`);
    if (!r.prev!.length && r.s0 !== 0) out.push(`no road leads to ${r.name}`);
    for (const o of r.next!) {
      const [a, b] = [last(r), first(o)];
      if (Math.hypot(a.x - b.x, a.z - b.z) > 1 || Math.abs(a.y - b.y) > 0.5) say(r, a, `it does not meet ${o.name}`);
      else if (a.tx * b.tx + a.tz * b.tz < 0.8) say(r, a, `it meets ${o.name} at a sharp corner`);
    }
    r.samples.forEach((p, i) => {
      if (Math.abs(p.x) > halfX - p.half - 6 || Math.abs(p.z) > halfZ - p.half - 6) say(r, p, 'it is too close to the edge of the land');
      if (!p.solid) return;
      for (const lane of [-0.8, 0, 0.8]) {
        const [x, z] = [p.x - p.tz * p.half * lane, p.z + p.tx * p.half * lane];
        if (track.lavaAt(x, z) > p.y - 0.8) say(r, p, 'lava lies on the road');
        // A worn track may run along the side of a hill. The slope across every other road is small, so a big difference is the bank of another road, or the end of a bridge.
        if (!p.deck && !worn.has(r.name) && Math.abs(track.heightAt(x, z) - p.y - (p.tilt ?? 0) * p.half * lane) > 1.5) say(r, p, 'the ground is not as high as the road');
      }
      const q = r.samples[i + 1];
      if (q?.solid && !p.deck && !q.deck && Math.abs(q.y - p.y) / r.step > 0.6) say(r, p, 'it is too steep');
    });
  }
  // Roads that cross are either on the same level or far enough above each other.
  routes.forEach((r, i) => {
    for (const o of routes.slice(i)) {
      for (const p of r.samples) {
        if (!p.solid) continue;
        for (const q of o.samples) {
          if (!q.solid || (r === o && Math.abs(p.d - q.d) < 60) || Math.hypot(p.x - q.x, p.z - q.z) > Math.min(p.half, q.half)) continue;
          const over = Math.abs(p.y - q.y);
          if (over > 1.5 && over < 5) say(r, p, `${o.name} is too close above or below it`);
          else if (over >= 5 && !(p.y > q.y ? p : q).deck) say(r, p, `it crosses ${o.name} without a bridge`);
        }
      }
    }
  });
  return out;
}
