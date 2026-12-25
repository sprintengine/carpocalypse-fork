import { FACES, isFace, type Face } from './net/faces';

/** Each picture is a head on a round patch of one colour, with few and big shapes, because it is often only 30 pixels wide. */
const eyes = (y: number, dx: number, r: number, iris = '#17131c'): string =>
  [-1, 1].map((s) => `<circle cx="${50 + s * dx}" cy="${y}" r="${r}" fill="#fff"/><circle cx="${50 + s * (dx - r * 0.2)}" cy="${y}" r="${r * 0.55}" fill="${iris}"/>`).join('');
/** Two lids that come down towards the nose. */
const frown = (y: number, dx: number, w: number, colour: string): string =>
  [-1, 1].map((s) => `<path d="M${50 + s * (dx - w)} ${y + 5}L${50 + s * (dx + w)} ${y - 6}" stroke="${colour}" stroke-width="8"/>`).join('');
const DARK = '#17131c';
const DRAWN: Record<Face, [ground: string, head: string]> = {
  wolf: ['#3f7fd0', `<path fill="#6d7787" d="M18 12 38 28H62L82 12 86 52 66 80 50 92 34 80 14 52Z"/><path fill="#e9edf2" d="M14 52 38 56 50 66 62 56 86 52 66 80 50 92 34 80Z"/><path fill="${DARK}" d="M40 72H60L50 84Z"/>${eyes(47, 17, 8, '#e08a00')}${frown(38, 18, 10, '#4a5261')}`],
  skull: ['#c8332b', `<path fill="#f4ecdc" d="M50 12C24 12 13 30 14 48 15 60 22 64 28 67V84H72V67C78 64 85 60 86 48 87 30 76 12 50 12Z"/><circle cx="33" cy="48" r="11" fill="${DARK}"/><circle cx="67" cy="48" r="11" fill="${DARK}"/><path fill="${DARK}" d="M50 56 57 68H43Z"/><path stroke="${DARK}" stroke-width="4" d="M42 74V84M50 74V84M58 74V84"/>`],
  cat: ['#8e4fc4', `<path fill="#f59a2f" d="M16 14 38 27H62L84 14 87 56C84 78 68 88 50 88 32 88 16 78 13 56Z"/><path stroke="#b8620f" stroke-width="6" d="M50 26V38M38 28 40 37M62 28 60 37"/><ellipse cx="50" cy="71" rx="19" ry="13" fill="#fff"/><path fill="#e0507a" d="M43 62H57L50 70Z"/><path stroke="${DARK}" stroke-width="3.5" d="M50 70V75M41 76Q46 81 50 75 54 81 59 76"/>${eyes(51, 18, 9, '#2f8a3a')}`],
  robot: ['#e8a41c', `<path stroke="#39424e" stroke-width="6" d="M50 24V11"/><circle cx="50" cy="11" r="6" fill="#e23b2e"/><rect x="8" y="44" width="84" height="18" rx="6" fill="#39424e"/><rect x="17" y="23" width="66" height="62" rx="12" fill="#a9b7c4"/><rect x="24" y="35" width="52" height="22" rx="9" fill="${DARK}"/><circle cx="38" cy="46" r="7" fill="#45e0ff"/><circle cx="62" cy="46" r="7" fill="#45e0ff"/><path stroke="${DARK}" stroke-width="5" d="M32 71H68M41 66V76M50 66V76M59 66V76"/>`],
  croc: ['#f0cf45', `<path fill="#4c9a3a" d="M22 34C20 18 40 16 42 30H58C60 16 80 18 78 34L84 66C84 84 68 90 50 90 32 90 16 84 16 66Z"/>${eyes(32, 18, 9, '#7a1d10')}<path fill="#2f6a26" d="M36 56a4 4 0 1 0 8 0ZM56 56a4 4 0 1 0 8 0Z"/><path fill="${DARK}" d="M19 68H81C79 82 66 85 50 85 34 85 21 82 19 68Z"/><path fill="#fff" d="M22 68H34L28 77ZM36 68H48L42 77ZM52 68H64L58 77ZM66 68H78L72 77Z"/>`],
  bull: ['#2f9c8a', `<path fill="#f4ecdc" d="M28 36C10 38 4 24 8 10 14 22 22 24 34 24ZM72 36C90 38 96 24 92 10 86 22 78 24 66 24Z"/><path fill="#7a3b22" d="M28 26C40 18 60 18 72 26L76 52 66 74H34L24 52Z"/><ellipse cx="50" cy="75" rx="23" ry="16" fill="#e8b08a"/><circle cx="41" cy="73" r="4.5" fill="${DARK}"/><circle cx="59" cy="73" r="4.5" fill="${DARK}"/><path stroke="#ffd21f" stroke-width="5" d="M42 82a8 8 0 0 0 16 0"/>${eyes(46, 14, 8)}${frown(37, 15, 10, '#4a200f')}`],
  ghost: ['#5a3f9e', `<path fill="#f3f1ff" d="M50 10C28 10 20 28 20 48V88L32 79 41 89 50 79 59 89 68 79 80 88V48C80 28 72 10 50 10Z"/><ellipse cx="38" cy="43" rx="8" ry="11" fill="${DARK}"/><ellipse cx="62" cy="43" rx="8" ry="11" fill="${DARK}"/><ellipse cx="50" cy="65" rx="9" ry="7" fill="${DARK}"/>`],
  shark: ['#ff8a3c', `<path fill="#5f7f9c" d="M50 4 62 24C78 30 86 46 86 62 86 80 70 90 50 90 30 90 14 80 14 62 14 46 22 30 38 24Z"/><path fill="#eef4f8" d="M18 62C30 54 70 54 82 62 82 78 68 86 50 86 32 86 18 78 18 62Z"/><path fill="#8c1d1d" d="M25 65H75C73 78 62 81 50 81 38 81 27 78 25 65Z"/><path fill="#fff" d="M26 65H38L32 74ZM38 65H50L44 74ZM50 65H62L56 74ZM62 65H74L68 74Z"/>${eyes(45, 19, 7)}${frown(37, 19, 9, '#3d5870')}`],
  pilot: ['#6aa84a', `<circle cx="50" cy="52" r="38" fill="#7a4a26"/><path fill="#f2c49a" d="M26 50H74V64C74 78 62 86 50 86 38 86 26 78 26 64Z"/><path stroke="${DARK}" stroke-width="7" d="M13 46H87"/><circle cx="34" cy="46" r="15" fill="#d9dde2"/><circle cx="66" cy="46" r="15" fill="#d9dde2"/><circle cx="34" cy="46" r="10" fill="#2a6f9c"/><circle cx="66" cy="46" r="10" fill="#2a6f9c"/><path stroke="#bfeaff" stroke-width="4" d="M29 45 35 39M61 45 67 39"/><path fill="#fff" stroke="${DARK}" stroke-width="3.5" d="M37 69H63C61 79 39 79 37 69Z"/>`],
  frog: ['#d94f8a', `<path fill="#7ed04a" d="M14 32C14 12 40 10 43 26H57C60 10 86 12 86 32 92 44 92 54 88 62 82 80 66 86 50 86 34 86 18 80 12 62 8 54 8 44 14 32Z"/>${eyes(30, 21, 11)}<path stroke="#2c6b1c" stroke-width="5" d="M22 58C34 72 66 72 78 58"/><circle cx="44" cy="50" r="2.5" fill="#2c6b1c"/><circle cx="56" cy="50" r="2.5" fill="#2c6b1c"/>`],
  fox: ['#2d8fb8', `<path fill="#e5601f" d="M14 8 38 28H62L86 8 90 48 50 92 10 48Z"/><path fill="#fff" d="M10 48 36 52 50 68 64 52 90 48 50 92Z"/><path fill="${DARK}" d="M40 79H60L50 92ZM18 17 31 28 18 36ZM82 17 69 28 82 36Z"/>${eyes(45, 18, 7)}`],
  panda: ['#e2b93b', `<circle cx="22" cy="24" r="14" fill="${DARK}"/><circle cx="78" cy="24" r="14" fill="${DARK}"/><ellipse cx="50" cy="54" rx="39" ry="36" fill="#fff"/><ellipse cx="33" cy="50" rx="11" ry="14" transform="rotate(25 33 50)" fill="${DARK}"/><ellipse cx="67" cy="50" rx="11" ry="14" transform="rotate(-25 67 50)" fill="${DARK}"/><circle cx="35" cy="48" r="4.5" fill="#fff"/><circle cx="65" cy="48" r="4.5" fill="#fff"/><ellipse cx="50" cy="65" rx="7" ry="5" fill="${DARK}"/><path stroke="${DARK}" stroke-width="3.5" d="M40 75Q50 82 60 75"/>`],
};

