import { TEXT } from '../../text';
import { drawn, HEADLAND, joined, LEFT, SIZE, solids, TOP, type Nodes, type XZ } from './killard/draw';
import type { MapData, Way } from './map';

/**
 * Laps round the nature reserve at Killard Point, on the same land as the long race. From the Killard road it goes down to the sea, over the
 * braes where the cows are or along the shelf of rock below them, round the Point or over Burney's Hole and up the bull field, along Benderg
 * beach, and back up the brae or the wall.
 */
/** A place in metres from the middle of the reserve, as one on the drawing. */
const o = (x: number, z: number): XZ => [(x + 221.4) / SIZE - LEFT, (z - 341.3) / SIZE + TOP];
const line = (...points: [number, number][]): XZ[] => points.map(([x, z]) => o(x, z));

/** The hill in the bull field. The road winds up it in a spiral, and leaves from the top over its own first round. */
const HILL = { x: 284, z: 151, out: 62, in: 25 };
/** The spiral, from the east side by way of the south. */
const spiral = (from: number, to: number): XZ[] => Array.from({ length: 21 }, (_, i) => {
  const turn = from + ((to - from) * i) / 20;
  const r = HILL.out + ((HILL.in - HILL.out) * i) / 20;
  return o(HILL.x + Math.cos(turn) * r, HILL.z + Math.sin(turn) * r);
});

const NODES: Nodes = {
  line: [o(-519, 72)], field: [o(-538, 72)], lane: [o(-470, -177)], gate: [o(-414, -322), 14], braes: [o(-248, -279), 5.5], craig: [o(112, -102), 9], tip: [o(286, -62), 10],
  sands: [o(158, 214), 5], foot: [o(-273, 138), 5], top: [o(-372, 6), 38],
};

