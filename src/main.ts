import '@fontsource/barlow-condensed/latin-600-italic.css';
import '@fontsource/barlow-condensed/latin-800-italic.css';
import RAPIER from '@dimforge/rapier3d-compat';
import * as THREE from 'three';
import { Sound } from './audio';
import { earned, Garage } from './garage';
import type { ArenaHud } from './arenahud';
import { FlagHud } from './flaghud';
import { portraitOf } from './faces';
import { InfectedHud } from './infectedhud';
import { Input } from './input';
import { Menu, type Lobby } from './menu';
import { RACES } from './music';
import { Link } from './net/link';
import { BUILD, isKind } from './net/wire';
import { PadMenu } from './padmenu';
import { Actors } from './render/actors';
import { CalamityModel } from './render/calamity';
import { Director, SOLID } from './render/director';
import { Discs } from './render/discs';
import { FlagModels } from './render/flags';
import type { PuffLook } from './render/fx';
import { detail, lacquer } from './render/kit';
import { autoFor, Budget, changes, chosen, isLive, Judge, keepPixels, keptPixels, KNOBS, LEVELS, levelFor, lookFor, type Look, mostFor, needsFilm, PROBES, ratioFor, SHARP, SOFTEST, suggest, TEXTURES } from './render/level';
import { Mirror } from './render/mirror';
import { livery } from './render/models';
import { JETS } from './render/vehicles/bike';
import { Probes } from './render/probes';
import { HAZE } from './render/rock';
import { buildStage, type Stage } from './render/stage';
import { Sun } from './render/sun';
import { quality } from './render/surface';
import { Podium } from './podium';
import { Rate } from './rate';
import { Nameplate } from './nameplate';
import { Settings } from './settings';
import { characterOf, isBite, type Bite } from './sim/cast';
import { FLIP, moveOf, type Move } from './sim/moves';
import { gearOf, type Gear, type Outfit } from './sim/gear';
import { keepAnyway } from './storage';
import { DT, initPhysics, Race, type RaceEvent } from './sim/race';
import { isMap, mapAfter, MAPS, modeOn, type MapId, type Mode } from './sim/maps';
import type { Award, Feat, Way } from './sim/style';
import { WATER_Y, type Route, type Track } from './sim/track';
import { TEAMS } from './sim/arena';
import { ALL } from './sim/damage';
import { RULES, teamOf } from './sim/flags';
import { SICK } from './sim/infected';
import { clamp } from './sim/noise';
import { add, rotate, v3, type V3 } from './sim/vec';
import { PACE, type VehicleKind } from './sim/vehicle';

// Some browsers refuse to keep anything, and the game has to run there as well.
keepAnyway();
const plate = new Nameplate();
/** The names that the people on this grid gave themselves. */
let called: string[] = [];
/** The pictures of the people on this grid. */
let faces: string[] = [];
/** Who has taken over a bot in this race. */
let late: number[] = [];
/** What the people on this grid wear. The bots have their own. */
let worn: Gear[] = [];
const wears = (id: number): Outfit => worn[id] ?? gearOf(id);
const spare = (id: number): string => characterOf(id).name;
/** Bots share the other names with people who have not given one. Only you are called You then. */
const nameOf = (id: number): string =>
  (id === mine ? plate.name || 'You' : '') || (current === 'menu' ? menu.lobby?.names : called)?.[id] || spare(id);
const faceOf = (id: number): string => (id === mine ? plate.face : (current === 'menu' ? menu.lobby?.faces : faces)?.[id] ?? '');
const $ = <T extends HTMLElement>(q: string): T => document.querySelector<T>(q)!;
const input = new Input($('#pad'));
const phone = input.touch;
if (phone) document.body.classList.add('touch');
/** How good the picture is on this device. */
const level = levelFor();
const gfx = lookFor(level);
const lean = !gfx.land;
const filmed = needsFilm(gfx);

const renderer = new THREE.WebGLRenderer({ canvas: $<HTMLCanvasElement>('#view'), antialias: !filmed && gfx.smooth > 0, powerPreference: 'high-performance' });
renderer.toneMapping = THREE.NeutralToneMapping;
renderer.toneMappingExposure = 1.08;
const scene = new THREE.Scene();
scene.fog = new THREE.Fog(HAZE, 160, 1250);
const camera = new THREE.PerspectiveCamera(62, 1, 0.3, 2600);
const sun = new Sun(renderer, scene, gfx);
const ambient = new THREE.HemisphereLight();
scene.add(ambient);

if (gfx.paint) lacquer();
/** What a camera adds to the picture, such as glow. It costs too much for a phone, so phones do not even load it. */
const film = filmed ? await import('./render/film').then(({ Film }) => new Film(renderer, gfx, sun)) : null;
/** How many pixels this machine can draw in time, as far as anybody knows. Somebody who asked for a number of pixels gets those. */
const budgetNow = (): Budget => new Budget(gfx.scale ? Infinity : keptPixels(level) ?? SHARP[level].pixels);
let budget = budgetNow();
/** How soft it may get. Somebody who asked for few pixels gets even fewer when the machine is slow. */
const softest = (): number => (gfx.scale ? Math.min(SOFTEST, mostFor(level, gfx, devicePixelRatio) * 0.6) : SOFTEST);
const fitting = (): number => ratioFor(budget.pixels, innerWidth, innerHeight, mostFor(level, gfx, devicePixelRatio), softest());
let ratio = fitting();
/** The sharpest picture that this machine has not failed to keep up with in this window. */
let best = mostFor(level, gfx, devicePixelRatio);
let raised = false;
/** Whether this machine is fast enough for the mirror image in a river. It gets a second chance, and no more. */
let mirrors = true;
let tried = false;
let drawn = false;
function resize(): void {
  drawn = false;
  const w = innerWidth;
  const h = innerHeight;
  renderer.setPixelRatio(ratio);
  renderer.setSize(w, h, false);
  film?.setSize(renderer.domElement.width, renderer.domElement.height);
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
}
const pixels = (): number => innerWidth * innerHeight * ratio ** 2;
/** The size of the window that `best` is about, and how sharp the screen allowed it to be. */
let area = innerWidth * innerHeight;
let allowed = best;
/** Another size of the window needs another sharpness, or a window that grows would draw far more pixels than the machine can. */
function refit(): void {
  const most = mostFor(level, gfx, devicePixelRatio);
  const now = innerWidth * innerHeight;
  // A phone that is turned round or hides its address bar still has about the same window.
  if (most !== allowed || Math.abs(now / area - 1) > 0.25) [best, allowed, area, raised] = [most, most, now, false];
  ratio = Math.min(best, fitting());
  resize();
}
addEventListener('resize', refit);
resize();

const sound = new Sound();
let settings: Settings | null = null;
$('#mute').addEventListener('click', () => {
  sound.mute(!sound.muted);
  $('#mute').classList.toggle('off', sound.muted);
  // Otherwise the handbrake key would press it again.
  $('#mute').blur();
});

// The first tap or key press anywhere starts the music on the landing page.
// Phones stop the sound during a call, so later ones bring it back.
for (const type of ['click', 'keydown', 'pointerup']) addEventListener(type, () => sound.start());

Object.assign(quality, TEXTURES[gfx.textures], { film: filmed });
detail(gfx.cars as 0 | 1 | 2 | 3);

await initPhysics();
/** What the camera looks at, which is also where the light and the shadows are at their best. */
const focus = new THREE.Vector3();
const tmp = new THREE.Vector3();
const pmrem = new THREE.PMREMGenerator(renderer);
const keptMap = localStorage.getItem('map');
/** What shiny things on this map mirror. */
let probes: Probes;
/** What the land mirrors in those pictures. */
let skylight: THREE.WebGLRenderTarget | THREE.WebGLCubeRenderTarget | null = null;
/** Phones make up what the river mirrors from the shape of the land, and most maps have no river. */
let mirror: Mirror | null = null;
/** The map that is on the screen. */
let stage = setStage(isMap(keptMap) ? keptMap : 'canyon');
/** What people play on it. Some maps are for more than one thing. */
let playing: Mode = modeOn(stage.id, localStorage.getItem('mode'));
const blank = new THREE.WebGLCubeRenderTarget(1, { type: THREE.HalfFloatType });
// Most graphics cards can get many shaders ready at once, but only when they are all asked for in advance.
if (renderer.extensions.has('KHR_parallel_shader_compile')) await Promise.all([null, blank].map((target) => {
  if (!target && film) return;
  renderer.setRenderTarget(target);
  const ready = renderer.compileAsync(scene, camera);
  renderer.setRenderTarget(null);
  return ready;
}));
blank.dispose();
reflect(stage);
function setStage(id: MapId): Stage {
  const s = buildStage(id, lean, gfx.land === 2);
  // While the pictures for the mirror images are taken, the land itself is lit by the sky alone.
  const env = new THREE.Scene();
  env.add(s.sky);
  lightUp(env);
  const { air } = s;
  scene.environmentIntensity = air.shine;
  Object.assign(scene.fog as THREE.Fog, { color: new THREE.Color(air.haze), near: air.fog[0], far: air.fog[1] });
  sun.light.color.set(air.sun[0]);
  sun.light.intensity = air.sun[1];
  ambient.color.set(air.above);
  ambient.groundColor.set(air.below);
  ambient.intensity = air.ambient;
  s.group.add(s.sky);
  scene.add(s.group);
  return s;
}
/** Takes the picture of the sky that lights the land. */
function lightUp(sky: THREE.Scene): void {
  skylight?.dispose();
  skylight = pmrem.fromScene(sky, 0.02, 1, 3000);
  scene.environment = skylight.texture;
}
// A phone may take the graphics card away from a page in the background. Everything that was drawn only once is gone then.
renderer.domElement.addEventListener('webglcontextrestored', () => {
  const env = new THREE.Scene();
  env.add(stage.sky);
  // The sky follows the camera, but its picture is taken from the middle of the world.
  stage.sky.position.set(0, 0, 0);
  lightUp(env);
  stage.group.add(stage.sky);
  probes.dispose();
  mirror?.dispose();
  reflect(stage);
  chores = true;
  // A picture that stands still has to be drawn again, and so do the roads on the small map.
  drawn = false;
  roadsOf = null;
});
/** Gets ready what shiny things on a new map mirror. */
function reflect(s: Stage): void {
  probes = new Probes(renderer, scene, s.track, PROBES[gfx.shine].count, PROBES[gfx.shine].steps, (at, take) => {
    // Only the land and the light belong in the picture.
    const away = [...s.small, ...scene.children.filter((o) => o !== s.group && !(o as THREE.Light).isLight)].filter((o) => o.visible);
    const [eye, env] = [focus.clone(), scene.environment];
    for (const o of away) o.visible = false;
    scene.environment = skylight!.texture;
    s.around(at);
    ambient.intensity = s.air.ambient;
    scene.environmentIntensity = s.air.shine;
    focus.copy(at);
    sun.at(focus, true);
    take();
    focus.copy(eye);
    scene.environment = env;
    for (const o of away) o.visible = true;
  });
  scene.environment = probes.texture;
  mirror = gfx.river && s.water ? new Mirror(s.track, [...s.small, s.water.mesh]) : null;
  if (mirror) {
    mirror.on = mirrors;
    s.water!.reflect(mirror);
  }
}

