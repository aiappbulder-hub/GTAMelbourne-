// Player options kept in localStorage (every access in try/catch): police on/off and which sound layers play.
// Police is ON by default (?police=0 turns it off for the page). The radio (js/music.js) is not covered here.
const PREFIX = 'gta-melbourne3d-opt-';
const DEFAULTS = {
  police: true,
  engine: true,     // your own vehicle's engine
  ambience: false,  // wind, other traffic's engines, crossing ticks, bike packs: the continuous city drone
  voices: false,    // overheard pedestrian chatter and passers-by remarks (story dialogue is not affected)
  sirens: true,     // siren sounds (only exist while police are on)
  street: true,     // the recorded street: distant traffic and tram bells, quiet (js/real-sounds.js)
  footsteps: true,
  horns: true,      // horns and crashes
  kidsMode: false, // no swearing, no Little G, a card that goes straight to the kangaroos (js/kids-mode.js)
  firstPerson: false, // on foot: seen from the eyes (V), as in a first-person shooter (js/gun-aim.js, js/viewmodel.js)
  storyChoices: false, // the story asks what to answer; off, it plays on by itself with the first answer (js/missions.js openChoice)
  computerVoice: false, // the browser's own speech for lines nobody has recorded; off, they are subtitles only (js/voice-manager.js, js/police.js)
  roadLine: true, // the racing line on the road to the waypoint (js/road-line.js)
  classicHandling: false, // the old driving model instead of Highvale's (js/highvale-handling.js, js/controllers.js updateCar)
  highvaleLook: true, // Highvale look (the owner's Highvale): its film grade, contact shading, sun glare, haze and clearcoat paint. Off = Classic (js/post-processing.js, js/lighting.js)
  skylineLook: true // Skyline Run's image look while driving a car: speed blur, streak bloom, grade, vignette (js/post-processing.js)
};
// number options: [default, min, max]
const NUMBERS = {
  aimSens: [0.0022, 0.0004, 0.006] // mouse aim sensitivity, radians per pixel (js/gameplay.js)
};
// string options: [default, allowed values]
const STRINGS = {
  weather: ['live', ['live', 'realtime', 'cycle', 'midnight', 'dawn', 'midday', 'overcast', 'golden-drizzle', 'sunset-rain', 'dusk', 'thunderstorm']]
};
const listeners = new Set();
const cache = {};
let urlPolice = null;
try { const q = new URLSearchParams(location.search).get('police'); if (q !== null) urlPolice = q !== '0'; } catch (e) { /* no url */ }

let ASK = false; // (?choices: for checks)
try { ASK = new URLSearchParams(location.search).has('choices'); } catch (e) { /* no url */ }

function load(key) {
  try { const v = localStorage.getItem(PREFIX + key); if (v === '1') return true; if (v === '0') return false; } catch (e) { /* storage blocked */ }
  return DEFAULTS[key];
}
export const settings = {
  keys: Object.keys(DEFAULTS),
  get(key) {
    if (key === 'police' && urlPolice !== null) return urlPolice;
    if (key === 'storyChoices' && ASK) return true;
    if (!(key in cache)) cache[key] = load(key);
    return cache[key];
  },
  set(key, value) {
    cache[key] = !!value;
    if (key === 'police') urlPolice = null;
    try { localStorage.setItem(PREFIX + key, value ? '1' : '0'); } catch (e) { /* storage blocked */ }
    for (const fn of listeners) { try { fn(key, !!value); } catch (e) { console.error(e); } }
  },
  /** A number option, within its range (its default when unset or unreadable) */
  num(key) {
    if (!(key in cache)) {
      const [d, lo, hi] = NUMBERS[key];
      let v = d;
      try { const r = parseFloat(localStorage.getItem(PREFIX + key)); if (Number.isFinite(r)) v = Math.min(hi, Math.max(lo, r)); } catch (e) { /* storage blocked */ }
      cache[key] = v;
    }
    return cache[key];
  },
  setNum(key, value) {
    const [, lo, hi] = NUMBERS[key];
    const v = Math.min(hi, Math.max(lo, +value || NUMBERS[key][0]));
    cache[key] = v;
    try { localStorage.setItem(PREFIX + key, String(v)); } catch (e) { /* storage blocked */ }
    for (const fn of listeners) { try { fn(key, v); } catch (e) { console.error(e); } }
  },
  /** A string option (the weather preset): its default when unset or not an allowed value */
  str(key) {
    if (!(key in cache)) {
      const [d, ok] = STRINGS[key];
      let v = d;
      try { const r = localStorage.getItem(PREFIX + key); if (ok.includes(r)) v = r; } catch (e) { /* storage blocked */ }
      cache[key] = v;
    }
    return cache[key];
  },
  setStr(key, value) {
    const [d, ok] = STRINGS[key];
    const v = ok.includes(value) ? value : d;
    cache[key] = v;
    try { localStorage.setItem(PREFIX + key, v); } catch (e) { /* storage blocked */ }
    for (const fn of listeners) { try { fn(key, v); } catch (e) { console.error(e); } }
  },
  numRange(key) { return NUMBERS[key]; },
  toggle(key) { this.set(key, !this.get(key)); return this.get(key); },
  onChange(fn) { listeners.add(fn); return () => listeners.delete(fn); }
};
