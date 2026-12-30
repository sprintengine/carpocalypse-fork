import type { Frame } from '../../sim/gear';
import { hellhound } from './hellhound';
import type { Ride } from './ride';
import { superbike } from './superbike';
import { warhog } from './warhog';

/** The bikes that only look different. */
export type RideName = Exclude<Frame, 'chopper' | 'black'>;
export const RIDES: Record<RideName, Ride> = { superbike, warhog, hellhound };
export const rideOf = (frame?: Frame): RideName | undefined => (frame === 'chopper' || frame === 'black' ? undefined : frame);
