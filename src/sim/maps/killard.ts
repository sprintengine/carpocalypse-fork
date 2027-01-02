import { TEXT } from '../../text';
import { clamp, lerp, smoothstep } from '../noise';
import { curve } from '../track';
import { cover, HALF, HOUSES, land, offPad, PAD, STATION } from './killard/survey';
import { ridges, type Ridge } from './killard/rocks';
import type { Gap, MapData, P, Patch, Side, Way } from './map';

/**
 * One long race on a real headland in County Down. It starts at the crossroads at Kilclief, follows the shore out to Killard Point, comes
 * back along Benderg Bay and the strand to Ballyhornan, climbs the road on top of the cliff, and crosses the headland to the old radar station.
 */
type XZ = [number, number];
/** The line was drawn by hand on a map with one point for each real metre. This is where its corner lies, and how much smaller the game is. */
const [LEFT, TOP, SIZE] = [-2532.7, 1980.25, 0.68182];
const g = ([x, y]: XZ): XZ => [(x + LEFT) * SIZE, (y - TOP) * SIZE];
const LOW = 3.9;
/** A place on the concrete of the radar station, in metres from its middle, as one on the drawing. */
const pad = (x: number, z: number): XZ => [(PAD.x + x) / SIZE - LEFT, (PAD.z + z) / SIZE + TOP];

/** Where roads meet: the place on the drawing, and the height, if it is not that of the land. */
const NODES: Record<string, [at: XZ, y?: number]> = {
  line: [[2232, -75]], field: [[2276, -75]], ring: [[2196, 345]], cottages: [[2238, 790]], slip: [[2246, 944]], craig: [[3205, 1313], 8], bay: [[3107, 1746], 5],
  steps: [[2420, 1627], 5], hill: [[2300, 1418]], ramp: [[2190, 2016], 7], village: [[1584, 2592]], sands: [[1690, 2655], 4.6], isle: [[1925, 3262], 5], fairy: [[2236, 3500], 9], sound: [[1712, 3400], 3.6], farm: [[2041, 1722]], brae: [[2292, 1240]], end: [[3246, 1510]],
};
const nodeY = new Map<string, number>();
function high(n: string): number {
  const known = nodeY.get(n);
  if (known !== undefined) return known;
  const [at, y] = NODES[n];
  const [x, z] = g(at);
  let [sum, count] = [0, 0];
  for (let a = -24; a <= 24; a += 6) for (let b = -24; b <= 24; b += 6) { sum += Math.max(LOW, land(x + a, z + b)); count++; }
  nodeY.set(n, y ?? sum / count);
  return nodeY.get(n)!;
}

interface Jump { at: XZ; rise: number; ramp?: number; land?: number }
interface Hole { at: XZ; long: number; rise: number; ramp?: number }
interface Plan extends Partial<Pick<Way, 'half' | 'mark' | 'colour' | 'ground' | 'bank' | 'pull' | 'rails' | 'widths'>> {
  name: string; from: string; to: string;
  /** Where the road is how wide to each side. */
  wide?: [at: XZ, half: number][];
  /** The points between both ends, on the drawing. */
  line: XZ[];
  start?: Side;
  /** How far the land is smoothed along the road, in metres. */
  soft?: number;
  /** The height at some parts of its length, from 0 to 1, in place of the land. */
  set?: [number, number][];
  jumps?: Jump[]; holes?: Hole[]; boosts?: { at: XZ; lane?: number; top?: number }[]; patches?: { ground: string; from: XZ; to: XZ; fade?: number }[];
}
const table = (t: [number, number][], f: number): number => {
  const i = t.findIndex((q) => q[0] > f);
  if (i <= 0) return t[i < 0 ? t.length - 1 : 0][1];
  const [a, b] = [t[i - 1], t[i]];
  return lerp(a[1], b[1], smoothstep(0, 1, (f - a[0]) / (b[0] - a[0])));
};
const length = (p: P[]): number => p.reduce((n, q, i) => (i ? n + Math.hypot(q[0] - p[i - 1][0], q[1] - p[i - 1][1]) : 0), 0);

