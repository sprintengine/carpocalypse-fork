import * as THREE from 'three';
import type { Track } from '../sim/track';

/**
 * Pictures of the land all round, taken at a few places beside the road while loading. Paint, metal and puddles mirror the
 * nearest two of them, mixed together, so a vehicle below a cliff mirrors that cliff.
 */
export class Probes {
  private readonly spots: { at: THREE.Vector3; shot: THREE.WebGLCubeRenderTarget }[] = [];
  private readonly out: THREE.WebGLCubeRenderTarget;
  private readonly pen: THREE.CubeCamera;
  private readonly box = new THREE.Scene();
  private readonly mix: THREE.ShaderMaterial;
  private now = [-1, -1, -1];

  /** `ready` moves the sun's shadows to the place that is about to be photographed. */
  constructor(private readonly renderer: THREE.WebGLRenderer, scene: THREE.Scene, track: Track, count: number, private readonly steps: number, ready: (at: THREE.Vector3) => void) {
    const pmrem = new THREE.PMREMGenerator(renderer);
    // The places are spread over all the roads of the map, in the order of the race.
    const road = track.routes.flatMap((r) => r.samples).sort((a, b) => a.s - b.s);
    const { autoUpdate } = renderer.shadowMap;
    renderer.shadowMap.autoUpdate = false;
    for (let i = 0; i < count; i++) {
      const p = road[Math.floor((i / count) * road.length)];
      const at = new THREE.Vector3(p.x, Math.max(p.solid ? p.y : -Infinity, track.heightAt(p.x, p.z)) + 2.6, p.z);
      ready(at);
      renderer.shadowMap.needsUpdate = true;
      this.spots.push({ at, shot: pmrem.fromScene(scene, 0, 0.5, 2600, { position: at }) });
    }
    renderer.shadowMap.autoUpdate = autoUpdate;
    pmrem.dispose();

    const first = this.spots[0].shot;
    this.out = first.clone();
    this.out.texture.isPMREMTexture = true;
    this.mix = new THREE.ShaderMaterial({
      side: THREE.BackSide, depthTest: false, depthWrite: false,
      uniforms: { uA: { value: null }, uB: { value: null }, uT: { value: 0 }, uLod: { value: 0 } },
      vertexShader: 'varying vec3 vD; void main(){ vD = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
      fragmentShader: `varying vec3 vD; uniform samplerCube uA, uB; uniform float uT, uLod;
        void main(){ gl_FragColor = mix(textureLod(uA, vD, uLod), textureLod(uB, vD, uLod), uT); }`,
    });
    this.box.add(new THREE.Mesh(new THREE.BoxGeometry(2, 2, 2), this.mix));
    this.pen = new THREE.CubeCamera(0.1, 10, this.out);
    this.look(this.spots[0].at);
  }

  get texture(): THREE.Texture {
    return this.out.texture;
  }

  /** Call this once per frame with the place that the camera looks at. */
  look(at: THREE.Vector3): void {
    let [a, b] = [0, 0];
    let [da, db] = [Infinity, Infinity];
    this.spots.forEach((s, i) => {
      const d = s.at.distanceTo(at);
      if (d < da) [b, db, a, da] = [a, da, i, d];
      else if (d < db) [b, db] = [i, d];
    });
    // The third nearest place takes over from the second while neither of them counts, so nothing ever jumps.
    let dc = Infinity;
    this.spots.forEach((s, i) => {
      if (i !== a && i !== b) dc = Math.min(dc, s.at.distanceTo(at));
    });
    const [wa, wb] = [Math.max(0, dc - da), Math.max(0, dc - db)];
    const t = wa + wb > 0.01 ? wb / (wa + wb) : 0;
    const step = Math.round(t * this.steps);
    // The order of the two does not matter for the result, so put them in a fixed one.
    const want = a < b ? [a, b, step] : [b, a, this.steps - step];
    if (want.every((v, i) => v === this.now[i])) return;
    this.now = want;
    const u = this.mix.uniforms;
    u.uA.value = this.spots[want[0]].shot.texture;
    u.uB.value = this.spots[want[1]].shot.texture;
    u.uT.value = want[2] / this.steps;
    const { autoUpdate } = this.renderer.shadowMap;
    this.renderer.shadowMap.autoUpdate = false;
    for (let lod = 0; lod < this.out.texture.mipmaps!.length; lod++) {
      u.uLod.value = lod;
      this.pen.activeMipmapLevel = lod;
      // Each level is half as wide as the one before it.
      this.out.viewport.set(0, 0, this.out.width >> lod, this.out.height >> lod);
      this.pen.update(this.renderer, this.box);
    }
    this.renderer.shadowMap.autoUpdate = autoUpdate;
  }

  dispose(): void {
    for (const s of this.spots) s.shot.dispose();
    this.out.dispose();
    this.mix.dispose();
  }
}
