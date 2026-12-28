import * as THREE from 'three';
import { screenNow } from '../screen';
import { PINNED } from './dome';
import { SICK } from '../sim/infected';
import type { Race, Racer } from '../sim/race';
import type { Actors } from './actors';

/** Somebody who gets a disc over their vehicle. Only real people have a `name`, and a ring around the disc. */
export interface Marked { id: number; colour: string; name: string | null; /** What a bot is called, and whether it is one of the furious ones. */ bot?: { name: string; hot: boolean }; /** The address of their picture. */ face: string | null; foe: boolean; /** They are on the same team of a convoy, so they are easier to see, and through hills too. */ mate?: boolean; /** Their disc is as big as the one of a teammate. */ big?: boolean }

/** How big things are: in metres when they are near, but at least and at most this many pixels from the middle to the edge. */
const SIZE = { person: [0.95, 12, 21], bot: [0.3, 3.5, 8], mate: [0.55, 7, 12], name: [0.62, 10, 16], botName: [0.4, 9, 13] } as const;
/** A name is drawn this big, in pixels of the picture that holds all the names. */
const ROW = { wide: 512, high: 64 };
const colour = new THREE.Color();
/** The pixels of one picture. */
const FACE = 128;
/** So many bots show their names, and only this close to the camera, in metres. More would hide the road. */
const KNOWN = { most: 5, near: 45 };
/** The names of the furious ones are red. */
const HOT = '#ff5a45';
/** Over the roof, in metres. */
const OVER = 1.1;
/** How much higher it is over somebody with a bomb on the roof. */
const BOMB = 1.5;

/**
 * A small disc over every other vehicle. People from the room have a larger one with their picture and their name, and
 * those also show through hills, only fainter. The bots that are closest have a smaller name. Whoever is infected has a green triangle. Everything is drawn in one go: a square for each disc and for each name.
 */
export class Discs {
  readonly group = new THREE.Group();
  private readonly at: THREE.InstancedBufferAttribute;
  private readonly paint: THREE.InstancedBufferAttribute;
  private readonly kind: THREE.InstancedBufferAttribute;
  private readonly names: THREE.CanvasTexture;
  private readonly faces: THREE.CanvasTexture;
  private readonly shape = new THREE.InstancedBufferGeometry();
  private readonly looks: THREE.ShaderMaterial[];
  private readonly shown: { of: Marked; label: boolean; sick: boolean }[];
  /** How far away the names of the bots are, by the number of the bot. */
  private readonly far = new Map<number, number>();