/** Which racer this player drives. */
let mine = 0;
let link: Link | null = null;
let race: Race | null = null;
let raceSeed = 0;
let actors: Actors | null = null;
/** The boulder, the tree or whatever else comes down near the end. */
let calamity: CalamityModel | null = null;
/** What hangs over the other vehicles. */
let discs: Discs | null = null;
/** Only in capture the flag. */
let banners: FlagModels | null = null;
let teams: FlagHud | null = null;
/** Only in infected. */
let plague: InfectedHud | null = null;
/** Whichever of the two is on. */
let board: ArenaHud | null = null;
let resultsAt = 0;
/** The map of the latest race, and what people played there. */
let raced = { map: stage.id, mode: playing };
/** How many seconds are left until the next race alone starts by itself. With friends the server counts. */
let rest = 0;
const REST = 30;
/** Whether the link to the room is broken at the moment. */
let lost = false;
let podium: Podium | null = null;
/** The awards that the server gave out. This page works them out when no server runs the race. */
let given: Award[] | null = null;
let current: 'menu' | 'race' | 'results' = 'menu';
let autopilot = false;
/** A test can take over the camera with this. */
let view: (() => void) | null = null;
function mode(m: 'menu' | 'race' | 'results'): void {
  document.body.classList.remove('loading', 'menu', 'race', 'results');
  document.body.classList.add(m);
  current = m;
  if (m === 'results') {
    resultsAt = performance.now();
    rest = REST;
    // During the race it had to wait. The points have been paid by now.
    if (link && menu.lobby) outdated(menu.lobby.code, menu.lobby.build);
    celebrate();
  }
  input.release();
}

const kept = localStorage.getItem('kind');
const garage = new Garage();
const menu = new Menu(stage.track, camera, renderer.domElement, isKind(kept) ? kept : 'jeep', garage);
garage.onWear = (gear) => link?.wear(gear);
menu.nameOf = nameOf;
menu.faceOf = faceOf;
scene.add(menu.group);
menu.onKind = (kind) => {
  localStorage.setItem('kind', kind);
  link?.pick(kind);
};
plate.onName = (name) => {
  link?.call(name);
  menu.rename();
};
plate.onFace = (face) => {
  link?.show(face);
  menu.rename();
};
menu.onMap = (id, wish) => {
  const what = modeOn(id, wish);
  localStorage.setItem('map', id);
  localStorage.setItem('mode', what);
  // Building a map keeps the page busy for a while, so first show that something is happening.
  menu.mark(id, what);
  document.body.classList.toggle('busy', id !== stage.id);
  if (link) return link.pickMap(id, what);
  requestAnimationFrame(() => setTimeout(() => {
    // They may have picked another one already.
    if (link || menu.marked !== id || menu.mode !== what) return;
    if (current === 'menu') useMap(id, what);
    settled();
  }));
};
/** The map that people see is the one that is lit up again. */
function settled(): void {
  menu.mark(stage.id, playing);
  document.body.classList.remove('busy');
}
/** How hard the bots play in a race alone, and in a room that this page opens. */
let bite: Bite = isBite(localStorage.getItem('bots')) ? (localStorage.getItem('bots') as Bite) : 'carnage';
menu.tame(bite);
menu.onBots = (to) => {
  localStorage.setItem('bots', (bite = to));
  if (link) link.pickBots(to);
  else menu.tame(to);
};
menu.setMap(stage.id, playing, stage.track);
menu.settle((at) => stage.arrive(at));
/** Changes the map, and what people play there. Whatever race is on ends. */
function useMap(id: MapId, what: Mode): void {
  what = modeOn(id, what);
  if (stage.id === id && playing === what) return;
  clear();
  playing = what;
  if (stage.id !== id) rebuild(id);
}
/** Puts another map in the place of the one on the screen. The old one goes first, because two are a lot for a phone. */
function rebuild(id: MapId): void {
  scene.remove(stage.group);
  stage.dispose();
  probes.dispose();
  mirror?.dispose();
  stage = setStage(id);
  reflect(stage);
  chores = true;
  menu.setMap(id, playing, stage.track);
  menu.settle((at) => stage.arrive(at));
}
menu.onTick = (left) => {
  if (left > 0 && left <= 3 && current === 'menu') sound.beep(0.35);
};

const say = (text: string): void => document.querySelectorAll('.note').forEach((n) => (n.textContent = text));

const padMenu = new PadMenu(input.pad, menu, plate);
/** A phone turns its screen off when nobody touches it, so this keeps it on with a gamepad or with friends. */
let awake: Promise<WakeLockSentinel | null> | null = null;
function keepAwake(on: boolean): void {
  if (on === !!awake || !navigator.wakeLock) return;
  const old = awake;
  awake = on ? navigator.wakeLock.request('screen').catch(() => null) : null;
  void old?.then((lock) => lock?.release());
}
// The browser lets go of it whenever the page is hidden.
document.addEventListener('visibilitychange', () => keepAwake(false));

/** Behind the landing page, a race between bots goes on and on. */
let director: Director | null = null;
function home(): void {
  link?.leave();
  link = null;
  settled();
  menu.tame(bite);
  mine = 0;
  say('');
  menu.setLobby(null);
  history.replaceState(history.state, '', location.pathname);
  if (settings?.late) location.reload();
  if (!director) extras();
  menu.show('home');
  mode('menu');
}
/** Starts a new race between bots behind the landing page. */
function extras(): void {
  clear();
  // A phone gets fewer vehicles, which saves its battery.
  race = new Race(stage.track, [], (Math.random() * 1e9) | 0, 999, phone ? 8 : stage.track.map.arena ? undefined : 20, undefined, playing);
  // It has been going for a while already.
  race.time = -0.1;
  while (race.time < 4) race.step();
  race.events = [];
  actors = new Actors(race, lean);
  scene.add(actors.group);
  beware(false);
  director = new Director(race, actors);
}
/** Gets the calamity of this race ready. */
function beware(heard: boolean): void {
  if (!race!.calamity) return;
  calamity = new CalamityModel(race!, stage, lean, heard ? sound : null);
  scene.add(calamity.group);
}
/** Takes the race off the track. */
function clear(): void {
  sound.drive(null);
  sound.lava(0);
  fallen.clear();
  if (calamity) {
    scene.remove(calamity.group);
    calamity.dispose();
  }
  calamity = null;
  if (actors) {
    scene.remove(actors.group);
    actors.dispose();
  }
  if (discs) {
    scene.remove(discs.group);
    discs.dispose();
  }
  discs = null;
  if (banners) {
    scene.remove(banners.group);
    banners.dispose();
  }
  board?.dispose();
  banners = teams = plague = board = null;
  if (podium) {
    scene.remove(podium.group);
    podium.dispose();
  }
  podium = given = null;
  race?.dispose();
  stage.scenery.restore();
  race = actors = director = null;
}

/**
 * A page that was open while the game got a new version may not know the map that the others play on. It loads itself
 * again and goes back to the same room. It does that only once for each version, so that it can never go round in circles.
 */
function outdated(code: string, build: string, anyway = false): boolean {
  if (!build || build === BUILD || (current === 'race' && !anyway) || history.state === build || sessionStorage.getItem('build') === build) return false;
  // A browser that keeps nothing still knows this one after it has loaded the page again.
  sessionStorage.setItem('build', build);
  say('Getting the new version…');
  history.replaceState(build, '', `?game=${code}`);
  location.reload();
  return true;
}
/** How much boost was left in this race before the page loaded itself again. The server does not know. */
function keptFuel(seed: number): number | undefined {
  const [of, left] = JSON.parse(sessionStorage.getItem('fuel') ?? '[]') as number[];
  sessionStorage.removeItem('fuel');
  return of === seed ? left : undefined;
}
addEventListener('pagehide', () => {
  if (link?.following && race) sessionStorage.setItem('fuel', JSON.stringify([raceSeed, race.racers[mine].fuel]));
});
const MISSED = 'They are racing. You are in the next one';
/** What there is to say about the room that somebody is in, when nothing else has happened. */
function about(l: Lobby): string {
  if (l.busy) return 'The server is busy. The race starts as soon as another one ends';
  if (l.racing) return l.late ? 'They are racing. Jump in, or wait for the next one' : MISSED;
  if (l.match === null) return l.kinds.length > 1 ? '' : 'Send friends this code, or find a match';
  const others = l.mates.filter((m) => !m).length;
  return others ? '' : 'Bots fill the empty places';
}
/** Goes online: into the party with this code, or into a new one. */
function meet(code?: string): void {
  // The server may have to wake up first.
  say('Getting your game…');
  link?.leave();
  link = new Link(menu.kind, stage.id, undefined, plate.name, garage.kept.worn, bite, plate.face, playing);
  lost = false;
  link.onLost = () => {
    lost = true;
    say('Reconnecting…');
  };
  link.onRoom = (l) => {
    if (outdated(l.code, l.build)) return;
    lost = false;
    say(current === 'menu' ? about(l) : '');
    history.replaceState(history.state, '', `?game=${l.code}`);
    // After a race the time runs by itself, and people stay where they are.
    const picking = l.left !== null && menu.lobby?.left == null && !menu.lobby?.racing;
    // The next race may be on another map than the one that is on.
    if (current === 'menu' && !l.racing) useMap(l.map, l.mode);
    settled();
    menu.tame(l.bots);
    // In a race this number belongs to the grid, which does not change when somebody leaves.
    if (current === 'menu') mine = l.you;
    // The party has gone to another room, or the page has only just come.
    const fresh = !menu.lobby || menu.lobby.match !== l.match;
    menu.setLobby(l);
    if (fresh && current === 'menu') menu.show('room');
    if (!picking || current !== 'menu') return;
    // Somebody has pressed Start, so everybody picks a vehicle now.
    menu.show('garage');
  };
  link.onStart = (seed, kinds, you, map, names, gears, bots, others, pictures, fuel, what) => {
    const other = !race || director || raceSeed !== seed;
    // Somebody may have got to the finish so late that they have not seen the results yet.
    if (other && race && current === 'race' && race.racers[mine].finishedAt !== null) pay();
    // While they drove on alone the server may have got a new version, and this page could not follow its races.
    if (menu.lobby && outdated(menu.lobby.code, menu.lobby.build, true)) return;
    // After a lost connection the same race is still on the screen.
    if (other) {
      useMap(map, what);
      late = others;
      startRace(menu.kind, { seed, kinds, you, gears, names, bots, faces: pictures });
      race!.racers[you].fuel = keptFuel(seed) ?? fuel;
    } else {
      // Somebody may have jumped in meanwhile.
      [called, late, faces] = [names, others, pictures];
      mark();
    }
    link!.follow(race!, you);
  };
  link.onFences = (broken) => {
    // Behind the podium the next map may be up already.
    if (race?.track !== stage.track) return;
    for (const i of broken) stage.scenery.hide(i);
  };
  link.onLate = (id, name, face) => {
    if (!race || director) return;
    called[id] = name;
    faces[id] = face;
    if (!late.includes(id) && id >= race.people) late.push(id);
    mark();
  };
  link.onOpen = (list, online) => menu.setOpen(list, online);
  link.onSorry = (why) => say(why === 'gone' ? 'That match has ended' : why === 'full' ? 'That match is full' : 'Somebody in your party is still racing');
  link.onAwards = (awards) => (given = awards);
  link.onRage = (id, at) => race?.racers[id] && handle({ type: 'rage', id, at });
  link.onNo = (why) => {
    link = null;
    menu.setLobby(null);
    history.replaceState(history.state, '', location.pathname);
    if (current !== 'race') home();
    say(why === 'gone' ? 'That party has ended' : why === 'full' ? 'That party is full' : why === 'moved' ? 'The game is open in another tab' : 'The game server is not answering');
  };
  link.open(code);
}

