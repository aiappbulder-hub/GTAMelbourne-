// The season of the deciduous trees (elms, oaks, planes, locusts), from the real date in Melbourne (southern hemisphere):
// green Dec-Feb, gold / orange / red Mar-May, mostly bare Jun-Aug, fresh light green (with blossom on a few) Sep-Nov.
// Evergreens (eucalypts, palms) ignore it. `?season=summer|autumn|winter|spring` (or a month number 0-11, fractions ok) overrides
// the date for testing. Read by createTreeMaterial (js/tsl-materials.js) once when the material is built.

// Values at the start of each month, Jan..Dec, blended linearly between (and wrapping round the year)
//   autumn: how far the leaves have turned · loss: share of leaf cards dropped · fresh: new spring growth · blossom: spring blossom
const KEYS = {
  autumn: [0, 0.05, 0.35, 0.85, 1.0, 0.7, 0, 0, 0, 0, 0, 0],
  loss: [0, 0, 0.02, 0.12, 0.45, 0.8, 0.93, 0.9, 0.55, 0.1, 0, 0],
  fresh: [0.1, 0, 0, 0, 0, 0, 0, 0, 0.7, 1, 0.5, 0.1],
  blossom: [0, 0, 0, 0, 0, 0, 0, 0.2, 1, 0.5, 0, 0]
};
const NAMED = { summer: 0.5, autumn: 3.4, winter: 6.5, spring: 9.0 };

/** Fractional month (0 = 1 Jan .. 12) in Melbourne right now, or from the ?season= override */
function monthPosition(search, now) {
  const q = /[?&]season=([^&]+)/.exec(search || '');
  if (q) {
    const v = decodeURIComponent(q[1]).toLowerCase();
    if (v in NAMED) return NAMED[v];
    if (v === 'fall') return NAMED.autumn;
    if (Number.isFinite(+v)) return ((+v % 12) + 12) % 12;
  }
  try {
    const parts = new Intl.DateTimeFormat('en-AU', { timeZone: 'Australia/Melbourne', month: 'numeric', day: 'numeric', year: 'numeric' }).formatToParts(now);
    const get = (t) => +parts.find((p) => p.type === t).value;
    return get('month') - 1 + (get('day') - 1) / new Date(get('year'), get('month'), 0).getDate();
  } catch (e) {
    return now.getMonth() + (now.getDate() - 1) / 30;
  }
}

export function seasonAt(m) {
  const i = Math.floor(m) % 12, f = m - Math.floor(m);
  const at = (k) => KEYS[k][i] + (KEYS[k][(i + 1) % 12] - KEYS[k][i]) * f;
  const s = { month: m, autumn: at('autumn'), loss: at('loss'), fresh: at('fresh'), blossom: at('blossom') };
  s.name = s.loss > 0.6 ? 'winter' : s.autumn > 0.25 ? 'autumn' : s.fresh > 0.45 ? 'spring' : 'summer';
  return s;
}

export const SEASON = seasonAt(monthPosition(typeof location !== 'undefined' ? location.search : '', new Date()));
if (typeof window !== 'undefined') window.__season = SEASON;