  constructor(private readonly race: Race, private readonly actors: Actors, all: Marked[]) {
    const people = all.filter((m) => m.name !== null);
    const named = [...people, ...all.filter((m) => m.name === null && m.bot)];
    this.shown = [...all.map((of) => ({ of, label: false, sick: false })), ...named.map((of) => ({ of, label: true, sick: false }))];
    const n = this.shown.length;
    const canvas = document.createElement('canvas');
    canvas.width = ROW.wide;
    canvas.height = ROW.high * Math.max(1, named.length);
    const pen = canvas.getContext('2d')!;
    pen.font = `italic 800 46px ${getComputedStyle(document.body).fontFamily}`;
    pen.textAlign = 'center';
    pen.textBaseline = 'middle';
    pen.lineJoin = 'round';
    pen.lineWidth = 9;
    pen.strokeStyle = '#17131c';
    pen.fillStyle = '#fff';
    named.forEach((m, i) => {
      const name = m.name ?? m.bot!.name;
      pen.strokeText(name, ROW.wide / 2, ROW.high * (i + 0.5), ROW.wide - 20);
      pen.fillText(name, ROW.wide / 2, ROW.high * (i + 0.5), ROW.wide - 20);
    });
    this.names = new THREE.CanvasTexture(canvas);
    this.names.colorSpace = THREE.SRGBColorSpace;
    const album = document.createElement('canvas');
    album.width = FACE;
    album.height = FACE * Math.max(1, people.length);
    this.faces = new THREE.CanvasTexture(album);
    this.faces.colorSpace = THREE.SRGBColorSpace;
    people.forEach((m, i) => {
      if (!m.face) return;
      const img = new Image();
      // Until it is there, the disc has the colour of the vehicle.
      img.onload = () => {
        album.getContext('2d')!.drawImage(img, 0, FACE * i, FACE, FACE);
        this.faces.needsUpdate = true;
      };
      img.src = m.face;
    });

    const { shape } = this;
    shape.instanceCount = n;
    shape.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0], 3));
    shape.setIndex([0, 1, 2, 0, 2, 3]);
    // The place, and in the last number whether it is shown.
    this.at = new THREE.InstancedBufferAttribute(new Float32Array(n * 4), 4).setUsage(THREE.DynamicDrawUsage);
    shape.setAttribute('aAt', this.at);
    const paint = (this.paint = new THREE.InstancedBufferAttribute(new Float32Array(n * 3), 3));
    const size = new THREE.InstancedBufferAttribute(new Float32Array(n * 3), 3);
    // For a person the row of the picture plus 1, or 0 for a bot, or -1 for one on the own team. Then whether it is a foe, and the row of the name or -1.
    const kind = (this.kind = new THREE.InstancedBufferAttribute(new Float32Array(n * 3), 3));
    this.shown.forEach(({ of, label }, i) => {
      colour.set(label ? Discs.ink(of) : of.colour).toArray(paint.array, i * 3);
      size.set(SIZE[label ? (of.name !== null ? 'name' : 'botName') : of.name !== null ? 'person' : of.mate || of.big ? 'mate' : 'bot'], i * 3);
      kind.setXYZ(i, people.indexOf(of) + 1 || (of.mate ? -1 : 0), of.foe ? 1 : 0, label ? named.indexOf(of) : -1);
    });
    shape.setAttribute('aPaint', paint);
    shape.setAttribute('aSize', size);
    shape.setAttribute('aKind', kind);
    // First what is behind a hill, and then the rest over it.
    this.looks = [true, false].map((hidden) => new THREE.ShaderMaterial({
      ...PINNED, depthWrite: false, depthTest: !hidden,
      uniforms: { uNames: { value: this.names }, uFaces: { value: this.faces }, uRows: { value: Math.max(1, people.length) }, uNamed: { value: Math.max(1, named.length) }, uHigh: { value: innerHeight }, uFade: { value: hidden ? 0.4 : 1 } },
      vertexShader: `
        attribute vec4 aAt; attribute vec3 aPaint, aSize, aKind;
        uniform float uHigh, uFade;
        varying vec2 vAt; varying vec3 vPaint, vKind; varying float vFade, vPixel;
        void main() {
          vec4 eye = viewMatrix * vec4(aAt.xyz, 1.0);
          float far = max(-eye.z, 0.1);
          // How many pixels a metre takes there.
          float metre = projectionMatrix[1][1] * uHigh * 0.5 / far;
          float r = clamp(aSize.x * metre, aSize.y, aSize.z);
          bool label = aKind.z >= 0.0;
          vec2 q = position.xy * vec2(label ? ${(ROW.wide / ROW.high).toFixed(1)} : 1.0, 1.0) * r;
          // A name stands on its disc.
          if (label) q.y += r + (aKind.x > 0.5 ? clamp(${SIZE.person[0]} * metre, ${SIZE.person[1].toFixed(1)}, ${SIZE.person[2].toFixed(1)}) : clamp(${SIZE.bot[0]} * metre, ${SIZE.bot[1].toFixed(1)}, ${SIZE.bot[2].toFixed(1)})) * 1.1;
          vFade = uFade * (abs(aKind.x) > 0.5 ? 1.0 : 1.0 - smoothstep(110.0, 170.0, far));
          bool drawn = aAt.w > 0.5 && vFade > 0.0 && (uFade == 1.0 || abs(aKind.x) > 0.5);
          vAt = position.xy; vPaint = aPaint; vKind = aKind; vPixel = 1.0 / r;
          gl_Position = projectionMatrix * eye;
          gl_Position.xy += q * 2.0 / uHigh * vec2(projectionMatrix[0][0] / projectionMatrix[1][1], 1.0) * gl_Position.w;
          if (!drawn) gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
        }`,
      fragmentShader: `
        uniform sampler2D uNames, uFaces; uniform float uRows, uNamed;
        varying vec2 vAt; varying vec3 vPaint, vKind; varying float vFade, vPixel;
        void main() {
          vec4 c;
          if (vKind.z >= 0.0) c = texture2D(uNames, vec2(vAt.x * 0.5 + 0.5, 1.0 - (vKind.z + 0.5 - vAt.y * 0.5) / uNamed)) * vec4(vPaint, 1.0);
          else if (vKind.x > 0.5) {
            // The picture has a ring in the colour of the vehicle. Under a foe the ring has a point.
            bool foe = vKind.y > 0.5;
            float size = foe ? 0.84 : 1.0;
            vec2 p = (vAt - vec2(0.0, 1.0 - size)) / size;
            float soft = vPixel * 1.2 / size;
            float d = length(p);
            vec4 face = texture2D(uFaces, vec2(p.x * 0.6 + 0.5, 1.0 - (vKind.x - 0.5 - p.y * 0.6) / uRows));
            c = vec4(mix(mix(vPaint, face.rgb, face.a), vPaint, smoothstep(0.8 - soft, 0.8, d)), 1.0 - smoothstep(1.0 - soft, 1.0, d));
            if (foe) c.a = max(c.a, 1.0 - smoothstep(-soft, 0.0, max(abs(vAt.x) - (vAt.y + 1.0) * 0.8, vAt.y + 0.3)));
          } else {
            // Friends are round. Foes are a triangle that points down at them.
            float d = vKind.y > 0.5 ? max(vAt.y - 0.75, dot(vec2(abs(vAt.x), vAt.y), vec2(0.88, -0.475)) - 0.47) + 1.0 : length(vAt);
            float soft = vPixel * 1.2;
            // Around the paint is a thin dark line.
            c = vec4(mix(vPaint, vec3(0.01), smoothstep(0.72 - soft, 0.72, d)), 1.0 - smoothstep(1.0 - soft, 1.0, d));
          }
          if (c.a < 0.02) discard;
          gl_FragColor = vec4(c.rgb, c.a * vFade);
          #include <colorspace_fragment>
        }`,
    }));
    for (const look of this.looks) {
      const mesh = new THREE.Mesh(shape, look);
      mesh.frustumCulled = false;
      mesh.renderOrder = 20 + this.group.children.length;
      this.group.add(mesh);
    }
  }

  /** The colour of a name. */
  private static ink(of: Marked): string {
    return of.name === null && of.bot?.hot ? HOT : '#fff';
  }

  /** Call this once per frame, after the vehicles. Whoever is out of the match for a moment has no disc, and `bomb` is whoever has one on their roof. */
  draw(eye: THREE.Vector3, bomb: Racer | null = null): void {
    const { rules, infected, racers } = this.race;
    // There is a bomb on that roof. A bot shows nothing but the bomb, and what belongs to a person is above it.
    const marked = bomb?.id;
    this.far.clear();
    for (const { of, label } of this.shown) if (label && of.name === null) this.far.set(of.id, this.actors.list[of.id].model.root.position.distanceTo(eye));
    const last = Math.min(KNOWN.near, [...this.far.values()].sort((a, b) => a - b)[KNOWN.most - 1] ?? Infinity);
    this.shown.forEach((d, i) => {
      const { of } = d;
      const sick = !!infected?.sick(racers[of.id]);
      if (sick !== d.sick) {
        d.sick = sick;
        colour.set(sick ? SICK : d.label ? Discs.ink(of) : of.colour).toArray(this.paint.array, i * 3);
        this.kind.setY(i, sick || of.foe ? 1 : 0);
        this.paint.needsUpdate = this.kind.needsUpdate = true;
      }
      const { root } = this.actors.list[of.id].model;
      const { x, y, z } = root.position;
      const { spec } = racers[of.id].vehicle;
      this.at.setXYZW(i, x, y + spec.boxY + spec.half.y + OVER + (of.id === marked ? BOMB : 0), z, rules?.out(racers[of.id]) || (of.id === marked && of.name === null) || (d.label && (this.far.get(of.id) ?? 0) > last) ? 0 : 1);
    });
    this.at.needsUpdate = true;
    for (const look of this.looks) look.uniforms.uHigh.value = screenNow.high;
  }

  dispose(): void {
    this.shape.dispose();
    this.names.dispose();
    this.faces.dispose();
    for (const look of this.looks) look.dispose();
  }
}