const made = new Map<Face, string>();
/** The address of a picture. The corners outside the round patch are clear. */
export function faceUrl(face: Face): string {
  let url = made.get(face);
  if (!url) {
    const [ground, head] = DRAWN[face];
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100" width="128" height="128"><clipPath id="c"><circle cx="50" cy="50" r="50"/></clipPath><g clip-path="url(#c)" fill="none" stroke-linecap="round" stroke-linejoin="round"><rect width="100" height="100" fill="${ground}"/><g transform="translate(9 10) scale(.82)">${head}</g></g></svg>`;
    made.set(face, (url = `data:image/svg+xml,${encodeURIComponent(svg)}`));
  }
  return url;
}

/** A small round picture beside a name, or null for a bot. The name says who it is, so the picture has no words of its own. */
export function portraitOf(face: string | null | undefined): HTMLImageElement | null {
  if (!isFace(face)) return null;
  const img = document.createElement('img');
  img.className = 'face';
  img.alt = '';
  img.draggable = false;
  img.src = faceUrl(face);
  return img;
}

/** The picture of this player. Only their own device keeps it. Somebody new gets one by chance, so that everybody has one. */
export function keptFace(): Face {
  const kept = localStorage.getItem('face');
  if (isFace(kept)) return kept;
  const face = FACES[Math.floor(Math.random() * FACES.length)];
  localStorage.setItem('face', face);
  return face;
}
