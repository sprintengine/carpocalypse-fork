import { HARMS, type Harm } from './sim/harm';

/** How much crashes do to vehicles, as this player wants it. Online the party has one rule for everybody, and this only says whether dents are shown. */
const KEY = 'damage';
export const keptHarm = (): Harm => HARMS.find((h) => h === localStorage.getItem(KEY)) ?? 'looks';
export const keepHarm = (h: Harm): void => localStorage.setItem(KEY, h);

/** Whether riders bleed and come apart. */
export const keptBlood = (): boolean => localStorage.getItem('blood') !== 'off';
export const keepBlood = (on: boolean): void => localStorage.setItem('blood', on ? 'on' : 'off');
