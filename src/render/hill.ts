import * as THREE from 'three';
import { TEAMS } from '../sim/arena';
import { HILL } from '../sim/hill';
import type { Race } from '../sim/race';
import { teamOf, type Team } from '../sim/teams';
import type { V3 } from '../sim/vec';
import type { Actors } from './actors';
import { light, Marks } from './marks';

/** How high the light around the ring reaches, and the one in its middle, which is seen from everywhere, in metres. */
const [WALL, BEAM] = [4.5, 70];
/** How finely the ring follows the ground: pieces around it, and from the middle to its edge. */
const PARTS = [72, 8] as const;
/** Nobody has the ring now. This shows on snow, on sand and on ash. */
const FREE = '#ffd21f';

/** The ring as it lies on the ground at one place, and the light that stands on its edge. `aAt` says where in it a corner is: how far round, how far out, and how high on the light. */
function shape(race: Race, { x, z }: V3): THREE.BufferGeometry {
  const [round, out] = PARTS;
  const [pos, at, index]: number[][] = [[], [], []];
  const add = (a: number, r: number, up: number): void => {
    const [px, pz] = [Math.cos(a * Math.PI * 2) * r * HILL.radius, Math.sin(a * Math.PI * 2) * r * HILL.radius];
    pos.push(px, race.track.heightAt(x + px, z + pz) + 0.16 + up * WALL, pz);
    at.push(a, r, up);
  };
  for (let i = 0; i <= round; i++) {
    for (let k = 0; k <= out; k++) add(i / round, k / out, 0);
    add(i / round, 1, 0.001);
    add(i / round, 1, 1);
  }
  const row = out + 3;
  for (let i = 0; i < round; i++) for (let k = 0; k < row - 1; k++) {
    // The ground and the light do not hang together.
    if (k === out) continue;
    const a = i * row + k;
    index.push(a, a + 1, a + row, a + 1, a + row + 1, a + row);
  }
  return new THREE.BufferGeometry().setIndex(index).setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)).setAttribute('aAt', new THREE.Float32BufferAttribute(at, 3));
}

/**
 * The edge is whole while it belongs to friends or to nobody, and has teeth when foes have it. While both are in it, pieces in
 * both colours chase each other around it. So nobody needs the colours. The next place is only an edge that closes like a clock.
 */
const paint = (): THREE.ShaderMaterial => new THREE.ShaderMaterial({
  transparent: true, depthWrite: false, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -4,
  uniforms: { uOne: { value: new THREE.Color(FREE) }, uTwo: { value: new THREE.Color(FREE) }, uFought: { value: 0 }, uFoe: { value: 0 }, uTaken: { value: 0 }, uTime: { value: 0 }, uHigh: { value: 1 }, uClock: { value: -1 } },
  vertexShader: `
    attribute vec3 aAt; uniform float uHigh; varying vec3 vAt;
    void main() { vAt = aAt; gl_Position = projectionMatrix * modelViewMatrix * vec4(position - vec3(0.0, aAt.z * (1.0 - uHigh) * ${WALL.toFixed(1)}, 0.0), 1.0); }`,
  fragmentShader: `
    uniform vec3 uOne, uTwo; uniform float uFought, uFoe, uTaken, uTime, uHigh, uClock; varying vec3 vAt;
    void main() {
      float turn = fract(vAt.x * 8.0 + uTime * 0.6);
      vec3 colour = mix(uOne, uTwo, uFought * step(0.5, turn));
      // The teeth of foes point inwards.
      float tooth = abs(fract(vAt.x * 20.0) - 0.5) * 2.0;
      float inner = mix(0.88, 0.76 + 0.2 * tooth, uFoe * (1.0 - uFought));
      float alpha;
      if (vAt.z > 0.0) alpha = 0.62 * pow(max(1.0 - vAt.z, 0.0), 1.7) * mix(1.0, step(tooth, 0.62), uFoe * (1.0 - uFought));
      else {
        float edge = smoothstep(inner - 0.012, inner + 0.012, vAt.y);
        // A dark line keeps it apart from bright ground.
        float line = smoothstep(inner - 0.05, inner - 0.03, vAt.y) * (1.0 - edge);
        float inside = (0.1 + 0.2 * uTaken) * (0.55 + 0.45 * vAt.y) + uFought * 0.12 * (0.5 + 0.5 * sin(uTime * 9.0));
        alpha = mix(inside, 0.95, edge);
        alpha = mix(alpha, 0.55, line);
        colour = mix(colour, vec3(0.05, 0.03, 0.05), line);
      }
      if (uClock >= 0.0) {
        float here = step(vAt.x, uClock);
        alpha *= vAt.z > 0.0 ? 0.5 * here : vAt.y < inner - 0.05 ? 0.0 : mix(0.35, 1.0, here);
      }
      if (alpha < 0.01) discard;
      gl_FragColor = vec4(colour, alpha);
      #include <colorspace_fragment>
    }`,
});