const [BLUE, RED, YELLOW] = ['#3f8fb5', '#c0392b', '#f4d23c'];
function ways(): Way[] {
  const road = drawn(NODES);
  return [
    road({ name: 'killard road', from: 'line', to: 'lane', half: 8, ground: 'tar', line: line([-520, 36], [-520, 4], [-519, -28], [-514, -60], [-506, -91], [-495, -120], [-482, -150]), boosts: [{ at: o(-500, -106), lane: -3 }, { at: o(-500, -106), lane: 3 }] }),
    road({ name: 'the yump', from: 'lane', to: 'gate', half: 8, ground: 'tar', line: line([-456, -206], [-445, -236], [-434, -266], [-424, -296]), holes: [{ at: o(-456, -206), long: 24, rise: 2.2, ramp: 18, drop: 10, deep: 9 }] }),
    road({ name: 'mill quarter', from: 'gate', to: 'braes', half: 7, ground: 'shingle', set: [[0, 14], [0.5, 8], [1, 5.5]], line: line([-400, -351], [-369, -351], [-347, -329], [-324, -306], [-299, -286], [-269, -277]), patches: [{ ground: 'tar', from: o(-414, -322), to: o(-404, -346) }], boosts: [{ at: o(-335, -318) }] }),
    // Up through the cows to the highest place, and down again in one leap.
    road({ name: 'cow braes', colour: YELLOW, from: 'braes', to: 'craig', half: 7, ground: 'grass', set: [[0, 5.5], [0.12, 9], [0.45, 28], [0.6, 42], [0.74, 42], [0.82, 20], [0.9, 9.5], [1, 9]], steep: 0.3,
      line: line([-217, -268], [-193, -248], [-171, -225], [-143, -210], [-116, -226], [-89, -241], [-64, -226], [-55, -195], [-60, -164], [-52, -132], [-28, -112], [4, -104], [36, -102], [68, -103], [90, -103]),
      wide: [[o(-28, -112), 7], [o(36, -102), 9], [o(100, -102), 9]], jumps: [{ at: o(-178, -232), rise: 2, ramp: 16, land: 22 }, { at: o(-58, -172), rise: 1.6 }], boosts: [{ at: o(-102, -234) }, { at: o(-46, -124), top: 1.35 }], holes: [{ at: o(-22, -110), long: 24, rise: 2.2, ramp: 18, drop: 10, deep: 9 }] }),
    road({ name: 'the shelf', mark: 'black', colour: BLUE, from: 'braes', to: 'craig', half: 6, ground: 'rock', rails: false, bank: 2.5, soft: 10, set: [[0, 5.5], [0.1, 5], [0.78, 5.6], [0.92, 9], [1, 9]],
      line: line([-219, -294], [-190, -308], [-161, -321], [-132, -334], [-100, -338], [-71, -326], [-44, -309], [-26, -283], [-12, -254], [-2, -224], [9, -193], [25, -166], [47, -142], [71, -121], [92, -108]),
      holes: [{ at: o(-146, -328), long: 12, rise: 1.7 }, { at: o(-6, -238), long: 12, rise: 1.7 }], boosts: [{ at: o(-180, -312) }, { at: o(-36, -298), lane: 2 }] }),
    road({ name: 'craigthomas', from: 'craig', to: 'tip', half: 8, ground: 'grass', set: [[0, 9], [0.3, 6], [0.6, 12], [1, 10]], line: line([140, -106], [172, -108], [202, -98], [230, -82], [258, -71]),
      jumps: [{ at: o(210, -94), rise: 2, ramp: 18, land: 26 }], boosts: [{ at: o(168, -108), lane: 3 }], patches: [{ ground: 'humps', from: o(128, -102), to: o(180, -106) }] }),
    // Round the rocks of the Point, where the sea has cut the road in three places.
    road({ name: 'the point', mark: 'black', colour: BLUE, from: 'tip', to: 'sands', half: 6.5, ground: 'rock', rails: false, bank: 4, soft: 10, set: [[0, 9], [0.12, 6], [0.9, 5.4], [1, 5]],
      line: line([304, -56], [330, -52], [360, -56], [388, -52], [412, -38], [426, -14], [430, 18], [431, 50], [433, 82], [423, 112], [407, 140], [389, 166], [388, 198], [382, 229], [364, 255], [337, 272], [306, 280], [274, 276], [246, 262], [214, 241], [190, 226]),
      holes: [{ at: o(430, 30), long: 12, rise: 1.8 }, { at: o(412, 132), long: 12, rise: 1.7 }, { at: o(290, 279), long: 12, rise: 1.7 }], wide: [[o(426, -14), 6.5], [o(431, 50), 8], [o(423, 112), 7], [o(398, 153), 9], [o(388, 198), 7.5]], boosts: [{ at: o(429, 2) }, { at: o(330, 274) }] }),
    // Straight over Burney's Hole, round and round up the hill in the bull field, and from its top all the way down to the beach.
    road({ name: 'bull field', colour: RED, from: 'tip', to: 'sands', half: 6.5, ground: 'grass', soft: 9, steep: 0.3, pull: 2.2, set: [[0, 10], [0.1, 17], [0.2, 17], [0.3, 16], [0.42, 20], [0.8, 46], [0.86, 46], [0.95, 12], [1, 5]],
      line: [...line([302, -49], [322, -28], [350, 3.5], [383, 39], [397, 60], [400, 84], [390, 108], [370, 130]), ...spiral(0.15, Math.PI * 2 + Math.PI / 2 - 0.1), ...line([270, 177], [230, 190], [195, 202])],
      wide: [[o(340, -8), 7], [o(383, 39), 8.5], [o(400, 84), 6.5]],
      boosts: [{ at: o(326, -23), lane: -2.6, top: 1.35 }, { at: o(326, -23), lane: 2.6, top: 1.35 }], holes: [{ at: o(350, 3.5), long: 44, rise: 3.4, ramp: 20, drop: 5, fall: 0.02, deep: 1 }, { at: o(264, 179), long: 50, rise: 2.4, ramp: 18, drop: 18, fall: 0.42, deep: 9 }] }),
    road({ name: 'benderg beach', colour: YELLOW, from: 'sands', to: 'foot', half: 8.5, ground: 'sand', set: [[0, 5], [1, 5]], line: line([138, 210], [114, 197], [92, 186], [73, 176], [49, 160], [21, 143], [-10, 136], [-42, 137], [-73, 136], [-102, 122], [-132, 113], [-164, 111], [-196, 117], [-227, 126]),
      jumps: [{ at: o(60, 168), rise: 2.3, ramp: 18, land: 28 }, { at: o(-94, 127), rise: 2.4, ramp: 18, land: 28 }], boosts: [{ at: o(100, 184), lane: 3 }, { at: o(-40, 137), lane: -3 }] }),
    road({ name: 'the low tide line', mark: 'black', colour: BLUE, from: 'sands', to: 'foot', half: 8, ground: 'wetsand', set: [[0, 5], [0.12, 3.7], [0.88, 3.7], [1, 5]], line: line([138, 212], [116, 222], [98, 229], [66, 224], [36, 215], [5, 204], [-26, 197], [-57, 191], [-89, 186], [-120, 181], [-152, 177], [-183, 167], [-212, 155], [-241, 142]),
      jumps: [{ at: o(20, 209), rise: 1.9 }], boosts: [{ at: o(-60, 190), lane: 2 }] }),
    // Two ways up: round all the hairpins, or straight up the side.
    road({ name: 'the brae', from: 'foot', to: 'top', half: 6.5, ground: 'dirt', soft: 10, set: [[0, 5], [0.15, 6], [0.85, 38], [1, 38]], line: line([-305, 137], [-332, 122], [-324, 96], [-294, 86], [-267, 70], [-274, 44], [-305, 41], [-336, 38], [-360, 24]), jumps: [{ at: o(-300, 88), rise: 1.5, ramp: 12, land: 14 }] }),
    road({ name: 'the wall', mark: 'red', from: 'foot', to: 'top', half: 5, ground: 'bog', soft: 9, steep: 0.34, set: [[0, 5], [0.18, 6], [0.78, 38], [1, 38]], line: line([-305, 142], [-333, 156], [-362, 146], [-379, 120], [-379, 88], [-370, 59], [-368, 30]), pull: 0.9 }),
    road({ name: 'farmyard', from: 'top', to: 'line', half: 7.5, ground: 'dirt', set: [[0, 38], [0.3, 43], [0.6, 41], [1, 37]], line: line([-382, -18], [-404, -28], [-426, -14], [-436, 10], [-440, 40], [-442, 70], [-449, 99], [-462, 126], [-486, 142], [-509, 132], [-519, 108]), jumps: [{ at: o(-441, 50), rise: 1.9, ramp: 16, land: 24 }], patches: [{ ground: 'tar', from: o(-486, 142), to: o(-519, 72) }], boosts: [{ at: o(-437, 16) }] }),
    road({ name: 'field start', start: 'left', from: 'field', to: 'lane', half: 6, ground: 'grass', line: line([-540, 36], [-540, 3], [-539, -29], [-534, -60], [-524, -91], [-509, -119], [-492, -146]) }),
  ];
}

let net: MapData['net'];
let hard: Float32Array[] | undefined;
const build = (): NonNullable<MapData['net']> => (net ??= joined(ways(), ['line', 'field']));

export const killardloop: MapData = {
  ...TEXT.maps.killardloop, ...HEADLAND, also: ['hardcore', 'rally'], skulls: 3, startS: 60,
  get net() { return build(); },
  get solids() { return (hard ??= solids(build().ways)); },
};
