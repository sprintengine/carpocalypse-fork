/** The paint and clothes of each racer. The first few are the colours in the concept art. */
export const LIVERIES: { paint: string; trim: string; shirt: string; /** What the bodywork is painted with. People have bare steel. */ body?: string }[] = [
  { paint: '#ff7a12', trim: '#ffffff', shirt: '#d8262c' }, { paint: '#ffc414', trim: '#26282c', shirt: '#d8262c' },
  { paint: '#12a5a8', trim: '#ff7a12', shirt: '#ffc414' }, { paint: '#e0262b', trim: '#ffffff', shirt: '#2f6fe0' },
  { paint: '#2f74ea', trim: '#ffffff', shirt: '#ff7a12' }, { paint: '#7ac22a', trim: '#26282c', shirt: '#7a3fd0' },
  { paint: '#f04f9a', trim: '#ffffff', shirt: '#12a5a8' }, { paint: '#8445d8', trim: '#ffc414', shirt: '#7ac22a' },
  { paint: '#f4f1e8', trim: '#e0262b', shirt: '#e0262b' }, { paint: '#33c4ea', trim: '#26282c', shirt: '#ffc414' },
  // These come out only when more than ten people race.
  { paint: '#2b2d33', trim: '#ffc414', shirt: '#ffc414' }, { paint: '#8a1538', trim: '#f4f1e8', shirt: '#33c4ea' },
  { paint: '#1d3b8f', trim: '#ffc414', shirt: '#f04f9a' }, { paint: '#0f6b3a', trim: '#ffffff', shirt: '#ff7a12' },
  { paint: '#8b5a2b', trim: '#f4f1e8', shirt: '#7ac22a' }, { paint: '#c9b6f2', trim: '#8445d8', shirt: '#2f74ea' },
  { paint: '#ffb08a', trim: '#8a1538', shirt: '#12a5a8' }, { paint: '#8f98a3', trim: '#e0262b', shirt: '#e0262b' },
  { paint: '#a8f0c8', trim: '#0f6b3a', shirt: '#8445d8' }, { paint: '#6b7a1e', trim: '#ffc414', shirt: '#ff7a12' },
  // The two teams of capture the flag. The one is light and the other dark, for people who see no colours.
  { paint: '#2478ff', trim: '#ffffff', shirt: '#2478ff' }, { paint: '#b13cff', trim: '#17131c', shirt: '#b13cff' },
  // The bots, in the order of `CAST`. The furious ones are red and black, the calm ones blue and green, and the rest yellow, gold
  // and grey. None of the greens is bright, because that is what infected vehicles look like.
  { paint: '#f2c21a', trim: '#26282c', shirt: '#6f747c', body: '#b08f1e' }, { paint: '#c99a2e', trim: '#26282c', shirt: '#3a3634', body: '#8a6a22' },
  { paint: '#a3160f', trim: '#141212', shirt: '#141212', body: '#7a1410' }, { paint: '#d0201a', trim: '#141212', shirt: '#2a0d0b', body: '#2a2222' },
  { paint: '#e01c12', trim: '#1a1717', shirt: '#e01c12', body: '#241d1d' }, { paint: '#7d0f0c', trim: '#141212', shirt: '#141212', body: '#6e0f0c' },
  { paint: '#e0142a', trim: '#141212', shirt: '#141212', body: '#9c0f1c' }, { paint: '#1f1d21', trim: '#8b8580', shirt: '#1f1d21', body: '#1a191c' },
  { paint: '#2f74ea', trim: '#ffffff', shirt: '#9cc4f5', body: '#2a559f' }, { paint: '#7fb8e6', trim: '#1d3b8f', shirt: '#1d3b8f', body: '#5c8fb8' },
  { paint: '#e8321e', trim: '#141212', shirt: '#141212', body: '#8f1a12' }, { paint: '#ff3a1c', trim: '#241816', shirt: '#7d0f0c', body: '#231c1b' },
  { paint: '#0f6b3a', trim: '#f4f1e8', shirt: '#c8dccb', body: '#1d5a38' }, { paint: '#6f747c', trim: '#f2c21a', shirt: '#26282c', body: '#55595f' },
  { paint: '#1f8f8a', trim: '#ffffff', shirt: '#ffffff', body: '#1c6a68' }, { paint: '#1d3b8f', trim: '#7fb8e6', shirt: '#7fb8e6', body: '#233f80' },
  { paint: '#b8121e', trim: '#1a1717', shirt: '#1a1717', body: '#7c0f16' }, { paint: '#e0a81c', trim: '#6f747c', shirt: '#6f747c', body: '#a67a18' },
  { paint: '#c41c3a', trim: '#2b1012', shirt: '#d0201a', body: '#26191a' }, { paint: '#4f7d5c', trim: '#f4f1e8', shirt: '#2f74ea', body: '#4a6f55' },
  // The four teams of a convoy, in the order of `CREWS`. Their bodywork is painted as well, so that people know a teammate from afar.
  { paint: '#ffd21f', trim: '#26282c', shirt: '#ffd21f', body: '#c79a10' }, { paint: '#ff2e4d', trim: '#ffffff', shirt: '#ff2e4d', body: '#b81f38' },
  { paint: '#6fe3ff', trim: '#1d3b8f', shirt: '#6fe3ff', body: '#4fb2cc' }, { paint: '#7a2cff', trim: '#ffffff', shirt: '#7a2cff', body: '#4d1fa6' },
];
export const livery = (i: number): (typeof LIVERIES)[number] => LIVERIES[i % LIVERIES.length];
export type Livery = (typeof LIVERIES)[number];
/** The colour of the stripes on a vehicle. They must stand out from dark armour, so black paint gives way to its trim. */
export const markOf = (look: Livery): string => (look.paint === '#2b2d33' ? look.trim : look.paint);
/** Dark, scorched steel, or the paint of a bot. */
export const bodyOf = (look: Livery): string => look.body ?? '#6c6d70';