/** Takes the kinks out of a line that was drawn by hand. Both ends stay where they are. */
function round(line: XZ[]): XZ[] {
  for (let n = 0; n < 2; n++) line = line.map(([x, z], i) => {
    const reach = Math.min(i, line.length - 1 - i, 400);
    let [a, b, much] = [0, 0, 0];
    for (let k = -reach; k <= reach; k++) {
      const [u, v] = line[i + k];
      const e = Math.exp(-((u - x) ** 2 + (v - z) ** 2) / 90);
      if (e < 0.01) continue;
      [a, b, much] = [a + u * e, b + v * e, much + e];
    }
    return [a / much, b / much];
  });
  return line;
}
function road({ name, from, to, line, start, soft = 16, set, jumps = [], holes = [], boosts = [], patches = [], wide, ...rest }: Plan): Way {
  const xz = round(curve([NODES[from][0], ...line, NODES[to][0]].map((p): P => [...g(p), 0])).map(([x, z]): XZ => [x, z]));
  const far = [0];
  xz.forEach((p, i) => { if (i) far.push(far[i - 1] + Math.hypot(p[0] - xz[i - 1][0], p[1] - xz[i - 1][1])); });
  const all = far[far.length - 1];
  const raw = xz.map(([x, z], i) => (set ? table(set, far[i] / all) : Math.max(LOW, land(x, z))));
  const [ya, yb] = [high(from), high(to)];
  const points = xz.map(([x, z], i): P => {
    let [sum, much] = [0, 0];
    for (let k = -3 * soft; k <= 3 * soft; k += 2) {
      const d = far[i] + k;
      const e = Math.exp(-(k * k) / (2 * soft * soft));
      sum += e * (d < 8 ? ya : d > all - 8 ? yb : raw[clamp(Math.round((d / all) * (raw.length - 1)), 0, raw.length - 1)]);
      much += e;
    }
    return [x, z, lerp(yb, lerp(ya, sum / much, smoothstep(4, 46, far[i])), smoothstep(4, 46, all - far[i]))];
  });
  /** How far along the road the place is that is nearest to one on the drawing. */
  const d = (at: XZ): number => {
    const [x, z] = g(at);
    let best = 0;
    xz.forEach((p, i) => { if (Math.hypot(p[0] - x, p[1] - z) < Math.hypot(xz[best][0] - x, xz[best][1] - z)) best = i; });
    return Math.round(far[best]);
  };
  return {
    name, mark: 'none', half: 6.5, bank: 4, ...rest, ...(wide && { widths: wide.map(([at, half]): [number, number] => [d(at), half]) }), from, to, points, start,
    kickers: jumps.map((j) => ({ d: d(j.at), rise: j.rise, ramp: j.ramp ?? 16, land: j.land ?? 20 })),
    gaps: holes.map((h): Gap => ({ d: d(h.at), length: h.long, ramp: h.ramp ?? 18, rise: h.rise, deep: 7 })),
    strips: boosts.map((b) => ({ d: d(b.at), lane: b.lane ?? 0, top: b.top ?? 1.2 })),
    patches: patches.map((p): Patch => ({ ground: p.ground, from: d(p.from), to: d(p.to), fade: p.fade ?? 12 })),
  };
}