// Phones cut the connection of a page that nobody sees, so it is checked as soon as somebody looks again.
document.addEventListener('visibilitychange', () => {
  if (document.hidden) return;
  link?.wake();
});
addEventListener('online', () => link?.wake());
$('#play').addEventListener('click', () => {
  sound.start();
  // They did not want to wait for the lobby any longer.
  link?.leave();
  link = null;
  say('');
  menu.show('garage');
});
$('#race').addEventListener('click', (e) => {
  // It opens under the finger that pressed Start, so the second half of a double click does not count.
  if (link && e.detail && performance.now() - menu.since < 700) return;
  sound.start();
  if (!link) return startRace(menu.kind);
  if (menu.lobby?.left != null || menu.lobby?.racing) link.ready();
  menu.show('room');
});
$('#back').addEventListener('click', () => {
  if (current === 'menu' && menu.fitting) menu.fit(false);
  else if (current === 'menu' && menu.screen === 'garage' && link) menu.show('room');
  else home();
});
$('#quit').addEventListener('click', () => {
  if (current !== 'race') return;
  $('#close').click();
  // Whoever has finished already gets the points, as if the results had come up.
  if (race && race.racers[mine].finishedAt !== null) pay();
  clear();
  menu.settle((at) => stage.arrive(at));
  // The server may have gone in the meantime.
  if (!link) menu.tame(bite);
  // A bot drives on for them, and the others go on racing.
  link?.back();
  mine = menu.lobby?.you ?? 0;
  mode('menu');
  menu.show(link ? 'room' : 'garage');
});
$('#meet').addEventListener('click', () => {
  sound.start();
  meet();
});
$('#start').addEventListener('click', () => {
  sound.start();
  const l = menu.lobby;
  if (menu.turned) return;
  if (l?.racing) link?.jump();
  else if (l?.left != null) link?.ready();
  else if (l?.match === null) link?.find();
  else link?.go();
});
$('#aside').addEventListener('click', () => {
  sound.start();
  if (menu.turned) return;
  if (menu.lobby?.match !== null) link?.apart();
  else if (menu.lobby.left !== null) link?.find();
  else link?.go();
});
menu.onEnter = (match) => {
  sound.start();
  link?.enter(match);
};
plate.onCode = (code) => meet(code);
$('#code').addEventListener('click', () => {
  // Browsers offer these only on secure pages. The address bar has the same link.
  if (phone && navigator.share) void navigator.share({ url: location.href }).catch(() => {});
  else void navigator.clipboard?.writeText(location.href).then(() => say('Link copied'));
});

let acc = 0;
let shake = 0;
let lastCount = 9;
let camYaw = 0;
let finishAt = 0;
/** The stunts of this race, and the points that it brought. */
let stunts = 0;
let won = 0;
const camPos = new THREE.Vector3();
/** Where the camera wanted to be, and to look, in the last frame. */
const camWas = new THREE.Vector3();
const lookWas = new THREE.Vector3();
const look = new THREE.Vector3();
/** Where it looks in this frame, which is the other way while the player looks behind. */
const gaze = new THREE.Vector3();
/** How steeply the road goes down, on a map that goes down a mountain. The camera leans over with it. */
let tip = 0;
/** How much of its usual way back the camera has, when a roof or a root is in the way. */
let near = 1;

/** Phones that allow it are held sideways. The others show a message until they are turned. */
function sideways(): void {
  const turn = screen.orientation as ScreenOrientation & { lock?: (way: string) => Promise<void> };
  void document.documentElement.requestFullscreen?.().then(() => turn.lock?.('landscape')).catch(() => {});
}
// Tapping the message turns the page on a phone that has its rotation locked.
$('#turn').addEventListener('click', sideways);

function startRace(kind: VehicleKind, friends?: { seed: number; kinds: VehicleKind[]; you: number; gears: Gear[]; names: string[]; bots: Bite; faces: string[] }): void {
  sound.start();
  called = friends?.names ?? [];
  faces = friends?.faces ?? [];
  worn = friends?.gears ?? [garage.kept.worn];
  stunts = won = 0;
  raced = { map: stage.id, mode: playing };
  plate.close();
  // Only a tap may ask for the full screen.
  if (phone && navigator.userActivation?.isActive !== false) sideways();
  clear();
  camera.clearViewOffset();
  raceSeed = friends?.seed ?? (Math.random() * 1e9) | 0;
  mine = friends?.you ?? 0;
  race = new Race(stage.track, friends?.kinds ?? [kind], raceSeed, undefined, undefined, friends?.bots ?? bite, playing);
  actors = new Actors(race, lean, wears);
  scene.add(actors.group);
  beware(true);
  if (race.flags) {
    banners = new FlagModels(race, actors, mine);
    scene.add(banners.group);
    board = teams = new FlagHud(race, mine, nameOf, faceOf);
  } else if (race.infected) board = plague = new InfectedHud(race, mine, nameOf, faceOf);
  if (!friends) late = [];
  mark();
  menu.group.visible = false;
  lastCount = 9;
  acc = 0;
  finishAt = 0;
  camYaw = Math.atan2(race.racers[mine].vehicle.fwd.x, race.racers[mine].vehicle.fwd.z) + 1.4;
  actors.draw(1, 0, camera.position);
  actors.focus(mine, focus);
  camPos.copy(focus).add(new THREE.Vector3(0, 9, 0));
  stage.arrive(focus);
  look.copy(focus);
  for (const e of document.querySelectorAll(':is(#move, .trick) path')) e.setAttribute('d', SIGN[moveOf(race.racers[mine])]);
  prey = null;
  say('');
  mode('race');
}
/** Hangs the discs over the other vehicles, once at the start and again when somebody takes over a bot. */
function mark(): void {
  if (!race || !actors) return;
  if (discs) {
    scene.remove(discs.group);
    discs.dispose();
  }
  discs = new Discs(race, actors, race.racers.filter((r) => r.id !== mine).map((r) => ({
    // The room may have other people in it by now than the grid.
    id: r.id, name: link && (r.id < race!.people || late.includes(r.id)) ? called[r.id] || spare(r.id) : null, face: link && portraitOf(faces[r.id])?.src || null,
    colour: race!.flags ? TEAMS[teamOf(r.id)].colour : livery(r.colour).paint, foe: !!race!.flags && teamOf(r.id) !== teamOf(mine),
  })));
  scene.add(discs.group);
}
// The button appears under the thumb that was holding the pedal, so only a fresh press counts.
let pressed = false;
function onPress(q: string, run: () => void): void {
  $(q).addEventListener('pointerdown', () => (pressed = performance.now() - resultsAt > 700));
  $(q).addEventListener('click', (e) => {
    if (e.detail && !pressed) return;
    pressed = false;
    run();
  });
}
onPress('#again', () => {
  sound.start();
  moveOn(() => {
    if (!link) return startRace(menu.kind);
    // The room counts down already, unless nobody has touched anything for a long time.
    if (!menu.lobby?.racing && menu.lobby?.left == null) link.go();
    link.ready();
  });
});
onPress('#other', () => {
  if (!link) {
    return busily(raced.map, () => {
      useMap(raced.map, raced.mode);
      startRace(menu.kind);
    });
  }
  moveOn(() => {
    clear();
    link?.back();
    mine = menu.lobby?.you ?? 0;
    mode('menu');
    menu.show('garage');
  });
});

/** The map of the next race. Friends can pick another one while they wait. */
function nextMap(): MapId {
  const l = link && menu.lobby;
  return !l ? mapAfter(raced.map, raced.mode) : l.racing ? mapAfter(l.map, l.mode) : l.map;
}
/** Does something on the results screen that needs a map. If that has to be built, the screen first shows that it is busy. */
function busily(id: MapId, run: () => void): void {
  if (stage.id === id) return run();
  document.body.classList.add('busy');
  requestAnimationFrame(() => setTimeout(() => {
    // The race may have started already.
    if (current === 'results') run();
    settled();
  }));
}
/** Takes the podium to the next map, so that the race there can start at once. */
function moveOn(then: () => void = () => {}): void {
  const id = nextMap();
  busily(id, () => {
    if (stage.id !== id && podium) {
      scene.remove(podium.group);
      podium.dispose();
      playing = modeOn(id, link && menu.lobby ? menu.lobby.mode : raced.mode);
      rebuild(id);
      celebrate(true);
    }
    then();
  });
}

/** How long the first three have the screen to themselves before the land behind them changes, in milliseconds. */
const CHEERS = 7000;
let coming: MapId | null = null;
let comingAt = 0;
let lastLeft = 0;
/** Says what comes after this race and when, and gets it ready. Call it once per frame. */
function upcoming(now: number, dt: number): void {
  const done = current === 'results';
  if (done && !link && !settings?.open && !document.body.classList.contains('busy')) rest -= dt;
  const left = link ? menu.left : done ? Math.max(0, rest) : null;
  const id = nextMap();
  const text = left !== null ? `${MAPS[id].name} in ${Math.ceil(left)}` : !done ? '' : link && menu.lobby?.racing && !link.following ? MISSED : `${MAPS[id].name} is next`;
  set('#next', !(link && lost) ? text : done ? 'Reconnecting…' : '');
  if (left !== null && Math.ceil(left) !== lastLeft) {
    lastLeft = Math.ceil(left);
    if (lastLeft > 0 && lastLeft <= 3) sound.beep(0.35);
  }
  if (!done) return;
  const again = $<HTMLButtonElement>('#again');
  again.disabled = !!link && !!menu.lobby?.ready[menu.lobby.you];
  set('#again', again.disabled ? 'Ready' : 'Start now');
  set('#other', link ? 'Change vehicle' : 'Race again');
  $('#other').hidden = !link && id === raced.map;
  if (id !== coming) [coming, comingAt] = [id, now];
  const soon = left !== null && left < 10;
  if (!document.body.classList.contains('busy') && id !== stage.id && now - comingAt > 1000 && (soon || now - resultsAt > CHEERS)) moveOn();
  else if (!link && rest <= 0) moveOn(() => startRace(menu.kind));
}
input.onReset = () => {
  if (race && current === 'race' && race.time > 0) race.reset(race.racers[mine]);
};

function heard(e: RaceEvent): number {
  if (director || e.type === 'reset' || e.type === 'fence' || e.type === 'flag' || e.type === 'round') return 0;
  const d = actors!.list[e.id].model.root.position.distanceTo(camera.position);
  // Things sound much quieter further away.
  return Math.max(0, 1 - d / 70) ** 2;
}

/** Riders who are still in the air. */
const fallen = new Set<number>();
/** Plays the thump when a flying rider comes down. */
function landings(): void {
  for (const id of fallen) {
    const doll = race!.racers[id].ragdoll;
    const at = doll?.pos;
    if (at && (doll.age < 0.3 || at.y > (stage.track.deckAt(at.x, at.y, at.z) ?? stage.track.heightAt(at.x, at.z)) + 0.75)) continue;
    fallen.delete(id);
    if (at) sound.thump(Math.max(0, 1 - camera.position.distanceTo(at as THREE.Vector3) / 70));
  }
}

