import * as THREE from 'three';
import { buildCliffs } from '../sim/cliffs';
import { MAPS, trackOf, type MapId } from '../sim/maps';
import { stream } from '../sim/maps/runawaygorge';
import { buildProps, type Prop } from '../sim/props';
import type { Race } from '../sim/race';
import type { Track } from '../sim/track';
import type { V3 } from '../sim/vec';
import { Particles } from './fx';
import { free } from './kit';
import { CARNIVAL, carnivalGround, carnivalPaint, carnivalPiste, carnivalSky } from './carnival';
import { carnivalThings, RIDES, ROOFS } from './carnivalworks';
import { plantGeometry } from './plants';
import { buildClutter, buildCliffScenery, buildDressing, buildGround, buildScenery, buildSky, buildStrips } from './land';
import { buildArena } from './arena';
import { COAST, coastGround, coastLines, coastPiste, coastShade, coastSky } from './coast';
import { POSTS } from './coastkit';
import { coastGeometry, coastThings } from './coastworks';
import { columns, HELL, hazards, hellAir, hellGround, hellLava, hellPiste, hellSky, hellTick } from './hell';
import { dunesAir, dunesGround, dunesSky, dunesStacks, dunesThings, SAND } from './dunes';
import { FROST, frostGround, frostWater } from './frost';
import { canopy, type Felled, JUNGLE, jungleGeometry, jungleSky, jungleSoil, jungleThings, MURKY, UNDERGROWTH } from './jungle';
import { buildLava, buildPlainSky, PLAIN_HAZE, plainGround, plainPiste } from './plain';
import type { View } from './level';
import { roofShade } from './roadside';
import { HAZE, raise, Shade } from './rock';
import { NOON, RIVER_TINT, RUNAWAY, runawayGround, runawayPaint, runawayPiste, runawaySky } from './runaway';
import { runawayShade, runawayThings } from './runawayworks';
import { scrapGeometry } from './scrap';
import { SCRAP, scrapGround, scrapPiste, scrapSky } from './scrapland';
import { OWN, scrapShade, scrapThings } from './scrapyard';
import { hasLand } from './real/load';
import { Trees, type Tree, type TreeKind } from './real/trees';
import { buildAlps, buildPiste, buildTiles } from './snow';
import { yardGround, yardThings } from './yard';
import { Turf } from './turf';
import { buildWater, groundGlsl, groundPicture } from './water';

/** The light and the haze of a map. */
export interface Air {
  /** The colour of things that are far away, and where it starts and ends. */
  haze: THREE.ColorRepresentation;
  fog: [near: number, far: number];
  sun: [colour: string, strength: number];
  above: string;
  below: string;
  ambient: number;
  /** How much light the land and the sky throw back. Snow is so bright that it needs less of it. */
  shine: number;
  bloom: number;
  /** How many times brighter the light around a vehicle is in the garage. */
  garage: number;
  /** How much light only vehicles get, on a map so dark that nobody could see their paint. */
  bulbs: number;
  /** How strong the shafts of sunlight are, and how much hot air bends the view. */
  shafts: number;
  heat: number;
}
const DAY: Air = { haze: HAZE, fog: [160, 1250], sun: ['#ffe2bb', 4.5], above: '#b3c7e4', below: '#a5826a', ambient: 1.35, shine: 0.75, bloom: 0.22, garage: 1, bulbs: 0, shafts: 0.5, heat: 0.15 };

/** Everything that is drawn for one map, apart from the vehicles. */
export interface Stage {
  id: MapId;
  track: Track;
  props: Prop[];
  shade: Shade;
  fx: Particles;
  group: THREE.Group;
  sky: THREE.Group;
  air: Air;
  scenery: ReturnType<typeof buildScenery>;
  /** The trees of the realistic look. */
  woods: Trees | null;
  /** Small and glowing things, which are left out of every mirror image. */
  small: THREE.Object3D[];
  water: ReturnType<typeof buildWater> | null;
  /** Where a waterfall lands, if there is one. */
  foot: V3 | null;
  /** Gets the ground around a place ready at once, for when the camera jumps there. */
  arrive: (eye: THREE.Vector3) => void;
  /** Puts the sky around a place. */
  around: (eye: THREE.Vector3) => void;
  tick: (t: number, dt: number, camera: THREE.Camera) => void;
  /** Takes one giant tree out of the jungle, so that it can fall. */
  fell?: (p: Prop) => Felled;
  /** Moves what follows the clock of the race, such as lava that comes and goes. */
  timed: (time: number, eye: THREE.Vector3, race?: Race | null) => void;
  /** A bumper of the fair has thrown somebody off, and lights up. */
  bump?: (i: number) => void;
  dispose: () => void;
}