const [BLUE, RED] = ['#3f8fb5', '#c0392b'];
function ways(): Way[] {
  return [
    road({ name: 'kilclief road', from: 'line', to: 'ring', half: 8, ground: 'tar', line: [[2232, 28], [2237, 94], [2237, 144], [2227, 206], [2206, 260], [2197, 300]] }),
    // Round the back of the houses, through a field with a hairpin in it.
    road({ name: 'the back field', from: 'ring', to: 'cottages', half: 6.5, ground: 'tar', line: [[2196, 387], [2203, 430], [2227, 469], [2244, 502], [2247, 560], [2235, 604], [2205, 616], [2179, 595], [2177, 560], [2171, 530], [2147, 522], [2123, 540], [2116, 570], [2126, 598], [2155, 623], [2200, 647], [2233, 690], [2242, 745]],
      patches: [{ ground: 'grass', from: [2235, 604], to: [2200, 647] }], jumps: [{ at: [2246, 530], rise: 1.3 }, { at: [2170, 630], rise: 1.6 }] }),
    road({ name: 'mill quarter beach', mark: 'black', colour: BLUE, from: 'ring', to: 'cottages', half: 7, ground: 'sand', line: [[2201, 375], [2232, 398], [2272, 412], [2286, 445], [2278, 497], [2273, 576], [2274, 670], [2286, 726], [2275, 760], [2250, 768]],
      jumps: [{ at: [2274, 540], rise: 1.9, ramp: 18 }], boosts: [{ at: [2277, 500] }, { at: [2274, 640], lane: 2 }] }),
    road({ name: 'killard lane', from: 'cottages', to: 'slip', half: 6.5, ground: 'tar', line: [[2224, 818], [2206, 846], [2200, 875], [2206, 905], [2222, 932]] }),
    road({ name: 'the long field', mark: 'cut', colour: RED, from: 'cottages', to: 'slip', half: 6, ground: 'grass', line: [[2226, 812], [2200, 822], [2160, 822], [2130, 833], [2109, 860], [2110, 895], [2130, 920], [2170, 938], [2210, 943]], pull: 0.6,
      boosts: [{ at: [2190, 822] }, { at: [2150, 931] }], jumps: [{ at: [2170, 822], rise: 1.6 }] }),
    // Out along the shore. It dips to the rocks and comes back up.
    road({ name: 'the coast path', from: 'slip', to: 'craig', half: 6.5, ground: 'grass', bank: 3, line: [[2275, 942], [2304, 925], [2335, 908], [2366, 916], [2403, 955], [2437, 975], [2486, 994], [2526, 988], [2569, 963], [2615, 940], [2653, 935], [2689, 927], [2740, 938], [2771, 968], [2795, 1015], [2819, 1074], [2845, 1122], [2886, 1161], [2935, 1208], [2975, 1245], [3024, 1265], [3094, 1281], [3139, 1291], [3175, 1305]],
      patches: [{ ground: 'shingle', from: [2335, 908], to: [2480, 992] }, { ground: 'rock', from: [2760, 950], to: [2860, 1140] }],
      jumps: [{ at: [2590, 952], rise: 1.7 }, { at: [2910, 1183], rise: 1.8 }, { at: [3060, 1275], rise: 2, ramp: 18, land: 24 }], boosts: [{ at: [2450, 980], lane: -2 }, { at: [2960, 1232], lane: 2 }],
      holes: [{ at: [2805, 1040], long: 10, rise: 1.8, ramp: 12 }] }),
    // Round the rocks of the Point, a few metres above the sea, and no rail anywhere.
    road({ name: 'craigthomas', mark: 'black', colour: BLUE, from: 'craig', to: 'bay', half: 6, ground: 'rock', bank: 2.5, rails: false, soft: 10, set: [[0, 8], [0.06, 5.6], [0.28, 4.4], [0.5, 5.4], [0.7, 4.4], [0.86, 4.8], [1, 5]],
      line: [[3231, 1314], [3253, 1293], [3270, 1262], [3275, 1222], [3279, 1185], [3299, 1157], [3311, 1122], [3328, 1092], [3353, 1082], [3369, 1100], [3369, 1135], [3380, 1172], [3414, 1204], [3450, 1226], [3490, 1249], [3526, 1275], [3541, 1318], [3546, 1364], [3540, 1410], [3519, 1452], [3509, 1495], [3507, 1546], [3503, 1599], [3482, 1657], [3452, 1700], [3424, 1732], [3408, 1768], [3388, 1808], [3345, 1842], [3298, 1852], [3258, 1834], [3218, 1804], [3175, 1773], [3144, 1754]],
      holes: [{ at: [3277, 1200], long: 12, rise: 1.6 }, { at: [3474, 1240], long: 11, rise: 1.9 }, { at: [3507, 1560], long: 13, rise: 2.1 }, { at: [3196, 1789], long: 12, rise: 1.6 }],
      wide: [[[3519, 1452], 6], [[3507, 1530], 8.5], [[3490, 1645], 8.5], [[3452, 1700], 6]], boosts: [{ at: [3430, 1214] }, { at: [3538, 1400] }] }),
    // Over the grass behind them, bend after bend.
    road({ name: 'the warren', mark: 'red', from: 'craig', to: 'bay', half: 6, ground: 'grass', line: [[3226, 1334], [3262, 1352], [3308, 1354], [3345, 1338], [3391, 1327], [3428, 1335], [3441, 1368], [3417, 1400], [3361, 1422], [3307, 1434], [3279, 1462], [3283, 1500], [3317, 1526], [3356, 1523], [3391, 1489], [3425, 1462], [3452, 1470], [3455, 1510], [3448, 1555], [3441, 1608], [3417, 1650], [3378, 1670], [3331, 1672], [3291, 1670], [3254, 1688], [3222, 1722], [3178, 1742]],
      patches: [{ ground: 'bog', from: [3361, 1422], to: [3290, 1510] }, { ground: 'humps', from: [3450, 1530], to: [3430, 1630] }], jumps: [{ at: [3320, 1352], rise: 1.5 }, { at: [3375, 1505], rise: 1.4, ramp: 12, land: 14 }, { at: [3236, 1706], rise: 2.1, ramp: 18, land: 24 }] }),
    road({ name: 'benderg bay', from: 'bay', to: 'steps', half: 8, ground: 'sand', line: [[3055, 1748], [3005, 1758], [2926, 1759], [2867, 1745], [2799, 1715], [2709, 1698], [2618, 1676], [2560, 1650], [2493, 1632]],
      set: [[0, 5], [0.5, 5.1], [1, 5]], jumps: [{ at: [2960, 1762], rise: 1.8 }, { at: [2660, 1688], rise: 2 }], boosts: [{ at: [2760, 1706], lane: -3 }] }),
    road({ name: 'the low tide line', mark: 'black', colour: BLUE, from: 'bay', to: 'steps', half: 7, ground: 'wetsand', set: [[0, 5], [0.15, 3.7], [0.82, 3.7], [1, 5]], line: [[3060, 1766], [2980, 1804], [2880, 1814], [2780, 1792], [2680, 1752], [2580, 1698], [2500, 1646]],
      boosts: [{ at: [2900, 1814] }, { at: [2640, 1732], lane: 2 }], jumps: [{ at: [2760, 1785], rise: 1.8 }] }),
    // Up off the beach, on the steep track or straight up through the hollow.
    road({ name: 'the steep track', mark: 'red', from: 'steps', to: 'hill', half: 6, ground: 'dirt', soft: 10, set: [[0, 5], [0.12, 6], [0.9, 26], [1, 26]], line: [[2385, 1630], [2347, 1640], [2321, 1620], [2313, 1580], [2323, 1530], [2328, 1480], [2320, 1445]], jumps: [{ at: [2326, 1500], rise: 1.5 }] }),
    road({ name: 'the hollow', mark: 'cut', colour: RED, from: 'steps', to: 'hill', half: 5.5, ground: 'bog', soft: 10, set: [[0, 5], [0.12, 6], [0.9, 26], [1, 26]], line: [[2400, 1618], [2401, 1590], [2420, 1555], [2455, 1527], [2472, 1500], [2452, 1476], [2400, 1472], [2350, 1455]], pull: 0.8, boosts: [{ at: [2410, 1570] }] }),
    road({ name: 'the farm fields', from: 'hill', to: 'ramp', half: 6.5, ground: 'grass', soft: 14, line: [[2278, 1403], [2254, 1397], [2240, 1420], [2241, 1486], [2237, 1540], [2214, 1600], [2186, 1664], [2145, 1722], [2114, 1760], [2111, 1806], [2136, 1852], [2171, 1878], [2208, 1889], [2245, 1880], [2270, 1853], [2294, 1834], [2320, 1842], [2336, 1874], [2333, 1915], [2312, 1950], [2277, 1988], [2235, 2010]],
      jumps: [{ at: [2242, 1470], rise: 1.7 }, { at: [2165, 1692], rise: 2.1, ramp: 18, land: 24 }, { at: [2285, 1980], rise: 2, ramp: 18, land: 24 }], patches: [{ ground: 'dirt', from: [2208, 1889], to: [2235, 2010] }], boosts: [{ at: [2205, 1620], lane: -2 }] }),
    road({ name: 'the strand', from: 'ramp', to: 'sands', half: 8.5, ground: 'sand', set: [[0, 7], [0.08, 5], [1, 4.6]], line: [[2153, 2036], [2088, 2088], [2019, 2138], [1946, 2186], [1892, 2243], [1844, 2312], [1809, 2388], [1769, 2476], [1726, 2568]],
      jumps: [{ at: [2050, 2115], rise: 1.9 }, { at: [1825, 2350], rise: 2.2, ramp: 18, land: 24 }], boosts: [{ at: [1925, 2206], lane: 3 }, { at: [1790, 2430], lane: -3 }], patches: [{ ground: 'wetsand', from: [1946, 2186], to: [1809, 2388] }] }),
    // Through the shallow water to Guns Island, all the way round it, and back through the sound.
    road({ name: 'the wade', from: 'sands', to: 'isle', half: 8, ground: 'ford', soft: 7, set: [[0, 4.6], [0.1, 1.25], [0.47, 1.25], [0.56, 4.6], [0.68, 4.6], [0.76, 1.25], [0.9, 1.25], [1, 5]], line: [[1686, 2740], [1710, 2820], [1758, 2895], [1806, 2965], [1842, 3040], [1872, 3120], [1896, 3200]],
      jumps: [{ at: [1842, 3050], rise: 2, ramp: 18, land: 24 }], boosts: [{ at: [1700, 2800], lane: 3 }, { at: [1780, 2928], lane: -3 }], patches: [{ ground: 'sand', from: [1815, 2985], to: [1860, 3080] }] }),
    road({ name: 'guns island', from: 'isle', to: 'fairy', half: 8, ground: 'grass', bank: 2.5, rails: false, soft: 10, set: [[0, 5], [0.25, 8], [0.45, 6.5], [0.7, 10], [1, 9]], line: [[1948, 3306], [1990, 3322], [2030, 3310], [2070, 3304], [2112, 3322], [2150, 3326], [2180, 3324], [2198, 3350], [2210, 3394], [2234, 3438]],
      jumps: [{ at: [2050, 3306], rise: 1.6 }], boosts: [{ at: [2130, 3326] }] }),
    road({ name: 'the sea ledge', mark: 'black', colour: BLUE, from: 'fairy', to: 'sound', half: 6, ground: 'rock', bank: 2.5, rails: false, soft: 9, set: [[0, 9], [0.1, 5.4], [0.3, 4.8], [0.42, 1.25], [0.53, 1.25], [0.6, 4.8], [0.8, 4.4], [0.88, 1.25], [0.96, 1.25], [1, 3.6]],
      line: [[2240, 3560], [2220, 3620], [2206, 3690], [2170, 3742], [2126, 3790], [2084, 3834], [2062, 3900], [2030, 3958], [1980, 3986], [1926, 3980], [1884, 3944], [1862, 3896], [1862, 3840], [1838, 3780], [1812, 3700], [1800, 3620], [1796, 3556], [1766, 3510], [1744, 3460]],
      holes: [{ at: [2212, 3660], long: 13, rise: 1.8 }], boosts: [{ at: [2105, 3812] }, { at: [1960, 3986] }, { at: [1822, 3735] }], jumps: [{ at: [1806, 3660], rise: 1.3 }] }),
    road({ name: 'over the island', mark: 'red', from: 'fairy', to: 'sound', half: 6, ground: 'grass', soft: 15, set: [[0, 9], [0.05, 11], [0.3, 37], [0.45, 42], [0.6, 39], [0.8, 20], [0.92, 7], [1, 3.6]], line: [[2222, 3540], [2186, 3556], [2140, 3530], [2094, 3490], [2048, 3496], [2034, 3538], [2070, 3576], [2124, 3604], [2130, 3650], [2090, 3684], [2030, 3670], [1980, 3680], [1966, 3730], [1990, 3780], [1980, 3826], [1936, 3824], [1904, 3776], [1900, 3710], [1890, 3640], [1872, 3570], [1830, 3500], [1780, 3446]],
      jumps: [{ at: [2110, 3598], rise: 1.4, ramp: 12, land: 14 }, { at: [1896, 3670], rise: 2.2, ramp: 18, land: 26 }], boosts: [{ at: [1901, 3730] }] }),
    road({ name: 'the sound', from: 'sound', to: 'village', half: 8, ground: 'ford', soft: 8, set: [[0, 3.6], [0.07, 1.25], [0.27, 1.25], [0.34, 4.6], [0.55, 5], [0.84, 6], [1, 10]], line: [[1676, 3330], [1620, 3262], [1560, 3196], [1510, 3120], [1504, 3050], [1536, 2980], [1584, 2920], [1606, 2850], [1588, 2780], [1560, 2730], [1566, 2660]],
      jumps: [{ at: [1506, 3090], rise: 1.7 }, { at: [1600, 2885], rise: 1.8 }], boosts: [{ at: [1650, 3298] }, { at: [1607, 2830], lane: 2 }], patches: [{ ground: 'rock', from: [1540, 3170], to: [1590, 2910] }, { ground: 'shingle', from: [1595, 2900], to: [1580, 2765] }, { ground: 'tar', from: [1572, 2755], to: [1584, 2592] }] }),
    // The road on top of the cliff. It rises and falls so much that cars leave the ground.
    road({ name: 'the cliff road', from: 'village', to: 'farm', half: 6.5, ground: 'tar', bank: 2.5, rails: false, soft: 24, line: [[1591, 2530], [1604, 2485], [1594, 2440], [1612, 2389], [1645, 2345], [1650, 2300], [1690, 2262], [1738, 2238], [1766, 2192], [1816, 2158], [1872, 2142], [1905, 2098], [1942, 2050], [1985, 1985], [2014, 1940], [2014, 1890], [2036, 1840], [2038, 1780]],
      boosts: [{ at: [1601, 2470] }, { at: [1845, 2150] }], jumps: [{ at: [1650, 2316], rise: 1.8 }, { at: [1752, 2215], rise: 2.1, ramp: 18, land: 24 }, { at: [1925, 2073], rise: 2, ramp: 18, land: 24 }, { at: [2026, 1862], rise: 1.6 }] }),
    road({ name: 'the sand lane', mark: 'black', colour: BLUE, from: 'village', to: 'farm', half: 6.5, ground: 'sand', set: [[0, 10], [0.06, 9.8], [0.15, 4.5], [0.62, 4.5], [0.75, 7], [0.95, 20], [1, 20]], line: [[1602, 2552], [1640, 2510], [1676, 2450], [1696, 2380], [1730, 2310], [1790, 2250], [1850, 2205], [1920, 2150], [1978, 2090], [2018, 2030], [2048, 1965], [2072, 1900], [2070, 1835], [2046, 1772]],
      boosts: [{ at: [1680, 2400] }, { at: [1820, 2227], lane: 2 }, { at: [1960, 2110] }], jumps: [{ at: [1760, 2279], rise: 2, ramp: 18 }, { at: [2005, 2040], rise: 2.5, ramp: 20, land: 26 }] }),
    road({ name: 'killard road', from: 'farm', to: 'brae', half: 6.5, ground: 'tar', line: [[2050, 1695], [2069, 1627], [2078, 1572], [2089, 1486], [2106, 1404], [2130, 1322], [2158, 1242], [2177, 1169], [2190, 1118], [2206, 1082], [2230, 1072], [2248, 1092], [2250, 1150], [2260, 1205]],
      jumps: [{ at: [2085, 1520], rise: 1.8 }, { at: [2143, 1282], rise: 2, ramp: 18, land: 24 }], boosts: [{ at: [2098, 1440], lane: 2 }], patches: [{ ground: 'grass', from: [2248, 1092], to: [2292, 1240] }] }),
    road({ name: 'the hay field', mark: 'cut', colour: RED, from: 'farm', to: 'brae', half: 6, ground: 'grass', soft: 26, line: [[2038, 1690], [2018, 1640], [2012, 1570], [2036, 1510], [2024, 1440], [2052, 1375], [2060, 1310], [2100, 1240], [2130, 1160], [2160, 1085], [2200, 1046], [2240, 1044], [2258, 1085], [2254, 1150], [2262, 1205]], pull: 0.7,
      jumps: [{ at: [2014, 1600], rise: 2.3, ramp: 18, land: 26 }, { at: [2056, 1345], rise: 2.3, ramp: 18, land: 26 }], boosts: [{ at: [2032, 1480] }, { at: [2085, 1265] }] }),
    // Over the headland, and past the big dish to the line.
    road({ name: 'over the top', from: 'brae', to: 'end', half: 8, ground: 'grass', line: [[2347, 1254], [2420, 1246], [2490, 1278], [2569, 1284], [2650, 1293], [2721, 1326], [2768, 1366], pad(-84, -14), pad(-58, -8), pad(-32, 6), pad(-6, 13), pad(20, 8), pad(42, -6), pad(64, -12), pad(90, -10), [3070, 1440], [3125, 1465], [3200, 1490]],
      wide: [[pad(-90, -14), 8], [pad(-50, -5), 9], [pad(52, -10), 9], [pad(90, -10), 8]],
      jumps: [{ at: [2450, 1260], rise: 1.7 }, { at: [2651, 1293], rise: 2.3, ramp: 18, land: 26 }, { at: pad(70, -12), rise: 2, ramp: 18, land: 26 }], boosts: [{ at: [2600, 1286], lane: -2 }, { at: pad(4, 13) }, { at: [3100, 1453] }], patches: [{ ground: 'humps', from: [2500, 1280], to: [2570, 1284] }, { ground: 'concrete', from: pad(-74, -12), to: pad(76, -12), fade: 4 }, { ground: 'tar', from: pad(80, -11), to: [3246, 1510] }] }),
    road({ name: 'field start', start: 'left', from: 'field', to: 'ring', half: 6, ground: 'grass', line: [[2277, 28], [2280, 94], [2284, 150], [2275, 205], [2240, 258], [2208, 302]] }),
  ];
}

