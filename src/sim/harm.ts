/** What a crash does: nothing but what the rules say, dents and lost parts that are only for the eye, or those and a weaker engine and bent wheels as well. */
export type Harm = 'off' | 'looks' | 'full';
export const HARMS: readonly Harm[] = ['off', 'looks', 'full'];
export const isHarm = (h: unknown): h is Harm => HARMS.includes(h as Harm);
