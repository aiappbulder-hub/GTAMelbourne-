// js/story/rat.js: the main story of docs/story/SCRIPT_2026.md, "who is the rat?", one file a part (rat1.js to rat9.js).
// It is the game's story: on for everybody, on a save of its own (?rat=N starts at part N). The old story, "The Ferryman", is only
// there with ?old in the address (the last row of the Menu), and in Kids mode neither is.
import { kidsMode } from '../kids-mode.js';
import * as r1 from './rat1.js';
import * as r2 from './rat2.js';
import * as r3 from './rat3.js';
import * as r4 from './rat4.js';
import * as r5 from './rat5.js';
import * as r6 from './rat6.js';
import * as r7 from './rat7.js';
import * as r8 from './rat8.js';
import * as r9 from './rat9.js';

const parts = [r1, r2, r3, r4, r5, r6, r7, r8, r9];
const q = typeof location === 'undefined' ? null : new URLSearchParams(location.search);
export const RAT = !!q && (q.has('rat') || !(q.has('old') || kidsMode()));
export const RAT_JOBS = parts.flatMap((p) => p.JOBS);
export const RAT_PLACES = Object.assign({}, ...parts.map((p) => p.PLACES));
export const RAT_ROUTES = Object.assign({}, ...parts.map((p) => p.ROUTES));
// who plays whom in it (js/people.js): Marsh is a man in police uniform here
export const RAT_CAST = { Vince: 'Male_Adult_03', Marsh: 'ara:sgt', Snake: 'Male_Adult_17', Nan: 'Business_Female_02' };
