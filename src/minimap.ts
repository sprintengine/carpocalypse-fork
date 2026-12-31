import type { Playing } from './playing';
import { livery } from './render/models';
import { PALE } from './render/phantom';
import { CREWS } from './sim/crew';
import { onRails, railLength } from './sim/maps/runawayroute';
import { heistOf } from './sim/heist';
import type { Race, Racer } from './sim/race';
import type { Route, Track } from './sim/track';
import { PACE } from './sim/vehicle';

const mapX = (x: number): number => ((x + 345) / 690) * 284 + 8;
const mapY = (z: number): number => ((z + 225) / 460) * 200 + 8;
const POSTS = { none: '#fff', red: '#ff3b30', black: '#23242a', park: '#ff8a1f', cut: '#ffd21f' };

/** Everybody who is on the map, with the people last, so that they are on top. */
const seen = (race: Race): Racer[] => race.racers.filter((r) => !r.gone).reverse();

/** A red ring that beats around whoever the rules are about to get, and a red dot in it. */
function warn(pen: CanvasRenderingContext2D, { race, eye, last }: Playing, x: (r: Racer) => number, y: (r: Racer) => number): void {
  const r = last ? last.alarm.shown : race.rules?.marked;
  if (!r) return;
  const beat = (race.time / PACE * 1.6) % 1;
  if (r.id !== eye) {
    pen.beginPath();
    pen.arc(x(r), y(r), 8, 0, 7);
    pen.fillStyle = '#17141a';
    pen.fill();
    pen.lineWidth = 4;
    pen.strokeStyle = '#ff2a12';
    pen.stroke();
  }
  pen.beginPath();
  pen.arc(x(r), y(r), 11 + beat * 11, 0, 7);
  pen.lineWidth = 4;
  pen.strokeStyle = `rgb(255 42 18 / ${(1 - beat).toFixed(2)})`;
  pen.stroke();
}

/** A ring around the rival of this player, and one around whoever has a price on their head. */
function hunted(pen: CanvasRenderingContext2D, { race, hunt }: Playing, x: (r: Racer) => number, y: (r: Racer) => number): void {
  if (!hunt) return;
  for (const [id, colour, size] of [[hunt.rival, '#5fd0ff', 9], [race.bounty!.wanted, '#ffd21f', 11]] as const) {
    if (id === null || race.racers[id].gone) continue;
    pen.beginPath();
    pen.arc(x(race.racers[id]), y(race.racers[id]), size, 0, 7);
    pen.lineWidth = 3;
    pen.strokeStyle = colour;
    pen.stroke();
  }
}

/** Where the pit lanes are, for whoever has a spare. */
function lanes(pen: CanvasRenderingContext2D, { race, mine }: Playing, x: (p: { x: number; z: number }) => number, y: (p: { x: number; z: number }) => number): void {
  if (!race.pits || !race.racers[mine].vehicle.fit.pit) return;
  for (const { samples } of race.pits.lanes) {
    const p = samples[samples.length >> 1];
    pen.fillStyle = '#ff7a14';
    pen.strokeStyle = '#17141a';
    pen.lineWidth = 3;
    pen.beginPath();
    pen.rect(x(p) - 6, y(p) - 6, 12, 12);
    pen.stroke();
    pen.fill();
  }
}