/** A solid block that stands at a place, from some metres below the ground up to `high` metres above it. */
function block(x: number, z: number, yaw: number, wide: number, long: number, y: number, high: number): Float32Array {
  const out: number[] = [];
  for (const a of [-0.5, 0.5]) for (const b of [-0.5, 0.5]) for (const u of [-3, high]) out.push(x + a * wide * Math.cos(yaw) + b * long * Math.sin(yaw), y + u, z - a * wide * Math.sin(yaw) + b * long * Math.cos(yaw));
  return Float32Array.from(out);
}
let hard: Float32Array[] | undefined;
let stones: Ridge[] | undefined;
/** The ridges of rock on the shore, with room for every road. */
export function shoreRocks(): Ridge[] {
  const near = new Map<string, [number, number, number][]>();
  for (const w of (net ??= build()).ways) for (const [x, z] of w.points) {
    const key = `${Math.floor(x / 24)},${Math.floor(z / 24)}`;
    (near.get(key) ?? near.set(key, []).get(key)!).push([x, z, w.half + 1]);
  }
  return (stones ??= ridges((x, z) => {
    let best = 40;
    const [u, v] = [Math.floor(x / 24), Math.floor(z / 24)];
    for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) for (const [px, pz, half] of near.get(`${u + a},${v + b}`) ?? []) best = Math.min(best, Math.hypot(px - x, pz - z) - half);
    return best;
  }));
}
/** The radar station, and every house that somebody can reach who leaves the road. */
function solids(ways: readonly Way[]): Float32Array[] {
  const out = Object.values(STATION).map(({ x, z, yaw, size: [w, h, l] }) => block(PAD.x + x, PAD.z + z, yaw, w, l, PAD.y, h));
  for (const { x, z, yaw, wide, long } of HOUSES) {
    let near = Infinity;
    for (const w of ways) for (const [a, b] of w.points) near = Math.min(near, Math.hypot(a - x, b - z) - w.half);
    const size = Math.hypot(wide, long) / 2;
    if (near < size + 30 && near > size + 1 && offPad(x, z) >= 16) out.push(block(x, z, yaw, wide, long, land(x, z), 5));
  }
  // Rocks that lie in the sea or far from the road are only drawn.
  for (const q of shoreRocks()) if (ways.some((w) => w.points.some(([a, b]) => Math.hypot(a - q.x, b - q.z) < 26))) out.push(block(q.x, q.z, q.yaw, q.wide * 0.8, q.long * 0.86, q.y, q.high * 0.72));
  return out;
}

