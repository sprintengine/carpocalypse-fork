import type { Playing } from './playing';
import { livery } from './render/models';
import type { Race, Racer } from './sim/race';
import type { Route, Track } from './sim/track';
import { PACE } from './sim/vehicle';

const mapX = (x: number): number => ((x + 345) / 690) * 284 + 8;
const mapY = (z: number): number => ((z + 225) / 460) * 200 + 8;
const POSTS = { none: '#fff', red: '#ff3b30', black: '#23242a', park: '#ff8a1f', cut: '#ffd21f' };

/** Everybody who is on the map, with the people last, so that they are on top. */
const seen = (race: Race): Racer[] => race.racers.filter((r) => !r.gone).reverse();

/** A red ring that beats around whoever the rules are about to get, and a red dot in it. */
function warn(pen: CanvasRenderingContext2D, race: Race, x: (r: Racer) => number, y: (r: Racer) => number, own: boolean): void {
  const r = race.rules?.marked;
  if (!r) return;
  const beat = (race.time / PACE * 1.6) % 1;
  if (!own) {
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
    const { race, eye, board } = on;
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
    for (const r of seen(race)) {
      const p = r.vehicle.pos;
      pen.beginPath();
      pen.arc(mapX(p.x), mapY(p.z), r.id === eye ? 8.5 : 5, 0, 7);
      pen.fillStyle = livery(r.colour).paint;
      pen.fill();
      pen.lineWidth = r.id === eye ? 3.5 : 1.5;
      pen.strokeStyle = r.id === eye ? '#1c1c20' : 'rgba(60,20,5,.7)';
      pen.stroke();
    }
    warn(pen, race, (r) => mapX(r.vehicle.pos.x), (r) => mapY(r.vehicle.pos.z), race.rules?.marked?.id === eye);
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
  private drawWhole({ stage: { track }, race, eye }: Playing): void {
    const { pen } = this;
    const { halfX, halfZ } = track.world;
    const k = Math.min(142 / halfX, 102 / halfZ);
    const x = (p: { x: number }): number => 150 + p.x * k;
    const y = (p: { z: number }): number => 110 + p.z * k;
    this.drawRoads(track, (pen) => {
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
    for (const r of seen(race)) {
      const own = r.id === eye;
      pen.beginPath();
      pen.arc(x(r.vehicle.pos), y(r.vehicle.pos), own ? 8.5 : 5, 0, 7);
      pen.fillStyle = livery(r.colour).paint;
      pen.fill();
      pen.lineWidth = own ? 3.5 : 1.5;
      pen.strokeStyle = own ? '#1c1c20' : 'rgba(25,8,6,.8)';
      pen.stroke();
    }
    warn(pen, race, (r) => x(r.vehicle.pos), (r) => y(r.vehicle.pos), race.rules?.marked?.id === eye);
  }

  /** A long one-way map does not fit on the picture, so this shows the roads ahead, with the finish at the top. */
  private drawWay({ stage: { track }, race, eye }: Playing): void {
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
    for (const r of seen(race)) {
      const p = r.vehicle.pos;
      if (Math.abs(p.z - me.z - 250) > 430) continue;
      pen.beginPath();
      pen.arc(x(p), y(p), r.id === eye ? 8.5 : 5, 0, 7);
      pen.fillStyle = livery(r.colour).paint;
      pen.fill();
      pen.lineWidth = r.id === eye ? 3.5 : 1.5;
      pen.strokeStyle = r.id === eye ? '#1c1c20' : 'rgba(20,40,70,.8)';
      pen.stroke();
    }
  }
}