/** In a heist: the zone, the checkpoints that are left, and the four tankers, which nobody can miss: they are by far the largest, and a ring beats around the own one. */
function haul(pen: CanvasRenderingContext2D, { race, mine }: Playing, x: (p: { x: number; z: number }) => number, y: (p: { x: number; z: number }) => number): void {
  const game = heistOf(race);
  if (!game) return;
  const { checkpoints, zone } = game.road.haul;
  const dot = (p: { x: number; z: number }, size: number, paint: string, edge: string): void => {
    pen.beginPath();
    pen.arc(x(p), y(p), size, 0, 7);
    pen.fillStyle = paint;
    pen.fill();
    pen.lineWidth = 3;
    pen.strokeStyle = edge;
    pen.stroke();
  };
  const own = game.own(race.racers[mine]);
  const { passed } = own.fate === null ? own : game.lead;
  checkpoints.forEach((s, i) => i >= passed && dot(game.road.on(s).p, i === passed ? 8 : 3, '#22e35a', '#17141a'));
  dot(game.road.on(zone.s).p, 10, '#22e35a', '#fff');
  // The own one is on top, and those that are gone are not there any more.
  for (const t of game.ranks.filter((t) => t.fate !== 'blown').sort((a, b) => +(a === own) - +(b === own))) {
    const { pos } = game.at(t).vehicle;
    const { colour } = CREWS[t.team];
    if (t === own) {
      const beat = ((race.time / PACE) * 1.1) % 1;
      pen.beginPath();
      pen.arc(x(pos), y(pos), 13 + beat * 13, 0, 7);
      pen.lineWidth = 4;
      pen.globalAlpha = 1 - beat;
      pen.strokeStyle = colour;
      pen.stroke();
      pen.globalAlpha = 1;
    }
    dot(pos, 12, colour, t === own ? '#fff' : '#17141a');
    // The tanker from the side, as on its sign: the tank, the cab and the wheels.
    pen.fillStyle = '#17141a';
    pen.fillRect(x(pos) - 7, y(pos) - 4, 8, 6);
    pen.fillRect(x(pos) + 2, y(pos) - 2, 5, 4);
    for (const at of [-5, -1, 4]) pen.fillRect(x(pos) + at, y(pos) + 3, 3, 3);
  }
}

/** Somebody on the map. In a game of teams the others are smaller, and teammates have a white edge, so that they stand out without their colour. */
function spot(pen: CanvasRenderingContext2D, on: Playing, r: Racer, x: number, y: number, edge: string): void {
  const { race, eye, mine } = on;
  const own = r.id === eye;
  const mate = !own && !!race.crew && race.crew.side[r.id] === race.crew.side[mine];
  pen.beginPath();
  pen.arc(x, y, own ? 8.5 : mate ? 7.5 : race.crew ? 4 : 5, 0, 7);
  pen.fillStyle = r === race.phantom?.racer ? PALE : livery(r.colour).paint;
  pen.fill();
  pen.lineWidth = own ? 3.5 : mate ? 3 : 1.5;
  pen.strokeStyle = own ? '#1c1c20' : mate ? '#fff' : edge;
  pen.stroke();
}

/** The small map in the corner, with the roads and everybody on them. */
export class Minimap {
  private readonly pen: CanvasRenderingContext2D;
  /** The roads never change, so they are drawn once for each map, and the racers go on top. */
  private readonly roads = document.createElement('canvas');
  private roadsOf: Track | null = null;

  constructor(map: HTMLCanvasElement) {
    this.pen = map.getContext('2d')!;
    [this.roads.width, this.roads.height] = [map.width, map.height];
    this.roads.addEventListener('contextrestored', () => this.forget());
  }

  /** Draws the roads again the next time, because their picture may be gone. */
  forget(): void {
    this.roadsOf = null;
  }

