import * as THREE from 'three/webgpu';
import { Q } from './quality.js';
import { cityUniforms } from './tsl-materials.js';
import { settings } from './settings.js';
import { TIME_PRESETS, WEATHER, FOG_GREY } from './lighting.js';
import { createLiveWeather } from './live-weather.js';

// Weather presets: a time of day, cloud, fog, rain and road wetness chosen together, selectable in the Graphics menu
// and with `__city.weather.set(name)`. "Real time" (the default) leaves the existing time-of-day buttons and weather
// alone and costs nothing (update() is never called: js/lighting.js only calls it while a preset is selected).
// Each preset is composed from the lighting system's TIME_PRESETS (sun, sky, hemisphere light) and a WEATHER-style
// overlay (how much sun gets through, cloud, fog), then drives LightingSystem.applyState; a change cross-fades over FADE s.
// "Live Melbourne" (the default; js/live-weather.js) is one more dynamic preset: the real current weather from Open-Meteo laid over
// whatever time of day is showing (it never changes the time); with no data (offline) it behaves as Real time.
// Colour values in the `tweak` entries (dawn, dusk, storm) are first-pass numbers pending art-director review.

const FADE = 12;         // seconds of cross-fade between presets
const HOLD = 60;         // seconds per preset in Cycle (the fade is the last FADE s of it)
const CLEAR = WEATHER.clear;

const v3 = (x, y, z) => new THREE.Vector3(x, y, z).normalize();

export const PRESETS = {
  midnight: { name: 'Midnight', time: 'midnight', wx: CLEAR, wet: 0.3, rain: 0 },
  dawn: {
    name: 'Dawn', time: 'twilight', wx: { ...CLEAR, fog: 1.4, grey: 0.15 }, wet: 0.35, rain: 0,
    tweak: { sunDir: v3(0.58, 0.26, -0.77), sunColor: 0xffb48a, sunIntensity: 2.6, skyHorizon: 0xe9ac98, skyTop: 0x1f3a6e, fogColor: 0x8a8398, nightFactor: 0.18, skyExposure: 0.12, interiorGlow: 0.9 }
  },
  // the story's last job (js/finale.js; not on the menu): the sun just up in the north-east, warm and low on their faces
  'first-light': {
    name: 'First light', time: 'twilight', wx: { ...CLEAR, fog: 0.8 }, wet: 0.2, rain: 0,
    tweak: { sunDir: v3(0.45, 0.2, -0.87), sunColor: 0xff8c3e, sunIntensity: 6, skyHorizon: 0xffb27a, skyTop: 0x3a5590, fogColor: 0xd9a58c, nightFactor: 0.04, skyExposure: 0.14, interiorGlow: 0.7 }
  },
  midday: { name: 'Midday', time: 'midday', wx: CLEAR, wet: 0.05, rain: 0 },
  overcast: { name: 'Overcast', time: 'midday', wx: WEATHER.overcast, wet: 0.25, rain: 0 },
  'golden-drizzle': {
    name: 'Golden drizzle', time: 'golden', wet: 0.75, rain: 0.3,
    wx: { sun: 0.45, hemi: 0.9, cloud: 0.75, density: 0.7, fog: 1.7, grey: 0.35, env: 0.85 }
  },
  'sunset-rain': {
    name: 'Sunset rain', time: 'twilight', wet: 0.9, rain: 0.75,
    wx: { sun: 0.3, hemi: 0.85, cloud: 0.95, density: 0.9, fog: 2.2, grey: 0.5, env: 0.75 }
  },
  dusk: {
    name: 'Dusk', time: 'twilight', wx: CLEAR, wet: 0.3, rain: 0,
    tweak: { sunDir: v3(-0.6, 0.12, -0.79), sunIntensity: 1.6, skyHorizon: 0x6a4a6c, skyTop: 0x0a1634, fogColor: 0x2a3048, nightFactor: 0.55, skyExposure: 0.08, interiorGlow: 1.4, hemiIntensity: 0.78 }
  },
  thunderstorm: {
    name: 'Thunderstorm', time: 'twilight', wet: 1, rain: 1, lightning: true,
    wx: { sun: 0.06, hemi: 0.6, cloud: 1, density: 1, fog: 3.4, grey: 0.85, env: 0.55 },
    tweak: { nightFactor: 0.5, skyExposure: 0.1, interiorGlow: 1.35 }
  }
};
const ORDER = ['midnight', 'dawn', 'midday', 'overcast', 'golden-drizzle', 'sunset-rain', 'dusk', 'thunderstorm'];
export const WEATHER_CHOICES = [['live', 'Live Melbourne'], ['realtime', 'Real time'], ['cycle', 'Cycle'], ...ORDER.map((id) => [id, PRESETS[id].name])];