let lavaHeard = 0;
let lavaIn = 0;
/** How near the camera is to lava, from 0 far away to 1 right above it. It looks around itself a few times a second. */
function lavaNear(dt: number): number {
  const { track } = stage;
  if (track.map.arena?.look === 'ice') return 0;
  if (!track.map.lava || (lavaIn -= dt) > 0) return track.map.lava ? lavaHeard : 0;
  lavaIn = 0.15;
  let least = Infinity;
  for (let i = 0; i < 24; i++) {
    const far = [5, 18, 40][i % 3];
    const x = camera.position.x + Math.cos(i * 0.8) * far;
    const z = camera.position.z + Math.sin(i * 0.8) * far;
    const y = track.lavaAt(x, z);
    if (y > track.heightAt(x, z)) least = Math.min(least, Math.hypot(far, camera.position.y - y));
  }
  return (lavaHeard = Math.max(0, 1 - least / 70));
}

/** Something blows up. */
function bang(at: V3, near: number): void {
  const { fx } = stage;
  fx.burst(at, phone ? 18 : 40, 11, 9, { kind: 'glow', colour: '#ff9a2e', size: 1.3, life: 0.5, alpha: 1, gravity: 4, grow: 1 });
  fx.burst(at, 14, 5, 6, { kind: 'glow', colour: '#fff3c4', size: 1.8, life: 0.25, alpha: 1, grow: 1.5 });
  fx.burst(at, 16, 5, 5, { colour: '#3a3230', size: 2.4, life: 1.8, alpha: 0.65, grow: 2.2 });
  sound.blast(near);
  if (!director) shake = Math.max(shake, 0.8 * Math.max(0, 1 - camera.position.distanceTo(at as THREE.Vector3) / 40));
}

/** A flag was taken, dropped, sent home or brought to the other base. */
function flagged(e: Extract<RaceEvent, { type: 'flag' }>): void {
  if (!teams) return;
  const { text, good } = teams.news(e);
  teams.tell(text, good);
  if (e.what === 'scored') {
    sound.go();
    for (const colour of ['#ffd21f', '#ffffff', good ? '#7be04a' : '#ff4a6a']) stage.fx.burst(e.at, 16, 6, 11, { kind: 'drop', colour, size: 0.3, life: 2.4, alpha: 1, gravity: 7, grow: 0, spread: 2 });
  } else if (e.what === 'taken') good ? sound.boost(1) : sound.beep(0.6);
  else sound.beep(0.3);
}

/** Somebody has caught it, or a round begins or ends. */
function spread(e: Extract<RaceEvent, { type: 'caught' | 'round' }>): void {
  const { fx } = stage;
  plague?.happened(e);
  if (e.type === 'caught') {
    if (camera.position.distanceToSquared(e.at as THREE.Vector3) < 130 ** 2) {
      fx.burst(e.at, phone ? 10 : 22, 6, 6, { kind: 'glow', colour: SICK, size: 0.5, life: 0.7, alpha: 1, gravity: 9, grow: 0 });
      fx.burst(e.at, 8, 3, 3, TOXIC);
    }
    sound.sick(e.id === mine && plague ? 1 : heard(e));
    if (!plague) return;
    if (e.by === mine) sound.go();
    if (e.id === mine) shake = Math.max(shake, 0.6);
  } else if (plague && e.what === 'begins') {
    // Everybody stands somewhere else now, and the camera looks the way that they do.
    const { fwd } = race!.racers[mine].vehicle;
    camYaw = Math.atan2(fwd.x, fwd.z);
  } else if (plague) {
    if (race!.infected!.healthy) sound.go();
    else sound.blast(0.5);
  }
}

function handle(e: RaceEvent): void {
  // What lies in the crevasses of an arena in the snow is water.
  if (e.type === 'lava' && stage.track.map.arena?.look === 'ice') return handle({ ...e, type: 'splash' });
  if (e.type === 'flag') return flagged(e);
  if (e.type === 'caught' || e.type === 'round') return spread(e);
  const { fx, shade, scenery, props } = stage;
  const me = !director && e.type !== 'fence' && e.id === mine;
  if (e.type === 'impact') {
    if (e.landing) sound.land(e.force, heard(e));
    else sound.crash(e.force, heard(e));
    if (e.force > 5) fx.burst(e.at, 6, 4, 3, { kind: 'glow', colour: '#ffcf5a', size: 0.14, life: 0.5, alpha: 1, gravity: 12, grow: 0 });
    if (e.force > 4) fx.burst(e.at, 8, 3, 2, { colour: '#dc9a62', size: 1.1, life: 0.9, alpha: 0.5 });
    if (me) shake = Math.max(shake, Math.min(0.7, e.force * 0.045));
  } else if (e.type === 'splash') {
    const n = Math.min(60, 14 + e.force * 2.2);
    const sun = shade.sun(e.at.x, e.at.y + 1, e.at.z);
    fx.burst(e.at, n, 2 + e.force * 0.28, 2.5 + e.force * 0.3, { kind: 'drop', colour: '#eefbff', size: 0.17, life: 1, alpha: 0.95, gravity: 12, grow: 0, sun });
    fx.burst(e.at, n * 0.6, 1 + e.force * 0.2, 4 + e.force * 0.32, { kind: 'drop', colour: '#8fdcf0', size: 0.11, life: 1.1, alpha: 0.9, gravity: 13, grow: 0, sun });
    fx.burst(e.at, n * 0.5, 1 + e.force * 0.22, 2 + e.force * 0.2, { colour: '#f0fbff', size: 1.3, life: 0.9, alpha: 0.8, gravity: 5, grow: 1.4, sun });
    fx.burst(e.at, 7, 1.5 + e.force * 0.12, 0, { kind: 'foam', colour: '#f2fcff', size: 2.2, life: 2.6, alpha: 0.9, grow: 1.3, sun });
    sound.splash(heard(e));
  } else if (e.type === 'lava') {
    fx.burst(e.at, Math.min(50, 16 + e.force * 1.5), 2 + e.force * 0.2, 4 + e.force * 0.22, { kind: 'glow', colour: '#ff8a1c', size: 0.35, life: 1.1, alpha: 1, gravity: 12, grow: 0 });
    fx.burst(e.at, 14, 2, 3, { colour: '#4a3a36', size: 1.6, life: 1.8, alpha: 0.6, grow: 2 });
    sound.burn(heard(e));
  } else if (e.type === 'boost') {
    if (me || heard(e) > 0.5) sound.boost(heard(e) * (me ? 1 : 0.4));
    if (me) shake = Math.max(shake, 0.22);
  } else if (e.type === 'style') {
    if (me) {
      wow(e.way);
      // Clean landings happen on every lap, so they bring no points.
      if (e.way !== 'landing') stunts++;
    }
  } else if (e.type === 'drop') {
    sound.land(7, heard(e) * 0.5);
    if (me) $('#bomb').classList.add('known');
  } else if (e.type === 'blast') {
    bang(e.at, heard(e));
  } else if (e.type === 'move') {
    moved(e, me);
  } else if (e.type === 'struck') {
    sound.struck(e.move, heard(e));
    if (e.move === 'flip') {
      fx.burst(e.at, 14, 6, 5, { kind: 'glow', colour: '#ffcf5a', size: 0.17, life: 0.6, alpha: 1, gravity: 12, grow: 0 });
      fx.burst(e.at, 12, 5, 3, { colour: '#c9a27c', size: 1.5, life: 1, alpha: 0.55, grow: 2 });
    } else if (e.move === 'fire') fx.burst(e.at, 14, 3, 4, { kind: 'glow', colour: '#ff8a1c', size: 0.6, life: 0.45, alpha: 1, grow: -0.6 });
    if (me || (!director && e.by === mine)) shake = Math.max(shake, e.move === 'fire' ? 0.25 : me ? 0.7 : 0.4);
  } else if (e.type === 'broke') {
    // The lava makes a noise of its own.
    if (!race!.racers[e.id].burn) bang(e.at, heard(e));
  } else if (e.type === 'back') {
    const { fwd } = race!.racers[e.id].vehicle;
    if (me) camYaw = Math.atan2(fwd.x, fwd.z);
  } else if (e.type === 'vent') {
    sound.boost(heard(e) * 0.6);
    if (me) shake = Math.max(shake, 0.4);
  } else if (e.type === 'rage') {
    actors?.rage.show(e.id);
    // Whoever it is about hears of it, because the bot may be behind them.
    if (!director && e.at === mine) shout(`${race!.racers[e.id].mind?.name ?? 'Somebody'} wants revenge!`, true);
  } else if (e.type === 'thrown') {
    sound.yell(heard(e));
    fallen.add(e.id);
  } else if (e.type === 'wheel') {
    const v = race!.racers[e.id].vehicle;
    const at = add(v.pos, rotate(v.rot, v.wheels[e.wheel].local));
    fx.burst(at, 10, 5, 4, { kind: 'glow', colour: '#ffcf5a', size: 0.16, life: 0.6, alpha: 1, gravity: 12, grow: 0 });
    fx.burst(at, 5, 2, 2, { colour: '#6b625c', size: 0.9, life: 0.9, alpha: 0.5 });
  } else if (e.type === 'fence') {
    scenery.hide(e.prop);
    const p = props[e.prop];
    fx.burst(v3(p.x, p.y + 0.8, p.z), 16, 3, 4, { kind: 'drop', colour: '#a0683d', size: 0.24, life: 1.4, alpha: 1, gravity: 12, grow: 0 });
    if (!director && camera.position.distanceTo(new THREE.Vector3(p.x, p.y, p.z)) < 50) sound.fence(0.8);
  }
}

/** Somebody uses their special move. */
function moved(e: Extract<RaceEvent, { type: 'move' }>, me: boolean): void {
  const { fx } = stage;
  const v = race!.racers[e.id].vehicle;
  sound.move(e.move, heard(e));
  if (e.move === 'missile') {
    // Smoke comes out of the back of the tube.
    const tail = add(e.at, rotate(v.rot, v3(0, 1.7, -1.1)));
    const out = v3(-v.fwd.x * 7, 0.8, -v.fwd.z * 7);
    for (let i = 0; i < (lean ? 5 : 12); i++) fx.emit(tail, out, { colour: '#cfc8c0', size: 0.9, life: 0.9, alpha: 0.6, grow: 2.4, spread: 1.6 });
    fx.burst(add(e.at, rotate(v.rot, v3(0, 1.6, 0.9))), 8, 3, 2, { kind: 'glow', colour: '#ffb23a', size: 0.7, life: 0.22, alpha: 1, grow: -0.5 });
  } else if (e.move === 'flip') {
    const nose = add(e.at, rotate(v.rot, v3(0, -0.7, v.spec.half.z + FLIP.far / 3)));
    fx.burst(nose, lean ? 8 : 18, 6, 4, { colour: '#c9a27c', size: 1.3, life: 0.8, alpha: 0.5, grow: 2.2 });
  } else if (e.move === 'hop') {
    fx.burst(add(e.at, v3(0, -0.6, 0)), lean ? 8 : 16, 6, 1.2, { colour: '#d8cfc6', size: 1, life: 0.8, alpha: 0.5, grow: 2.4 });
  }
  if (!me) return;
  shake = Math.max(shake, e.move === 'flip' ? 0.35 : 0.22);
  // Once they have used it, they know the button.
  $('#move').classList.add('known');
}