type Ring = { mesh: THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>; beam: THREE.Mesh<THREE.CylinderGeometry, THREE.ShaderMaterial>; at: V3 | null };

/** The ring that both teams want, the place where it goes next, and a mark under every vehicle that says whose it is. */
export class HillModels {
  readonly group = new THREE.Group();
  private readonly here: Ring;
  private readonly soon: Ring;
  private readonly marks: Marks;
  private readonly shapes = new Map<V3, THREE.BufferGeometry>();
  private readonly team: Team;
  private readonly colours = TEAMS.map((t) => new THREE.Color(t.colour));
  private readonly free = new THREE.Color(FREE);
  private time = 0;

  constructor(private readonly race: Race, actors: Actors, private readonly mine: number) {
    this.team = teamOf(mine);
    // The ground under all of them is looked up now, or the game would stutter when the ring moves.
    for (const at of race.hill!.round) if (!this.shapes.has(at)) this.shapes.set(at, shape(race, at));
    [this.here, this.soon] = [0.35, 0.16].map((wide): Ring => {
      const mesh = new THREE.Mesh(this.shapes.values().next().value!, paint());
      const beam = new THREE.Mesh(new THREE.CylinderGeometry(wide, wide, BEAM, 12, 1, true).translate(0, BEAM / 2, 0), light(FREE));
      [mesh.renderOrder, beam.renderOrder] = [4, 5];
      this.group.add(mesh, beam);
      return { mesh, beam, at: null };
    });
    this.marks = new Marks(race, actors, mine);
    this.group.add(this.marks.group);
  }

  private place(ring: Ring, at: V3 | null): void {
    ring.mesh.visible = ring.beam.visible = !!at;
    if (!at || at === ring.at) return;
    ring.at = at;
    ring.mesh.geometry = this.shapes.get(at)!;
    ring.mesh.position.set(at.x, 0, at.z);
    ring.beam.position.set(at.x, at.y, at.z);
  }

  /** Call this once per frame, after the vehicles. */
  draw(dt: number): void {
    this.time += dt;
    const hill = this.race.hill!;
    const { holder, fought, stays } = hill;
    this.place(this.here, hill.spot);
    this.place(this.soon, hill.next);
    // Whoever is in the ring does not have to find it, and up close the light would cover the clock.
    if (hill.holds(this.race.racers[this.mine])) this.here.beam.visible = false;
    const u = this.here.mesh.material.uniforms;
    u.uTime.value = this.time;
    // One who only touches the edge should not make it flicker.
    const quick = Math.min(1, dt * 12);
    u.uOne.value.lerp(fought ? this.colours[0] : holder === null ? this.free : this.colours[holder], quick);
    u.uTwo.value.copy(this.colours[1]);
    u.uFought.value = fought ? 1 : 0;
    u.uFoe.value = holder !== null && holder !== this.team ? 1 : 0;
    u.uTaken.value += ((holder !== null || fought ? 1 : 0) - u.uTaken.value) * quick;
    // The light goes down when it is about to leave.
    u.uHigh.value = hill.over ? 1 : 0.12 + 0.88 * Math.min(1, stays / HILL.shows);
    // The beam flickers between the two while they fight.
    this.here.beam.material.uniforms.uColour.value.copy(fought ? this.colours[Math.floor(this.time * 2.5) % 2] : u.uOne.value);
    this.soon.mesh.material.uniforms.uClock.value = 1 - stays / HILL.shows;
    this.marks.draw();
  }

  dispose(): void {
    for (const g of this.shapes.values()) g.dispose();
    for (const { mesh, beam } of [this.here, this.soon]) for (const o of [mesh.material, beam.material, beam.geometry]) o.dispose();
    this.marks.dispose();
  }
}
