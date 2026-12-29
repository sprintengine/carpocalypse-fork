import type { Move } from './sim/moves';

/** What each special move looks like on its button and in the garage. */
export const SIGN: Record<Move, string> = {
  missile: 'M36 12c-7 0-12 3-16 9l-6 1-3 4 6 1 4 4 1 6 4-3 1-6c6-4 9-9 9-16zM16 32l-4 4',
  hop: 'M24 10l10 12h-6v7h-8v-7h-6zM19 33v4M24 33v5M29 33v4',
  fire: 'M25 9c2 6 9 10 9 18a10 10 0 0 1-20 0c0-4 2-7 4-9 1 3 2 4 4 4 1-4 0-8 3-13z',
  flip: 'M12 36h24v-4H12zM18 28V19h-6l12-10 12 10h-6v9z',
  oil: 'M24 8c5 8 8 12 8 16a8 8 0 0 1-16 0c0-4 3-8 8-16zM11 38c4-3 22-3 26 0',
  rockets: 'M10 29L23 16l7-3-3 7-13 13zM10 29l-2 6 6-2M20 39l13-13 7-3-3 7-13 13zM20 39l-2 6 6-2',
  glide: 'M24 12l4 6v8h-8v-8zM20 21C15 15 9 15 5 18c6 1 8 4 10 8l5-2M28 21c5-6 11-6 15-3-6 1-8 4-10 8l-5-2M20 31v6M24 31v10M28 31v6',
  ring: 'M25 13c1 4 6 7 6 13a7 7 0 0 1-14 0c0-3 1-5 3-6 1 2 1 3 2 3 1-3 1-6 3-10zM11 13a18 18 0 0 0 0 23M37 13a18 18 0 0 1 0 23',
  slam: 'M20 8h8v11h6L24 30 14 19h6zM9 37h30M11 32l-4-4M37 32l4-4',
  barrels: 'M15 14c0-4 18-4 18 0v20c0 4-18 4-18 0zM15 14c0 4 18 4 18 0M15 21c0 4 18 4 18 0M15 28c0 4 18 4 18 0',
};
/** The first line of an SVG picture in the style of the special moves. */
export const drawn = (path: string): string => `<svg viewBox="0 0 48 48" aria-hidden="true"><path d="${path}" /></svg>`;
