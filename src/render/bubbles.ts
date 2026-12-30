import * as THREE from 'three';
import { PINNED } from './dome';
import { keepWarm } from './warm';

/** For how long the bubble is there, in seconds, and how quickly it pops up and goes away. */
const TIME = { seconds: 3.4, pop: 0.22, fade: 0.35 };
/** How high above the vehicle its tip is, and how wide it is up close, in metres. From further away it grows, so that it can still be seen. */
const SIZE = { high: 2.5, wide: 1.5, far: 0.05, most: 5 };
/** Bubbles only show above vehicles within so many metres of the camera. The rest of the road stays free. */
export const NEAR = 60;
const PIXELS = 256;

/** What a face says: this one wants revenge, that was fun, or everything spins. */
export type Mood = 'angry' | 'laughs' | 'dizzy';
/** The colours of each face, in the light and in the shade. */
const SKIN: Record<Mood, [string, string]> = { angry: ['#ff6a45', '#d3170f'], laughs: ['#ffe25a', '#f5a70c'], dizzy: ['#c9ee6a', '#6fae2b'] };

/** How quickly each of them rocks from side to side, how far, and after how many seconds it stops. */
const MOVES: Record<Mood, [number, number, number]> = { angry: [38, 0.07, 1.6], laughs: [20, 0.12, 2.6], dizzy: [5, 0.22, 5] };

/** Draws the eyes and the mouth, on a face with its middle at 128 and 104. */
const FACES: Record<Mood, (g: CanvasRenderingContext2D) => void> = {
  angry(g) {
    for (const side of [-1, 1]) {
      // The eyes look out from under the brows.
      g.beginPath();
      g.ellipse(128 + side * 27, 98, 13, 15, 0, 0, Math.PI * 2);
      g.fillStyle = '#fff';
      g.fill();
      g.beginPath();
      g.arc(128 + side * 23, 101, 7, 0, Math.PI * 2);
      g.fillStyle = '#2a1a1c';
      g.fill();
      g.beginPath();
      g.moveTo(128 + side * 52, 66);
      g.lineTo(128 + side * 10, 90);
      g.lineWidth = 13;
      g.stroke();
    }
    // Clenched teeth.
    g.beginPath();
    g.roundRect(94, 126, 68, 28, 10);
    g.fillStyle = '#fff';
    g.lineWidth = 6;
    g.fill();
    g.stroke();
    g.lineWidth = 4;
    g.beginPath();
    g.moveTo(94, 140);
    g.lineTo(162, 140);
    for (const x of [111, 128, 145]) {
      g.moveTo(x, 126);
      g.lineTo(x, 154);
    }
    g.stroke();
  },
  laughs(g) {
    // The eyes are squeezed shut.
    g.lineWidth = 11;
    for (const side of [-1, 1]) {
      g.beginPath();
      g.moveTo(128 + side * 46, 74);
      g.lineTo(128 + side * 18, 89);
      g.lineTo(128 + side * 46, 102);
      g.stroke();
    }
    // A wide open mouth.
    g.beginPath();
    g.moveTo(84, 116);
    g.lineTo(172, 116);
    g.bezierCurveTo(170, 178, 86, 178, 84, 116);
    g.closePath();
    g.fillStyle = '#7a1420';
    g.lineWidth = 7;
    g.fill();
    g.stroke();
    g.fillStyle = '#fff';
    g.fillRect(94, 120, 68, 11);
  },
  dizzy(g) {
    // Two spirals for eyes.
    g.lineWidth = 6;
    for (const side of [-1, 1]) {
      g.beginPath();
      for (let a = 0; a < Math.PI * 5; a += 0.2) g.lineTo(128 + side * 29 + Math.cos(a) * a * 1.35, 90 + Math.sin(a) * a * 1.35);
      g.stroke();
    }
    // A mouth that does not know which way is up.
    g.lineWidth = 9;
    g.beginPath();
    for (let x = -34; x <= 34; x += 2) g.lineTo(128 + x, 144 + Math.sin(x * 0.28) * 8);
    g.stroke();
  },
};

