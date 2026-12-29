import * as THREE from 'three';
import { PIT, type PitLane } from '../sim/pit';
import type { Track } from '../sim/track';
import { TEXT } from '../text';
import { free, Kit } from './kit';
import { keepWarm } from './warm';

const [ORANGE, DARK, PALE] = ['#ff7a14', '#26221f', '#fff3df'];
/** The lamps over the lane: orange as a rule, and green while this player gets their spare. */
const LAMP = { wait: new THREE.Color(2.2, 0.75, 0.08), go: new THREE.Color(0.25, 2.4, 0.5) };

/** The floor of the lane: dark, with bright edges, arrows that show the way, and a box where the work is done. One picture for its whole length. */
function floorPicture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  [c.width, c.height] = [256, 2048];
  const pen = c.getContext('2d')!;
  pen.fillStyle = 'rgb(30 27 26 / .88)';
  pen.fillRect(0, 0, 256, 2048);
  pen.fillStyle = ORANGE;
  pen.fillRect(6, 0, 16, 2048);
  pen.fillRect(234, 0, 16, 2048);
  // They come in at the bottom of the picture.
  const at = (u: number): number => 2048 * (1 - u);
  for (const u of [0.05, 0.12, 0.19, 0.26, 0.33, 0.4, 0.47]) {
    pen.beginPath();
    for (const [x, y] of [[60, 0], [128, -46], [196, 0], [196, 34], [128, -12], [60, 34]]) pen.lineTo(x, at(u) + y);
    pen.closePath();
    pen.fill();
  }
  const [top, low] = [at(PIT.fits + 0.09), at(PIT.fits - 0.13)];
  pen.save();
  pen.beginPath();
  pen.rect(22, top, 212, low - top);
  pen.clip();
  pen.strokeStyle = 'rgb(255 122 20 / .42)';
  pen.lineWidth = 15;
  for (let y = top - 260; y < low; y += 44) {
    pen.beginPath();
    pen.moveTo(0, y + 256);
    pen.lineTo(256, y);
    pen.stroke();
  }
  pen.restore();
  pen.fillStyle = PALE;
  pen.fillRect(22, top, 212, 12);
  pen.fillRect(22, low - 12, 212, 12);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

function signPicture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  [c.width, c.height] = [512, 176];
  const pen = c.getContext('2d')!;
  pen.fillStyle = ORANGE;
  pen.fillRect(0, 0, 512, 176);
  pen.strokeStyle = PALE;
  pen.lineWidth = 9;
  pen.strokeRect(13, 13, 486, 150);
  pen.fillStyle = DARK;
  pen.font = `italic 800 142px ${getComputedStyle(document.body).fontFamily}`;
  pen.textAlign = 'center';
  pen.textBaseline = 'middle';
  pen.fillText(TEXT.pit.sign, 248, 95);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

const painted = (map: THREE.Texture): THREE.Material => new THREE.MeshStandardMaterial({ map, transparent: true, depthWrite: false, roughness: 0.7, emissive: '#ffffff', emissiveMap: map, emissiveIntensity: 0.22 });
const empty = new THREE.Texture();
keepWarm([painted(empty), new THREE.MeshBasicMaterial({ map: empty })]);

/** The pit lanes of a race: a painted lane at the edge of the road, and a sign with lamps over the place where the spare goes on. Nothing of it is solid. */
export class PitModel {
  readonly group = new THREE.Group();
  private readonly made: THREE.Material[];
  private readonly lamp = new THREE.MeshBasicMaterial({ color: LAMP.wait.clone(), toneMapped: false });
  private readonly pictures = [floorPicture(), signPicture()];

  constructor(track: Track, lanes: readonly PitLane[]) {
    const [floor, words] = this.pictures;
    const paint = painted(floor);
    const board = new THREE.MeshBasicMaterial({ map: words });
    this.made = [paint, board, this.lamp];
    for (const lane of lanes) {
      this.group.add(this.floor(track, lane, paint));
      this.gate(track, lane, board);
    }
  }