/** Whether a piece of the ground lies so deep in the sea that nobody ever sees it. A wave that draws back shows the ground near a beach. */
const sunken = (track: Track, x: number, z: number, high: number): boolean =>
  high < 0 && !track.map.shore?.beaches.some((b) => Math.hypot(x - b.x - b.tz * -30 - b.tx * b.long / 2, z - b.z - b.tx * 30 - b.tz * b.long / 2) < b.long / 2 + 90);

/** The realistic tree for one of the plain ones. It is as wide at the foot, so that wheels meet the trunk that people see. */
const GROWN = ['tree', 'pine', 'snowpine'];
function grown(p: Prop, shade: Shade): Tree {
  const kind: TreeKind = p.kind === 'pine' || p.kind === 'snowpine' ? 'pine' : (['oak', 'ash', 'oak', 'ash', 'sapling', 'oak'] as const)[p.variant % 6];
  const size = p.scale * { oak: 0.72, ash: 0.78, sapling: 1.05, pine: 0.7 }[kind];
  return { kind, snow: p.kind === 'snowpine', x: p.x, y: p.y, z: p.z, yaw: p.yaw, size, light: [shade.sun(p.x, p.y + 1.5, p.z), shade.sky(p.x, p.y + 1, p.z)] };
}

/** What cannot be seen from far away. */
const SMALL = ['bush', 'cactus', 'fence'];

