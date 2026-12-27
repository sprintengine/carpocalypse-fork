import type { MapData } from './maps/map';

/** A round piece of a roof over a road, seen from above. */
export interface Roof { x: number; z: number; r: number }

/** Whether a roof that is only drawn hides the sky here, so that nothing can fall down on the road. */
export const roofed = ({ roofs }: MapData, x: number, z: number): boolean => !!roofs?.some((o) => Math.hypot(o.x - x, o.z - z) < o.r);