/** The smoke behind missiles that are near enough to be seen. */
function smoke(dt: number): void {
  const { fx } = stage;
  for (const m of race!.moves.missiles) {
    if (camera.position.distanceToSquared(m.pos as THREE.Vector3) > 140 ** 2) continue;
    // It flies a metre or more in a frame, so the smoke is spread along the way.
    const n = Math.ceil(dt * (lean ? 60 : 130));
    for (let i = 0; i < n; i++) {
      const back = dt * (i / n) + 0.7 / Math.hypot(m.vel.x, m.vel.z);
      const at = v3(m.pos.x - m.vel.x * back, m.pos.y - m.vel.y * back, m.pos.z - m.vel.z * back);
      fx.emit(at, v3(0, 0.5, 0), { colour: i % 3 ? '#d6cfc8' : '#8d857e', size: 0.55, life: 0.9, alpha: 0.5, grow: 2.2, spread: 0.5 });
      if (i % 2) fx.emit(at, v3(m.vel.x * 0.5, 0, m.vel.z * 0.5), { kind: 'glow', colour: '#ff9a2e', size: 0.5, life: 0.14, alpha: 1, grow: -0.6, spread: 0.4 });
    }
  }
}

/** What the special move of each vehicle looks like on its button. */
const SIGN: Record<Move, string> = {
  missile: 'M36 12c-7 0-12 3-16 9l-6 1-3 4 6 1 4 4 1 6 4-3 1-6c6-4 9-9 9-16zM16 32l-4 4',
  hop: 'M24 10l10 12h-6v7h-8v-7h-6zM19 33v4M24 33v5M29 33v4',
  fire: 'M25 9c2 6 9 10 9 18a10 10 0 0 1-20 0c0-4 2-7 4-9 1 3 2 4 4 4 1-4 0-8 3-13z',
  flip: 'M12 36h24v-4H12zM18 28V19h-6l12-10 12 10h-6v9z',
};
const HIT: Record<Move, string> = { missile: 'Direct hit', flip: 'Up you go', fire: 'Hot wheels', hop: '' };
/** Whom a missile of this player would go after. It looks for them only a few times a second. */
let prey: number | null = null;
let preyIn = 0;
let warnIn = 0;
/** The button of the special move, the bracket around whoever a missile would hit, and the warning about one. Call it after the camera has moved. */
function trick(dt: number): void {
  const { moves, racers } = race!;
  const me = racers[mine];
  const ready = moves.ready(me);
  document.body.style.setProperty('--charge', me.charge.toFixed(2));
  document.body.classList.toggle('primed', ready);
  if ((preyIn -= dt) <= 0) {
    preyIn = 0.1;
    prey = ready && moveOf(me) === 'missile' && !input.behind ? moves.target(me)?.id ?? null : null;
  }
  const aim = $('#aim');
  let seen = prey !== null && ready;
  if (seen) {
    tmp.copy(actors!.list[prey!].model.root.position);
    const far = tmp.distanceTo(camera.position);
    camera.updateMatrixWorld();
    tmp.y += 0.4;
    tmp.project(camera);
    seen = tmp.z < 1;
    // As large as the vehicle looks, within reason.
    const size = clamp((innerHeight * 2.1) / far, 40, 170) / 60;
    if (seen) aim.style.transform = `translate(${((tmp.x * 0.5 + 0.5) * innerWidth).toFixed(1)}px, ${((0.5 - tmp.y * 0.5) * innerHeight).toFixed(1)}px) scale(${size.toFixed(2)})`;
  }
  aim.classList.toggle('on', seen);
  let chaser = Infinity;
  for (const m of moves.missiles) if (m.at === mine) chaser = Math.min(chaser, camera.position.distanceTo(m.pos as THREE.Vector3));
  document.body.classList.toggle('hunted', chaser < Infinity);
  if (chaser === Infinity) warnIn = 0;
  else if ((warnIn -= dt) <= 0) {
    // The nearer it is, the faster it beeps.
    warnIn = clamp(chaser / 130, 0.09, 0.4);
    sound.beep(0.4);
  }
}

let warnedTill = 0;
const PRAISE: Record<Exclude<Way, 'move'>, string> = { air: 'Big air', slide: 'Nice slide', pass: 'Close one', ram: 'Smash', bomb: 'Boom', exit: 'Clean exit', landing: 'Clean landing' };
/** Says what the boost was for. */
const wow = (way: Way): void => shout(way === 'move' ? HIT[moveOf(race!.racers[mine])] : PRAISE[way]);
/** Puts a word on the screen for a moment. A warning is red and stays for longer, and no praise takes its place. */
function shout(words: string, warning = false): void {
  const e = $('#wow');
  if (!warning && performance.now() < warnedTill) return;
  if (warning) warnedTill = performance.now() + 1800;
  e.textContent = words;
  e.classList.toggle('warning', warning);
  e.getAnimations().forEach((a) => a.cancel());
  e.animate([{ opacity: 0, scale: 0.6 }, { opacity: 1, scale: 1.12, offset: 0.12 }, { opacity: 1, scale: 1, offset: 0.7 }, { opacity: 0, scale: 1 }], { duration: warning ? 2200 : 1000, easing: 'ease-out' });
}

/** What trails behind whoever is infected. */
const TOXIC: PuffLook = { colour: '#5cff3a', size: 0.7, life: 1.1, alpha: 0.3, grow: 2.2 };
/** Dust, mud and spray from the back wheels of anybody near the camera. */
function trail(dt: number): void {
  if (!race) return;
  const { fx, shade, track } = stage;
  smoke(dt);
  for (const r of race.racers) {
    const v = r.vehicle;
    const pos = v.pos;
    const speed = Math.abs(v.speed);
    if (v.boosting && camera.position.distanceToSquared(pos as THREE.Vector3) < 90 ** 2) {
      // Blue flames from the back.
      const lv = v.body.linvel();
      const out = v3(lv.x * PACE - v.fwd.x * 9, lv.y * PACE, lv.z * PACE - v.fwd.z * 9);
      const n = Math.ceil(dt * 150);
      for (let i = 0; i < n; i++) {
        const side = v.kind === 'bike' ? 0 : (i % 2 ? 0.5 : -0.5) * v.spec.half.x;
        const tail = add(pos, rotate(v.rot, v3(side, v.spec.boxY - 0.15, -v.spec.half.z - 0.2 - Math.random() * 0.9)));
        fx.emit(tail, out, { kind: 'glow', colour: i % 2 ? '#2a7dff' : '#59d4ff', size: 0.95, life: 0.26, alpha: 1, spread: 0.6, grow: -0.6 });
        fx.emit(tail, out, { kind: 'glow', colour: '#f2fdff', size: 0.5, life: 0.16, alpha: 1, spread: 0.3, grow: -0.5 });
      }
    }
    if (v.jet && camera.position.distanceToSquared(pos as THREE.Vector3) < 90 ** 2) {
      // Two flames point down from the jets.
      const lv = v.body.linvel();
      const down = v3(lv.x * PACE, lv.y * PACE - 9, lv.z * PACE);
      for (let i = Math.ceil(dt * (lean ? 110 : 220)); i > 0; i--) {
        const from = add(pos, rotate(v.rot, v3(i % 2 ? JETS.x : -JETS.x, JETS.y - Math.random() * 0.3, JETS.z)));
        fx.emit(from, down, { kind: 'glow', colour: i % 4 < 2 ? '#ff7a1c' : '#ffc04a', size: 0.5, life: 0.2, alpha: 1, spread: 0.5, grow: -0.6 });
        fx.emit(from, down, { kind: 'glow', colour: '#fff6d8', size: 0.26, life: 0.12, alpha: 1, spread: 0.2, grow: -0.5 });
      }
    }
    if (v.scorched && Math.random() < dt * (lean ? 30 : 70) && camera.position.distanceToSquared(pos as THREE.Vector3) < 80 ** 2) {
      // The tyres burn.
      const { local } = v.wheels[Math.floor(Math.random() * 4)];
      const at = add(pos, rotate(v.rot, v3(local.x, local.y, local.z)));
      const lv = v.body.linvel();
      fx.emit(at, v3(lv.x * 0.7, 1.8, lv.z * 0.7), { kind: 'glow', colour: Math.random() < 0.6 ? '#ff7a1c' : '#ffc04a', size: 0.6, life: 0.3, alpha: 1, spread: 0.6, grow: -0.6 });
      if (Math.random() < 0.3) fx.emit(at, v3(lv.x * 0.3, 1.6, lv.z * 0.3), { colour: '#2b2726', size: 0.7, life: 0.9, alpha: 0.4, grow: 2 });
    }
    const life = race.flags?.lives[r.id];
    if (life && !life.out && life.health <= RULES.smoke && Math.random() < dt * (phone ? 8 : 16) && camera.position.distanceToSquared(pos as THREE.Vector3) < 90 ** 2) {
      // It will not take much more.
      fx.emit(add(pos, rotate(v.rot, v3(0, v.spec.boxY + 0.4, v.spec.half.z * 0.5))), v3(0, 2.2, 0), { colour: '#2b2726', size: 0.8, life: 1.3, alpha: 0.5, grow: 2 });
    }
    if (race.infected?.sick(r) && !race.infected.out(r) && Math.random() < dt * (phone ? 5 : 12) && camera.position.distanceToSquared(pos as THREE.Vector3) < 110 ** 2) {
      fx.emit(add(pos, rotate(v.rot, v3(0, v.spec.boxY, -v.spec.half.z))), v3(-v.fwd.x * 2, 1.6, -v.fwd.z * 2), TOXIC);
    }
    if (v.lost === ALL && r.ragdoll && Math.random() < dt * (phone ? 14 : 26) && camera.position.distanceToSquared(pos as THREE.Vector3) < 90 ** 2) {
      // A wreck smokes, and a flame licks out of it now and then.
      const from = add(pos, rotate(v.rot, v3(0, v.spec.boxY + 0.3, v.spec.half.z * 0.6)));
      fx.emit(from, v3(0, 2.6, 0), { colour: Math.random() < 0.6 ? '#2b2726' : '#57504c', size: 1.1, life: 1.8, alpha: 0.6, grow: 2.4 });
      if (Math.random() < 0.4) fx.emit(from, v3(0, 2, 0), { kind: 'glow', colour: '#ff8a1c', size: 0.4, life: 0.35, alpha: 1, grow: -0.6 });
    }
    if (v.crewed && v.lost && speed > 3 && Math.random() < dt * 110 && camera.position.distanceToSquared(pos as THREE.Vector3) < (phone ? 45 : 80) ** 2) {
      // The bare axle strikes sparks from the road.
      const stump = v.wheels.find((w, i) => w.ground && v.lost & (1 << i));
      if (stump) {
        const at = add(pos, rotate(v.rot, v3(stump.local.x, stump.local.y - 0.25, stump.local.z)));
        fx.emit(at, v3(-v.fwd.x * speed * 0.2, 2 + speed * 0.06, -v.fwd.z * speed * 0.2), { kind: 'glow', colour: Math.random() < 0.5 ? '#ffcf5a' : '#ff9a2e', size: 0.2, life: 0.5, alpha: 1, gravity: 12, spread: 2, grow: 0 });
      }
    }
    if (speed < 5 || !v.grounded || camera.position.distanceToSquared(pos as THREE.Vector3) > (phone ? 60 : 130) ** 2) continue;
    const which = 2 + Math.floor(Math.random() * 2);
    const wheel = v.wheels[which];
    if (!wheel.ground || v.lost & (1 << which)) continue;
    const p = add(pos, rotate(v.rot, v3(wheel.local.x, wheel.local.y - v.spec.wheelR * 0.8, wheel.local.z - 0.2)));
    const back = v3(-v.fwd.x * speed * 0.16, 0.9 + speed * 0.03, -v.fwd.z * speed * 0.16);
    const rate = (r.id === mine ? 60 : 34) * (0.35 + speed / 32 + v.sliding);
    if (Math.random() > rate * dt) continue;
    const sun = shade.sun(p.x, p.y + 0.8, p.z);
    if (v.inWater) {
      p.y = WATER_Y + 0.1;
      // Water is thrown out to both sides, with mist behind and a trail of foam left on the surface.
      for (const s of [-1, 1]) {
        const wide = speed * (0.12 + Math.random() * 0.22) * s;
        const from = add(p, v3(v.fwd.z * s * 0.4, 0, -v.fwd.x * s * 0.4));
        const out = v3(v.fwd.x * speed * 0.25 + v.fwd.z * wide, 1.8 + speed * 0.16 * Math.random(), v.fwd.z * speed * 0.25 - v.fwd.x * wide);
        fx.emit(from, out, { kind: 'drop', colour: '#eefbff', size: 0.13, life: 0.8, alpha: 0.95, gravity: 12, grow: 0, sun });
        fx.emit(from, out, { kind: 'drop', colour: '#8fdcf0', size: 0.09, life: 0.8, alpha: 0.9, gravity: 12, spread: 1.6, grow: 0, sun });
        fx.emit(from, out, { colour: '#f0fbff', size: 0.8, life: 0.7, alpha: 0.75, gravity: 7, grow: 1.6, sun });
      }
      if (Math.random() < 0.4) fx.emit(v3(p.x, WATER_Y + 0.03, p.z), v3(0, 0, 0), { kind: 'foam', colour: '#f2fcff', size: 1.5, life: 2.4, alpha: 0.85, grow: 1.2, sun });
    } else if (v.mud > 0.4) {
      const up = v3(back.x, 3.4 + speed * 0.08, back.z);
      for (let i = 0; i < 2; i++) fx.emit(p, up, { kind: 'drop', colour: i ? '#5d3419' : '#7a4825', size: 0.15, life: 0.8, alpha: 1, gravity: 13, spread: 1.5, grow: 0, sun });
      fx.emit(p, back, { colour: '#8a5a36', size: 0.8, life: 0.7, alpha: 0.4, sun });
    } else if (track.grounds.length) {
      const { dust, colour } = track.groundOn(pos.x, pos.y, pos.z) ?? { colour: '#8a7a70' };
      fx.emit(p, back, { colour: dust ?? colour, size: 0.9 + v.sliding * 0.6, life: 1.2, alpha: 0.36, grow: 2.6, sun });
    } else if (track.map.net && track.map.arena?.look !== 'sand') {
      // Snow flies up in a white cloud with lumps in it, and slush in brown drops.
      const soft = 1 - Math.min(1, v.mud * 2.4);
      const icy = track.surfaceAt(pos.x, pos.y, pos.z) === 'ice';
      fx.emit(p, back, { colour: soft > 0.5 ? '#dfe9f6' : '#b9a898', size: icy ? 0.6 : 0.8 + v.sliding * 0.5, life: icy ? 0.6 : 0.9, alpha: icy ? 0.2 : 0.32, grow: 2.2, sun });
      if (Math.random() < 0.6) fx.emit(p, v3(back.x, 2.4 + speed * 0.08, back.z), { kind: 'drop', colour: soft > 0.5 ? '#ffffff' : '#8d7763', size: 0.13, life: 0.8, alpha: 1, gravity: 12, spread: 1.5, grow: 0, sun });
    } else {
      const green = track.maskAt(pos.x, pos.z, 0) < 0.3 && track.maskAt(pos.x, pos.z, 2) > 0.5;
      fx.emit(p, back, { colour: green ? '#c9bd84' : '#efb986', size: 1.1 + v.sliding * 0.6, life: 1.7, alpha: 0.42, grow: 3.2, sun });
      // Loose dirt that the tyres kick up.
      if (Math.random() < 0.35) fx.emit(p, v3(back.x, 2.2 + speed * 0.07, back.z), { kind: 'drop', colour: green ? '#6d5a2c' : '#a85f33', size: 0.1, life: 0.8, alpha: 1, gravity: 12, spread: 1.3, grow: 0, sun });
    }
  }
}