/** The live preset's spec from a mapped Open-Meteo state (js/live-weather.js): cloud, fog, rain and wetness over the shown time of day */
function liveSpecOf(m, time) {
  const c = m.cloud, O = WEATHER.overcast, r = m.rain, L = (a, b) => a + (b - a) * c;
  const wx = { sun: L(1, O.sun), hemi: L(1, O.hemi), cloud: c, density: L(0, O.density), fog: L(1, O.fog), grey: L(0, O.grey), env: L(1, O.env) };
  if (r > 0) {
    wx.sun = Math.min(wx.sun, 0.3 - 0.12 * r); wx.hemi = Math.min(wx.hemi, 0.9 - 0.1 * r); wx.density = Math.max(wx.density, 0.9);
    wx.grey = Math.max(wx.grey, 0.5 + 0.3 * r); wx.env = Math.min(wx.env, 0.8 - 0.15 * r);
  }
  if (m.kind === 'storm') { wx.sun = 0.06; wx.hemi = 0.6; wx.grey = 0.85; wx.env = 0.55; }
  wx.fog = m.kind === 'storm' ? 3.4 : m.kind === 'fog' ? m.fog : Math.max(wx.fog, m.fog);
  if (m.kind === 'fog') { wx.sun = 0.4; wx.hemi = 0.95; wx.grey = 0.85; wx.env = 0.85; wx.density = 0.5; }
  return { name: 'Live Melbourne', time, wx, wet: m.wet, rain: m.rain, lightning: m.lightning };
}

const COLOURS = ['sunColor', 'hemiSky', 'hemiGround', 'fogColor', 'skyTop', 'skyHorizon'];
const NUMBERS = ['sunIntensity', 'hemiIntensity', 'fogDensity', 'turbidity', 'rayleigh', 'mieCoefficient', 'mieDirectionalG',
  'cloudCoverage', 'cloudDensity', 'skyExposure', 'nightFactor', 'interiorGlow', 'wet', 'envIntensity', 'canyonBounce', 'rain', 'lightning'];

const col = (c) => (c && c.isColor ? c.clone() : new THREE.Color(c));
function blank() {
  const s = { sunDir: new THREE.Vector3(), flash: 0 };
  for (const k of COLOURS) s[k] = new THREE.Color();
  for (const k of NUMBERS) s[k] = 0;
  return s;
}

/** The full sky state for a preset (the same arithmetic as LightingSystem.applyPreset) */
function compose(spec) {
  const p = { ...TIME_PRESETS[spec.time], ...(spec.tweak || {}) };
  const w = spec.wx;
  const s = blank();
  s.sunDir.copy(p.sunDir);
  s.sunColor.copy(col(p.sunColor));
  s.sunIntensity = p.sunIntensity * w.sun;
  s.hemiSky.copy(col(p.hemiSky));
  s.hemiGround.copy(col(p.hemiGround));
  s.hemiIntensity = p.hemiIntensity * w.hemi;
  s.fogColor.copy(col(p.fogColor)).lerp(FOG_GREY, w.grey * (1 - p.nightFactor * 0.7));
  s.fogDensity = p.fogDensity * Q.fogScale * w.fog;
  s.skyTop.copy(col(p.skyTop));
  s.skyHorizon.copy(col(p.skyHorizon));
  s.turbidity = p.turbidity; s.rayleigh = p.rayleigh; s.mieCoefficient = p.mieCoefficient; s.mieDirectionalG = p.mieDirectionalG;
  s.cloudCoverage = Math.max(p.cloudCoverage, w.cloud);
  s.cloudDensity = Math.max(p.cloudDensity, w.density);
  s.skyExposure = p.skyExposure;
  s.nightFactor = p.nightFactor;
  s.interiorGlow = p.interiorGlow;
  s.wet = spec.wet;
  s.envIntensity = p.envIntensity * w.env;
  s.canyonBounce = p.canyonBounce;
  s.rain = spec.rain;
  s.lightning = spec.lightning ? 1 : 0;
  return s;
}

function lerpState(out, a, b, t) {
  out.sunDir.copy(a.sunDir).lerp(b.sunDir, t).normalize();
  for (const k of COLOURS) out[k].copy(a[k]).lerp(b[k], t);
  for (const k of NUMBERS) out[k] = a[k] + (b[k] - a[k]) * t;
  return out;
}

