import type { Harm } from './sim/harm';

/** How much crashes do to vehicles, as this player wants it. It counts for races against bots, and online for what is shown. */
const KEY = 'damage';
export const HARMS: readonly Harm[] = ['off', 'looks', 'full'];
export const keptHarm = (): Harm => HARMS.find((h) => h === localStorage.getItem(KEY)) ?? 'looks';
export const keepHarm = (h: Harm): void => localStorage.setItem(KEY, h);

/** Whether riders bleed and come apart. */
export const keptBlood = (): boolean => localStorage.getItem('blood') !== 'off';
export const keepBlood = (on: boolean): void => localStorage.setItem('blood', on ? 'on' : 'off');
