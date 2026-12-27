import * as THREE from 'three';
import type { VehicleModel } from './models';
import { keepWarm } from './warm';

/** The radius of the bomb up close, in metres. From far away it grows, so that everybody can see whose roof it is on, up to so many times. */
const SIZE = { ball: 0.46, far: 0.028, most: 5 };
/** The cord comes out of the top and hangs over to the back, where the camera of its owner is. */
const CORD = new THREE.CatmullRomCurve3([[0, 0.5, 0], [0, 0.74, -0.06], [0.05, 0.9, -0.24], [-0.03, 0.88, -0.48], [0.02, 0.68, -0.62]].map(([x, y, z]) => new THREE.Vector3(x, y, z)));
const STEPS = 24;
const SIDES = 6;

const ball = new THREE.SphereGeometry(SIZE.ball, 24, 16);
const cap = new THREE.CylinderGeometry(0.15, 0.18, 0.16, 12).translate(0, 0.46, 0);
const cord = new THREE.TubeGeometry(CORD, STEPS, 0.035, SIDES);
const black = new THREE.MeshStandardMaterial({ color: '#17141a', roughness: 0.28, metalness: 0.5, emissive: '#ff1a08', emissiveIntensity: 0 });
const iron = new THREE.MeshStandardMaterial({ color: '#8b837b', roughness: 0.5, metalness: 0.8 });
const rope = new THREE.MeshStandardMaterial({ color: '#d9c08c', roughness: 0.95 });

/** A star of light, for the end of the cord. */
function star(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const g = c.getContext('2d')!;
  g.translate(32, 32);
  const glow = g.createRadialGradient(0, 0, 0, 0, 0, 30);
  glow.addColorStop(0, '#fff');
  glow.addColorStop(0.25, '#ffe89a');
  glow.addColorStop(0.55, 'rgb(255 140 30 / .55)');
  glow.addColorStop(1, 'rgb(255 80 0 / 0)');
  g.fillStyle = glow;
  g.beginPath();
  for (let i = 0; i < 16; i++) {
    const far = i % 2 ? 13 : 31;
    g.lineTo(Math.cos((i * Math.PI) / 8) * far, Math.sin((i * Math.PI) / 8) * far);
  }
  g.fill();
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}
const spark = new THREE.SpriteMaterial({ map: star(), transparent: true, depthWrite: false, fog: false, toneMapped: false, blending: THREE.AdditiveBlending });
keepWarm([black, iron, rope], ball);
keepWarm([spark]);

/** The bomb with a burning fuse on the roof of whoever is last. There is only one, and it goes from roof to roof. */
export class FuseModel {
  readonly group = new THREE.Group();
  /** Where the cord burns, for the sparks that fly off it. It is only right while the bomb is there. */
  readonly tip = new THREE.Vector3();
  private readonly cord = new THREE.Mesh(cord.clone(), rope);
  private readonly spark = new THREE.Sprite(spark);
  private readonly skin = black.clone();
  /** How high the roof of each vehicle is, once somebody has looked. */
  private readonly roofs = new Map<VehicleModel, number>();
  private readonly up = new THREE.Vector3();

  constructor(shadows: boolean) {
    const body = new THREE.Mesh(ball, this.skin);
    body.castShadow = shadows;
    this.group.add(body, new THREE.Mesh(cap, iron), this.cord, this.spark);
    this.group.visible = false;
  }

  /** Looks down on a vehicle, because every kind has a roof of its own, and the parts that people buy lie on top of it. */
  private roof(model: VehicleModel): number {
    const known = this.roofs.get(model);
    if (known !== undefined) return known;
    model.root.updateMatrixWorld(true);
    const from = new THREE.Vector3(0, 6, model.seat - 0.2).applyMatrix4(model.root.matrixWorld);
    const down = new THREE.Vector3(0, -1, 0).transformDirection(model.root.matrixWorld);
    const [hit] = new THREE.Raycaster(from, down).intersectObject(model.tilt, true);
    const high = hit ? 6 - hit.distance : 1;
    this.roofs.set(model, high);
    return high;
  }

  /** `left` says how much of the fuse is left, from 0 to 1, and `beat` how bright it is at this moment. Nobody has the bomb when `model` is null. Call it once per frame. */
  draw(model: VehicleModel | null, left: number, beat: number, eye: THREE.Vector3): void {
    this.group.visible = !!model;
    if (!model) return;
    const { root } = model;
    const { group } = this;
    this.up.set(0, 1, 0).applyQuaternion(root.quaternion);
    const size = THREE.MathUtils.clamp(root.position.distanceTo(eye) * SIZE.far, 1, SIZE.most) * (1 + 0.12 * beat);
    group.position.copy(root.position).addScaledVector(this.up, this.roof(model) + SIZE.ball * 0.85 * size);
    group.quaternion.copy(root.quaternion);
    group.translateZ(model.seat);
    group.scale.setScalar(size);
    this.skin.emissiveIntensity = beat * 1.6;
    // The cord gets shorter as it burns.
    const part = THREE.MathUtils.clamp(left, 0.02, 1);
    this.cord.geometry.setDrawRange(0, Math.ceil(part * STEPS) * SIDES * 6);
    CORD.getPointAt(part, this.spark.position);
    this.spark.scale.setScalar(0.5 + Math.random() * 0.45);
    this.tip.copy(this.spark.position).multiplyScalar(size).applyQuaternion(root.quaternion).add(group.position);
  }

  dispose(): void {
    this.skin.dispose();
    this.cord.geometry.dispose();
  }
}
