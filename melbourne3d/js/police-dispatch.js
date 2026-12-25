// What the police send at each star level, as data in one place (after Leonida's systems/police/dispatch.ts + config.ts,
// MIT, Copyright (c) 2026 BridgeMind; see CREDITS.md). Everything that sends police reads it through dispatchFor():
//   cars        pursuit cars chasing you (js/wanted.js)
//   crews       cars whose two officers may be out on foot at once (js/police.js)
//   roadblocks  roadblocks at a time (js/roadblock.js), officersPerBlock officers at each
//   heli        police helicopters (js/police-heli.js; at four stars its SWAT team ropes down, js/swat.js)
import { QUALITY, IS_MOBILE } from './quality.js';

//                 stars:  0                                1                                2                                3                                4                                5
export const DISPATCH = [
  { cars: 0, crews: 0, roadblocks: 0, heli: 0 },
  { cars: 1, crews: 0, roadblocks: 0, heli: 0 },
  { cars: 2, crews: 2, roadblocks: 0, heli: 0 },
  { cars: 3, crews: 2, roadblocks: 1, heli: 1 },
  { cars: 4, crews: 2, roadblocks: 1, heli: 1 },
  { cars: 4, crews: 2, roadblocks: 2, heli: 1 }
];

/** The table's row for `stars`, capped by the quality tier: two roadblocks only on High (not on a phone), one officer a
 *  block on Low or a phone. The helicopter comes at every tier, phones included (js/police-heli.js is a few draw calls). */
export function dispatchFor(stars, quality = QUALITY, mobile = IS_MOBILE) {
  const row = DISPATCH[Math.max(0, Math.min(5, stars | 0))];
  const lite = quality === 'low' || mobile;
  return {
    cars: row.cars,
    crews: row.crews,
    roadblocks: quality === 'high' && !mobile ? row.roadblocks : Math.min(1, row.roadblocks),
    officersPerBlock: lite ? 1 : 2,
    heli: row.heli
  };
}