/** A speech bubble with a face in it. */
function picture(mood: Mood): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = c.height = PIXELS;
  const g = c.getContext('2d')!;
  g.lineJoin = g.lineCap = 'round';
  // The bubble, with a tip that points down at whoever it belongs to.
  g.beginPath();
  g.moveTo(104, 196);
  g.lineTo(128, 250);
  g.lineTo(152, 196);
  g.arcTo(244, 196, 244, 104, 44);
  g.arcTo(244, 10, 128, 10, 44);
  g.arcTo(12, 10, 12, 104, 44);
  g.arcTo(12, 196, 104, 196, 44);
  g.closePath();
  g.fillStyle = '#fffaf2';
  g.strokeStyle = '#2a1a1c';
  g.lineWidth = 9;
  g.fill();
  g.stroke();
  const face = g.createRadialGradient(112, 76, 10, 128, 104, 76);
  face.addColorStop(0, SKIN[mood][0]);
  face.addColorStop(1, SKIN[mood][1]);
  g.beginPath();
  g.arc(128, 104, 72, 0, Math.PI * 2);
  g.fillStyle = face;
  g.lineWidth = 6;
  g.fill();
  g.stroke();
  FACES[mood](g);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/** Every bubble gets its own copy, because each of them moves and fades by itself. */
const bubble = (mood: Mood): THREE.SpriteMaterial => new THREE.SpriteMaterial({ map: picture(mood), ...PINNED, depthWrite: false, fog: false, toneMapped: false });
const LOOKS: Record<Mood, THREE.SpriteMaterial> = { angry: bubble('angry'), laughs: bubble('laughs'), dizzy: bubble('dizzy') };
keepWarm(Object.values(LOOKS));

/** Shows above a vehicle what its driver feels. */
export class Bubbles {
  readonly group = new THREE.Group();
  private readonly list: { id: number; mood: Mood; age: number; sprite: THREE.Sprite }[] = [];

  /** Nobody has two of them at once, and anger goes before anything else. */
  show(id: number, mood: Mood): void {
    const old = this.list.find((b) => b.id === id);
    if (old && mood !== 'angry') return;
    if (old) this.remove(old);
    const sprite = new THREE.Sprite(LOOKS[mood].clone());
    // The tip of the bubble is what stays above the vehicle.
    sprite.center.set(0.5, 0.02);
    sprite.renderOrder = 5;
    sprite.visible = false;
    this.group.add(sprite);
    this.list.push({ id, mood, age: 0, sprite });
  }

  /** `at` says where a racer is in this picture. */
  draw(dt: number, eye: THREE.Vector3, at: (id: number) => THREE.Vector3): void {
    for (const b of [...this.list]) {
      b.age += dt;
      if (b.age > TIME.seconds) {
        this.remove(b);
        continue;
      }
      const { position, scale, material } = b.sprite;
      position.copy(at(b.id));
      b.sprite.visible = position.distanceTo(eye) < NEAR;
      const wide = Math.min(SIZE.most, Math.max(SIZE.wide, position.distanceTo(eye) * SIZE.far));
      position.y += SIZE.high;
      const pop = Math.min(1, b.age / TIME.pop);
      // It overshoots a little when it pops up, and then trembles with anger, shakes with laughter or sways.
      scale.setScalar(wide * pop * (1 + 0.35 * Math.sin(pop * Math.PI)));
      const [quick, wild, calms] = MOVES[b.mood];
      material.rotation = Math.sin(b.age * quick) * wild * Math.max(0, 1 - b.age / calms);
      material.opacity = Math.min(1, (TIME.seconds - b.age) / TIME.fade);
    }
  }

  private remove(b: Bubbles['list'][number]): void {
    this.list.splice(this.list.indexOf(b), 1);
    this.group.remove(b.sprite);
    b.sprite.material.dispose();
  }

  dispose(): void {
    for (const b of [...this.list]) this.remove(b);
  }
}
