import { faceUrl, keptFace, portraitOf } from './faces';
import { FACES, type Face } from './net/faces';
import { clean, CODE, LONGEST } from './net/wire';
import { TEXT } from './text';

const $ = <T extends HTMLElement>(q: string): T => document.querySelector<T>(q)!;

/** The name and the picture that friends see. Only this device keeps it, and nobody has to have one. The same box asks for the code of a party. */
export class Nameplate {
  name = clean(localStorage.getItem('name'));
  onName: (name: string) => void = () => {};
  face: Face = keptFace();
  onFace: (face: Face) => void = () => {};
  readonly box = $<HTMLInputElement>('#name');
  /** The name itself is the button that changes it: on the start screens, and in the settings. */
  private readonly buttons = document.querySelectorAll<HTMLElement>('#call, #who');
  private readonly wrong = $('#wrong');
  private from: Element | null = null;
  onCode: (code: string) => void = () => {};
  /** Whether the box is for a code at the moment. */
  code = false;

  constructor() {
    this.box.maxLength = LONGEST;
    for (const b of this.buttons) b.addEventListener('click', () => this.show());
    for (const face of FACES) {
      const b = document.createElement('button');
      b.type = 'button';
      b.dataset.face = face;
      b.ariaLabel = TEXT.faces[face];
      b.style.backgroundImage = `url("${faceUrl(face)}")`;
      b.addEventListener('click', () => this.wear(face));
      $('#faces').append(b);
    }
    $('#with').addEventListener('click', () => this.show(false, true));
    $('#badge form').addEventListener('submit', (e) => {
      e.preventDefault();
      this.done();
    });
    $('#badge').addEventListener('click', (e) => {
      if (e.target === e.currentTarget) this.close();
    });
    $('#badge .shut').addEventListener('click', () => this.close());
    this.box.addEventListener('input', () => (this.wrong.textContent = ''));
    $('#badge').addEventListener('keydown', (e) => {
      if (e.code !== 'Escape') return;
      // The settings listen to this key as well.
      e.stopPropagation();
      this.close();
    });
    this.write();
  }

  get open(): boolean {
    return document.body.classList.contains('naming');
  }

  private write(): void {
    for (const b of this.buttons) b.replaceChildren(portraitOf(this.face)!, this.name || TEXT.badge.name);
    for (const b of document.querySelectorAll<HTMLElement>('#faces button')) b.ariaPressed = String(b.dataset.face === this.face);
  }

  private wear(face: Face): void {
    if (face === this.face) return;
    this.face = face;
    localStorage.setItem('face', face);
    this.write();
    this.onFace(face);
  }

  /** The next picture, or the one before it. */
  turn(way: number): void {
    if (!this.code) this.wear(FACES[(FACES.indexOf(this.face) + way + FACES.length) % FACES.length]);
  }

  /** Puts one more sign behind the others, for a gamepad. Without one it takes the last one away. */
  type(sign: string | null): void {
    const { box } = this;
    if (sign === null) box.value = [...box.value].slice(0, -1).join('');
    else if (box.value.length < box.maxLength) box.value += sign;
    box.dispatchEvent(new Event('input'));
  }

  /** What the code can be made of so far. */
  get typed(): string {
    return this.box.value.toUpperCase().replace(/[^A-Z0-9]/g, '');
  }

  /** Takes what is in the box. A code only counts when it is a whole one. */
  done(): void {
    const { code, typed } = this;
    if (code && typed && !CODE.test(typed)) {
      this.wrong.textContent = TEXT.badge.badCode;
      return;
    }
    this.close();
    if (code && typed) this.onCode(typed);
  }

  /** With a gamepad the letters come from there, so the keyboard of a phone stays away. */
  show(pad = false, code = false): void {
    this.code = code;
    const label = code ? TEXT.badge.code : TEXT.badge.name;
    $('#badge').ariaLabel = $('#badge label').textContent = label;
    this.box.placeholder = code ? TEXT.badge.fromFriend : TEXT.badge.optional;
    this.box.maxLength = code ? 12 : LONGEST;
    this.box.autocapitalize = code ? 'characters' : 'words';
    this.box.setAttribute('autocomplete', code ? 'off' : 'nickname');
    this.wrong.textContent = '';
    $('#badge').classList.toggle('code', code);
    // The letters stay when somebody taps one of them, which puts the gamepad away.
    $('#badge').classList.toggle('spelling', pad);
    document.body.classList.add('naming');
    this.from = document.activeElement;
    this.box.value = code ? '' : this.name;
    this.box.readOnly = pad;
    // The keyboard of a phone would cover the pictures, so there it waits for a tap on the name.
    if (pad || code || !document.body.classList.contains('touch')) this.box.focus();
    else $('#faces [aria-pressed="true"]').focus();
  }

  /** Whatever is in the box is the name from now on. */
  close(): void {
    if (!this.open) return;
    document.body.classList.remove('naming');
    this.box.blur();
    // In the settings the keyboard goes on from where it was.
    if (this.from?.id === 'who') (this.from as HTMLElement).focus();
    if (this.code) return;
    const name = clean(this.box.value);
    if (name === this.name) return;
    this.name = name;
    if (name) localStorage.setItem('name', name);
    else localStorage.removeItem('name');
    this.write();
    this.onName(name);
  }
}