let net: MapData['net'];
/** Where two roads lead to the same place, it is as far along the race as the middle of both. */
function build(): NonNullable<MapData['net']> {
  const all = ways();
  const places: Record<string, number> = { line: 0, field: 0 };
  for (const { to } of all) {
    const into = all.filter((w) => w.to === to && !w.start);
    places[to] = into.reduce((sum, w) => sum + places[w.from] + length(w.points), 0) / into.length;
  }
  return { ways: all, places, finish: Math.round(places.end - 62) };
}

export const killard: MapData = {
  ...TEXT.maps.killard, also: ['hardcore', 'rally'], skulls: 3, half: HALF, look: 'killard',
  get net() { return (net ??= build()); },
  get solids() { return (hard ??= solids((net ??= build()).ways)); },
  drowns: true,
  grounds: {
    concrete: { grip: 1.08, colour: '#a19e94' }, ford: { grip: 0.96, colour: '#b9a982', dust: '#dff3fa' }, tar: { grip: 1.1, colour: '#4b4d52' }, grass: { grip: 0.86, colour: '#6f9a3e' }, humps: { grip: 0.86, colour: '#6f9a3e', bumps: { rise: 0.6, every: 17 } },
    shingle: { grip: 0.88, colour: '#a59a86' }, rock: { grip: 1.02, colour: '#6d6a66' }, bog: { grip: 0.72, top: 0.84, colour: '#5f6d33', sound: 'mud' },
    sand: { grip: 0.8, top: 0.92, colour: '#dcc48d' }, wetsand: { grip: 0.9, colour: '#a08d68' }, dirt: { grip: 0.95, colour: '#8c6a45' },
  },
  main: { points: [], half: 7.5 }, branches: [], river: [], startS: 50, land,
  ground: ({ x, z, road: on }) => { const [sand, rock] = cover(x, z); return [0, offPad(x, z) < 1 ? 0 : clamp(1 - (sand + rock) * 1.6, 0, 1) * (1 - on), 0]; },
  surface: () => 'dirt', strips: [],
  scatter: ({ r, add, roadDist }) => {
    for (let i = 0; i < 26000; i++) {
      const [x, z, size] = [(r() * 2 - 1) * (HALF[0] - 20), (r() * 2 - 1) * (HALF[1] - 20), r()];
      const [sand, rock, rough] = cover(x, z);
      if (land(x, z) < 2.2 || roadDist(x, z) < 4 || offPad(x, z) < 6) continue;
      if (rock > 0.6) { if (i % 3 === 0) add('rock', x, z, 0.35 + size * size * 1.1, 0.2); }
      else if (rough > 0.6 && sand < 0.1 && i % 3) add('bush', x, z, 0.6 + size * 0.9, 0.1);
    }
  },
};
