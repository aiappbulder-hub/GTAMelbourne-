// Recorded sounds (assets/audio/real/*.mp3: CC0 recordings from Freesound, cut by tools/sounds/cut.py; sources in CREDITS.md).
//  - They load once the game's audio context exists. Until a sound is there, or if it can't be fetched, `realSound` returns null
//    and the caller plays its synthesised one instead.
//  - `realSound('horn')` picks one of horn-1, horn-2 ... at random, never the same twice running.
//  - createStreetSounds: the street itself (option "Sound: Street"): distant traffic, quiet, and trams' bells.
import { settings } from './settings.js';

const DIR = new URL('../assets/audio/real/', import.meta.url);
const GROUPS = {
  horn: 5, crash: 3, skid: 3, reload: 2, 'door-shut': 2, gulls: 2, 'tram-bell': 2, bark: 4, step: 8,
  pistol: 0, m4: 0, shotgun: 0, sniper: 0, 'shot-far': 0, boom: 0, cock: 0, 'door-open': 0, magpie: 0, 'horn-hold': 0, traffic: 0
};
// the loops repeat every `period` seconds all through the file, so any stretch that long joins up with itself
const LOOPS = { 'horn-hold': 1.15, traffic: 25 };
const sounds = new Map(); // file name -> { buffer, start (s, past the encoder's silence), loud }
const last = new Map();
let loading = null;

/** The loudest 25 ms of a buffer (RMS): recorded sounds are played as loud as the synthesised ones they replace */
export function loudness(buffer) {
  const d = buffer.getChannelData(0), n = Math.max(1, Math.floor(buffer.sampleRate * 0.025));
  let best = 0;
  for (let i = 0; i < d.length; i += n) {
    let s = 0;
    const e = Math.min(d.length, i + n);
    for (let j = i; j < e; j++) s += d[j] * d[j];
    best = Math.max(best, s / n);
  }
  return Math.sqrt(best);
}

export function loadRealSounds(ctx) {
  if (loading || !ctx) return loading;
  const names = Object.entries(GROUPS).flatMap(([g, n]) => (n ? Array.from({ length: n }, (_, i) => `${g}-${i + 1}`) : [g]));
  const one = async (name) => {
    try {
      const r = await fetch(new URL(`${name}.mp3`, DIR));
      if (!r.ok) return;
      const bytes = await r.arrayBuffer();
      const buffer = await new Promise((ok, fail) => ctx.decodeAudioData(bytes, ok, fail));
      const d = buffer.getChannelData(0);
      let i = 0;
      while (i < d.length && Math.abs(d[i]) < 0.02) i++;
      sounds.set(name, { name, buffer, start: LOOPS[name] ? 0.12 : Math.max(0, i / buffer.sampleRate - 0.002), loud: loudness(buffer) || 0.2 });
    } catch { /* the synthesised sound plays instead */ }
  };
  // (four at a time, the shots and horns ahead of the 25 s of traffic)
  const queue = names.slice();
  loading = Promise.all(Array.from({ length: 4 }, async () => { while (queue.length) await one(queue.shift()); }));
  return loading;
}

export function realSound(group, random = Math.random) {
  const n = GROUPS[group];
  if (!n) return sounds.get(group) || null;
  let k = Math.floor(random() * n);
  if (k === last.get(group)) k = (k + 1) % n;
  const s = sounds.get(`${group}-${k + 1}`);
  if (s) last.set(group, k);
  return s || null;
}

/** Plays a recorded sound into `out`; null when it isn't loaded. o: gain, rate, at (s from now), lowpass (Hz), pan, loop */
export function playReal(ctx, out, group, o = {}) {
  const s = realSound(group);
  if (!s || !ctx || ctx.state === 'closed') return null;
  const src = ctx.createBufferSource(), g = ctx.createGain(), t = ctx.currentTime + (o.at || 0);
  src.buffer = s.buffer;
  src.playbackRate.value = o.rate || 1;
  g.gain.value = o.gain ?? 1;
  const nodes = [src];
  if (o.lowpass) { const f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = o.lowpass; f.Q.value = 0.4; nodes.push(f); }
  if (o.pan) { const p = ctx.createStereoPanner(); p.pan.value = o.pan; nodes.push(p); }
  nodes.push(g);
  for (let i = 1; i < nodes.length; i++) nodes[i - 1].connect(nodes[i]);
  g.connect(out);
  if (o.loop) { src.loop = true; src.loopStart = s.start; src.loopEnd = s.start + LOOPS[s.name]; }
  src.onended = () => { for (const n of nodes) n.disconnect(); };
  src.start(t, s.start);
  played[group] = (played[group] || 0) + 1;
  return { src, gain: g, name: s.name, stop(fade = 0.08) { const now = ctx.currentTime; g.gain.cancelScheduledValues(now); g.gain.setTargetAtTime(0, now, fade / 3); try { src.stop(now + fade * 2); } catch { /* ended */ } } };
}
const played = {}; // (counts, for the checks)
export const realSoundState = () => ({ loaded: [...sounds.keys()], played: { ...played } });

export function createStreetSounds({ audioSystem, camera, trams = null }) {
  let bed = null, bedCtx = null, level = 0, look = 0;
  const rung = new WeakMap();
  return {
    get level() { return level; },
    /** inside: in a closed vehicle, the street is further off */
    /** trams: (x, z, radius) => the trams' footprints (js/trams.js) */
    update(dt, inside = false) {
      const c = audioSystem?.context;
      if (!c || c.state !== 'running' || !audioSystem.mix || !audioSystem.enabled) return;
      const on = settings.get('street');
      if (bed && bedCtx !== c) bed = null;
      if (on && !bed) { bed = playReal(c, audioSystem.mix, 'traffic', { gain: 0, loop: true, lowpass: 2600 }); bedCtx = c; }
      look -= dt;
      if (look > 0) return;
      look = 0.25;
      const p = camera.position, high = Math.min(1, Math.max(0, (p.y - 25) / 200));
      const busy = audioSystem.sources?.snapshot?.traffic || 0;
      level = on ? (0.035 + 0.075 * Math.sqrt(busy)) * (1 - 0.8 * high) * (inside ? 0.35 : 1) : 0;
      if (bed) bed.gain.gain.setTargetAtTime(level, c.currentTime, 0.8);
      if (!on || !trams) return;
      // a tram coming past rings its bell, once a pass
      for (const t of trams(p.x, p.z, 60)) {
        const key = t.tram || t.key, d = Math.hypot(t.x - p.x, t.z - p.z);
        if (d > 45 || Math.abs(t.speed || 0) < 2 || c.currentTime - (rung.get(key) ?? -99) < 40) continue;
        rung.set(key, c.currentTime);
        const e = camera.matrixWorld.elements, side = ((t.x - p.x) * e[0] + (t.z - p.z) * e[2]) / (d || 1);
        for (let i = 0; i < 2; i++) playReal(c, audioSystem.mix, 'tram-bell', { at: i * 0.55, gain: 0.3 / (1 + d / 14), pan: side * 0.7, lowpass: inside ? 1800 : 9000 });
        break;
      }
    }
  };
}