  private floor(track: Track, { samples, lane }: PitLane, paint: THREE.Material): THREE.Mesh {
    const across = 6;
    const [at, uv, index]: number[][] = [[], [], []];
    samples.forEach((p, i) => {
      for (let j = 0; j <= across; j++) {
        const o = lane + (j / across - 0.5) * PIT.wide;
        const [x, z] = [p.x - p.tz * o, p.z + p.tx * o];
        at.push(x, track.floorAt(x, p.y + 1, z) + 0.08, z);
        uv.push(j / across, i / (samples.length - 1));
        if (!i || !j) continue;
        const [a, b] = [i * (across + 1) + j, (i - 1) * (across + 1) + j];
        index.push(a, a - 1, b, b, a - 1, b - 1);
      }
    });
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(at, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    g.setIndex(index);
    g.computeVertexNormals();
    const mesh = new THREE.Mesh(g, paint);
    mesh.renderOrder = 1;
    mesh.receiveShadow = true;
    return mesh;
  }

  /** Puts a group beside the road, where +Z is the way that people drive and +X is away from the road. */
  private beside(p: PitLane['samples'][number], lane: number, build: (k: Kit) => void): THREE.Group {
    const g = new THREE.Group();
    const k = new Kit();
    build(k);
    g.add(k.build());
    g.position.set(p.x - p.tz * lane, p.y, p.z + p.tx * lane);
    g.rotation.y = Math.atan2(p.tx, p.tz);
    this.group.add(g);
    return g;
  }

  private gate(track: Track, { samples, lane }: PitLane, board: THREE.Material): void {
    const out = -Math.sign(lane);
    const pole = PIT.wide / 2 + 1;
    const at = (u: number): PitLane['samples'][number] => samples[Math.round(u * (samples.length - 1))];
    const gate = this.beside(at(PIT.fits), lane, (k) => {
      k.box([0.42, 8.4, 0.42], [out * pole, 2.5, 0], DARK, 'paint');
      k.box([PIT.wide + 1.4, 0.34, 0.34], [out * 0.5, 6.4, 0], DARK, 'paint');
      k.box([PIT.wide + 0.3, 1.75, 0.2], [0, 5.35, 0], DARK, 'paint');
      for (let i = 0; i < 6; i++) k.box([0.46, 0.3, 0.46], [out * pole, 0.15 + i * 0.6, 0], i % 2 ? PALE : ORANGE, 'paint', [0, 0, 0], 0.02);
    });
    const sign = new THREE.Mesh(new THREE.PlaneGeometry(PIT.wide + 0.1, 1.55), board);
    sign.position.set(0, 5.35, -0.115);
    sign.rotation.y = Math.PI;
    gate.add(sign);
    for (const x of [-1.5, -0.5, 0.5, 1.5]) {
      const lamp = new THREE.Mesh(new THREE.SphereGeometry(0.17, 12, 8), this.lamp);
      lamp.position.set(x, 6.4, -0.2);
      gate.add(lamp);
    }
    // Where there is ground beside the road, the crew has left its things there.
    for (const [u, build] of [
      [PIT.fits - 0.12, (k: Kit) => { for (let i = 0; i < 4; i++) k.cyl(0.52, 0.3, [out * (pole + 0.7), 0.15 + i * 0.31, 0], i % 2 ? '#3a3634' : '#242120', 'matte', [0, 0, 0], 16); }],
      [PIT.fits + 0.08, (k: Kit) => { k.box([0.8, 1, 1.5], [out * (pole + 0.7), 0.62, 0], '#c22a1c', 'paint'); for (const y of [0.4, 0.7, 0.98]) k.box([0.06, 0.05, 1.2], [out * (pole + 0.28), y, 0], PALE, 'metal'); }],
      [0, (k: Kit) => { k.box([0.2, 2.6, 0.2], [out * (pole - 0.2), 1.1, 0], DARK, 'paint').box([0.3, 0.9, 0.3], [out * (pole - 0.2), 2.1, 0], ORANGE, 'paint'); }],
    ] as [number, (k: Kit) => void][]) {
      const p = at(u);
      const o = lane + Math.sign(lane) * pole;
      if (Math.abs(track.heightAt(p.x - p.tz * o, p.z + p.tx * o) - p.y) < 0.8) this.beside(p, lane, build);
    }
  }

  /** Call this once per frame. `busy` says whether this player is being served. */
  tick(busy: boolean, t: number): void {
    this.lamp.color.copy(busy ? LAMP.go : LAMP.wait).multiplyScalar(busy ? 1 : 0.75 + 0.25 * Math.sin(t * 5));
  }

  dispose(): void {
    free(this.group);
    for (const t of [...this.made, ...this.pictures]) t.dispose();
  }
}
