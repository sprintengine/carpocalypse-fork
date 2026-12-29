/** Sorts places into squares, so that the land near a road can be worked out without looking at the whole map. */

const key = (i: number, j: number): number => i * 1000 + j;

/**
 * Prepares to look up all places near a point. A place is `[x, z, ...]` with as many numbers as every other one. What comes
 * back holds the numbers of all places near there, one after the other. The land asks for a hundred thousand points, so all
 * of a square share one list. A square is `cell` metres wide, and `round` of them to each side still count as near.
 */
export function squares(places: readonly (readonly number[])[], cell = 32, round = 2): (x: number, z: number) => Float64Array {
  const own = new Map<number, number[]>();
  for (const p of places) {
    const k = key(Math.floor(p[0] / cell), Math.floor(p[1] / cell));
    const list = own.get(k);
    if (list) list.push(...p);
    else own.set(k, [...p]);
  }
  const near = new Map<number, Float64Array>();
  return (x, z) => {
    const [i, j] = [Math.floor(x / cell), Math.floor(z / cell)];
    const k = key(i, j);
    let list = near.get(k);
    if (!list) {
      const all: number[] = [];
      for (let u = -round; u <= round; u++) for (let v = -round; v <= round; v++) for (const n of own.get(key(i + u, j + v)) ?? []) all.push(n);
      near.set(k, (list = Float64Array.from(all)));
    }
    return list;
  };
}