  draw(on: Playing): void {
    const { pen } = this;
    const { race, board } = on;
    if (board) return board.map(pen);
    const { track } = on.stage;
    pen.clearRect(0, 0, 300, 220);
    if (track.net) return track.world.halfZ > track.world.halfX * 2.5 ? this.drawWay(on) : this.drawWhole(on);
    pen.lineJoin = pen.lineCap = 'round';
    this.drawRoads(track, (pen) => {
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
    lanes(pen, on, (p) => mapX(p.x), (p) => mapY(p.z));
    for (const r of seen(race)) {
      const p = r.vehicle.pos;
      spot(pen, on, r, mapX(p.x), mapY(p.z), 'rgba(60,20,5,.7)');
    }
    warn(pen, on, (r) => mapX(r.vehicle.pos.x), (r) => mapY(r.vehicle.pos.z));
    hunted(pen, on, (r) => mapX(r.vehicle.pos.x), (r) => mapY(r.vehicle.pos.z));
    haul(pen, on, (p) => mapX(p.x), (p) => mapY(p.z));
  }

  private drawRoads(track: Track, draw: (pen: CanvasRenderingContext2D) => void): void {
    if (this.roadsOf !== track) {
      this.roadsOf = track;
      const { roads } = this;
      const p = roads.getContext('2d')!;
      p.clearRect(0, 0, roads.width, roads.height);
      draw(p);
    }
    this.pen.drawImage(this.roads, 0, 0);
  }

  /** All the roads of a map that is made of ways, with the lower ones first, so that a bridge covers the road below it. */
  private drawWhole(on: Playing): void {
    const { stage: { track }, race } = on;
    const { pen } = this;
    const { halfX, halfZ } = track.world;
    const k = Math.min(142 / halfX, 102 / halfZ);
    const x = (p: { x: number }): number => 150 + p.x * k;
    const y = (p: { z: number }): number => 110 + p.z * k;
    this.drawRoads(track, (pen) => {
      const high = (r: Route): number => (r.samples.some((p) => p.deck) ? 1 : 0);
      const order = track.routes.map((r, i) => ({ r, way: track.net!.ways[i] })).sort((a, b) => high(a.r) - high(b.r));
      pen.lineJoin = pen.lineCap = 'round';
      if (track.map.rail) this.line(pen, 0, railLength(), 2, 'rgba(25,8,6,.75)', x, y);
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
    if (race.railway) {
      // The train is red with a dark edge, and its engine is the thick end.
      const cars = race.railway.cars.filter((c) => Math.abs(c.x) < halfX);
      for (const [w, paint] of [[7, '#2a0906'], [4, '#ff2a12']] as const) {
        pen.lineCap = 'round';
        pen.lineWidth = w;
        pen.strokeStyle = paint;
        pen.beginPath();
        for (const c of cars) for (const s of [-5, 5]) {
          const [a, b] = [x({ x: c.x + c.tx * s }), y({ z: c.z + c.tz * s })];
          s < 0 ? pen.moveTo(a, b) : pen.lineTo(a, b);
        }
        pen.stroke();
        if (cars[0]?.k !== 0) continue;
        pen.beginPath();
        pen.arc(x(cars[0]), y(cars[0]), w * 0.85, 0, 7);
        pen.fillStyle = paint;
        pen.fill();
      }
    }
    lanes(pen, on, x, y);
    for (const r of seen(race)) spot(pen, on, r, x(r.vehicle.pos), y(r.vehicle.pos), 'rgba(25,8,6,.8)');
    warn(pen, on, (r) => x(r.vehicle.pos), (r) => y(r.vehicle.pos));
    hunted(pen, on, (r) => x(r.vehicle.pos), (r) => y(r.vehicle.pos));
    haul(pen, on, x, y);
  }

  /** The rails from one place on them to another. */
  private line(pen: CanvasRenderingContext2D, from: number, to: number, w: number, paint: string, x: (p: { x: number }) => number, y: (p: { z: number }) => number): void {
    pen.beginPath();
    for (let u = from; u <= to; u += 10) pen.lineTo(x(onRails(u)), y(onRails(u)));
    pen.lineWidth = w;
    pen.strokeStyle = paint;
    pen.stroke();
  }

  /** A long one-way map does not fit on the picture, so this shows the roads ahead, with the finish at the top. */
  private drawWay(on: Playing): void {
    const { stage: { track }, race, eye } = on;
    const { pen } = this;
    const me = race.racers[eye].vehicle.pos;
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
    lanes(pen, on, (p) => mapX(p.x), (p) => mapY(p.z));
    for (const r of seen(race)) {
      const p = r.vehicle.pos;
      if (Math.abs(p.z - me.z - 250) > 430) continue;
      spot(pen, on, r, x(p), y(p), 'rgba(20,40,70,.8)');
    }
  }
}
