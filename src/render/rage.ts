import * as THREE from 'three';
import { PINNED } from './dome';
import { keepWarm } from './warm';

/** For how long the bubble is there, in seconds, and how quickly it pops up and goes away. */
const TIME = { seconds: 3.4, pop: 0.22, fade: 0.35 };
/** How high above the vehicle its tip is, and how wide it is up close, in metres. From far away it grows, so that it can still be seen. */
const SIZE = { high: 2.5, wide: 2.1, far: 0.05, most: 5 };
const PIXELS = 256;

/** A speech bubble with a red face in it that has had enough. */
function picture(): THREE.CanvasTexture {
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
  face.addColorStop(0, '#ff6a45');
  face.addColorStop(1, '#d3170f');
  g.beginPath();
  g.arc(128, 104, 72, 0, Math.PI * 2);
  g.fillStyle = face;
  g.lineWidth = 6;
  g.fill();
  g.stroke();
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
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/** Every bubble has its own copy, because each of them trembles and fades by itself. */
const bubble = new THREE.SpriteMaterial({ map: picture(), ...PINNED, depthWrite: false, fog: false, toneMapped: false });
keepWarm([bubble]);

/** Shows above a bot that it has just lost its temper. */
export class RageBubbles {
  readonly group = new THREE.Group();
  private readonly list: { id: number; age: number; sprite: THREE.Sprite }[] = [];

  show(id: number): void {
    const sprite = new THREE.Sprite(bubble.clone());
    // The tip of the bubble is what stays above the vehicle.
    sprite.center.set(0.5, 0.02);
    sprite.renderOrder = 5;
    sprite.visible = false;
    this.group.add(sprite);
    this.list.push({ id, age: 0, sprite });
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
      b.sprite.visible = true;
      position.copy(at(b.id));
      const wide = Math.min(SIZE.most, Math.max(SIZE.wide, position.distanceTo(eye) * SIZE.far));
      position.y += SIZE.high;
      const pop = Math.min(1, b.age / TIME.pop);
      // It overshoots a little when it pops up, and then trembles with anger.
      scale.setScalar(wide * pop * (1 + 0.35 * Math.sin(pop * Math.PI)));
      material.rotation = Math.sin(b.age * 38) * 0.07 * Math.max(0, 1 - b.age / 1.6);
      material.opacity = Math.min(1, (TIME.seconds - b.age) / TIME.fade);
    }
  }

  private remove(b: RageBubbles['list'][number]): void {
    this.list.splice(this.list.indexOf(b), 1);
    this.group.remove(b.sprite);
    b.sprite.material.dispose();
  }

  dispose(): void {
    for (const b of [...this.list]) this.remove(b);
  }
}
