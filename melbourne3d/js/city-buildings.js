// Melbourne's surveyed buildings (NYB1 data, js/melbourne-building-geodata.js), less those that would stand through a
// freeway's open deck, on its road or in its cutting (js/freeway-footprint.js): within 1.5 m of a way's edge (its barrier
// and a margin) a building is kept only under a viaduct, with its roof 0.5 m clear of the deck's underside.
import { polygonFreewayClearance } from './freeway-footprint.js';
const { REAL_BUILDINGS: ALL } = await import('./melbourne-building-geodata.js');
// Crown Melbourne: OSM gives the whole casino block the hotel tower's height (162 m); the podium is about 26 m, and
// js/crown-complex.js builds the tower and the facades on it
for (const b of ALL) if (b.height > 100 && Math.abs(b.cx + 925.3) < 4 && Math.abs(b.cz - 598.1) < 4) b.height = 26;
export const REAL_BUILDINGS = ALL.filter((b) => !b.polygons.some((p) => polygonFreewayClearance(p.outer, 1.5) < b.height + 0.5));
