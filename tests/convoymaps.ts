import { MAPS } from '../src/sim/maps';
import type { MapData } from '../src/sim/maps/map';

/** Lets people play Convoy on its two maps. The maps do not name it themselves until it is ready for everybody. */
export function offerConvoy(): void {
  for (const map of [MAPS.snowpark, MAPS.stormcoast] as MapData[]) map.also = ['hardcore', 'convoy'];
}
