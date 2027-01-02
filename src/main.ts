import '@fontsource/barlow-condensed/latin-600-italic.css';
import '@fontsource/barlow-condensed/latin-800-italic.css';
import * as THREE from 'three';
import { Sound } from './audio';
import { Cadence, isDesktopCard, onBattery } from './cadence';
import { Chase } from './chase';
import { earned, Garage } from './garage';
import type { ArenaHud } from './arenahud';
import { actionOf, isButton } from './bindings';
import { Effects } from './effects';
import { ConvoyHud } from './convoyhud';
import { FlagHud } from './flaghud';
import { portraitOf } from './faces';
import { write } from './arenahud';
import { Hud, set } from './hud';
import { HillHud } from './hillhud';
import { HeistHud } from './heisthud';
import { HuntHud } from './hunthud';
import { PitModel } from './render/pit';
import { WeatherModel } from './render/weather';
import { InfectedHud } from './infectedhud';
import { LastHud } from './lasthud';
import { Input } from './input';
import { Menu, type Lobby } from './menu';
import { Minimap } from './minimap';
import { RACES } from './music';
import { BUILDS, choicesAfter, PICKS, type Choice } from './net/ballot';
import { Leaderboard } from './leaderboard';
import { Link } from './net/link';
import { Alarm } from './net/signal';
import { BUILD, isKind, type Watching } from './net/wire';
import { BUTTON } from './pad';
import { PadMenu } from './padmenu';
import { bulbs } from './render/body';
import { Actors } from './render/actors';
import { CalamityModel } from './render/calamity';
import { PickupModels } from './render/pickups';
import { Director } from './render/director';
import { Discs } from './render/discs';
import { FlagModels } from './render/flags';
import { HillModels } from './render/hill';
import { CrewMarks } from './render/crew';
import { detail, lacquer } from './render/kit';
import { autoFor, Budget, chosen, heavy, isCustom, isLive, Judge, keepPixels, keptPixels, KNOBS, levelFor, lookFor, type Look, mostFor, mostIn, needsFilm, PROBES, ratioFor, SHARP, softer, SOFTEST, TEXTURES, tooMuch, VIEWS } from './render/level';
import { Mirror } from './render/mirror';
import { livery } from './render/models';
import { PALE } from './render/phantom';
import { Probes } from './render/probes';
import { HAZE } from './render/rock';
import { buildStage, type Air, type Stage } from './render/stage';
import { Sun } from './render/sun';
import { loadLand, loadVehicles } from './render/real/load';
import { keptBlood, keptHarm } from './harm';
import type { Harm } from './sim/harm';
import { drawSurfaces, quality, resendSurfaces, surfaces } from './render/surface';
import { warm } from './render/warm';
import type { Playing } from './playing';
import { Plunge } from './plunge';
import { Podium } from './podium';
import { Rate } from './rate';
import { Nameplate } from './nameplate';
import { scoreOf } from './net/tally';
import { TEXT } from './text';
import { VoteCards, type Vote } from './vote';
import { screenNow } from './screen';
import { presses } from './secret';
import { keepRace } from './records';
import type { RecordsScreen } from './recordsview';
import { Settings } from './settings';
import { Shots } from './shots';
import { through, Watch } from './watch';
import { characterOf, isBite, learns, moodOf, namesOf, type Bite } from './sim/cast';
import type { Fit } from './sim/addons';
import { moveOf } from './sim/moves';
import { teach } from './learned/teach';
import { gearOf, type Gear, type Outfit } from './sim/gear';
import { keepAnyway } from './storage';
import { PRIZE, SeasonScreen } from './season';
import { nextStage, table } from './sim/season';
import { Rally } from './sim/rally';
import { DT, initPhysics, Race, READY } from './sim/race';
import { racing } from './sim/out';
import { newSeed } from './sim/weather';
import { lastOf } from './sim/last';
import { isMap, mapsFor, MAPS, soloOn, type MapId, type Mode } from './sim/maps';
import type { Award } from './sim/style';
import { TEAMS } from './sim/arena';
import { convoyOf } from './sim/convoy';
import { heistOf } from './sim/heist';
import { seatedOf } from './sim/seated';
import { HaulMarks } from './render/haul';
import { Opening } from './opening';
import { SlowCamera } from './slow';
import { gone } from './sim/crew';
import { HAUNTS } from './sim/ghost';
import { haunt } from './haunted';
import type { Awake } from './sim/nap';
import { teamOf } from './sim/teams';
import { add, v3 } from './sim/vec';
import { PACE, type VehicleKind } from './sim/vehicle';

// Some browsers refuse to keep anything, and the game has to run there as well.
keepAnyway();
// The browser gets the physics engine ready beside everything else.
const physics = initPhysics();
const plate = new Nameplate();
/** The names that the people on this grid gave themselves. */
let called: string[] = [];
/** The pictures of the people on this grid. */
let faces: string[] = [];
/** Who has taken over a bot in this race. */
let late: number[] = [];
/** What the people on this grid wear. The bots have their own. */
let worn: Gear[] = [];
const { room: ROOM, results: AFTER } = TEXT;
/** Whoever jumped in has the parts of the vehicle that they took, but their own add-ons. */
const wears = (id: number): Outfit => {
  const parts = worn[id] ?? race?.outfitOf(id) ?? gearOf(id);
  return { ...parts, tyres: undefined, engine: undefined, body: undefined, move: undefined, ...race?.racers[id]?.vehicle.fit, car: race?.racers[id]?.vehicle.car };
};
/** The names of everybody in a convoy, where a person can have the name of a bot from the room. */
let billed: string[] = [];
const spare = (id: number): string => (current !== 'menu' && race?.crew && billed[id]) || (current !== 'menu' && race ? race.castOf(id) : characterOf(id)).name;
/** Bots share the other names with people who have not given one. Only you are called You then. */
const nameOf = (id: number): string =>
  (id === mine ? plate.name || TEXT.you : '') || (current === 'menu' ? menu.lobby?.names : called)?.[id] || spare(id);
