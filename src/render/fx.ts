import * as THREE from 'three';
import type { V3 } from '../sim/vec';

const MAX = 1400;

interface Puff {
  p: THREE.Vector3; v: THREE.Vector3; age: number; life: number; size: number; grow: number; alpha: number; gravity: number;
  colour: THREE.Color;
}

/** Dust, mud, spray and sparks: one draw call of soft squares that always face the camera. */
export class Particles {
  readonly mesh: THREE.Mesh;
  private readonly list: Puff[] = [];
  private readonly pos = new THREE.InstancedBufferAttribute(new Float32Array(MAX * 4), 4);
  private readonly col = new THREE.InstancedBufferAttribute(new Float32Array(MAX * 4), 4);
  private readonly geo = new THREE.InstancedBufferGeometry();

  constructor(private readonly limit = MAX) {
    const quad = new THREE.PlaneGeometry(1, 1);
    this.geo.index = quad.index;
    this.geo.setAttribute('position', quad.attributes.position);
    this.geo.setAttribute('uv', quad.attributes.uv);
    this.geo.setAttribute('iPos', this.pos);
    this.geo.setAttribute('iCol', this.col);
    this.pos.setUsage(THREE.DynamicDrawUsage);
    this.col.setUsage(THREE.DynamicDrawUsage);
    this.mesh = new THREE.Mesh(this.geo, new THREE.ShaderMaterial({
      transparent: true, depthWrite: false,
      vertexShader: `attribute vec4 iPos, iCol; varying vec2 vU; varying vec4 vC;
        void main(){ vU = uv; vC = iCol; vec4 m = viewMatrix * vec4(iPos.xyz, 1.0); m.xy += position.xy * iPos.w; gl_Position = projectionMatrix * m; }`,
      fragmentShader: `varying vec2 vU; varying vec4 vC;
        void main(){ float d = length(vU - 0.5) * 2.0; float a = smoothstep(1.0, 0.25, d) * vC.a; if (a < 0.01) discard; gl_FragColor = vec4(vC.rgb, a);
          #include <colorspace_fragment>
        }`,
    }));
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 3;
  }

  emit(p: V3, v: V3, o: { colour: string; size: number; grow?: number; life?: number; alpha?: number; gravity?: number; spread?: number }): void {
    if (this.list.length >= this.limit) this.list.shift();
    const j = (): number => (Math.random() - 0.5) * 2 * (o.spread ?? 1);
    this.list.push({
      p: new THREE.Vector3(p.x + j() * 0.2, p.y + Math.random() * 0.15, p.z + j() * 0.2),
      v: new THREE.Vector3(v.x + j(), v.y + j() * 0.5, v.z + j()),
      age: 0, life: (o.life ?? 1) * (0.7 + Math.random() * 0.6), size: o.size * (0.7 + Math.random() * 0.6), grow: o.grow ?? 1.5,
      alpha: o.alpha ?? 0.5, gravity: o.gravity ?? 0, colour: new THREE.Color(o.colour),
    });
  }

  burst(p: V3, n: number, speed: number, up: number, o: Parameters<Particles['emit']>[2]): void {
    for (let i = 0; i < n; i++) {
      const a = Math.random() * Math.PI * 2;
      const s = speed * (0.4 + Math.random() * 0.8);
      this.emit(p, { x: Math.cos(a) * s, y: up * (0.3 + Math.random()), z: Math.sin(a) * s }, o);
    }
  }

  tick(dt: number, camera: THREE.Camera): void {
    let w = 0;
    for (const q of this.list) {
      q.age += dt;
      if (q.age >= q.life) continue;
      q.v.y -= q.gravity * dt;
      q.v.multiplyScalar(1 - Math.min(1, dt * (q.gravity ? 0.4 : 1.8)));
      q.p.addScaledVector(q.v, dt);
      this.list[w++] = q;
    }
    this.list.length = w;
    // Draw the far ones first, so that they blend properly.
    const c = camera.position;
    const sorted = [...this.list].sort((a, b) => b.p.distanceToSquared(c) - a.p.distanceToSquared(c));
    sorted.forEach((q, i) => {
      const t = q.age / q.life;
      this.pos.setXYZW(i, q.p.x, q.p.y, q.p.z, q.size * (1 + q.grow * t));
      this.col.setXYZW(i, q.colour.r, q.colour.g, q.colour.b, q.alpha * Math.min(1, t * 8) * (1 - t));
    });
    this.geo.instanceCount = sorted.length;
    this.pos.needsUpdate = true;
    this.col.needsUpdate = true;
  }
}