const map = $<HTMLCanvasElement>('#map');
const pen = map.getContext('2d')!;
const mapX = (x: number): number => ((x + 345) / 690) * 284 + 8;
const mapY = (z: number): number => ((z + 225) / 460) * 200 + 8;
function drawMap(): void {
  if (board) return board.map(pen);
  const { track } = stage;
  pen.clearRect(0, 0, 300, 220);
  if (track.net) return track.world.halfZ > track.world.halfX * 2.5 ? drawWay() : drawWhole();
  pen.lineJoin = pen.lineCap = 'round';
  drawRoads(track, (pen) => {
    pen.lineJoin = pen.lineCap = 'round';
    for (const [w, c] of [[12, 'rgba(60,20,5,.55)'], [7, '#fff']] as const) {
      for (const r of [track.main, ...track.branches]) {
        pen.beginPath();
        r.samples.forEach((p, i) => (i ? pen.lineTo(mapX(p.x), mapY(p.z)) : pen.moveTo(mapX(p.x), mapY(p.z))));
        if (r.closed) pen.closePath();
        pen.lineWidth = r.closed ? w : w - 3;
        pen.strokeStyle = c;
        pen.stroke();
      }
    }
  });
  for (const r of [...race!.racers].reverse()) {
    const p = r.vehicle.pos;
    pen.beginPath();
    pen.arc(mapX(p.x), mapY(p.z), r.id === mine ? 8.5 : 5, 0, 7);
    pen.fillStyle = livery(r.colour).paint;
    pen.fill();
    pen.lineWidth = r.id === mine ? 3.5 : 1.5;
    pen.strokeStyle = r.id === mine ? '#1c1c20' : 'rgba(60,20,5,.7)';
    pen.stroke();
  }
}

/** The roads never change, so they are drawn once for each map, and the racers go on top. */
const roads = document.createElement('canvas');
[roads.width, roads.height] = [map.width, map.height];
let roadsOf: Track | null = null;
roads.addEventListener('contextrestored', () => (roadsOf = null));
function drawRoads(track: Track, draw: (pen: CanvasRenderingContext2D) => void): void {
  if (roadsOf !== track) {
    roadsOf = track;
    const p = roads.getContext('2d')!;
    p.clearRect(0, 0, roads.width, roads.height);
    draw(p);
  }
  pen.drawImage(roads, 0, 0);
}

const POSTS = { none: '#fff', red: '#ff3b30', black: '#23242a', park: '#ff8a1f', cut: '#ffd21f' };
/** All the roads of a map that is made of ways, with the lower ones first, so that a bridge covers the road below it. */
function drawWhole(): void {
  const { track } = stage;
  const { halfX, halfZ } = track.world;
  const k = Math.min(142 / halfX, 102 / halfZ);
  const x = (p: { x: number }): number => 150 + p.x * k;
  const y = (p: { z: number }): number => 110 + p.z * k;
  drawRoads(track, (pen) => {
    const high = (r: Route): number => (r.samples.some((p) => p.deck) ? 1 : 0);
    const order = track.routes.map((r, i) => ({ r, way: track.net!.ways[i] })).sort((a, b) => high(a.r) - high(b.r));
    pen.lineJoin = pen.lineCap = 'round';
    for (const { r, way } of order) {
      for (const [w, own] of [[7, false], [4, true]] as const) {
        pen.beginPath();
        r.samples.forEach((p, i) => (i ? pen.lineTo(x(p), y(p)) : pen.moveTo(x(p), y(p))));
        pen.lineWidth = way.mark === 'cut' ? w - 1.5 : w;
        pen.strokeStyle = own ? way.colour ?? POSTS[way.mark] : 'rgba(25,8,6,.7)';
        pen.stroke();
      }
    }
  });
  for (const r of [...race!.racers].reverse()) {
    const own = r.id === mine;
    pen.beginPath();
    pen.arc(x(r.vehicle.pos), y(r.vehicle.pos), own ? 8.5 : 5, 0, 7);
    pen.fillStyle = livery(r.colour).paint;
    pen.fill();
    pen.lineWidth = own ? 3.5 : 1.5;
    pen.strokeStyle = own ? '#1c1c20' : 'rgba(25,8,6,.8)';
    pen.stroke();
  }
}

/** A long one-way map does not fit on the picture, so this shows the roads ahead, with the finish at the top. */
function drawWay(): void {
  const { track } = stage;
  const me = race!.racers[mine].vehicle.pos;
  const [k, midX, low] = [0.3, 150, 182];
  // Down the mountain is up on this picture, so left and right change places as well.
  const x = (p: { x: number }): number => midX - (p.x - me.x) * k;
  const y = (p: { z: number }): number => low - (p.z - me.z) * k;
  for (const [w, own] of [[11, false], [6, true]] as const) {
    track.routes.forEach((r, i) => {
      pen.beginPath();
      let on = false;
      for (let j = 0; j < r.samples.length; j += 4) {
        const p = r.samples[Math.min(r.samples.length - 1, j)];
        const near = Math.abs(p.z - me.z - 250) < 420;
        if (near) on ? pen.lineTo(x(p), y(p)) : pen.moveTo(x(p), y(p));
        on = near;
      }
      const { mark, colour } = track.net!.ways[i];
      pen.lineWidth = mark === 'cut' ? w - 3 : w;
      pen.strokeStyle = own ? colour ?? POSTS[mark] : mark === 'black' ? '#fff' : 'rgba(20,40,70,.6)';
      pen.stroke();
    });
  }
  for (const r of [...race!.racers].reverse()) {
    const p = r.vehicle.pos;
    if (Math.abs(p.z - me.z - 250) > 430) continue;
    pen.beginPath();
    pen.arc(x(p), y(p), r.id === mine ? 8.5 : 5, 0, 7);
    pen.fillStyle = livery(r.colour).paint;
    pen.fill();
    pen.lineWidth = r.id === mine ? 3.5 : 1.5;
    pen.strokeStyle = r.id === mine ? '#1c1c20' : 'rgba(20,40,70,.8)';
    pen.stroke();
  }
}

const nth = (n: number): string => (n % 100 > 10 && n % 100 < 14 ? 'th' : ['th', 'st', 'nd', 'rd'][n % 10] ?? 'th');
const clock = (t: number): string => `${Math.floor(t / 60)}:${(t % 60).toFixed(1).padStart(4, '0')}`;
const set = (q: string, html: string): void => {
  const e = $(q);
  if (e.innerHTML !== html) e.innerHTML = html;
};