const faceOf = (id: number): string => (id === mine ? plate.face : (current === 'menu' ? menu.lobby?.faces : faces)?.[id] ?? '');
const $ = <T extends HTMLElement>(q: string): T => document.querySelector<T>(q)!;
const input = new Input($('#pad'));
const phone = input.touch;
if (phone) document.body.classList.add('touch');
/** How good the picture is on this device. */
const level = levelFor();
const gfx = lookFor(level);
const lean = !gfx.land;
new Shots(matchMedia('(prefers-reduced-motion: reduce)').matches);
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
/** How many pixels this machine can draw in time, as far as anybody knows. Somebody who asked for a number of pixels gets those, and nothing could raise a careful guess for somebody who wants it to stay the same. */
const budgetNow = (): Budget => new Budget(gfx.scale || !gfx.adapt ? Infinity : keptPixels(level) ?? SHARP[level].pixels);
let budget = budgetNow();
/** How soft it may get. Somebody who asked for few pixels gets even fewer when the machine is slow. */
const softest = (): number => (gfx.scale ? Math.min(SOFTEST, mostFor(level, gfx, devicePixelRatio) * 0.6) : SOFTEST);
const fitting = (): number => ratioFor(budget.pixels, innerWidth, innerHeight, mostFor(level, gfx, devicePixelRatio), softest());
/** The sharpest picture that this machine has not failed to keep up with in this window. */
let best = mostFor(level, gfx, devicePixelRatio);
/** The same, but no more pixels than a window of this size needs. */
const sharpest = (): number => Math.min(best, mostIn(level, gfx, devicePixelRatio, innerWidth, innerHeight));
let ratio = Math.min(sharpest(), fitting());
let raised = false;
/** Whether this machine is fast enough for the mirror image in a river. It gets a second chance, and no more. */
let mirrors = true;
let tried = false;
let drawn = false;
/** Nobody sees more pixels than those of a 4K screen. */
const LARGEST = 3840 * 2160;
function resize(): void {
  drawn = false;
  const w = innerWidth;
  const h = innerHeight;
  // A soft picture is made larger here, which looks better than what the browser does with it.
  renderer.setPixelRatio(film && gfx.upscale ? Math.max(ratio, Math.min(devicePixelRatio, 2, Math.sqrt(LARGEST / (w * h)))) : ratio);
  renderer.setSize(w, h, false);
  film?.setSize(Math.floor(w * ratio), Math.floor(h * ratio), renderer.domElement);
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
  ratio = Math.min(sharpest(), fitting());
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

Object.assign(quality, TEXTURES[gfx.textures], { sharp: gfx.sharp, leaves: gfx.leaves, fire: gfx.fire, film: filmed, relief: gfx.relief });
/** The test yard opens with `?yard`, but never in the build that goes live. */
const yard = import.meta.env.MODE !== 'production' && new URLSearchParams(location.search).has('yard') ? await import('./yardhud') : null;
/** The drift yard opens with `?drift`, or at once in a build that is only for it. */
const slides = import.meta.env.MODE !== 'production' && (import.meta.env.MODE === 'drift' || new URLSearchParams(location.search).has('drift')) ? await import('./drifthud') : null;
/** `?map=` opens any map, also one that is not offered yet, but never in the build that goes live. */
const trial = import.meta.env.MODE !== 'production' ? new URLSearchParams(location.search).get('map') : null;
const keptMap = localStorage.getItem('map');
const firstMap: MapId = slides ? 'drift' : yard ? 'yard' : trial && Object.hasOwn(MAPS, trial) ? (trial as MapId) : isMap(keptMap) ? keptMap : 'canyon';
// Other cores of the processor draw the ground while everything else is built.
const ground = drawSurfaces(firstMap);
detail(gfx.cars as 0 | 1 | 2 | 3);

/** The models and pictures of the realistic look. Without them the game looks as it does on a lower setting. */
const realistic = gfx.real ? Promise.all([loadLand(), loadVehicles()]).then(() => true, (e: unknown) => {
  console.error(e);
  return false;
}) : false;

await physics;
quality.real = await realistic;
/** What the camera looks at, which is also where the light and the shadows are at their best. */
const focus = new THREE.Vector3();
const pmrem = new THREE.PMREMGenerator(renderer);
/** What shiny things on this map mirror. */
let probes: Probes;
/** What the land mirrors in those pictures. */
let skylight: THREE.WebGLRenderTarget | THREE.WebGLCubeRenderTarget | null = null;
/** Phones make up what the river mirrors from the shape of the land, and most maps have no river. */
let mirror: Mirror | null = null;
/** Whether the ground of that map is still being drawn. */
let undrawn = false;
const loading = (): boolean => document.body.classList.contains('loading');
/** The map that is on the screen. */
let stage = setStage(firstMap);
/** What people play on it. Some maps are for more than one thing. */
const keptMode = localStorage.getItem('mode');
let playing: Mode = soloOn(stage.id, keptMode === 'rally' ? null : keptMode);
const blank = new THREE.WebGLCubeRenderTarget(1, { type: THREE.HalfFloatType });
scene.add(warm);
/** Asks for the shaders of something that is not on the screen yet. */
function prepare(what: THREE.Object3D): void {
  if (film) renderer.setRenderTarget(blank);
  renderer.compile(what, camera, scene);
  renderer.setRenderTarget(null);
  blank.dispose();
}
function setStage(id: MapId): Stage {
  const s = buildStage(id, lean, gfx.land > 1, gfx.land > 2, VIEWS[gfx.view], quality.real ? gfx.land : gfx.land > 2 ? 3 : 0);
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
/** The same again for the map on the screen, when what the picture shows has changed. */
function relight(): void {
  const env = new THREE.Scene();
  env.add(stage.sky);
  // The sky follows the camera, but its picture is taken from the middle of the world.
  stage.sky.position.set(0, 0, 0);
  lightUp(env);
  stage.group.add(stage.sky);
}
// A phone may take the graphics card away from a page in the background. Everything that was drawn only once is gone then.
renderer.domElement.addEventListener('webglcontextrestored', () => {
  resendSurfaces();
  relight();
  probes.dispose();
  mirror?.dispose();
  reflect(stage);
  prepare(warm);
  chores = true;
  // A picture that stands still has to be drawn again, and so do the roads on the small map.
  drawn = false;
  minimap.forget();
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
  mirror = gfx.river && s.water ? new Mirror(s.track, s.water.stream, [...s.small, s.water.mesh]) : null;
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
/** The last race had bad weather, so the next one stays dry. */
let stormy = false;
let actors: Actors | null = null;
/** The boulder, the tree or whatever else comes down near the end. */
let calamity: CalamityModel | null = null;
let pickups: PickupModels | null = null;
/** What hangs over the other vehicles. */
let discs: Discs | null = null;
/** What two teams fight for, and the marks under their vehicles. */
let banners: FlagModels | HillModels | CrewMarks | HaulMarks | null = null;
/** Only in capture the flag. */
let teams: FlagHud | null = null;
/** Only in infected. */
let plague: InfectedHud | null = null;
/** Only in Last One Rolling. */
let rolling: LastHud | null = null;
/** What comes down late in this race. */
let weather: WeatherModel | null = null;
/** The thunder travels so many metres in a second. That is faster than real sound, so that it is over before the next strike. */
const HEARD = 800;
/** The last strike of lightning whose thunder was heard. */
let thundered = -1;
let pits: PitModel | null = null;
const dimmed = {} as Air;
/** Only where everybody drives for themselves. */
let hunt: HuntHud | null = null;
/** Only in Convoy. */
let crew: ConvoyHud | null = null;
/** Only in Tanker Heist. */
let heist: HeistHud | null = null;
/** The controls of the test yard. */
let tester: import('./yardhud').YardHud | import('./drifthud').DriftHud | null = null;
/** Whichever of them is on, and that of King of the Hill. */
let board: ArenaHud | null = null;
/** Whom this player looks at once they are out, or while they watch the rest of a race. */
let watch: Watch | null = null;
/** Whether this player has been out for a second. Whoever still drives in their mind presses all kinds of things in that moment. */
const settledIn = (): boolean => paid || race!.time - (race!.racers[mine].outAt ?? (race!.crew ? race!.racers[mine].finishedAt : null) ?? Infinity) > PACE;
/** They have had their points and seen the results. After that they can still watch the rest of the race. */
let paid = false;
/** They are out and want the next race. */
let hurried = false;
/** Since when they have watched a race in which nobody is on the way any more, in seconds of the race. */
let emptyAt = 0;
let resultsAt = 0;
/** The map of the latest race, and what people played there. */
let raced: Choice = { map: stage.id, mode: playing };
/** What can come after a race alone, and which of it this player wants, or -1. In a room the server asks everybody. */
let offers: Choice[] = [];
let wish = -1;
/** They have pressed Start now, so their wish cannot change any more. */
let sure = false;
/** How many seconds are left until the next race alone starts by itself. With friends the server counts. */
let rest = 0;
const REST = PICKS + BUILDS.own;
/** Whoever comes back from watching has at least so many seconds to look at the results and to vote. */
const BACK = 15 + BUILDS.own;
/** Whether the link to the room is broken at the moment. */
let lost = false;
/** Whether that has gone on for long enough to say so. */
let alarmed = false;
const alarm = new Alarm();
let podium: Podium | null = null;
/** The cliff behind the finish line. Only a plain race has one. */
let plunge: Plunge | null = null;
/** They have been at the results of this race. */
let resulted = false;
/** The awards that the server gave out. This page works them out when no server runs the race. */
let given: Award[] | null = null;
let current: 'menu' | 'race' | 'results' = 'menu';
let autopilot = false;
/** A test can take over the camera with this. */
let view: (() => void) | null = null;
/** When somebody last did anything, or the screen last changed. */
let touched = performance.now();
for (const type of ['pointermove', 'pointerdown', 'keydown', 'wheel', 'touchmove']) addEventListener(type, () => (touched = Math.max(touched, performance.now())), { capture: true, passive: true });
/** Fewer pictures are enough while nobody plays: in a menu that nobody touches, or in a race that goes on beside another window. Whoever weighs the graphics options by their speed still needs them all. */
const RESTS = { after: 3000, fps: 30 };
const resting = (now: number): boolean => now - touched > RESTS.after && !(rate.on && settings?.open) && (current !== 'race' || !(document.hasFocus() || input.pad.on));
/** After this long, the race behind the settings waits until somebody comes back. */
const ASLEEP = 60000;
/** `again` is for results that people have seen already, so they find everything as they left it. */
function mode(m: 'menu' | 'race' | 'results', again = false): void {
  // The podium is a show, so it gets all of its pictures.
  touched = performance.now() + (m === 'results' ? CHEERS : 0);
  document.body.classList.remove('menu', 'race', 'results');
  // A race with others goes on without whoever does not see it, so there the ground is plain until its textures come.
  if (!undrawn || (link && m === 'race')) document.body.classList.remove('loading');
  document.body.classList.add(m);
  current = m;
  detained = false;
  if (m === 'results') {
    resultsAt = performance.now();
    if (again) rest = Math.max(rest, BACK);
    else {
      rest = REST;
      [offers, wish, sure] = [choicesAfter(raced), -1, false];
      waits = false;
    }
    // During the race it had to wait. The points have been paid by now.
    if (link && menu.lobby) outdated(menu.lobby.code, menu.lobby.build);
    celebrate(again);
  }
  input.release();
}

const kept = localStorage.getItem('kind');
const garage = new Garage();
const menu = new Menu(stage.track, camera, renderer.domElement, isKind(kept) ? kept : 'jeep', garage);
menu.workshop.onFit = (on) => sound.fit(on);
garage.onWear = (gear) => link?.wear(gear, garage.kept.fits);
menu.nameOf = nameOf;
menu.faceOf = faceOf;
scene.add(menu.group);
menu.onKind = (kind) => {
  localStorage.setItem('kind', kind);
  link?.pick(kind);
};
plate.onName = (name) => {
  if (menu.screen === 'records') records?.again();
  link?.call(name);
  menu.rename();
};
plate.onFace = (face) => {
  link?.show(face);
  menu.rename();
};
menu.pick.onPick = (id, wanted) => {
  const what = soloOn(id, wanted);
  // The rally is a game of its own, so the others open where people left them.
  if (what === 'rally') localStorage.setItem('road', id);
  else {
    localStorage.setItem('map', id);
    localStorage.setItem('mode', what);
  }
  // The cards have pictures, so the map itself is only built once they go on. A party hears of it when they are done with the cards.
  menu.pick.mark(id, what);
};
const busyWith = (on: boolean): void => void document.body.classList.toggle('busy', on);
/** Goes on from the cards to the garage, with the map that is lit up, or from the plan of a party to its room. Building the map keeps the page busy for a while, so first show that something is happening. */
function onward(to: 'garage' | 'room'): void {
  const [from, was] = [link, menu.screen];
  if (to === 'garage') {
    menu.pick.settle();
    touring = false;
  }
  const next = (): Choice => (to === 'room' && menu.lobby) || { map: menu.pick.marked, mode: menu.pick.mode };
  const go = (): void => {
    busyWith(false);
    // Somebody may have pressed Back meanwhile, or a friend has started a race.
    if (current !== 'menu' || menu.screen !== was || link !== from) return;
    const { map, mode } = next();
    // While people vote, nobody knows what comes next.
    if (menu.lobby?.ballot?.chosen !== null) useMap(map, mode);
    menu.pick.mark(map, mode);
    menu.show(to);
    say(menu.lobby ? about(menu.lobby) : '');
  };
  const built = next().map === stage.id;
  busyWith(!built);
  if (built) go();
  else requestAnimationFrame(() => setTimeout(go));
}
/** How hard the bots play in a race alone, and in a room that this page opens. */
let bite: Bite = isBite(localStorage.getItem('bots')) ? (localStorage.getItem('bots') as Bite) : 'carnage';
menu.pick.tame(bite);
menu.pick.onBots = (to) => {
  localStorage.setItem('bots', (bite = to));
  menu.pick.tame(to);
};
/** The game of the party that the cards are open for and its number, or null for one more. */
let editing: { n: number; was: Choice } | null = null;
/** Opens the cards for a party. */
function edit(n: number | null): void {
  const l = menu.lobby;
  if (!l) return;
  const { map, mode } = l.plan[n ?? l.turn] ?? l;
  editing = n === null ? null : { n, was: { map, mode } };
  menu.pick.adding = n === null;
  // They may have left something to luck before they came into this room.
  menu.pick.any = false;
  menu.pick.mark(map, mode);
  say('');
  menu.show('pick');
}
menu.plan.onEdit = edit;
menu.plan.onCut = (n, was) => link?.cut(n, was);
menu.plan.onBots = (to) => {
  localStorage.setItem('bots', (bite = to));
  link?.pickBots(to);
};
menu.plan.onHarm = (to) => link?.pickHarm(to);
/** They have pressed Wait! on the results, so only Ready lets the party go on. */
let waits = false;
/** They have opened the settings while they finish a race that the room has ended. */
let detained = false;
/** When the server last heard that somebody here is busy, or is done. Its answer takes a moment. */
let heldAt = -Infinity;
/** Whoever goes to change something is not ready, so that a party cannot start its race behind their back. After a race that would also happen by itself. */
function hold(): void {
  const l = menu.lobby;
  // Their own race may go on for a while after the room has ended it.
  if (l?.match !== null || !link || (current === 'race' && l.racing)) return;
  if (l.ready[l.you]) link.ready(false);
  // Others may hold it up already, and still everybody should see who does.
  else if (!l.racing && !l.holds?.[l.you] && (l.left !== null || l.holds?.some(Boolean))) {
    link.hold(true);
    detained = current === 'race';
  } else return;
  heldAt = performance.now();
}
/** Keeps the server up to date about that, however the settings were opened or closed. Whoever only looks at the results holds nobody up. Call it once per frame. */
function mind(now: number): void {
  if (now - heldAt < 1000) return;
  // Wait! still counts when the room has forgotten it, which happens after a long break of the connection.
  if (changing() || (current === 'results' && waits)) return hold();
  const l = menu.lobby;
  // Whoever is in the room says there themselves when they are ready.
  if (current === 'menu' && menu.screen === 'room' && l && !l.ready[l.you]) return hold();
  if ((current !== 'results' && !(current === 'race' && detained)) || !link || l?.match !== null || l.racing || !l.holds?.[l.you]) return;
  link.hold(false);
  detained = false;
  heldAt = now;
}
const changing = (): boolean => (current === 'menu' && menu.screen !== 'room' && menu.screen !== 'home') || !!settings?.open || plate.open;
menu.onShow = () => {
  if (changing()) hold();
};
for (const q of ['#gear', '#call']) $(q).addEventListener('click', hold);
const keptRoad = mapsFor('rally').find((id) => id === localStorage.getItem('road'));
if (keptRoad) menu.pick.recall(keptRoad);
menu.setMap(stage.id, playing, stage.track);
menu.settle((at) => stage.arrive(at));
/** Changes the map, and what people play there. Whatever race is on ends. */
function useMap(id: MapId, what: Mode): void {
  what = soloOn(id, what);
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
  const late = drawSurfaces(id);
  stage = setStage(id);
  reflect(stage);
  // Somebody who changes the map right after the page came may be faster than those who draw its ground. The loading screen
  // stays up until it is there, because sending it to the graphics card and taking all these pictures again would hold up a race.
  undrawn = !!late;
  document.body.classList.toggle('loading', undrawn);
  void late?.then(() => {
    if (stage.id !== id || !undrawn) return;
    undrawn = false;
    drawn = false;
    // The mirrored pictures hardly change by it, and taking them again would hold up this race.
    if (!loading() && current === 'race') return;
    relight();
    probes.dispose();
    mirror?.dispose();
    reflect(stage);
    chores = true;
    busy = 2;
    document.body.classList.remove('loading');
  });
  // Without this, what stands behind the next bend holds up the first race there.
  if (renderer.extensions.has('KHR_parallel_shader_compile')) prepare(stage.group);
  chores = true;
  menu.setMap(id, playing, stage.track);
  menu.settle((at) => stage.arrive(at));
}
menu.onTick = (left) => {
  if (left > 0 && left <= 3 && current === 'menu') sound.beep(0.35);
};

const say = (text: string): void => document.querySelectorAll('.note').forEach((n) => (n.textContent = text));

const padMenu = new PadMenu(input.pad, menu, plate);
/** A phone turns its screen off when nobody touches it, so this keeps it on with a gamepad, with friends, or while somebody steers by tilting it. */
let awake: Promise<WakeLockSentinel | null> | null = null;
function keepAwake(on: boolean): void {
  if (on === !!awake || !navigator.wakeLock) return;
  const old = awake;
  awake = on ? navigator.wakeLock.request('screen').catch(() => null) : null;
  void old?.then((lock) => lock?.release());
}
// The browser lets go of it whenever the page is hidden.
document.addEventListener('visibilitychange', () => keepAwake(false));

/** Behind the settings on the landing page, a race between bots goes on and on. Otherwise there are pictures over it. */
let director: Director | null = null;
/** Whether it is the landing page that is on the screen, or the cards on which people pick a game. */
const inFront = (): boolean => current === 'menu' && (menu.screen === 'home' || menu.screen === 'pick' || menu.screen === 'plan' || menu.screen === 'records');
function home(): void {
  // The yard has no menu, so whoever leaves it loads the game.
  if (yard || slides) return location.assign(location.pathname);
  link?.leave();
  link = null;
  touring = false;
  menu.pick.adding = false;
  busyWith(false);
  menu.pick.tame(bite);
  menu.pick.rally(false);
  mine = 0;
  say('');
  menu.setLobby(null);
  history.replaceState(history.state, '', location.pathname);
  if (settings?.late) location.reload();
  if (!director) extras();
  menu.show('home');
  mode('menu');
}
/** The season of the rally. It is on from its own screen until they go to any other game. */
const season = new SeasonScreen(bite);
let touring = false;
const mechanics = (): Rally | null => (touring && race?.rules instanceof Rally ? race.rules : null);
/** Opens the screen of the season, with their car in the background. */
function tour(): void {
  touring = true;
  clear();
  menu.settle((at) => stage.arrive(at));
  const { car } = season.season;
  if (car) menu.choose(car);
  season.write();
  mode('menu');
  menu.show('season');
}
$('#tour').addEventListener('click', () => {
  sound.start();
  tour();
});
season.onGo = () => {
  sound.start();
  // It opens under the finger that pressed Start in the garage or in the race before.
  if (performance.now() - menu.since < 700) return;
  const id = nextStage(season.season)!;
  const go = (): void => {
    busyWith(false);
    if (!touring || current !== 'menu' || menu.screen !== 'season') return;
    useMap(id, 'rally');
    menu.pick.mark(id, 'rally');
    if (season.season.car) startRace(menu.kind);
    else menu.show('garage');
  };
  if (stage.id === id) return go();
  busyWith(true);
  requestAnimationFrame(() => setTimeout(go));
};
/** The stage is over. They get their money, and then the mechanics come. */
function arrive(): void {
  const me = race!.racers[mine];
  const { stage: row, season: at } = season.finish(me.finishedAt!, mechanics()!.car(me).parts);
  keepRace({ at: Date.now(), mode: 'rally', map: raced.map, kind: menu.car, place: row.place, of: table(season.season).length, wins: Number(row.place === 1), time: row.time / PACE });
  hud.timed(showing(), raced.map);
  const { skulls } = race!.track.map;
  won = earned(row.place, effects.stunts, skulls);
  const prize = at === null ? 0 : earned(at, 0, skulls) * PRIZE;
  garage.earn(won + prize, raceSeed);
  season.paid(won, prize);
  tour();
}
/** What crashes do in the race with friends that is on. Alone, the player's own setting counts. */
let rule: Harm | null = null;
/** Starts a new race between bots behind the landing page. On a road it is always a plain one, because it has to go on and on. */
function extras(): void {
  clear();
  drawn = false;
  rule = null;
  // The camera only ever follows a few of them. A phone gets fewer still, which saves its battery.
  race = new Race(stage.track, [], (Math.random() * 1e9) | 0, 999, phone ? 8 : stage.track.map.arena ? undefined : 12, undefined, stage.track.map.arena ? playing : 'race');
  stage.puddles(race.real);
  // It has been going for a while already.
  race.time = -0.1;
  while (race.time < 2.5) race.step();
  race.events = [];
  actors = new Actors(race, lean, undefined, gfx.tracks);
  actors.bends(keptHarm() !== 'off');
  scene.add(actors.group);
  beware(false);
  director = new Director(race, actors);
}
/** Gets the calamity of this race ready, and whatever lies on the road. */
function beware(heard: boolean): void {
  if (race!.pickups) {
    pickups = new PickupModels(race!, race!.pickups, heard ? mine : -1, stage.fx, lean, heard ? sound : null);
    scene.add(pickups.group);
  }
  if (!race!.calamity) return;
  calamity = new CalamityModel(race!, stage, lean, heard ? sound : null);
  scene.add(calamity.group);
}
/** Takes away what `beware` has put there. */
function unload(): void {
  if (calamity) {
    scene.remove(calamity.group);
    calamity.dispose();
  }
  calamity = null;
  if (pickups) {
    scene.remove(pickups.group);
    pickups.dispose();
  }
  pickups = null;
}
/** Takes the race off the track. */
function clear(): void {
  sound.drive(null);
  sound.lava(0);
  effects.clear();
  unload();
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
  rolling?.dispose();
  hunt?.dispose();
  if (pits) {
    scene.remove(pits.group);
    pits.dispose();
    pits = null;
  }
  if (weather) {
    scene.remove(weather.group);
    weather.dispose();
    weather = null;
    thundered = -1;
    lit(stage.air);
    sound.rain(0);
    sound.storm(0);
  }
  crew?.dispose();
  heist?.dispose();
  slowly.stop();
  if (plunge) {
    scene.remove(plunge.group);
    plunge.dispose();
    plunge = null;
  }
  watch = null;
  banners = teams = plague = rolling = hunt = crew = heist = tester = board = null;
  strike();
  given = null;
  race?.dispose();
  stage.stand();
  race = actors = director = null;
}

/** Takes the podium away. */
function strike(): void {
  if (!podium) return;
  scene.remove(podium.group);
  podium.dispose();
  podium = null;
}

/**
 * A page that was open while the game got a new version may not know the map that the others play on. It loads itself
 * again and goes back to the same room. It does that only once for each version, so that it can never go round in circles.
 */
function outdated(code: string, build: string, anyway = false): boolean {
  if (!build || build === BUILD || (current === 'race' && !anyway) || history.state === build || sessionStorage.getItem('build') === build) return false;
  // A browser that keeps nothing still knows this one after it has loaded the page again.
  sessionStorage.setItem('build', build);
  say(ROOM.newVersion);
  history.replaceState(build, '', `?game=${code}`);
  location.reload();
  return true;
}
/** What this page knew before it loaded itself again: how much boost was left, and for how long somebody had driven. The server does not know. */
interface Known { seed: number; fuel: number; awake?: Awake }
function keptFor(seed: number): Known | undefined {
  const known = JSON.parse(sessionStorage.getItem('known') ?? 'null') as Known | null;
  return known?.seed === seed ? known : undefined;
}
addEventListener('pagehide', () => {
  if (link?.following && race) sessionStorage.setItem('known', JSON.stringify({ seed: raceSeed, fuel: race.racers[mine].fuel, awake: seatedOf(race)?.nap?.kept } satisfies Known));
});
/** Who else of the room watches the rest of the race, or nothing. A server from before does not say so. */
function watchers(l: Lobby): string {
  const all = l.kinds.flatMap((_, i) => (i !== l.you && l.watching?.[i] ? [l.names[i] || characterOf(i).name] : []));
  return all.length ? ROOM.watching(all) : '';
}
/** For whoever is not in the race that is on. */
const missed = (l: Lobby): string => ROOM.missed(watchers(l) || ROOM.theyRace);
/** What a friend has whom somebody would have to share a vehicle with in a convoy, and what they get instead. They see it wherever there is still time to pick something else. */
function swapped(l: Lobby): string {
  // While people vote, nobody knows what comes next.
  if (l.ballot?.chosen === null) return '';
  if (l.mode === 'heist') return ROOM.heistVehicles;
  const seat = l.seats?.[l.you];
  if (!seat || seat.kind === l.kinds[l.you]) return '';
  const who = gone(l.seats!, l.kinds, l.you).get(l.kinds[l.you]);
  return who === undefined ? ROOM.youGet(TEXT.vehicles[seat.kind].name) : ROOM.friendHas(l.names[who] || characterOf(who).name, TEXT.vehicles[l.kinds[l.you]].name, TEXT.vehicles[seat.kind].name);
}
/** Whom a party waits for before its next race, or nothing. */
function waiting(l: Lobby): string {
  if (l.match !== null || l.racing || l.left !== null) return '';
  const slow = l.kinds.flatMap((_, i) => (l.ready[i] ? [] : [i]));
  if (!slow.length || l.kinds.length < 2) return '';
  // After a race only these keep the next one from starting.
  const held = l.holds?.flatMap((on, i) => (on && i !== l.you ? [l.names[i] || characterOf(i).name] : [])) ?? [];
  if (l.holds?.[l.you]) return held.length ? ROOM.youAnd(held) : ROOM.youKeep;
  if (held.length) return ROOM.waiting(held);
  if (!l.ready[l.you] && slow.length > 1 && l.clock === 0) return ROOM.timeUp;
  if (slow.length === l.kinds.length) return '';
  if (l.ready[l.you]) return ROOM.waiting(slow.map((i) => l.names[i] || characterOf(i).name));
  return slow.length > 1 ? '' : ROOM.youKeep;
}
/** What there is to say about the room that somebody is in, when nothing else has happened. */
function about(l: Lobby): string {
  if (l.busy) return ROOM.serverBusy;
  if (l.racing) return l.late ? ROOM.canJumpIn : missed(l);
  const other = swapped(l);
  const wait = waiting(l);
  if (l.match === null) return l.kinds.length > 1 ? (l.ready[l.you] && wait) || other || wait : other || ROOM.alone;
  if (other) return other;
  const others = l.mates.filter((m) => !m).length;
  return others ? '' : ROOM.botsFill;
}
/** Goes online: into the party with this code, or into a new one. With `seeking` that one goes straight on to an open match. */
function meet(code?: string, seeking = false): void {
  touring = false;
  menu.pick.rally(false);
  // The server may have to wake up first.
  say(seeking ? ROOM.seeking : ROOM.connecting);
  busyWith(seeking);
  link?.leave();
  link = new Link(menu.kind, menu.pick.marked, undefined, plate.name, garage.gear, bite, plate.face, menu.pick.mode, garage.kept.fits, keptHarm());
  lost = false;
  link.onLost = () => {
    lost = true;
    // Something else may have been said since the last try.
    if (alarmed) say(ROOM.reconnecting);
  };
  link.onRoom = (l) => {
    if (outdated(l.code, l.build)) {
      if (seeking) sessionStorage.setItem('seeking', '1');
      return;
    }
    lost = false;
    if (seeking && l.match === null) return link!.find();
    seeking = false;
    history.replaceState(history.state, '', `?game=${l.code}`);
    // After a race in an open match the time runs by itself, and people stay where they are.
    // While people vote in the room, they stay there.
    const picking = l.match !== null && l.ballot?.chosen !== null && l.left !== null && menu.lobby?.left == null && !menu.lobby?.racing;
    // The party has gone to another room, or the page has only just come.
    const fresh = !menu.lobby || menu.lobby.match !== l.match;
    // When two matches become one, nobody has to leave the garage for that.
    const stays = !!menu.lobby && menu.lobby.match !== null && l.match !== null && menu.screen === 'garage';
    // When the time of an open match begins to run, everybody picks a vehicle. What a party plays stays while it races.
    const screen = picking ? 'garage' : fresh && !stays ? 'room' : l.racing && (menu.screen === 'pick' || menu.screen === 'plan') ? 'room' : menu.screen;
    const cards = screen === 'pick' || screen === 'plan';
    // The next race may be on another map than the one that is on. Nobody knows which one before the vote is over, and on the cards people may still change their mind.
    if (current === 'menu' && !l.racing && !cards && l.ballot?.chosen !== null) useMap(l.map, l.mode);
    busyWith(false);
    if (l.match !== null) menu.pick.any = false;
    // Whoever picks a game for the party keeps what is lit up on their own cards.
    if (screen !== 'pick') menu.pick.mark(l.map, l.mode);
    // In a race this number belongs to the grid, which does not change when somebody leaves.
    if (current === 'menu') mine = l.you;
    // The cards have nothing to do with the code of the party.
    say(current === 'menu' && !cards ? about(l) : '');
    menu.setLobby(l);
    if (current === 'menu' && ((fresh && !stays) || screen !== menu.screen)) menu.show(screen);
    // They may have pressed Ready just before they went to change something.
    if (changing()) hold();
  };
  link.onStart = (seed, kinds, you, map, names, gears, bots, others, pictures, fuel, what, fits, sides, harm) => {
    const other = !race || director || raceSeed !== seed;
    // Somebody may have got to the finish so late that they have not seen the results yet, or the room has ended the race long before they got there.
    if (other && race && !director && current === 'race' && (!link!.following || race.settled || !racing(race.racers[mine]))) pay();
    // While they drove on alone the server may have got a new version, and this page could not follow its races.
    if (menu.lobby && outdated(menu.lobby.code, menu.lobby.build, true)) return;
    // After a lost connection the same race is still on the screen.
    if (other) {
      useMap(map, what);
      late = others;
      startRace(menu.kind, { seed, kinds, you, gears, names, bots, faces: pictures, fits, sides, harm });
      race!.racers[you].fuel = keptFor(seed)?.fuel ?? fuel;
      sessionStorage.removeItem('known');
    } else {
      // Somebody may have jumped in meanwhile.
      fits.forEach((fit, id) => race!.equip(id, fit, true));
      [called, late, faces] = [names, others, pictures];
      mark();
    }
    link!.follow(race!, you);
  };
  link.onFences = (broken) => {
    // Behind the podium the next map may be up already.
    if (race?.track !== stage.track) return;
    for (const i of broken) stage.topple(i, null);
  };
  link.onLate = (id, name, face, fit) => {
    if (!race || director) return;
    race.equip(id, fit, true);
    called[id] = name;
    faces[id] = face;
    if (!late.includes(id) && id >= race.people) late.push(id);
    mark();
  };
  link.onPlaying = (people) => menu.setPlaying(people);
  link.onSorry = (why) => {
    busyWith(false);
    // Without a match, their own party is still there.
    if (seeking && link?.lobby) {
      seeking = false;
      link.onRoom(link.lobby);
    }
    say(why === 'full' ? ROOM.serverFull : ROOM.partyRacing);
  };
  link.onAwards = (awards) => (given = awards);
  link.onRage = (id, at) => race?.racers[id] && effects.handle({ type: 'rage', id, at }, showing());
  link.onNo = (why) => {
    link = null;
    menu.setLobby(null);
    history.replaceState(history.state, '', location.pathname);
    if (current !== 'race') home();
    say(why === 'gone' ? ROOM.partyEnded : why === 'full' ? ROOM.partyFull : why === 'moved' ? ROOM.otherTab : ROOM.noServer);
  };
  link.open(code);
}

// Phones cut the connection of a page that nobody sees, so it is checked as soon as somebody looks again.
document.addEventListener('visibilitychange', () => {
  if (document.hidden) return;
  link?.wake();
});
addEventListener('online', () => link?.wake());
$('#play').addEventListener('click', () => pickAlone(false));
/** The leaderboards and everybody's races. They come once somebody wants to see them. */
let records: RecordsScreen | null = null;
$('#ranks').addEventListener('click', () => {
  sound.start();
  say('');
  // They may be waiting for a lobby, which would take them away from there.
  link?.leave();
  link = null;
  busyWith(true);
  import('./recordsview').then((m) => {
    busyWith(false);
    if (current !== 'menu' || menu.screen !== 'home' || link) return;
    records ??= new m.RecordsScreen($('#records'), () => plate.name, () => plate.show(input.pad.on));
    records.open();
    menu.show('records');
  }, () => {
    busyWith(false);
    say(ROOM.noServer);
  });
});
/** Nothing on the landing page says that there is a rally. Whoever presses the logo often enough finds it. */
const knock = presses();
$('#home h1 img').addEventListener('click', () => {
  if (!loading() && knock(performance.now())) pickAlone(true);
});
/** Opens the cards for somebody alone, either those of the rally or those of all the other games. */
function pickAlone(rally: boolean): void {
  sound.start();
  // They did not want to wait for the lobby any longer.
  link?.leave();
  link = null;
  menu.pick.adding = false;
  menu.pick.tame(bite);
  busyWith(false);
  say('');
  menu.pick.rally(rally);
  menu.show('pick');
}
$('#race').addEventListener('click', (e) => {
  // It opens under the finger that pressed Next or Start, so the second half of a double click does not count.
  if (e.detail && performance.now() - menu.since < 700) return;
  sound.start();
  if (!link) {
    if (touring) season.begin(menu.car);
    return startRace(menu.kind);
  }
  // A party gets ready in its room, where everybody sees who is.
  if (menu.lobby?.match !== null && (menu.lobby?.left != null || menu.lobby?.racing)) link.ready();
  menu.show('room');
});
$('#back').addEventListener('click', () => {
  if (current === 'menu' && menu.fitting) menu.fit(false);
  else if (current === 'menu' && menu.screen === 'records') records?.back() || menu.show('home');
  else if (current === 'menu' && menu.screen === 'garage') touring ? tour() : menu.show(link ? 'room' : 'pick');
  else if (current === 'menu' && menu.screen === 'season') untour();
  else if (current === 'menu' && menu.screen === 'pick' && link) uncard();
  else if (current === 'menu' && menu.screen === 'plan') onward('room');
  else {
    // From the results of a rally they go back to its roads.
    const rallied = current === 'results' && raced.mode === 'rally';
    home();
    if (rallied) pickAlone(true);
  }
});
/** From the season back to the roads of the rally. */
function untour(): void {
  touring = false;
  menu.pick.rally(true);
  menu.show('pick');
}
/** From the cards back to where a party came from. While people vote, that is the room. */
function uncard(): void {
  menu.pick.any = false;
  if (menu.lobby?.ballot?.chosen === null) return onward('room');
  menu.show('plan');
}
$('#planned').addEventListener('click', (e) => {
  // It opens under the finger that has just picked a game.
  if (e.detail && performance.now() - menu.since < 700) return;
  onward('room');
});
$('#quit').addEventListener('click', () => {
  if (current !== 'race') return;
  if (yard || slides) return home();
  $('#close').click();
  const pit = mechanics();
  if (pit) {
    const me = race!.racers[mine];
    if (me.finishedAt !== null) return arrive();
    season.leave(pit.car(me).parts);
    return tour();
  }
  // Whoever has finished already, or is out, gets the points, as if the results had come up.
  if (race && (race.settled || !racing(race.racers[mine]))) pay();
  clear();
  menu.settle((at) => stage.arrive(at));
  // The server may have gone in the meantime.
  if (!link) menu.pick.tame(bite);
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
$('#find').addEventListener('click', () => {
  sound.start();
  meet(undefined, true);
});
$('#start').addEventListener('click', () => {
  sound.start();
  const l = menu.lobby;
  if (menu.turned) return;
  if (l?.racing) link?.jump();
  else if (l?.match === null) link?.ready(!l.ready[l.you]);
  else if (l?.left != null) link?.ready();
  else link?.go();
});
$('#onward').addEventListener('click', () => {
  sound.start();
  if (!link) return onward('garage');
  menu.pick.settle();
  const choice = { map: menu.pick.marked, mode: menu.pick.mode };
  if (editing) link.swap(editing.n, editing.was, choice);
  else link.add(choice);
  menu.pick.any = false;
  menu.show('plan');
});
$('#game').addEventListener('click', () => {
  say('');
  menu.show('plan');
});
// Whoever picks by hand ends the vote, also with the game that was lit up already.
$('#instead').addEventListener('click', () => edit(menu.lobby?.turn ?? 0));
const cards = new VoteCards();
cards.onVote = (n) => {
  if (link) link.vote(n);
  else wish = n;
};
$('#aside').addEventListener('click', () => {
  sound.start();
  if (menu.turned) return;
  const l = menu.lobby;
  if (l && l.match !== null) return l.mates.filter(Boolean).length > 1 ? link?.apart() : home();
  // The match may be on a map that has to be built.
  busyWith(true);
  link?.find();
});
plate.onCode = (code) => meet(code);
$('#code').addEventListener('click', () => {
  // Browsers offer these only on secure pages. The address bar has the same link.
  if (phone && navigator.share) void navigator.share({ url: location.href }).catch(() => {});
  else void navigator.clipboard?.writeText(location.href).then(() => say(ROOM.linkCopied));
});

const chase = new Chase(camera, focus);
/** Takes over how wide the player wants to see, also in a race that waits behind the settings. */
function widen(): void {
  if (current === 'race') camera.fov += gfx.wide - chase.wide;
  chase.wide = gfx.wide;
}
widen();
const effects = new Effects(camera, sound, chase, phone, lean);
/** Whoever has lost their tanker watches it blow up, and so does whoever is right beside another one. */
const slowly = new SlowCamera();
effects.onBlown = (at) => {
  slowly.begin(at, camera);
  actors?.slow(true);
};
/** Before each round of a heist everybody sees the tanker of their team. */
const opening = new Opening();
const there = new THREE.Vector3();
/** Whether this player has asked for less movement. */
const calm = matchMedia('(prefers-reduced-motion: reduce)');
effects.onRound = () => mark();
const minimap = new Minimap($('#map'));
const hud = new Hud(sound, minimap, nameOf, faceOf);
const leaders = new Leaderboard(nameOf, faceOf);
/** What the screen shows of a race. Call it only while there is one. */
const showing = (): Playing => ({ stage, race: race!, actors: actors!, mine, eye: watch?.at ?? mine, board, teams, plague, last: rolling, hunt, convoy: crew, heist, demo: !!director, after: paid });

let acc = 0;
let finishAt = 0;
/** The points that this race brought. */
let won = 0;
/** What some of it was for, beyond the place and the stunts. The rival may still lose places after that, so it stays as it was. */
let extra: string[] = [];

/** The game was opened from the home screen, where it has the whole screen already. */
const installed = matchMedia('(display-mode: standalone)').matches || !!(navigator as Navigator & { standalone?: boolean }).standalone;
// An iPhone gives a page the whole screen only from there.
$('#whole').hidden = !phone || installed || document.fullscreenEnabled;
// The bars of the browser and of the phone take a lot of a screen that lies on its side, so the game fills it from the first touch on.
// A swipe can bring them back, and the next touch hides them again.
addEventListener('pointerup', (e) => {
  if (phone && e.pointerType === 'touch' && !document.fullscreenElement) sideways();
}, true);

// Safari and some others let the game know how the phone is held only after the player says so, and ask only after a tap.
addEventListener('click', (e) => {
  if ((e.target as Element).closest('#menu button, #results button')) input.tilt.ask();
}, true);

/** In the first few races the loading screen shows how to steer. */
const LESSONS = 3;
function showHow(): void {
  const had = Number(localStorage.getItem('lessons')) || 0;
  const now = input.tilt.live && !input.pad.on && had < LESSONS;
  $('#how').hidden = !now;
  if (now) localStorage.setItem('lessons', String(had + 1));
}

/** Phones that allow it are held sideways. The others show a message until they are turned. */
function sideways(): void {
  if (installed) return;
  const turn = screen.orientation as ScreenOrientation & { lock?: (way: string) => Promise<void> };
  void document.documentElement.requestFullscreen?.({ navigationUI: 'hide' }).then(() => turn.lock?.('landscape')).catch(() => {});
}
// Tapping the message turns the page on a phone that has its rotation locked.
$('#turn').addEventListener('click', sideways);

const harmNow = (): Harm => rule ?? keptHarm();
/** Dents cost something to draw, so whoever does not want any never sees them. */
const bendy = (): boolean => playing === 'rally' || (harmNow() !== 'off' && keptHarm() !== 'off');
function hurts(): void {
  if (!race) return;
  race.harm = harmNow() === 'full';
  race.fells = harmNow() !== 'off';
}

function startRace(kind: VehicleKind, friends?: { seed: number; kinds: VehicleKind[]; you: number; gears: Gear[]; names: string[]; bots: Bite; faces: string[]; fits: Fit[]; sides: number[]; harm: Harm }): void {
  sound.start();
  called = friends?.names ?? [];
  faces = friends?.faces ?? [];
  worn = friends?.gears ?? [playing === 'rally' ? { car: menu.car } : slides ? { car: trying } : garage.gear];
  won = 0;
  extra = [];
  raced = { map: stage.id, mode: playing };
  menu.pick.mark(stage.id, playing);
  plate.close();
  // Only a tap may ask for the full screen.
  if (phone && navigator.userActivation?.isActive !== false) sideways();
  clear();
  camera.clearViewOffset();
  raceSeed = friends?.seed ?? newSeed(stormy);
  mine = friends?.you ?? 0;
  const ghost = playing === 'rally' && !touring ? HAUNTS[stage.id] ?? null : null;
  race = new Race(stage.track, friends?.kinds ?? [kind], ghost?.seed ?? raceSeed, undefined, undefined, friends?.bots ?? bite, playing, friends?.sides, worn, ghost);
  haunt(race, stage.id);
  stage.puddles(race.real);
  if (friends) touring = false;
  mechanics()?.bring(race.racers[mine], { ...season.season.parts });
  // A rally is about the car, so crashes always do all that they can to it there.
  rule = friends?.harm ?? (playing === 'rally' ? 'full' : null);
  hurts();
  stormy = !!race.weather;
  // With friends the server drives the bots, and it has taught them.
  if (!friends && playing !== 'rally' && learns(race.bite, playing)) teach(race, stage.id);
  friends?.fits.forEach((fit, id) => race!.equip(id, fit, true));
  actors = new Actors(race, lean, wears, gfx.tracks);
  actors.bends(bendy());
  actors.bleeds(keptBlood());
  scene.add(actors.group);
  beware(true);
  if (race.flags) {
    banners = new FlagModels(race, actors, mine);
    scene.add(banners.group);
    board = teams = new FlagHud(race, mine, nameOf, faceOf);
  } else if (race.hill) {
    banners = new HillModels(race, actors, mine);
    scene.add(banners.group);
    board = new HillHud(race, mine, nameOf, faceOf);
  } else if (race.infected) board = plague = new InfectedHud(race, mine, nameOf, faceOf);
  else if (race.practice && slides) board = tester = new slides.DriftHud(race, actors, swap, () => {
    race!.practice!.home();
    chase.begin(race!.racers[mine].vehicle.fwd);
  });
  else if (race.practice) board = tester = new yard!.YardHud(race, actors, scene, swap, () => (garage.enter(race!.racers[0].vehicle.kind), garage.mount('tyres', garage.gear.tyres === 'chained' ? null : 'chained'), swap(race!.racers[0].vehicle.kind)), chase);
  const fuse = lastOf(race);
  if (fuse) rolling = new LastHud(fuse, sound);
  if (race.weather) {
    weather = new WeatherModel(race.weather.what, stage.id, stage.air, lean, () => calm.matches, !!film);
    scene.add(weather.group);
    if (race.weather.what === 'rain') sound.brew();
  }
  if (race.pits) {
    pits = new PitModel(race.track, race.pits.lanes);
    scene.add(pits.group);
  }
  if (race.bounty) hunt = new HuntHud(race, mine, raceSeed, nameOf, faceOf);
  const convoy = convoyOf(race);
  if (convoy) {
    crew = new ConvoyHud(race, convoy, mine, nameOf, faceOf);
    banners = new CrewMarks(race, convoy, actors, mine);
    scene.add(banners.group);
  }
  const game = heistOf(race);
  if (game) {
    heist = new HeistHud(race, game, mine, nameOf, faceOf);
    banners = new HaulMarks(game, actors, mine, game.side(race.racers[mine]));
    scene.add(banners.group);
  }
  if (stage.bar) stage.bar.visible = true;
  if (race.plunges) {
    plunge = new Plunge(race, stage.track.chasm!, actors, mine, raceSeed, stage.id, sound, lean, bendy());
    plunge.onBoom = (at, own, near) => effects.boom(at, own, near, showing());
    plunge.onCut = (to) => {
      stage.arrive(to);
      dip();
    };
    scene.add(plunge.group);
    if (renderer.extensions.has('KHR_parallel_shader_compile')) prepare(plunge.group);
  }
  seatedOf(race)?.sit(race.racers[mine], friends && late.includes(mine) ? null : 0, friends && keptFor(friends.seed)?.awake);
  if (!friends) late = [];
  mark();
  menu.group.visible = false;
  hud.begin(race, stage.id, touring ? season.splits() : null);
  showHow();
  acc = 0;
  finishAt = emptyAt = 0;
  paid = hurried = resulted = false;
  actors.draw(1, 0, camera.position);
  actors.focus(mine, focus);
  chase.begin(race.racers[mine].vehicle.fwd);
  stage.arrive(focus);
  effects.begin(moveOf(race.racers[mine]));
  say('');
  mode('race');
}
/** The rally car that somebody has picked in the drift yard. */
let trying: Gear['car'];
/** Another vehicle takes the place of this one in the test yard. The foes stay. */
function swap(kind: VehicleKind, car?: Gear['car']): void {
  trying = car;
  const kept = race!.practice!.keep();
  garage.enter(kind);
  startRace(kind);
  race!.practice!.restore(kept);
  actors!.capture();
  actors!.draw(1, 0, camera.position);
  actors!.focus(mine, focus);
  const fwd = v3(Math.sin(kept.me.yaw), 0, Math.cos(kept.me.yaw));
  chase.begin(fwd);
  chase.turn(fwd);
}
/** Hangs the discs over the other vehicles, once at the start and again when somebody takes over a bot. */
function mark(): void {
  if (!race || !actors) return;
  billed = race.crew ? namesOf(race.racers.map((r) => race!.castOf(r.id).name), called) : [];
  // Whoever has jumped in drives as a person now, and not as the bot whose vehicle they took.
  for (const id of late) race.racers[id].bot = false;
  const old = discs;
  if (old) {
    scene.remove(old.group);
    // It goes once the new ones have been drawn. Otherwise their shader would have to be made again.
    setTimeout(() => old.dispose(), 1000);
  }
  const beside = (id: number): boolean => !!race!.crew && race!.crew.side[id] === race!.crew.side[mine];
  discs = new Discs(race, actors, race.racers.filter((r) => r.id !== mine).map((r) => ({
    // The room may have other people in it by now than the grid.
    id: r.id, name: link && (r.id < race!.people || late.includes(r.id)) ? called[r.id] || race!.castOf(r.id).name : null,
    // In a heist red is a team, and only the names of teammates matter: the words on the screen use them.
    bot: heist && !beside(r.id) ? undefined : { name: called[r.id] || billed[r.id] || race!.castOf(r.id).name, hot: !heist && !race!.phantom && moodOf(race!.castOf(r.id)) === 'furious' }, face: link && portraitOf(faces[r.id])?.src || null,
    colour: race!.teams ? TEAMS[teamOf(r.id)].colour : race!.phantom ? PALE : livery(r.colour).paint, foe: race!.crew ? !beside(r.id) : !!race!.teams && teamOf(r.id) !== teamOf(mine), mate: beside(r.id), big: !!heist,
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
/** Says that this player wants the next race. */
function readyUp(to: Link): void {
  // An open match counts down already, unless nobody has touched anything for a long time.
  if (menu.lobby?.match !== null && !menu.lobby?.racing && menu.lobby?.left == null) to.go();
  to.ready();
}
/** When the yellow button of the results last got another meaning. The second half of a double click does not count then. */
let againAt = 0;
onPress('#again', () => {
  sound.start();
  const l = link && menu.lobby;
  if (l && l.match === null && performance.now() - againAt < 600) return;
  waits = !!l && l.match === null && l.ready[l.you];
  if (waits) return link!.ready(false);
  sure = true;
  moveOn(() => {
    if (!link) return startRace(menu.kind);
    readyUp(link);
  });
});
onPress('#other', () => {
  if (!link) {
    return busily(raced.map, () => {
      useMap(raced.map, raced.mode);
      startRace(menu.kind);
    });
  }
  // Building the next map can take longer than the time that is left.
  if (menu.lobby?.match === null) link.ready(false);
  waits = true;
  moveOn(() => {
    clear();
    link?.back();
    mine = menu.lobby?.you ?? 0;
    mode('menu');
    menu.show('garage');
  });
});

/** The next game, or null while people still vote. */
function nextGame(): Choice | null {
  const l = link && menu.lobby;
  if (l) return l.racing || l.ballot?.chosen === null ? null : { map: l.map, mode: l.mode };
  return sure || rest <= BUILDS.own ? offers[Math.max(0, wish)] : null;
}
/** The vote as it stands, on the results and in the room. */
function voteNow(): Vote | null {
  if (current === 'race' || (current === 'menu' && menu.screen !== 'room')) return null;
  const l = link && menu.lobby;
  if (!l) return current === 'results' ? { choices: offers, votes: [wish], faces: [plate.face], mine: wish, chosen: nextGame() && Math.max(0, wish) } : null;
  // Whoever is in the room and not in the race waits for its end, and then the room shows what has won.
  if (!l.ballot || (l.racing && !link!.following) || (current === 'menu' && (l.racing || l.ballot.chosen !== null))) return null;
  return { ...l.ballot, faces: l.faces, mine: l.ballot.votes[l.you] };
}
/** Does something on the results screen that needs a map. If that has to be built, the screen first shows that it is busy. */
function busily(id: MapId, run: () => void): void {
  if (stage.id === id) return run();
  document.body.classList.add('busy');
  requestAnimationFrame(() => setTimeout(() => {
    // The race may have started already.
    if (current === 'results') run();
    busyWith(false);
  }));
}
/** Takes the podium to the next map, so that the race there can start at once. While people still vote, there is none yet. */
function moveOn(then: () => void = () => {}): void {
  const next = nextGame();
  if (!next) return then();
  busily(next.map, () => {
    playing = soloOn(next.map, next.mode);
    if (stage.id !== next.map && podium) {
      strike();
      rebuild(next.map);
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
/** Tells people in the garage and behind the podium when a friend has their vehicle. They do not see the room, and the start may be only a press away. */
function warn(): void {
  const text = link ? (menu.lobby && !menu.lobby.racing ? swapped(menu.lobby) : '') : current === 'menu' && menu.pick.mode === 'heist' ? ROOM.heistVehicles : '';
  for (const q of ['#garage .swap', '#results .swap']) write(q, text);
}
/** Says what comes after this race and when, and gets it ready. Call it once per frame. */
function upcoming(now: number, dt: number): void {
  const done = current === 'results';
  if (done && !link && !settings?.open && !document.body.classList.contains('busy')) rest -= dt;
  const left = link ? menu.left : done ? Math.max(0, rest) : null;
  const next = nextGame();
  // The room waits for them, so the others want to know why nothing happens.
  const watched = done && link?.following && menu.lobby?.racing ? watchers(menu.lobby) : '';
  const name = next && ROOM.match(next.mode === raced.mode ? null : TEXT.games[next.mode].name, MAPS[next.map].name);
  // A party has no clock. Whoever is ready sees whom it waits for, and so does the last one who is not.
  const wait = done && link && menu.lobby ? waiting(menu.lobby) : '';
  const hurry = done && link ? menu.hurry : null;
  // While people can still pick, they want to know how long.
  const picks = left !== null && !next && done ? left - (link && menu.lobby?.match !== null ? BUILDS.open : BUILDS.own) : null;
  const text = wait ? wait : picks !== null ? AFTER.pickIn(Math.max(0, Math.ceil(picks))) : left !== null ? AFTER.nextIn(name ?? AFTER.nextGame, Math.ceil(left)) : !done ? '' : link && menu.lobby?.racing && !link.following ? missed(menu.lobby) : watched ? watched : name ? AFTER.isNext(name) : '';
  set('#next', !alarmed ? (hurry === null ? text : [text, Math.ceil(hurry)].filter(Boolean).join(' · ')) : done ? ROOM.reconnecting : '');
  $('#next').classList.toggle('waits', !!watched);
  if (left !== null && Math.ceil(left) !== lastLeft) {
    lastLeft = Math.ceil(left);
    if (lastLeft > 0 && lastLeft <= 3) sound.beep(0.35);
  }
  if (!done) return;
  $('#rest').hidden = !lively();
  const again = $<HTMLButtonElement>('#again');
  const [ready, own] = [!!link && !!menu.lobby?.ready[menu.lobby.you], !!link && menu.lobby?.match === null];
  again.disabled = ready && !own;
  if (again.classList.contains('undo') !== (ready && own)) againAt = now;
  again.classList.toggle('undo', ready && own);
  set('#again', own ? (ready ? AFTER.unready : AFTER.ready) : ready ? AFTER.ready : AFTER.startNow);
  set('#other', link ? AFTER.changeVehicle : AFTER.raceAgain);
  const id = next?.map ?? null;
  if (id !== coming) [coming, comingAt] = [id, now];
  const soon = left !== null && left < 10;
  if (!document.body.classList.contains('busy') && id && id !== stage.id && now - comingAt > 1000 && (soon || now - resultsAt > CHEERS)) moveOn();
  else if (!link && rest <= 0) moveOn(() => startRace(menu.kind));
}
input.onView = () => {
  if (!race || current !== 'race' || podium || plunge?.on || director) return;
  chase.next();
};
input.onReset = () => {
  if (race && current === 'race' && race.time > 0) race.reset(race.racers[mine]);
  if (!race?.practice) return;
  tester?.reset();
  race.mend();
  stage.stand();
};

/** Writes this race down for their own page, which only this browser has. */
function remember(me: Race['racers'][number]): void {
  if (!race || raced.mode === 'test') return;
  const { place, won: first, time, kind } = scoreOf(race, me, raced.mode);
  // Whoever jumped in has not driven the whole way.
  keepRace({ at: Date.now(), mode: raced.mode, map: raced.map, kind, place, of: race.racers.length, wins: Number(first), time: late.includes(mine) ? null : time });
}
/** Gives out the points for the race on the screen. */
function pay(): void {
  // Whoever watches the rest of the race has them already.
  if (paid) return;
  paid = true;
  const me = race!.racers[mine];
  remember(me);
  won = earned(race!.rules?.paid(me) ?? me.place, effects.stunts, race!.track.map.skulls, race!.rules?.worth(me));
  if (hunt) {
    const more = hunt.paid(race!);
    won += more.dollars;
    extra = more.says;
  }
  extra.push(...hud.timed(showing(), raced.map));
  garage.earn(won, raceSeed);
}

/** Goes from the finish line to the cliff, and from there to the others. */
function jump(): void {
  if (!plunge || !race || current !== 'race') return;
  if (plunge.ready && !paid) {
    plunge.begin(stage, camera);
    set('#big', '');
  }
  if (!plunge.over || paid) return;
  // They are done with the race now, and watch the others.
  input.release();
  pay();
  watch = begin();
}
/** From the cliff to the road, where people watch somebody who still drives. */
function toRoad(): void {
  if (!race?.going || !plunge?.on) return;
  plunge.hide();
  // Nobody has seen at the cliff which fences broke meanwhile.
  for (const i of race.broken) stage.topple(i, null);
  watch = begin();
  cut(watch.tick(race));
  if (watch.at !== null) actors!.focus(watch.at, focus);
  stage.arrive(focus);
  dip();
}
/** And back to the cliff. */
function toCliff(): void {
  if (!plunge || plunge.on) return;
  plunge.show(stage);
  dip();
}

/** Leaves the road for the podium. The race goes on out of sight, until everybody is there. */
function celebrate(standing = false): void {
  plunge?.hide();
  menu.settle((at) => stage.arrive(at));
  podium = new Podium(race!, menu, camera, stage.fx, wears, standing);
  podium.onLand = (place) => sound.land(place === 1 ? 14 : 9, 1);
  scene.add(podium.group);
  dip();
}
const dip = (): void => void $('#dip').animate([{ opacity: 1 }, { opacity: 0 }], { duration: 420, easing: 'ease-out' });

/** Whether there is anybody on the way whom this player can go and watch. When all the others in the room want the next race, it would end at once. */
function lively(): boolean {
  if (!race?.going || (link && !link.following)) return false;
  const l = link && menu.lobby;
  const others = l ? l.ready.filter((_, i) => i !== l.you && !l.watching?.[i]) : [];
  return !others.length || !others.every((ready) => ready);
}
/** Leaves the podium for the race, which has gone on meanwhile. */
function goWatch(): void {
  busily(raced.map, () => {
    if (!race || !actors || !lively()) return;
    strike();
    if (stage.id !== raced.map) {
      // The next map was up already, and what comes down on the road or lies on it belongs to the old one.
      playing = raced.mode;
      rebuild(raced.map);
      unload();
      beware(true);
    }
    // Nobody has looked behind the podium at which fences broke meanwhile.
    for (const i of race.broken) stage.topple(i, null);
    mode('race');
    camera.clearViewOffset();
    emptyAt = 0;
    if (plunge) {
      watch = begin();
      plunge.show(stage);
      return dip();
    }
    watch = begin();
    cut(watch.tick(race));
    if (watch.at !== null) actors.focus(watch.at, focus);
    stage.arrive(focus);
    dip();
  });
}
/** Shows the results, whether this player has watched the others or not. */
function finish(): void {
  if (mechanics()) return arrive();
  const again = resulted;
  resulted = true;
  pay();
  watch = null;
  mode('results', again);
}
/** Whether the results come up now by themselves. */
function due(): boolean {
  // First comes the cliff. Without word from the server about how they came over the line there is none.
  if (plunge && !paid && race!.racers[mine].finishedAt !== null) return !plunge.on && race!.time - race!.racers[mine].finishedAt! > 4 * PACE;
  // Whoever watches still wants to see the last ones come down.
  if (plunge?.busy) return false;
  if (paid) {
    // They watch the rest. That is over when nobody is left on the road, or when the room has ended the race.
    if (race!.closed || (link && !link.following)) return true;
    if (race!.going) emptyAt = 0;
    else emptyAt ||= race!.time;
    return !!emptyAt && race!.time - emptyAt > 2 * PACE;
  }
  if (through(race!, mine, !link || link.following)) finishAt ||= race!.time;
  return !!finishAt && (race!.closed || race!.time - finishAt > 4 * PACE);
}
/** What the room hears about this player: whether they watch, or could still do so. */
function watchful(): Watching {
  const me = race!.racers[mine];
  if (hurried || !through(race!, mine, false)) return 'no';
  if (current === 'race') return plunge?.on || (watch && (paid || me.outAt !== null)) ? 'watch' : 'may';
  return lively() && !menu.lobby?.ready[menu.lobby.you] ? 'may' : 'no';
}

/** Somebody to watch. In a convoy the own team comes first. */
function begin(): Watch {
  const convoy = convoyOf(race!);
  return convoy ? Watch.team(convoy, convoy.side(race!.racers[mine])) : new Watch();
}

/** Moves the camera to whoever this player watches. */
const cut = (to: boolean): void => {
  if (to) chase.cut(race!.racers[watch!.at!].vehicle.fwd);
};
/** For so long somebody who has just gone out still sees their own wreck, in seconds of the race. */
const SEES = 1.8 * PACE;
/** Shows the others to a player who is through. Call it once per frame of a race. */
function look(): void {
  const me = race!.racers[mine];
  // First they see what became of themselves.
  const convoy = convoyOf(race!);
  // At the bottom of a convoy there is nothing left to do, and what counts now is the last one of the team.
  const left = me.outAt ?? (convoy ? me.finishedAt : null);
  const on = current === 'race' && (!!watch || (left !== null && (me.gone || race!.time - left > SEES)));
  if (on) {
    if (!watch) {
      watch = begin();
      // The pedals go away under their thumbs.
      input.release();
    }
    const was = watch.at;
    cut(watch.tick(race!));
    // Whoever they watched has come over the line, and the rest of that happens at the cliff.
    if (plunge && !plunge.on && was !== null && race!.racers[was].finishedAt !== null) toCliff();
  }
  // With friends in the room, the next race starts when they are done.
  $('#rerun').hidden = !on || me.outAt === null || !settledIn() || (!!link?.following && (menu.lobby?.kinds.length ?? 1) > 1);
  // A convoy has no results before it is decided.
  $('#done').hidden = !on || (!paid && me.outAt === null) || !settledIn();
}
/** Whether a press is for whoever watches. They may have meant something else, or still have wanted to drive. */
const watching = (e?: Event): boolean =>
  !!watch && settledIn() && current === 'race' && !settings?.open && !plate.open && !(e?.target instanceof Element && e.target.closest('button, input, section:not(#hud, #pad)'));
/** Goes on to the next racer. */
function another(e?: Event): void {
  if (plunge?.own) {
    if (plunge.hears && current === 'race' && !settings?.open && !plate.open && !(e?.target instanceof Element && e.target.closest('button, input'))) plunge.next();
    return;
  }
  if (!watching(e)) return;
  if (plunge?.on) return toRoad();
  // After the last one on the road comes the cliff again.
  const last = plunge && race!.standings.filter((r) => race!.drives(r)).at(-1);
  if (last && last.id === watch!.at) return toCliff();
  cut(watch!.next(race!));
}
/** Presses one of the two buttons, for a key or a gamepad. */
function press(q: '#rerun' | '#done', e?: Event): void {
  if (watching(e) && !$(q).hidden) $(q).click();
}
addEventListener('pointerdown', another);
addEventListener('keydown', (e) => {
  if (e.repeat || e.ctrlKey || e.metaKey || e.altKey || e.code === 'Escape') return;
  if (e.code === 'Enter' && !$('#rerun').hidden) press('#rerun', e);
  else if ((e.code === 'Enter' || e.code === 'Backspace') && !$('#done').hidden) press('#done', e);
  else if (!['view', 'board'].includes(actionOf(input.bindings.keys, e.code) ?? '')) another(e);
});
$('#rerun').addEventListener('click', () => {
  if (current !== 'race' || !race || !settledIn()) return;
  sound.start();
  // The room ends the race when everybody in it is ready, and starts the next one.
  hurried = true;
  if (link) return readyUp(link);
  pay();
  startRace(menu.kind);
});
$('#done').addEventListener('click', () => {
  if (current !== 'race' || !race || !watch || !settledIn()) return;
  sound.start();
  // Nobody else is in a race alone, so for whoever is out it ends here.
  if (!link && race.racers[mine].outAt !== null) race.close();
  finish();
});
onPress('#rest', goWatch);

/** Lets whoever has the camera move it: the menu, the race behind the landing page, the podium or the race itself. */
function moveCamera(dt: number): void {
  const portrait = screenNow.wide < screenNow.high;
  if (current === 'menu') {
    if (!inFront()) {
      menu.frame(dt);
      focus.copy(menu.focus);
    } else if (director) {
      director.frame(camera, dt * PACE);
      focus.copy(director.focus);
      // The title is on the left, so the vehicles are a little to the right.
      if (portrait) camera.setViewOffset(screenNow.wide, screenNow.high, 0, -screenNow.high * 0.1, screenNow.wide, screenNow.high);
      else camera.setViewOffset(screenNow.wide, screenNow.high, -screenNow.wide * 0.17, 0, screenNow.wide, screenNow.high);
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
  if (plunge?.on) return plunge.frame(camera, focus);
  // There is nobody to look at when everybody is out.
  if (watch && watch.at === null) return;
  // Only the camera on the seat hides the driver.
  if (slowly.on) actors.hide(null);
  if (slowly.on) return slowly.frame(camera, focus, stage.track, portrait);
  chase.follow(dt, showing(), input.behind && current === 'race', current === 'race' ? input.look : 0);
  const game = heist?.game;
  const own = game?.at(game.own(race.racers[mine]));
  if (own && game!.known && race.time < game!.from) opening.frame(camera, focus, stage.track, actors.focus(own.id, there), own.vehicle.fwd, (game!.from - race.time) / PACE, portrait, calm.matches);
}

/** The haze and the sun, which change with the weather. */
function lit(air: Air): void {
  const fog = scene.fog as THREE.Fog;
  fog.color.set(air.haze);
  [fog.near, fog.far] = air.fog;
  sun.light.intensity = air.sun[1];
}
/** Dark maps get more light in the garage, so that people see what they pick. */
function soften(garage: boolean): void {
  const air = weather && !garage ? weather.dim(stage.air, dimmed) : stage.air;
  if (weather) lit(air);
  ambient.intensity = air.ambient * (garage ? air.garage : 1);
  scene.environmentIntensity = air.shine * (garage ? air.garage : 1);
  bulbs.value = garage ? 0 : air.bulbs;
}
const paint = (dt = 0): void => {
  const near = menu.group.visible || podium ? camera.position.distanceTo(focus) : 0;
  mirror?.draw(renderer, scene, camera, film?.size ?? renderer.domElement);
  if (film) film.render(scene, camera, weather && !near ? dimmed : stage.air, dt, near, stage.fx.lamps);
  else renderer.render(scene, camera);
};

let last = performance.now();
/** The race behind the settings on the landing page is one still picture on a slow machine, and for people who ask for less movement. */
let still = calm.matches;
let slow = 0;
let quick = 0;
/** How many frames in a row took longer than a quarter of a second. */
let crawls = 0;
/** How many quick frames it takes to try a sharper picture. After a standstill these are fewer, because that is often over at once. */
let patience = 900;
let clockT = 0;

/** Small jobs that can wait until the game is on the screen: one of them every few frames. Behind the loading screen it is one after the other. */
let chores = true;
let count = 0;
/** When the next one may come. */
let rested = 0;
/** Until when the landing page may stay behind the loading screen, so that these jobs do not make its first seconds jerky. */
let covered = 0;
/** Does what fits between two frames while the loading screen is up. It is true as long as there is more to do. */
function cover(): boolean {
  const until = performance.now() + 40;
  while (chores && performance.now() < covered) {
    chore();
    if (performance.now() > until) return true;
  }
  covered = 0;
  document.body.classList.remove('loading');
  return false;
}
function chore(): void {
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
const rate = new Rate(renderer.getContext() as WebGL2RenderingContext);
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

/** What the browser calls the graphics card. */
function cardName(): string {
  const gl = renderer.getContext();
  const info = gl.getExtension('WEBGL_debug_renderer_info');
  return String(gl.getParameter(info ? info.UNMASKED_RENDERER_WEBGL : gl.RENDERER) ?? '');
}
const cadence = new Cadence(!phone && isDesktopCard(cardName()));
// Only some browsers tell about the battery. One look is not enough, because somebody may pull the plug.
type Battery = EventTarget & { charging: boolean; level: number };
if (cadence.strong) void (navigator as { getBattery?: () => Promise<Battery> }).getBattery?.().then((battery) => {
  const look = (): void => void (cadence.strong &&= !onBattery(battery));
  for (const type of ['chargingchange', 'levelchange']) battery.addEventListener(type, look);
  look();
}).catch(() => {});
function frame(now: number): void {
  requestAnimationFrame(frame);
  const rests = resting(now);
  // Behind the loading screen everything goes as fast as it can.
  if (!cadence.due(now, rests ? RESTS.fps : gfx.fps) && !covered) return;
  // Nobody can see a picture yet, so none is drawn.
  if (covered && cover()) return;
  // The race behind the landing page has to run smoothly. What is left then waits for another screen.
  if (chores && !plunge?.on && !(current === 'menu' && menu.screen === 'home') && now > rested && ++count % 5 === 0) chore();
  const real = (now - last) / 1000;
  const dt = Math.min(0.1, real);
  last = now;
  input.poll(now);
  const worse = alarm.tick(!!link && lost, current === 'race', Math.min(1, real));
  if (worse && !alarmed) say(ROOM.reconnecting);
  alarmed = worse;
  if (input.pad.hits.size || input.pad.step.x || input.pad.step.y || input.pad.turn) touched = Math.max(touched, now);
  // Chrome lets a gamepad start the sound. Other browsers wait for a tap or a key.
  if (input.pad.hits.size) sound.start();
  // The two buttons that open something do so here as well.
  if (input.pad.hits.has(BUTTON.A) && !$('#rerun').hidden) press('#rerun');
  else if (input.pad.hits.has(BUTTON.B) && !$('#done').hidden) press('#done');
  else if ([...input.pad.hits].some((b) => isButton(b) && b !== input.bindings.pad.view && b !== input.bindings.pad.board)) another();
  const was = current;
  // Nobody can see what the buttons would press behind the loading screen.
  if (!loading()) padMenu.tick(current, now);
  if (current === 'menu' && menu.screen !== 'home') menu.count(performance.now());
  // The press that starts a race must not drop a bomb in it.
  if (current === 'race' && was !== 'race') input.pad.hits.clear();
  keepAwake((input.pad.on || (phone && (!!link || (input.tilt.live && current === 'race')))) && !document.hidden);
  sound.music.play(current === 'menu' ? menu.screen : current, RACES[stage.id], link && raceSeed);
  const landing = inFront();
  // A race alone waits behind the loading screen, and while the settings are open, and its picture stands still behind them.
  const waits = current === 'race' && !link && (!!settings?.open || loading());
  // What looked slow may only have been a short standstill, so every look at the settings begins with a race.
  if (landing && !settings?.open) still = calm.matches;
  // It goes on while somebody weighs the graphics options by their speed.
  if (((landing && (!settings?.open || still || now - touched > ASLEEP)) || waits) && drawn && !(rate.on && settings?.open)) return;
  drawn = (landing || waits) && !film?.settling;
  if (slowly.tick(dt) && race && actors) {
    // Back to their own vehicle, and to what is happening now.
    actors.slow(false);
    chase.cut(race.racers[mine].vehicle.fwd);
  }
  /** How much of the race people see in this frame. */
  const seen = dt * slowly.rate;
  clockT += seen;

  menu.group.visible = current === 'menu' && !landing;
  if (actors) actors.group.visible = !menu.group.visible && !podium;
  if (plunge) plunge.group.visible = !menu.group.visible && !podium;
  if (current === 'menu' && race && actors) {
    if (landing && director && !(phone && screenNow.wide < screenNow.high)) {
      acc += dt * PACE;
      while (acc >= DT) {
        race.step();
        actors.capture();
        acc -= DT;
      }
      actors.draw(acc / DT, dt, camera.position);
      calamity?.draw(acc / DT, dt, camera.position);
      pickups?.draw(acc / DT, dt, camera.position);
      for (const e of race.events) effects.handle(e, showing());
      effects.wreckage(dt, showing());
      race.events = [];
      effects.trail(dt, showing());
      // A one-way map comes to an end, so the race behind the landing page starts again.
      if (director && !stage.track.round && race.racers.some((r) => r.finishedAt !== null)) {
        // Somebody may be on the way to the lobby, so only the race changes, and the picture dips.
        const { screen } = menu;
        extras();
        menu.show(screen);
      }
    }
  } else if (race && actors) {
    // The race waits while a phone is upright, unless there are friends in it.
    const upright = phone && screenNow.wide < screenNow.high;
    if (!(upright || waits) || link) acc += dt * PACE;
    const me = race.racers[mine];
    input.read(dt * PACE, me.controls, Math.abs(me.vehicle.speed));
    tester?.steer(dt * PACE, input);
    seatedOf(race)?.nap?.tick(input.busy);
    // A convoy may be decided while they are still on the way. Once they have their results, a bot takes them down.
    if (autopilot || (paid && race.crew)) me.bot = true;
    while (acc >= DT) {
      race.step();
      actors.capture();
      acc -= DT;
    }
    link?.tick();
    link?.watch(watchful());
    plunge?.work();
    jump();
    look();
    /** Something else than the road has the picture. */
    const away = !!podium;
    if (!podium && (!upright || link)) rolling?.tick(dt, { race, mine });
    actors.draw(acc / DT, seen, camera.position, podium ? undefined : rolling?.alarm);
    if (!podium) plunge?.tick(waits || (upright && !link) ? 0 : dt, showing(), camera.position);
    if (!away && calamity) chase.jolt(calamity.draw(acc / DT, dt, camera.position));
    if (calamity) calamity.group.visible &&= !away;
    if (!away && pickups) chase.jolt(pickups.draw(acc / DT, dt, camera.position));
    if (pickups) pickups.group.visible = !away;
    // A race that waits is quiet.
    if (waits || away) sound.quake(0);
    if (waits || away || (upright && !link)) sound.roll(0, 1);
    discs?.draw(camera.position, rolling ? rolling.alarm.shown : race.rules?.marked);
    if (discs) discs.group.visible = !away && !plunge?.on;
    banners?.draw(dt);
    if (banners) banners.group.visible = !away;
    if (pits) pits.group.visible = !away;
    // Behind the podium and at the cliff nobody sees or hears the rest of the race.
    if (!away) {
      for (const e of race.events) effects.handle(e, showing());
    effects.wreckage(dt, showing());
      if (!waits) effects.trail(seen, showing());
      effects.landings(showing());
    }
    // The server hears of it, and tells the others.
    if (link) for (const e of race.events) if (e.type === 'pit' && e.id === mine) link.pit(e.on);
    pits?.tick(!!race.pits?.busy(me), race.time);
    race.events = [];
    if (!away) hud.tick(showing());
    leaders.tick(race, mine, link?.following ? link : null, input.board && current === 'race' && !away && !upright, now);
    if (!away) hunt?.tick(showing(), camera);
    // Whoever watches hears the one that they see.
    const heard = race.racers[watch?.at ?? mine];
    const v = heard.vehicle;
    const rolls = plunge?.rolls ?? null;
    sound.drive(current !== 'race' || (rolls === null && (plunge?.on || heard.ragdoll || heard.gone)) || race.time < -READY || upright || waits ? null : rolls !== null ? { kind: v.kind, car: v.car, speed: rolls, throttle: 0.7, brake: 0, burnt: 0, flat: false, sliding: 0, grounded: true, surface: 'dirt' } : {
      kind: v.kind, car: v.car, speed: v.speed, throttle: race.time < 0 ? input.throttle : heard.controls.throttle, brake: heard.controls.brake,
      burnt: v.scorched ? Math.max(0.01, race.moves.burnt(heard)) : 0, flat: !!v.flat, sliding: v.sliding, grounded: v.grounded > 0, surface: v.inWater ? 'water' : stage.track.net ? stage.track.surfaceAt(v.pos.x, v.pos.y, v.pos.z) : v.mud > 0.4 ? 'mud' : 'dirt',
    }, dt);
    const falls = away ? 0 : race.weather?.much ?? 0;
    const covered = !!race.weather?.covered(camera.position.x, camera.position.z);
    const strike = (!away && race.weather?.strike) || null;
    weather?.draw(waits ? 0 : dt, away ? 0 : race.weather?.clouds ?? 0, falls, strike, camera.position, covered);
    const outside = current === 'race' && !upright && !waits;
    // Sound is slower than light, so the thunder of a strike far away takes its time.
    if (strike && outside && strike.id !== thundered && strike.ago > strike.far / HEARD) {
      thundered = strike.id;
      sound.thunder(1 - strike.far / 2600, covered ? 0.4 : 1);
    }
    sound.storm(outside ? falls * (covered ? 0.3 : 1) : 0);
    sound.rain(race.weather?.what === 'rain' && current === 'race' && !upright && !waits ? falls * (covered ? 0.35 : 1) : 0);
    sound.lava(current === 'race' && !away && !upright && !waits ? effects.lavaNear(dt, stage.track) : 0);
    if (current === 'race' && due()) {
      // They were still in it when the room ended the race, and now no person is, so nobody waits for the bots.
      if (me.outAt !== null && link && !link.following) race.close();
      finish();
    }
    if (current === 'results') {
      hud.results(showing(), raceSeed);
      hud.praise(showing(), won, extra, given);
    }
  }
  mind(now);
  if (current !== 'menu') upcoming(now, dt);
  if (current !== 'race') warn();
  cards.show(voteNow());
  moveCamera(dt);
  if (current === 'race' && actors && !plunge?.on) {
    board?.draw(camera);
    heist?.draw(camera);
    effects.trick(dt, showing(), input.behind);
  }
  view?.();
  // Mist hangs where the waterfall lands.
  const { foot, fx } = stage;
  if (foot && camera.position.distanceToSquared(foot as THREE.Vector3) < 170 ** 2 && Math.random() < dt * 14) {
    fx.emit(add(foot, v3((Math.random() - 0.5) * 13, 0.4, Math.random() * 3)), v3(0, 1.6, 1.4), { colour: '#f4fcff', size: 4, life: 3, alpha: 0.42, grow: 1.4 });
  }
  // The rules move in steps, and the picture shows what lies between the last two of them, as it does for the vehicles.
  // The vehicles of the landing page are not in the garage, and neither are their lights.
  stage.timed(race ? race.time - DT * (1 - acc / DT) : 0, camera.position, menu.group.visible ? null : race);
  stage.tick(clockT, seen, camera);
  soften(menu.group.visible || !!podium || !!plunge?.on);
  if (plunge?.on) plunge.clear(stage, scene.fog as THREE.Fog);
  else if (!weather) lit(stage.air);
  sun.at(focus);
  probes.look(focus);
  if (current === 'race' && !busy) judge.start();
  rate.start(judge.measuring);
  // A new size wipes the screen, so it has to come just before the picture is drawn, and not after.
  if (sharpen) resize();
  sharpen = false;
  paint(dt);
  judge.stop(ratio);
  rate.tick(real, film?.size ?? renderer.domElement, link?.quality ?? null);

  // Drop the resolution a little when the machine cannot keep up, and raise it again when it can.
  // One long frame says nothing, because the page may have been in the background. Two in a row do.
  crawls = real < 0.25 || document.hidden ? 0 : crawls + 1;
  if (!busy) cadence.took(now, real * 1000);
  if (busy) {
    busy--;
    // On a slow machine such a job takes long, and one after the other would leave nothing for the game.
    rested = Math.max(rested, now + Math.min(3000, real * 1000 * 6));
  } else if (gfx.adapt && (real < 0.25 || crawls > 1)) {
    // This adds up when more than one frame in 4 is slow, or one in 17 on the settings that have to run smoothly.
    // A picture that stays for longer on purpose is not a slow one. How slow it is only matters while a softer picture can help.
    const stays = cadence.stays / 1000;
    slow = real > Math.max(1 / 45, stays * 1.35) ? slow + WEIGHT * (ratio > softest() ? heavy(real) : 1) : Math.max(0, slow - 1);
    // While it rests, a machine does not show what it can do.
    quick = !rests && real < Math.max(1 / 55, stays * 1.1) ? quick + 1 : 0;
    if (slow > LIMIT && landing && ratio <= softest()) still = true;
    // A standstill is often over at once, so nothing that lasts comes from it.
    const stood = real > 0.1;
    if (slow > LIMIT && mirror?.on && !(stood && ratio > softest())) {
      // The mirror image in the river goes first, because a sharp picture matters more.
      mirror.on = mirrors = false;
      slow = quick = 0;
    } else if (slow > LIMIT && ratio > softest()) {
      const from = pixels();
      const by = softer(real);
      // A step up that was too much sets a limit.
      if (raised && !stood) best = Math.max(softest(), ratio * 0.85);
      ratio = Math.max(softest(), ratio * by);
      patience = by < 0.85 ? 200 : 900;
      budget.drop(from, pixels());
      raised = false;
      slow = quick = 0;
      sharpen = true;
      if (strict && !stood && !gfx.scale) keepPixels(level, budget.pixels);
    } else if (slow > LIMIT * 5 && current === 'race' && level !== 'low' && !chosen() && !isCustom()) {
      // Even a soft picture is too much for this machine, so the next visit starts one setting lower.
      judge.end();
      tooMuch(level);
      slow = 0;
    } else if (quick > patience && ratio < sharpest()) {
      ratio = Math.min(sharpest(), ratio * 1.1);
      budget.climb(pixels());
      raised = true;
      quick = 0;
      sharpen = true;
      if (strict && !gfx.scale) keepPixels(level, budget.pixels);
    } else if (quick > patience && raised) {
      // The step up has held, so a slow moment long after it has another reason.
      raised = false;
      quick = 0;
    } else if (quick > patience && mirror && !mirrors && !tried) {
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
      startRace, useMap, get mode() { return playing; }, get stage() { return stage; }, menu, get director() { return director; }, look: (f: typeof view) => (view = f), get race() { return race; }, get info() { return renderer.info.render; }, get ratio() { return ratio; }, camera, scene, film, get actors() { return actors; }, get plunge() { return plunge; },
      auto: (on: boolean) => (autopilot = on),
    },
  });
}
// A link from a friend goes straight to their party.
const invited = new URLSearchParams(location.search).get('game');
if (slides) startRace('jeep');
else if (yard) startRace(menu.kind);
else home();
// That took the loading screen away, but nothing can be drawn or picked before the shaders and the first mirror image are there.
document.body.classList.add('loading');
// Sending the ground to the graphics card takes a moment too, which belongs behind the loading screen.
const sent = Promise.resolve(ground).then(() => {
  for (const picture of [surfaces().form, surfaces().hue]) renderer.initTexture(picture);
});
// Most graphics cards can get many shaders ready at once, but only when they are all asked for in advance. That is now, when
// the land and the race are both there.
if (renderer.extensions.has('KHR_parallel_shader_compile')) await Promise.all([film?.ready(), ...[null, blank].map((target) => {
  if (!target && film) return;
  renderer.setRenderTarget(target);
  // Only the land is in the pictures that shiny things mirror.
  const ready = renderer.compileAsync(target && !film ? stage.group : scene, camera, scene);
  renderer.setRenderTarget(null);
  return ready;
})]);
// The others make theirs when something is first drawn, which would hold up a race.
else prepare(warm);
await sent;
blank.dispose();
// The far-off rock was still black in the first picture of the sky.
relight();
reflect(stage);
if (invited === null && !yard && !slides) covered = performance.now() + 1500;
else document.body.classList.remove('loading');
requestAnimationFrame(frame);
// Whoever looked for a match when a newer version came goes on looking.
if (invited !== null) meet(invited || undefined, !!sessionStorage.getItem('seeking'));
sessionStorage.removeItem('seeking');
sound.preload();
settings = new Settings(autoFor(), input, sound, rate, !!film);
/** Shows at once what can be changed without loading the game again. */
settings.onHarm = () => {
  if (!actors || !race) return;
  actors.bends(bendy());
  actors.bleeds(keptBlood());
  hurts();
  if (!race.harm) for (const r of race.racers) r.vehicle.harm = { engine: 0, bent: 0, calm: 0 };
};
settings.onLook = (now: Look) => {
  // The game loads again in a moment with all of another setting, so nobody needs the half of it that could change now.
  if (settings?.late && levelFor() !== level && !isCustom() && current === 'menu' && menu.screen === 'home') return;
  for (const k of KNOBS) if (isLive(k, !!film)) gfx[k] = now[k];
  film?.set(gfx);
  quality.fire = gfx.fire;
  widen();
  // From now on the picture says nothing about how fast this machine is on the setting that it began with.
  if (chosen() || isCustom()) judge.end();
  budget = budgetNow();
  cadence.again();
  allowed = 0;
  slow = quick = 0;
  refit();
};
