import { clean, CODE, LONGEST } from './net/wire';

const $ = <T extends HTMLElement>(q: string): T => document.querySelector<T>(q)!;

/** The name that friends see. Only this device keeps it, and nobody has to have one. The same box asks for the code of a party. */
export class Nameplate {
  name = clean(localStorage.getItem('name'));
  onName: (name: string) => void = () => {};
  readonly box = $<HTMLInputElement>('#name');
  /** The name itself is the button that changes it: on the start screens, and in the settings. */
  private readonly buttons = document.querySelectorAll<HTMLElement>('#call, #who');
  private from: Element | null = null;
  onCode: (code: string) => void = () => {};
  /** Whether the box is for a code at the moment. */
  code = false;

  constructor() {
    this.box.maxLength = LONGEST;
    for (const b of this.buttons) b.addEventListener('click', () => this.show());
    $('#with').addEventListener('click', () => this.show(false, true));
    $('#badge form').addEventListener('submit', (e) => {
      e.preventDefault();
      this.done();
    });
    $('#badge').addEventListener('click', (e) => {
      if (e.target === e.currentTarget) this.close();
    });
    this.box.addEventListener('input', () => this.box.setCustomValidity(''));
    this.box.addEventListener('keydown', (e) => {
      if (e.code === 'Escape') this.close();
    });
    this.write();
  }

  get open(): boolean {
    return document.body.classList.contains('naming');
  }

  private write(): void {
    for (const b of this.buttons) b.textContent = this.name || 'Your name';
  }

  /** What the code can be made of so far. */
  get typed(): string {
    return this.box.value.toUpperCase().replace(/[^A-Z0-9]/g, '');
  }

  /** Takes what is in the box. A code only counts when it is a whole one. */
  done(): void {
    const { code, typed } = this;
    if (code && typed && !CODE.test(typed)) {
      this.box.setCustomValidity('A code has 3 to 12 letters or numbers');
      this.box.reportValidity();
      return;
    }
    this.close();
    if (code && typed) this.onCode(typed);
  }

  /** With a gamepad the letters come from there, so the keyboard of a phone stays away. */
  show(pad = false, code = false): void {
    this.code = code;
    const label = code ? 'Code of the party' : 'Your name';
    $('#badge').ariaLabel = $('#badge label').textContent = label;
    this.box.placeholder = code ? 'From a friend' : 'Optional';
    this.box.maxLength = code ? 12 : LONGEST;
    this.box.autocapitalize = code ? 'characters' : 'words';
    this.box.setAttribute('autocomplete', code ? 'off' : 'nickname');
    this.box.setCustomValidity('');
    $('#badge').classList.toggle('code', code);
    document.body.classList.add('naming');
    this.from = document.activeElement;
    this.box.value = code ? '' : this.name;
    this.box.readOnly = pad;
    this.box.focus();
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