/** `phone` leaves things out, `grand` shows more of them, `lush` covers the land in grass, `thick` says how much of it there is, and `view` says how far away they stay. */
export function buildStage(id: MapId, phone: boolean, grand: boolean, lush: boolean, view: View, thick = lush ? 3 : 0): Stage {
  const track = trackOf(id);
  /** The red canyon with the railway. */
  const rails = track.map.look === 'runaway';
  raise(rails ? NOON : undefined);
  const props = buildProps(track);
  const cliffs = buildCliffs(track);
  const jungle = track.map.look === 'jungle';
  /** The arena in the desert. */
  const sand = track.map.arena?.look === 'sand' ? dunesThings(track, phone) : null;
  /** The city built out of scrap. */
  const scrap = track.map.look === 'scrap';
  /** The road along the sea, in a storm. */
  const coast = track.map.look === 'coast';
  /** The fair at night. */
  const fair = track.map.look === 'carnival';
  const shade = new Shade(track, cliffs, jungle ? canopy(track, props) : scrap ? scrapShade(track, props) : coast ? coastShade(track) : fair ? roofShade(track, ROOFS) : rails ? runawayShade(track) : sand?.roof);
  const bed = groundPicture(track);
  /** The red canyon with the hot springs. It looks like the first map, but it is made of ways. */
  const gulch = track.map.arena?.look === 'gulch';
  const long = !!MAPS[id].net && !gulch;
  const plain = !!track.grounds.length;
  /** The volcano. */
  const hell = plain && !!track.map.lava;
  /** The arena in the snow. */
  const frost = track.map.arena?.look === 'ice';
  const yard = track.map.arena?.look === 'yard';
  const scenery = jungle ? buildScenery(props, shade, phone, true, 'damp', jungleGeometry, ['giant', 'clump'])
    : scrap ? buildScenery(props, shade, phone, true, 'sand', scrapGeometry, OWN) : coast ? buildScenery(props, shade, phone, true, 'wet', coastGeometry, POSTS) : fair ? buildScenery(props, shade, phone, true, 'wet', undefined, RIDES) : rails ? buildScenery(props, shade, phone, true, 'mesa', (kind, v) => plantGeometry(kind, v, phone, phone), ['pole', 'signal'], phone ? { patch: 350, shapes: 1, flat: ['bush'] } : {}) : buildScenery(props, shade, phone, long, hell ? 'basalt' : sand ? 'strata' : undefined, undefined, hasLand() ? GROWN : []);
  const woods = hasLand() && props.some((p) => GROWN.includes(p.kind)) ? new Trees(props.flatMap((p) => (GROWN.includes(p.kind) ? [grown(p, shade)] : [])), { fine: phone ? 14 : lush ? 60 : grand ? 42 : thick ? 25 : 17, reach: Math.min(view.trees, 650), tint: '#e8d2b4' }) : null;
  const strips = buildStrips(track);
  const fx = new Particles(phone ? 600 : 1600, bed, track.world);
  const group = new THREE.Group();
  group.add(scenery.group, strips.group, fx.mesh);
  if (woods) group.add(woods.group);
  const arena = track.map.arena && buildArena(track, track.map.arena);
  if (arena) group.add(arena.group);
  const parts = jungle ? forest() : gulch ? canyon(false) : long ? wide() : canyon();
  group.add(...parts.add);
  // What is drawn in batches stands still, so nobody has to work out where it is in every frame.
  group.traverse((o) => {
    if (!(o instanceof THREE.InstancedMesh) || o.parent === woods?.group) return;
    o.updateMatrix();
    o.matrixAutoUpdate = false;
  });

  function canyon(river = true): { add: THREE.Object3D[]; small: THREE.Object3D[]; water: Stage['water']; around: Stage['around']; sky: THREE.Group; foot: V3 | null; arrive: Stage['arrive']; tick: (t: number, camera: THREE.Camera) => void; fell?: Stage['fell']; timed?: Stage['timed']; bump?: Stage['bump']; turf?: Turf | null } {
    const sky = buildSky();
    const water = river ? buildWater(track, cliffs, props, shade, bed) : null;
    const dressing = river ? buildDressing(track) : null;
    const clutter = buildClutter(track, phone ? 5000 : grand ? 26000 : 14000, view.small, lush);
    const turf = thick ? new Turf(track, shade, '#66683a', '#b3ac74', thick) : null;
    const ground = buildGround(track, shade);
    if (phone) for (const m of ground.children) m.castShadow = false;
    return {
      add: [sky, ground, buildCliffScenery(cliffs, shade, phone, grand), ...(water && dressing ? [water.mesh, dressing.group] : []), clutter.group, ...(turf ? [turf.group] : [])], small: [clutter.group, ...(turf ? [turf.group] : [])], turf, water, sky, foot: dressing?.foot ?? null, arrive: () => {},
      around: (eye) => {
        sky.position.set(eye.x * 0.8, 0, eye.z * 0.8);
        // Far away, the plants are only a few pixels high, and there are better things to draw.
        for (const m of scenery.group.children as THREE.InstancedMesh[]) m.visible = m.boundingSphere!.distanceToPoint(eye) < (SMALL.includes(m.name) ? view.bushes : view.things);
      },
      tick: (t, camera) => {
        water?.tick(t);
        dressing?.tick(t);
        // The hot springs follow the same clock as the lava.
        hellTick(t);
        clutter.tick(camera.position);
        turf?.tick(camera.position, t);
      },
    };
  }
  function forest(): ReturnType<typeof canyon> {
    const sky = jungleSky();
    const things = jungleThings(track, props, shade, phone);
    const turf = thick ? new Turf(track, shade, '#2a3d1c', '#76853f', thick) : null;
    const water = buildWater(track, cliffs, props, shade, bed, MURKY, things.foot);
    const ground = buildGround(track, shade, jungleSoil(track));
    if (phone) for (const m of ground.children) m.castShadow = false;
    return {
      add: [sky, ground, water.mesh, buildPiste(track, undefined, undefined, undefined, false), ...things.add, ...(turf ? [turf.group] : [])], small: [...things.glow, ...(turf ? [turf.group] : [])], turf, water, sky, foot: things.foot, fell: things.fell, arrive: () => {},
      around: (eye) => {
        sky.position.copy(eye);
        for (const m of scenery.group.children as THREE.InstancedMesh[]) m.visible = m.boundingSphere!.distanceToPoint(eye) < (UNDERGROWTH.includes(m.name) ? view.under : view.trees);
      },
      tick: (t, camera) => {
        water.tick(t);
        things.tick(t);
        turf?.tick(camera.position, t);
      },
    };
  }
  function wide(): ReturnType<typeof canyon> {
    const sky = hell ? hellSky() : scrap ? scrapSky() : coast ? coastSky() : fair ? carnivalSky() : rails ? runawaySky() : sand || yard ? dunesSky() : plain ? buildPlainSky() : buildAlps();
    const rides = fair ? carnivalThings(track, phone) : null;
    const tiles = buildTiles(track, shade, view.ground, !phone, hell ? hellGround(track) : yard ? yardGround(track) : plain ? plainGround(track) : frost ? frostGround(track) : sand ? dunesGround(track) : scrap ? scrapGround(track) : coast ? coastGround(track, props) : rides ? carnivalGround(track, rides.pools) : rails ? runawayGround(track) : undefined, coast ? sunken : undefined);
    // The ground already knows the shade of the piles, but the piles themselves stand above it.
    const city = scrap ? scrapThings(props, new Shade(track, cliffs), phone) : null;
    const shore = coast ? coastThings(track, props, bed, phone) : null;
    const line = rails ? runawayThings(track, phone) : null;
    const water = rails ? buildWater(track, cliffs, props, shade, bed, RIVER_TINT, { x: 1e6, z: 0 }, stream()) : null;
    const lava = plain && !hell ? buildLava(track) : null;
    const air = hell ? hellAir(track, phone) : sand ? dunesAir(track, phone) : null;
    const more = hell ? [hellLava(track, bed, groundGlsl(track.world)), track.map.arena ? null : hazards(track), columns(track, shade, phone), air] : yard ? yardThings(track) : frost ? [frostWater(track)] : sand ? [...sand.add, ...dunesStacks(track, shade, phone), air] : city ? city.add : shore ? [coastLines(track), ...shore.add] : rides ? [carnivalPaint(track), ...rides.add] : line ? [water!.mesh, runawayPaint(track), ...line.add] : [lava?.mesh];
    // Down in the valley of the ski mountain the snow has gone, and the coast is green all the way.
    const turf = thick && (coast || id === 'snowpark') ? new Turf(track, shade, coast ? '#3a4230' : '#4f5730', coast ? '#8a8a5e' : '#9a9d62', thick) : null;
    const summit = track.main.samples[0].y;
    return {
      add: [sky, tiles.group, hell ? hellPiste(track) : plain ? plainPiste(track) : scrap ? scrapPiste(track) : coast ? coastPiste(track) : fair ? carnivalPiste(track) : rails ? runawayPiste(track) : buildPiste(track), ...more.filter((o) => !!o), ...(turf ? [turf.group] : [])], small: [...(air ? [air] : city?.glow ?? shore?.small ?? rides?.small ?? line?.small ?? []), ...(turf ? [turf.group] : [])], turf, water, sky, foot: null, arrive: (eye) => tiles.tick(eye, true),
      around: (eye) => {
        sky.position.copy(eye);
        // From the top of the ski mountain people look down on the other mountains. From the bottom they look up at them.
        if (frost) sky.position.y -= 60;
        else if (!plain && !sand && !scrap && !coast && !fair && !rails) sky.position.y -= 190 * Math.min(1, eye.y / summit);
        // Only what is near is drawn, because these maps are long.
        for (const m of [...scenery.group.children as THREE.InstancedMesh[], ...city?.piles ?? [], ...line?.near ?? []]) m.visible = m.boundingSphere!.distanceToPoint(eye) < view.wide;
      },
      tick: (t, camera) => {
        lava?.tick(t);
        water?.tick(t);
        city?.tick(t);
        hellTick(t);
        shore?.tick(camera.position);
        turf?.tick(camera.position, t);
        tiles.tick(camera.position);
      },
      timed: shore ? (time, eye) => shore.timed(time, eye, fx) : rides ? (time, eye, race) => rides.timed(time, race ?? null, eye, fx) : line ? (time, eye, race) => line.timed(time, race ?? null, eye, fx) : undefined, bump: rides?.bump,
    };
  }
  const air: Air = { ...DAY, ...(jungle ? JUNGLE : hell ? HELL : frost ? FROST : sand || yard ? SAND : scrap ? SCRAP : coast ? COAST : fair ? CARNIVAL : rails ? RUNAWAY : plain ? { haze: PLAIN_HAZE } : long ? { shine: 0.45, heat: 0 } : {}) };
  // The forest ends at rings of trees, and the haze hides where they stand.
  const clear = jungle ? Math.min(1.2, view.clear) : view.clear;
  air.fog = [air.fog[0] * clear, air.fog[1] * clear];
  return {
    id, track, props, shade, fx, group, scenery, woods, sky: parts.sky, air, foot: parts.foot, arrive: parts.arrive, around: parts.around,
    small: [...parts.small, strips.group, fx.mesh], water: parts.water, fell: parts.fell, bump: parts.bump,
    tick: (t, dt, camera) => {
      parts.around(camera.position);
      parts.tick(t, camera);
      strips.tick(t);
      scenery.tick(t);
      woods?.tick(t, dt, camera);
      fx.tick(dt, camera);
    },
    timed: (time, eye, race) => {
      arena?.tick(time);
      parts.timed?.(time, eye, race);
    },
    dispose: () => {
      woods?.dispose();
      free(group);
      parts.turf?.dispose();
      bed.dispose();
    },
  };
}
