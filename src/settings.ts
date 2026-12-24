import { choose, chosen, LEVELS, type Level } from './render/level';

const TEXT: Record<Level | 'auto', [name: string, about: string]> = {
  auto: ['Auto', 'Picks what suits this device'],
  low: ['Low', 'For old phones'],
  medium: ['Medium', 'For phones'],
  high: ['High', 'For computers'],
  ultra: ['Ultra', 'For fast graphics cards'],
};

/** The panel with the settings. The start screens have a button that opens it. */
export class Settings {
  private readonly panel = document.querySelector<HTMLElement>('#settings')!;
  private readonly gear = document.querySelector<HTMLElement>('#gear')!;

  /** `auto` is what the game picks by itself. */
  constructor(auto: Level) {
    const list = this.panel.querySelector('.levels')!;
    const kept = chosen() ?? 'auto';
    for (const level of ['auto', ...LEVELS] as const) {
      const b = document.createElement('button');
      const [name, about] = TEXT[level];
      const small = document.createElement('small');
      small.textContent = level === 'auto' ? `${about}: ${TEXT[auto][0].toLowerCase()}` : about;
      b.append(name, small);
      b.ariaPressed = String(level === kept);
      b.addEventListener('click', () => {
        if (level === kept) return;
        choose(level === 'auto' ? null : level);
        // Nearly everything is built for one setting, so the game starts again, with this panel open.
        sessionStorage.setItem('settings', 'open');
        location.reload();
      });
      list.append(b);
    }
    this.gear.addEventListener('click', () => this.show(true));
    this.panel.querySelector('#close')!.addEventListener('click', () => this.show(false));
    this.panel.addEventListener('click', (e) => {
      if (e.target === this.panel) this.show(false);
    });
    addEventListener('keydown', (e) => {
      if (e.code === 'Escape' && this.open) this.show(false);
    });
    if (sessionStorage.getItem('settings')) this.show(true);
    sessionStorage.removeItem('settings');
  }

  get open(): boolean {
    return document.body.classList.contains('settings');
  }

  private show(on: boolean): void {
    document.body.classList.toggle('settings', on);
    if (on) this.panel.querySelector<HTMLElement>('[aria-pressed="true"]')?.focus();
    else this.gear.focus();
  }
}
