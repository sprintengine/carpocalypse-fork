import * as THREE from 'three';
import { buildCliffs } from '../sim/cliffs';
import { MAPS, trackOf, type MapId } from '../sim/maps';
import { buildProps, type Prop } from '../sim/props';
import type { Track } from '../sim/track';
import type { V3 } from '../sim/vec';
import { Particles } from './fx';
import { buildClutter, buildCliffScenery, buildDressing, buildGround, buildScenery, buildSky, buildStrips } from './land';
import { buildLava, buildPlainSky, PLAIN_HAZE, plainGround, plainPiste } from './plain';
import { Shade } from './rock';
import { buildAlps, buildPiste, buildTiles } from './snow';
import { buildWater, groundPicture } from './water';

/** Everything that is drawn for one map, apart from the vehicles. */
export interface Stage {
  id: MapId;
  track: Track;
  props: Prop[];
  shade: Shade;
  fx: Particles;
  group: THREE.Group;
  sky: THREE.Group;
  /** The colour of things that are far away, when it is not that of the canyon. */
  haze?: string;
  scenery: ReturnType<typeof buildScenery>;
  /** How much light the land and the sky throw back. Snow is so bright that it needs less of it. */
  shine: number;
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
  dispose: () => void;
}

export function buildStage(id: MapId, phone: boolean): Stage {
  const track = trackOf(id);
  const props = buildProps(track);
  const cliffs = buildCliffs(track);
  const shade = new Shade(track, cliffs);
  const bed = groundPicture(track);
  const long = !!MAPS[id].net;
  const scenery = buildScenery(props, shade, phone, long);
  const strips = buildStrips(track);
  const fx = new Particles(phone ? 600 : 1600, bed, track.world);
  const group = new THREE.Group();
  group.add(scenery.group, strips.group, fx.mesh);
  const plain = !!track.grounds.length;
  const parts = long ? wide() : canyon();
  group.add(...parts.add);

  function canyon(): { add: THREE.Object3D[]; small: THREE.Object3D[]; water: Stage['water']; around: Stage['around']; sky: THREE.Group; foot: V3 | null; arrive: Stage['arrive']; tick: (t: number, camera: THREE.Camera) => void } {
    const sky = buildSky();
    const water = buildWater(track, cliffs, props, shade, bed);
    const dressing = buildDressing(track);
    const clutter = buildClutter(track, phone ? 5000 : 14000, phone ? 60 : 170);
    const ground = buildGround(track, shade);
    if (phone) for (const m of ground.children) m.castShadow = false;
    return {
      add: [sky, ground, buildCliffScenery(cliffs, shade, phone), water.mesh, dressing.group, clutter.group], small: [clutter.group], water, sky, foot: dressing.foot, arrive: () => {},
      around: (eye) => void sky.position.set(eye.x * 0.8, 0, eye.z * 0.8),
      tick: (t, camera) => {
        water.tick(t);
        dressing.tick(t);
        clutter.tick(camera.position);
      },
    };
  }
  function wide(): ReturnType<typeof canyon> {
    const sky = plain ? buildPlainSky() : buildAlps();
    const tiles = buildTiles(track, shade, phone ? 150 : 260, plain ? plainGround(track) : undefined);
    const lava = plain ? buildLava(track) : null;
    const reach = phone ? 330 : 620;
    return {
      add: [sky, tiles.group, plain ? plainPiste(track) : buildPiste(track), ...(lava ? [lava.mesh] : [])], small: [], water: null, sky, foot: null, arrive: (eye) => tiles.tick(eye, true),
      around: (eye) => void sky.position.copy(eye),
      tick: (t, camera) => {
        lava?.tick(t);
        tiles.tick(camera.position);
        // Only what is near is drawn, because these maps are long.
        for (const m of scenery.group.children as THREE.InstancedMesh[]) m.visible = m.boundingSphere!.distanceToPoint(camera.position) < reach;
      },
    };
  }
  return {
    id, track, props, shade, fx, group, scenery, sky: parts.sky, haze: plain ? PLAIN_HAZE : undefined, shine: long && !plain ? 0.45 : 0.75, foot: parts.foot, arrive: parts.arrive, around: parts.around,
    small: [...parts.small, strips.group, fx.mesh], water: parts.water,
    tick: (t, dt, camera) => {
      parts.around(camera.position);
      parts.tick(t, camera);
      strips.tick(t);
      scenery.tick(t);
      fx.tick(dt, camera);
    },
    dispose: () => {
      group.traverse((o) => (o as THREE.Mesh).geometry?.dispose());
      bed.dispose();
    },
  };
}
