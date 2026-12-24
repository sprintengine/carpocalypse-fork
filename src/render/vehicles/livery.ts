/** The paint and clothes of each racer. The first few are the colours in the concept art. */
export const LIVERIES: { paint: string; trim: string; shirt: string }[] = [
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
];
export const livery = (i: number): (typeof LIVERIES)[number] => LIVERIES[i % LIVERIES.length];
export type Livery = (typeof LIVERIES)[number];
/** The colour of the stripes on a vehicle. They must stand out from dark armour, so black paint gives way to its trim. */
export const markOf = (look: Livery): string => (look.paint === '#2b2d33' ? look.trim : look.paint);