export function createWeatherController({ lighting, getAudio = () => null, onTimeChange = () => {} }) {
  const cache = {};
  let liveSpec = null;  // the live preset's current spec (null until there is data)
  const specOf = (id) => (id === 'live' ? liveSpec : PRESETS[id]);
  const stateOf = (id) => (id === 'live' ? compose(liveSpec) : (cache[id] ||= compose(PRESETS[id])));
  const from = blank(), to = blank(), shown = blank();
  const rnd = () => Math.random();
  const ctl = {
    owns: false,       // a preset is selected (lighting.js hands the sky over while true)
    mode: 'realtime',  // 'live' | 'realtime' | 'cycle' | a preset id
    preset: null,      // the preset currently shown / fading to
    PRESETS, choices: WEATHER_CHOICES
  };
  let fadeT = 1, fadeDur = 0, midDone = true, endDone = true, cycleIdx = 0, cycleClock = 0, last = 0;
  let realTimeId = null;
  let flashes = [], nextBolt = 0, thunderAt = [];

  function begin(id, instant) {
    ctl.preset = id;
    lerpState(from, shown, shown, 0);
    lerpState(to, stateOf(id), stateOf(id), 0);
    fadeDur = instant ? 0 : FADE; fadeT = instant ? 1 : 0;
    midDone = instant ? true : false; endDone = false;
    if (instant) { lighting.activePresetId = specOf(id).time; onTimeChange(); }
    step(0);
  }

  function bake() { lighting.bakeEnvironmentMap(); }

  function step(dt) {
    if (fadeT < 1) fadeT = Math.min(1, fadeT + dt / fadeDur);
    const t = fadeT < 1 ? fadeT * fadeT * (3 - 2 * fadeT) : 1;
    lerpState(shown, from, to, t);
    if (!midDone && fadeT >= 0.5) { midDone = true; lighting.activePresetId = specOf(ctl.preset).time; onTimeChange(); lighting.applyState(shown); bake(); }
    // lightning is only live while the stormy preset is more than half in
    shown.flash = 0;
    if (shown.lightning > 0.5) shown.flash = lightning();
    lighting.applyState(shown);
    if (!endDone && fadeT >= 1) { endDone = true; bake(); lighting.applyHdri(specOf(ctl.preset).time); }
  }

  function lightning() {
    const now = performance.now() / 1000;
    if (now > nextBolt) {
      // a double flash: a bright stroke, then a weaker one a moment later
      const n = 1 + (rnd() < 0.5 ? 1 : 0);
      flashes = [];
      for (let i = 0; i < n; i++) flashes.push({ t0: now + i * (0.12 + rnd() * 0.1), peak: i ? 0.6 : 1, len: 0.25 + rnd() * 0.2 });
      thunderAt.push(now + 0.4 + rnd() * 3); // sound lags the light (distance)
      nextBolt = now + 5 + rnd() * 13;
    }
    let f = 0;
    for (const b of flashes) {
      const u = (now - b.t0) / b.len;
      if (u >= 0 && u < 1) f = Math.max(f, b.peak * Math.pow(1 - u, 2));
    }
    if (thunderAt.length && now >= thunderAt[0]) { thunderAt.shift(); thunder(); }
    return f;
  }

  // Distant thunder: one filtered-noise rumble through the city audio's mix (js/audio-system.js), only if the audio is running
  function thunder() {
    try {
      const a = getAudio();
      if (!a?.ready || !a.enabled || a.context?.state !== 'running' || !a.mix || !a.resources?.noise) return;
      const c = a.context, t = c.currentTime, dur = 3 + rnd() * 2;
      const src = c.createBufferSource(); src.buffer = a.resources.noise; src.loop = true; src.playbackRate.value = 0.5;
      const lp = c.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.setValueAtTime(260, t); lp.frequency.exponentialRampToValueAtTime(70, t + dur);
      const g = c.createGain();
      g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.9, t + 0.15);
      g.gain.setTargetAtTime(0.0001, t + 0.3, dur / 4);
      src.connect(lp).connect(g).connect(a.mix);
      src.start(t); src.stop(t + dur + 1);
      src.onended = () => { try { g.disconnect(); lp.disconnect(); } catch (e) { /* gone */ } };
    } catch (e) { /* thunder is optional */ }
  }

  ctl.update = function update() {
    const now = performance.now() / 1000;
    const dt = Math.min(0.25, now - last); last = now;
    if (!ctl.owns) return;
    if (ctl.mode === 'cycle') {
      cycleClock += dt;
      if (cycleClock >= HOLD) { // a minute a preset: a FADE s cross-fade, then the rest of it held
        cycleClock = 0; cycleIdx = (cycleIdx + 1) % ORDER.length;
        begin(ORDER[cycleIdx], false);
      }
    }
    // idle with nothing moving (no fade, no storm): skip the per-frame state push
    if (fadeT >= 1 && shown.lightning <= 0.5) return;
    step(dt);
  };

  ctl.reapply = function reapply() { lighting.applyState(shown); };

  /** Select a preset by id ('realtime', 'cycle', 'midnight', ...); persisted unless opts.persist === false */
  ctl.set = function set(name, opts = {}) {
    name = String(name || '').toLowerCase().replace(/[\s_]+/g, '-');
    if (name === 'real-time') name = 'realtime';
    if (name !== 'live' && name !== 'realtime' && name !== 'cycle' && !PRESETS[name]) { console.warn('weather.set: unknown', name, 'try', WEATHER_CHOICES.map((c) => c[0]).join(', ')); return false; }
    if (opts.persist !== false) settings.setStr('weather', name);
    if (name === 'live') { live.start(); } else { live.stop(); }
    if (name === 'realtime' || (name === 'live' && !live.mapped)) { // (Live with no data yet or offline looks like Real time)
      release(); ctl.mode = name;
      return true;
    }
    if (name === 'live') liveSpec = liveSpecOf(live.mapped, lighting.activePresetId);
    if (!ctl.owns) {
      realTimeId = lighting.activePresetId;
      // start from what is on screen now: the real-time sky (time of day plus any real-time weather)
      shown.sunDir.copy(lighting.sunLight.position);
      snapshotCurrent();
    }
    ctl.owns = true; ctl.mode = name;
    last = performance.now() / 1000;
    if (name === 'cycle') { cycleIdx = 0; cycleClock = 0; begin(ORDER[0], !!opts.instant || !realTimeId); }
    else begin(name, !!opts.instant);
    return true;
  };

  function release() {
    if (ctl.owns) {
      ctl.owns = false; ctl.preset = null;
      lighting.setRainAmount(0);
      lighting.applyPreset(realTimeId || lighting.activePresetId, true);
      onTimeChange();
    }
    ctl.mode = 'realtime';
  }

  // Live Melbourne (js/live-weather.js): new data arrived -> cross-fade to it (from Real time on the first)
  const live = createLiveWeather({ onUpdate: (m) => { if (m && m.wind !== null && m.wind !== undefined) import('./tsl-materials.js').then((t) => { t.treeWindScale.value = Math.min(2.4, 0.7 + m.wind / 22); }).catch(() => {}); if (ctl.mode === 'live') ctl.set('live', { persist: false }); } });
  ctl.live = live;
  /** Run a time-of-day change (the time buttons); Live Melbourne keeps its weather over the new time */
  ctl.withTime = (fn) => {
    if (ctl.mode === 'live' && ctl.owns) {
      ctl.owns = false; fn(); realTimeId = lighting.activePresetId; ctl.owns = true;
      liveSpec = liveSpecOf(live.mapped, lighting.activePresetId);
      Object.assign(ctl, { preset: 'live' }); begin('live', true);
    } else fn();
  };
  /** What is showing now (debug and tests) */
  ctl.shownState = () => ({ rain: shown.rain, wet: shown.wet, cloud: shown.cloudCoverage, fog: shown.fogDensity, fading: fadeT < 1 });

  // The current real-time look as a state, so the first fade starts from it (not from a jump)
  function snapshotCurrent() {
    const L = lighting;
    shown.sunColor.copy(L.sunLight.color); shown.sunIntensity = L.sunLight.intensity;
    shown.hemiSky.copy(L.hemiLight.color); shown.hemiGround.copy(L.hemiLight.groundColor); shown.hemiIntensity = L.hemiLight.intensity;
    shown.fogColor.copy(L.scene.fog.color); shown.fogDensity = L.scene.fog.density;
    shown.turbidity = L.sky.turbidity.value; shown.rayleigh = L.sky.rayleigh.value;
    shown.mieCoefficient = L.sky.mieCoefficient.value; shown.mieDirectionalG = L.sky.mieDirectionalG.value;
    shown.cloudCoverage = L.sky.cloudCoverage.value; shown.cloudDensity = L.sky.cloudDensity.value;
    shown.skyExposure = L.uSkyExposure.value; shown.nightFactor = L.uNightFactor.value;
    const tp = TIME_PRESETS[L.activePresetId] || TIME_PRESETS.golden;
    shown.skyTop.setHex(tp.skyTop); shown.skyHorizon.setHex(tp.skyHorizon);
    shown.interiorGlow = tp.interiorGlow; shown.canyonBounce = tp.canyonBounce;
    shown.wet = cityUniforms.uRoadWetness.value; shown.envIntensity = L.baseEnvIntensity ?? tp.envIntensity;
    shown.rain = L.rainAmount ?? (L.rain?.visible ? 1 : 0);
    shown.lightning = 0;
  }
  ctl.get = () => ctl.mode;
  ctl.list = () => WEATHER_CHOICES.map((c) => c[0]);
  ctl.name = () => (ctl.mode === 'live' ? 'Live Melbourne' : ctl.mode === 'realtime' ? 'Real time' : ctl.mode === 'cycle' ? 'Cycle: ' + PRESETS[ctl.preset].name : PRESETS[ctl.mode].name);
  /** Start the saved choice (call once the game is up) */
  ctl.restore = () => { const saved = settings.str('weather'); ctl.set(saved, { persist: false, instant: true }); };
  return ctl;
}
