import { clean, LONGEST } from './net/wire';

const $ = <T extends HTMLElement>(q: string): T => document.querySelector<T>(q)!;

/** The name that friends see. Only this device keeps it, and nobody has to have one. */
export class Nameplate {
  name = clean(localStorage.getItem('name'));
  onName: (name: string) => void = () => {};
  readonly box = $<HTMLInputElement>('#name');
  private readonly button = $('#call');

  constructor() {
    this.box.maxLength = LONGEST;
    this.button.addEventListener('click', () => this.show());
    $('#badge form').addEventListener('submit', (e) => {
      e.preventDefault();
      this.close();
    });
    $('#badge').addEventListener('click', (e) => {
      if (e.target === e.currentTarget) this.close();
    });
    this.box.addEventListener('keydown', (e) => {
      if (e.code === 'Escape') this.close();
    });
    this.write();
  }

  get open(): boolean {
    return document.body.classList.contains('naming');
  }

  private write(): void {
    this.button.textContent = this.name || 'Your name';
  }

  /** With a gamepad the letters come from there, so the keyboard of a phone stays away. */
  show(pad = false): void {
    document.body.classList.add('naming');
    this.box.value = this.name;
    this.box.readOnly = pad;
    this.box.focus();
  }

  /** Whatever is in the box is the name from now on. */
  close(): void {
    if (!this.open) return;
    document.body.classList.remove('naming');
    this.box.blur();
    const name = clean(this.box.value);
    if (name === this.name) return;
    this.name = name;
    if (name) localStorage.setItem('name', name);
    else localStorage.removeItem('name');
    this.write();
    this.onName(name);
  }
}
