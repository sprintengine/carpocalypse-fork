/** The two things whose volume people can set: the music, and everything else. */
export type Part = 'music' | 'sounds';
/** Where both sliders stand until somebody moves them. The music is clearly louder than the engine then, and both can still go up. */
export const USUAL = 85;

/** Where a slider stands, from 0 to 100, whatever the browser has kept. */
export function volumeFrom(kept: string | null): number {
  const n = kept?.trim() ? Number(kept) : NaN;
  return n >= 0 && n <= 100 ? n : USUAL;
}
export const keptVolume = (part: Part): number => volumeFrom(localStorage.getItem(`volume-${part}`));
export const keepVolume = (part: Part, volume: number): void => localStorage.setItem(`volume-${part}`, String(volume));

/** Ears hear steps like these as even ones, so the middle of a slider sounds like half as loud. */
export const gainOf = (volume: number): number => (volume / 100) ** 2;