function hud(): void {
  const r = race!;
  const me = r.racers[mine];
  set('#place', `${me.place}<small>${nth(me.place)}</small>`);
  const { track } = stage;
  const left = Math.max(0, track.distance(r.laps) - me.progress);
  set('#lap', !track.round ? `${(left / 1000).toFixed(1)} km` : `${Math.min(r.laps, Math.max(1, Math.floor(me.progress / track.length) + 1))}/${r.laps}`);
  set('#speed', `${Math.round(Math.abs(me.vehicle.speed) * 3.6 * PACE)}<small> km/h</small>`);
  document.body.style.setProperty('--fuel', me.fuel.toFixed(3));
  document.body.classList.toggle('armed', r.bombs.ready(me));
  const { lit } = me.vehicle;
  $('#fuel').classList.toggle('lit', lit);
  // Once they have used it, they know the button.
  if (lit) $('#fuel').classList.add('known');
  const count = plague ? plague.count : Math.ceil(-r.time / PACE);
  if (count !== lastCount && count <= 3 && count >= 0) {
    if (count) sound.beep();
    // Whoever comes later has missed the start.
    else if (lastCount < 9) sound.go();
    lastCount = count;
  }
  $('#big').classList.toggle('words', !!board?.result);
  const out = r.flags?.lives[mine].out ?? 0;
  if (plague) set('#big', me.finishedAt === null ? plague.big : plague.result || `${me.place}${nth(me.place)}`);
  else if (teams && (out || me.finishedAt !== null)) set('#big', me.finishedAt !== null ? teams.result : String(Math.ceil(out / PACE)));
  else set('#big', me.wait && me.finishedAt === null ? String(Math.ceil(me.wait / PACE)) : r.time < 0 && count <= 3 ? String(count) : r.time < 0.9 * PACE && r.time >= 0 ? 'Go!' : me.finishedAt !== null ? `${me.place}${nth(me.place)}` : '');
  drawMap();
}

/** What the list on the results says. */
let listed = '';
function results(): void {
  const list = $('#results ol');
  // This runs in every frame, and new pictures would flicker, so the list stays until something in it changes.
  const { flags, infected } = race!;
  const says = JSON.stringify([raceSeed, mine, race!.standings.map((r) => [r.id, r.finishedAt, nameOf(r.id), faceOf(r.id)]), flags && [flags.won, flags.score, flags.lives.map((l) => [l.scored, l.sent, l.broke])], infected?.over, infected?.patients.map((q) => [q.caught, q.stood, Math.floor(q.lasted)])]);
  if (says === listed) return;
  listed = says;
  list.classList.toggle('arena', !!board);
  list.classList.toggle('plague', !!plague);
  if (board) return board.results(list);
  list.innerHTML = '';
  for (const r of race!.standings) {
    const li = document.createElement('li');
    li.className = r.id === mine ? 'me' : '';
    const { paint } = livery(r.colour);
    const dot = portraitOf(faceOf(r.id)) ?? document.createElement('i');
    if (dot instanceof HTMLImageElement) dot.style.setProperty('--paint', paint);
    else dot.style.background = paint;
    const cells = [String(r.place), nameOf(r.id), r.finishedAt === null ? '' : clock(r.finishedAt / PACE)].map((t) => {
      const s = document.createElement('span');
      s.textContent = t;
      return s;
    });
    li.append(cells[0], dot, cells[1], cells[2]);
    list.append(li);
  }
}

const times = (n: number): string => (n === 1 ? 'once' : n === 2 ? 'twice' : `${n} times`);
const DID: Record<Feat, (n: number) => string> = {
  air: (n) => `flew ${n} m`, slide: (n) => `slid ${n} m`, ram: (n) => `rammed people ${times(n)}`, bomb: (n) => `bombed people ${times(n)}`, move: (n) => `got people with a special move ${times(n)}`,
  lava: (n) => `fell into the ${race!.track.map.arena?.look === 'ice' ? 'water' : 'lava'} ${times(n)}`, thrown: (n) => `flew out of the seat ${times(n)}`,
};
function praise(): void {
  const pay = document.createElement('p');
  pay.className = 'me';
  pay.textContent = `You earned ${won} points`;
  $('#awards').replaceChildren(pay, ...(given ?? (race!.judge ? race!.awards : [])).map((a) => {
    const p = document.createElement('p');
    p.className = a.id === mine ? 'me' : '';
    p.textContent = `${nameOf(a.id)} ${DID[a.feat](a.n)}`;
    return p;
  }));
}

/** Gives out the points for the race on the screen. */
function pay(): void {
  won = earned(race!.racers[mine].place, stunts, race!.track.map.skulls);
  garage.earn(won, raceSeed);
}

/** Leaves the road for the podium. The race goes on out of sight, until everybody is there. */
function celebrate(standing = false): void {
  menu.settle((at) => stage.arrive(at));
  podium = new Podium(race!, menu, camera, stage.fx, wears, standing);
  podium.onLand = (place) => sound.land(place === 1 ? 14 : 9, 1);
  scene.add(podium.group);
  $('#dip').animate([{ opacity: 1 }, { opacity: 0 }], { duration: 420, easing: 'ease-out' });
}

/**
 * Moves `at` towards something that went from `was` to `now` during this frame. The distance it stays behind is the same
 * for short and long frames. Otherwise everything on the screen would jump whenever the frames are uneven.
 */
function chase(at: number, was: number, now: number, rate: number, dt: number): number {
  if (dt <= 0) return at;
  const lag = (now - was) / dt / rate;
  return now - lag - (was - at - lag) * Math.exp(-rate * dt);
}

function moveCamera(dt: number): void {
  const portrait = innerWidth < innerHeight;
  if (current === 'menu') {
    if (menu.screen !== 'home') {
      menu.frame(dt);
      focus.copy(menu.focus);
    } else if (director) {
      director.frame(camera, dt * PACE);
      focus.copy(director.focus);
      // The title is on the left, so the vehicles are a little to the right.
      if (portrait) camera.setViewOffset(innerWidth, innerHeight, 0, -innerHeight * 0.1, innerWidth, innerHeight);
      else camera.setViewOffset(innerWidth, innerHeight, -innerWidth * 0.17, 0, innerWidth, innerHeight);
    }
    camera.updateProjectionMatrix();
    return;
  }
  if (podium) {
    podium.frame(dt);
    focus.copy(podium.focus);
    return;
  }
  if (!race || !actors) return;
  // It has to keep up with the race.
  dt *= PACE;
  const me = race.racers[mine];
  const v = me.vehicle;
  actors.focus(mine, focus);
  const flying = !!me.ragdoll;
  const lv = v.body.linvel();
  const fast = Math.hypot(lv.x, lv.z);
  if (!flying) {
    // Follow where the vehicle is going, mixed with where it points, so that slides look good.
    const nose = Math.atan2(v.fwd.x, v.fwd.z);
    let want = nose;
    if (fast > 6 && v.speed > 0) {
      const go = Math.atan2(lv.x, lv.z);
      want = nose + Math.atan2(Math.sin(go - nose), Math.cos(go - nose)) * 0.45;
    }
    camYaw += Math.atan2(Math.sin(want - camYaw), Math.cos(want - camYaw)) * (1 - Math.exp(-5.5 * dt));
  }
  if (me.finishedAt !== null) camYaw += dt * 0.7;
  const size = { jeep: 6.9, buggy: 6.7, truck: 9, bike: 5.4 }[v.kind] + (portrait ? 3 : 0);
  // A driver in the air is small, so the camera goes nearer.
  const back = flying ? 5 : size + fast * 0.05;
  if (stage.track.net && !flying && v.grounded) tip += (clamp(-v.fwd.y, 0, 0.5) - tip) * (1 - Math.exp(-3 * dt));
  if (!stage.track.net) tip = 0;
  const target = new THREE.Vector3(focus.x - Math.sin(camYaw) * back, focus.y + size * 0.4 + 0.3 + back * tip * 2.3, focus.z - Math.cos(camYaw) * back);
  // Stick to the vehicle along the ground, and follow it up and down more slowly, so that jumps feel high.
  const k = flying ? 7 : 16;
  const ahead = new THREE.Vector3(focus.x + Math.sin(camYaw) * 4, focus.y + size * 0.17 - 7 * tip, focus.z + Math.cos(camYaw) * 4);
  // After a respawn there is no path to follow.
  if (camWas.distanceToSquared(target) > 100) {
    camWas.copy(target);
    lookWas.copy(ahead);
  }
  camPos.x = chase(camPos.x, camWas.x, target.x, k, dt);
  camPos.z = chase(camPos.z, camWas.z, target.z, k, dt);
  camPos.y = chase(camPos.y, camWas.y, target.y, 6.5, dt);
  camWas.copy(target);
  camPos.y = Math.max(camPos.y, stage.track.heightAt(camPos.x, camPos.z) + 1.1, WATER_Y + 0.8);
  look.set(chase(look.x, lookWas.x, ahead.x, 18, dt), chase(look.y, lookWas.y, ahead.y, 18, dt), chase(look.z, lookWas.z, ahead.z, 18, dt));
  lookWas.copy(ahead);
  camera.position.copy(camPos);
  gaze.copy(look);
  // Where a map has roofs and roots, the camera comes nearer rather than going into them.
  if (stage.track.map.solids) {
    tmp.copy(camPos).sub(focus);
    const far = tmp.length();
    const hit = race!.world.castRay(new RAPIER.Ray(focus, tmp.divideScalar(far)), far + 0.7, true, undefined, SOLID);
    const want = hit ? Math.max(0.25, (hit.timeOfImpact - 0.7) / far) : 1;
    near += (want - near) * (1 - Math.exp((want < near ? -24 : -4) * dt));
    camera.position.lerpVectors(focus, camPos, near);
  }
  if (input.behind && current === 'race' && me.finishedAt === null) {
    // The same view from the front of the vehicle. The usual one goes on underneath, so letting go is instant.
    // It is closer, because the vehicle ahead would often be in the way.
    // Downhill the road falls away under it, and the slope behind rises.
    camera.position.set(focus.x + (focus.x - camPos.x) * 0.6, camPos.y - back * tip * 2.9, focus.z + (focus.z - camPos.z) * 0.6);
    camera.position.y = Math.max(camera.position.y, stage.track.heightAt(camera.position.x, camera.position.z) + 1.1);
    gaze.set(focus.x * 2 - look.x, look.y + 11 * tip, focus.z * 2 - look.z);
  }
  shake *= Math.max(0, 1 - dt * 6);
  camera.position.x += (Math.random() - 0.5) * shake;
  camera.position.y += (Math.random() - 0.5) * shake;
  camera.lookAt(gaze);
  const fov = (portrait ? 74 : 60) + Math.min(16, fast * 0.42) + (v.boosting ? 13 : 0);
  camera.fov += (fov - camera.fov) * Math.min(1, dt * 4);
  camera.updateProjectionMatrix();
}

/** Dark maps get more light in the garage, so that people see what they pick. */
function soften(garage: boolean): void {
  const { air } = stage;
  ambient.intensity = air.ambient * (garage ? air.garage : 1);
  scene.environmentIntensity = air.shine * (garage ? air.garage : 1);
}
const paint = (dt = 0): void => {
  const near = menu.group.visible || podium ? camera.position.distanceTo(focus) : 0;
  mirror?.draw(renderer, scene, camera);
  if (film) film.render(scene, camera, stage.air, dt, near);
  else renderer.render(scene, camera);
};

let last = performance.now();
/** The landing page is one still picture on a slow machine, and for people who ask for less movement. */
let still = matchMedia('(prefers-reduced-motion: reduce)').matches;
let slow = 0;
let quick = 0;
let clockT = 0;

/** Small jobs that can wait until the game is on the screen: one of them every few frames. */
let chores = true;
let count = 0;
/** Until when the landing page may stay behind the loading screen, so that these jobs do not make its first seconds jerky. */
let covered = 0;
function chore(): void {
  if (covered && (!chores || performance.now() > covered)) {
    covered = 0;
    document.body.classList.remove('loading');
  }
  // The race behind the landing page has to run smoothly. What is left then waits for another screen.
  if (!chores || (!covered && ((current === 'menu' && menu.screen === 'home') || ++count % 5))) return;
  // The time that this takes says nothing about how fast the machine is.
  busy = 2;
  drawn = false;
  if (current === 'menu') {
    const { position, quaternion, aspect, fov } = camera;
    const [at, turn] = [position.clone(), quaternion.clone()];
    const more = menu.picture(portrait);
    position.copy(at);
    quaternion.copy(turn);
    Object.assign(camera, { aspect, fov });
    camera.updateProjectionMatrix();
    if (more) return;
  }
  chores = probes.next();
}
let busy = 0;
const rate = new Rate();
/** Whether the next picture gets another sharpness. */
let sharpen = false;
const judge = new Judge(renderer.getContext() as WebGL2RenderingContext, level, phone);
/** On high and ultra a sharp picture matters more than a slow frame now and then. The other settings have to run smoothly. */
const strict = !filmed;
const [WEIGHT, LIMIT] = strict ? [16, 320] : [3, 80];
/** Draws a vehicle on the whole screen, just before the real picture goes over it, and keeps the middle. */
function portrait(): string {
  const { domElement } = renderer;
  const wide = Math.min(domElement.width, Math.floor(domElement.height * 1.6));
  const high = Math.floor(wide / 1.6);
  const eye = focus.clone();
  const others = actors?.group.visible;
  if (actors) actors.group.visible = false;
  camera.aspect = innerWidth / innerHeight;
  // On an upright phone the width decides how much of the vehicle fits.
  if (camera.aspect < 1.6) camera.fov = THREE.MathUtils.radToDeg(2 * Math.atan((Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)) * 1.6) / camera.aspect));
  camera.clearViewOffset();
  camera.updateProjectionMatrix();
  focus.copy(menu.focus);
  stage.around(camera.position);
  soften(true);
  sun.at(focus, true);
  probes.look(focus);
  paint();
  const small = document.createElement('canvas');
  [small.width, small.height] = [240, 150];
  small.getContext('2d')!.drawImage(domElement, (domElement.width - wide) / 2, (domElement.height - high) / 2, wide, high, 0, 0, 240, 150);
  if (actors) actors.group.visible = others!;
  focus.copy(eye);
  film?.cut();
  return small.toDataURL('image/jpeg', 0.85);
}

function frame(now: number): void {
  requestAnimationFrame(frame);
  chore();
  const real = (now - last) / 1000;
  const dt = Math.min(0.1, real);
  last = now;
  input.poll(now);
  // Chrome lets a gamepad start the sound. Other browsers wait for a tap or a key.
  if (input.pad.hits.size) sound.start();
  padMenu.tick(current, now);
  keepAwake((input.pad.on || (phone && !!link)) && !document.hidden);
  sound.music.play(current === 'menu' ? menu.screen : current, RACES[stage.id], link && raceSeed);
  const landing = current === 'menu' && menu.screen === 'home';
  // A race alone waits while the settings are open, and its picture stands still behind them.
  const waits = current === 'race' && !link && !!settings?.open;
  // It goes on while somebody weighs the graphics options by their speed.
  if (((landing && still) || waits) && drawn && !(rate.on && settings?.open)) return;
  drawn = landing || waits;
  clockT += dt;

  menu.group.visible = current === 'menu' && menu.screen !== 'home';
  if (actors) actors.group.visible = !menu.group.visible && !podium;
  if (current === 'menu' && race && actors) {
    if (menu.screen === 'home' && !(phone && innerWidth < innerHeight)) {
      acc += dt * PACE;
      while (acc >= DT) {
        race.step();
        actors.capture();
        acc -= DT;
      }
      actors.draw(acc / DT, dt, camera.position);
      calamity?.draw(acc / DT, dt, camera.position);
      for (const e of race.events) handle(e);
      race.events = [];
      trail(dt);
      // A one-way map comes to an end, so the race behind the landing page starts again.
      if (director && !stage.track.round && race.racers.some((r) => r.finishedAt !== null)) {
        // Somebody may be on the way to the lobby, so only the race changes, and the picture dips.
        extras();
        menu.show('home');
      }
    }
  } else if (race && actors) {
    // The race waits while a phone is upright, unless there are friends in it.
    const upright = phone && innerWidth < innerHeight;
    if (!(upright || waits) || link) acc += dt * PACE;
    const me = race.racers[mine];
    input.read(dt * PACE, me.controls, Math.abs(me.vehicle.speed));
    if (autopilot) me.bot = true;
    while (acc >= DT) {
      race.step();
      actors.capture();
      acc -= DT;
    }
    link?.tick();
    actors.draw(acc / DT, dt, camera.position);
    if (!podium && calamity) shake = Math.max(shake, calamity.draw(acc / DT, dt, camera.position));
    if (calamity) calamity.group.visible &&= !podium;
    // A race that waits is quiet.
    if (waits || podium) sound.quake(0);
    discs?.draw();
    if (discs) discs.group.visible = !podium;
    banners?.draw(dt);
    if (banners) banners.group.visible = !podium;
    // Behind the podium nobody sees or hears the rest of the race.
    if (!podium) {
      for (const e of race.events) handle(e);
      if (!waits) trail(dt);
      landings();
    }
    race.events = [];
    if (!podium) hud();
    const v = me.vehicle;
    sound.drive(current !== 'race' || me.ragdoll || upright || waits ? null : {
      kind: v.kind, speed: v.speed, throttle: race.time < 0 ? input.throttle : me.controls.throttle, brake: me.controls.brake,
      sliding: v.sliding, grounded: v.grounded > 0, surface: v.inWater ? 'water' : stage.track.net ? stage.track.surfaceAt(v.pos.x, v.pos.y, v.pos.z) : v.mud > 0.4 ? 'mud' : 'dirt',
    }, dt);
    sound.lava(current === 'race' && !upright && !waits ? lavaNear(dt) : 0);
    if (me.finishedAt !== null) {
      finishAt ||= race.time;
      if (race.time - finishAt > 4 * PACE) {
        if (current === 'race') {
          pay();
          mode('results');
        }
        results();
        praise();
      }
    }
  }
  if (current !== 'menu') upcoming(now, dt);
  moveCamera(dt);
  if (current === 'race' && actors) {
    board?.draw(camera);
    trick(dt);
  }
  view?.();
  // Mist hangs where the waterfall lands.
  const { foot, fx } = stage;
  if (foot && camera.position.distanceToSquared(foot as THREE.Vector3) < 170 ** 2 && Math.random() < dt * 14) {
    fx.emit(add(foot, v3((Math.random() - 0.5) * 13, 0.4, Math.random() * 3)), v3(0, 1.6, 1.4), { colour: '#f4fcff', size: 4, life: 3, alpha: 0.42, grow: 1.4 });
  }
  stage.timed(race?.time ?? 0);
  stage.tick(clockT, dt, camera);
  soften(menu.group.visible || !!podium);
  sun.at(focus);
  probes.look(focus);
  if (current === 'race' && !busy) judge.start();
  // A new size wipes the screen, so it has to come just before the picture is drawn, and not after.
  if (sharpen) resize();
  sharpen = false;
  paint(dt);
  judge.stop(ratio, Math.min(devicePixelRatio, SHARP.high.ratio));
  rate.tick(real, renderer.domElement);

  // Drop the resolution a little when the machine cannot keep up, and raise it again when it can.
  if (busy) busy--;
  else if (gfx.adapt && real < 0.25) {
    // This adds up when more than one frame in 4 is slow, or one in 17 on the settings that have to run smoothly.
    slow = real > 1 / 45 ? slow + WEIGHT : Math.max(0, slow - 1);
    quick = real < 1 / 55 ? quick + 1 : 0;
    if (slow > LIMIT && landing && ratio <= softest()) still = true;
    if (slow > LIMIT && mirror?.on) {
      // The mirror image in the river goes first, because a sharp picture matters more.
      mirror.on = mirrors = false;
      slow = quick = 0;
    } else if (slow > LIMIT && ratio > softest()) {
      const from = pixels();
      ratio = Math.max(softest(), ratio * 0.85);
      budget.drop(from, pixels());
      if (raised) best = ratio;
      raised = false;
      slow = quick = 0;
      sharpen = true;
      if (strict && !gfx.scale) keepPixels(level, budget.pixels);
    } else if (slow > LIMIT * 5 && current === 'race' && level !== 'low' && !chosen() && !Object.keys(changes()).length) {
      // Even a soft picture is too much for this machine, so the next visit starts one setting lower.
      judge.end();
      suggest(LEVELS[LEVELS.indexOf(level) - 1]);
      slow = 0;
    } else if (quick > 900 && ratio < best) {
      ratio = Math.min(best, ratio * 1.1);
      budget.climb(pixels());
      raised = true;
      quick = 0;
      sharpen = true;
      if (strict && !gfx.scale) keepPixels(level, budget.pixels);
    } else if (quick > 900 && raised) {
      // The step up has held, so a slow moment long after it has another reason.
      raised = false;
      quick = 0;
    } else if (quick > 900 && mirror && !mirrors && !tried) {
      // One bad moment does not count, but two do.
      mirror.on = mirrors = tried = true;
      quick = 0;
    }
  }
}
if (import.meta.env.DEV) {
  // Lets a test drive the game from outside.
  Object.assign(window, {
    game: {
      startRace, useMap, get mode() { return playing; }, get stage() { return stage; }, menu, get director() { return director; }, look: (f: typeof view) => (view = f), get race() { return race; }, get info() { return renderer.info.render; }, get ratio() { return ratio; }, camera, scene, film,
      auto: (on: boolean) => (autopilot = on),
    },
  });
}
// A link from a friend goes straight to their party.
const invited = new URLSearchParams(location.search).get('game');
home();
if (invited === null) {
  covered = performance.now() + 4000;
  document.body.classList.add('loading');
}
requestAnimationFrame(frame);
if (invited !== null) meet(invited || undefined);
sound.preload();
settings = new Settings(autoFor(), input, sound, rate, !!film);
/** Shows at once what can be changed without loading the game again. */
settings.onLook = (now: Look) => {
  for (const k of KNOBS) if (isLive(k, !!film)) gfx[k] = now[k];
  film?.set(gfx);
  // From now on the picture says nothing about how fast this machine is on medium.
  if (Object.keys(changes()).length) judge.end();
  budget = budgetNow();
  allowed = 0;
  slow = quick = 0;
  refit();
};
