// GTA Melbourne's voices: pre-generated Australian-English dialogue clips (data/character-voices.json and
// assets/audio/, made offline by tools/voices/generate.py), played through the city's Web Audio graph.
//
//  - each line belongs to a character with one fixed voice, so Vince always sounds like Vince
//  - positional: a speaker in the world gets a PannerNode at their position (followed while they walk), with the
//    character's reference and maximum distances; phone calls, police radio and the narrator are not positional
//  - subtitles under the HUD, revealed word by word over the clip's length (story cut scenes and the T-talk bubble
//    already show their text, so those clips play without a second subtitle)
//  - priorities: story > radio / bark > talk > chat. One dialogue voice at a time: a higher (or equal) priority line
//    interrupts a lower one, a lower one waiting behind it is dropped. Radio has its own channel. Up to two ambient
//    conversations murmur at once, ducked under story lines. One character never talks over themselves.
//  - random pedestrian conversations: two people standing near each other, nearby, swap a couple of chat lines
//  - no line repeats until most of its pool has played, and each has a cooldown
//
// It shares CityAudioSystem's AudioContext and master gain (so the sound button mutes it too) and does nothing until
// that context runs. If the data or a clip fails to load, the game carries on silently with its on-screen text.

const DATA_URL = new URL('../../data/character-voices.json', import.meta.url);
const AUDIO_URL = new URL('../../assets/audio/', import.meta.url);
const PRIORITY = { story: 3, bust: 3, radio: 2, bark: 2, talk: 1, plead: 1, defy: 1, flee: 1, chat: 0 };
const COOLDOWN = { story: 0, bust: 0, radio: 50, bark: 12, talk: 45, plead: 20, defy: 20, flee: 20, chat: 90 }; // seconds before the same line again
const VOLUME_KEY = 'gta-melbourne3d-voice-volume';
const BOOST = 1.7; // voices sit above the traffic and the city's hum
const SUBS_KEY = 'gta-melbourne3d-subtitles';

const CSS = `
.vo-subs { position: fixed; left: 50%; bottom: 128px; transform: translateX(-50%); width: min(760px, calc(100vw - 32px)); z-index: 34;
  display: flex; flex-direction: column; align-items: center; gap: 6px; pointer-events: none; }
.vo-sub { max-width: 100%; padding: 6px 12px; border-radius: 8px; background: rgba(0,0,0,.62); color: #fff; text-align: center;
  font: 500 15px/1.4 Inter, system-ui, sans-serif; text-shadow: 0 1px 2px rgba(0,0,0,.8); transition: opacity .25s; }
.vo-sub b { color: #ffcf6e; font-weight: 700; margin-right: 6px; }
.vo-sub.radio b { color: #7fb8ff; }
.vo-sub .rest { opacity: .38; }
body.cinematic .vo-subs { bottom: calc(11vh + 70px); }
@media (max-width: 700px) { .vo-subs { bottom: 170px; } .vo-sub { font-size: 13px; } }
`;

const words = (text) => text.toLowerCase().replace(/[-–]/g, ' ').replace(/[^a-z0-9' ]+/g, ' ')
  .split(/\s+/).map((w) => w.replace(/^'+|'+$/g, '')).filter(Boolean);
const key = (text) => words(text).join(' ');

/** A manager that does nothing: used when there is no Web Audio or no voice data, so callers need no checks */
function silent() {
  const none = () => null;
  return { ready: false, utterance: null, sayText: none, say: none, preload() {}, sayClip: none, loadClips() {}, stopSpeech() {}, talkLine: none, localLine: none, bustLine: none, event: none, stopStory() {}, stopAll() {}, update() {},
    playSeconds: (l) => l?.duration || 3, volume: 0, setVolume() {}, subtitles: true, setSubtitles() {}, ambient: false, setAmbient() {}, lines: [] };
}

import { PANNING } from './audio-context.js';
import { settings } from './settings.js';
import { hushed } from './kids-mode.js';
import { createUtterance, analyse } from './lipsync.js';
export async function createVoiceManager({ audioSystem, cameraSystem, trafficSystem, controllerManager = null, isCinematic = () => false } = {}) {
  if (!audioSystem?.supported) return silent();
  // A transient mobile network failure at startup must not mute the entire session.
  let data, failure;
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      const url = new URL(DATA_URL);
      if (attempt) url.searchParams.set('retry', String(attempt));
      const res = await fetch(url, attempt ? { cache: 'no-cache' } : undefined);
      if (!res.ok) throw new Error(res.status);
      const parsed = await res.json();
      if (!parsed?.characters || !Array.isArray(parsed.lines)) throw new Error('invalid voice data');
      data = parsed; break;
    } catch (e) {
      failure = e;
      if (attempt < 2) await new Promise(r => setTimeout(r, 250 + attempt * 400));
    }
  }
  if (!data) { console.warn('[voices] no voice data, playing silently', failure); return silent(); }
  const characters = data.characters;
  const lines = data.lines.filter((l) => l.file && characters[l.character]);
  const byText = new Map(lines.map((l) => [key(l.text), l]));
  const pools = new Map(); // `${character}/${category}` → lines
  for (const l of lines) {
    const k = `${l.character}/${l.category}`;
    if (!pools.has(k)) pools.set(k, []);
    pools.get(k).push(l);
  }

  // settings
  // (no chatter of their own: people only speak when you talk to them, T)
  let volume = 1, subtitles = true, ambient = false;
  try {
    const v = parseFloat(localStorage.getItem(VOLUME_KEY));
    if (Number.isFinite(v) && v >= 0.05) volume = Math.min(1, v); // (a stored 0 or NaN is an accident: there is no way to ask for silence)
    subtitles = localStorage.getItem(SUBS_KEY) !== 'off';
  } catch { /* storage unavailable */ }

  // subtitles
  const style = document.createElement('style');
  style.textContent = CSS;
  document.head.append(style);
  const subsEl = document.createElement('div');
  subsEl.className = 'vo-subs';
  subsEl.setAttribute('aria-live', 'polite');
  document.body.append(subsEl);

  // the audio graph: voices → (ambient duck) → bus → the city's master gain
  let ctx = null, bus = null, duck = null, meter = null, meterBuf = null;
  const waiting = v => v.prio >= PRIORITY.story && !v.src && !v.gaveUp &&
    audioSystem.enabled && !document.hidden && performance.now() < (v.waitUntil || 0);
  const buffers = new Map(); // file → Promise<AudioBuffer>
  function context() {
    const c = audioSystem.context;
    if (c && audioSystem.enabled && c.state === 'suspended') c.resume().catch(() => {}); // (a line that comes first after an interruption wakes it)
    if (!c || !audioSystem.enabled || c.state !== 'running' || !audioSystem.master) return null;
    if (c !== ctx) {
      ctx = c;
      bus = c.createGain();
      bus.gain.value = volume * BOOST;
      bus.connect(audioSystem.master);
      // how loud the story's voices are right now (the speaking character's mouth follows it)
      meter = c.createAnalyser();
      meter.fftSize = 512;
      meterBuf = new Float32Array(meter.fftSize);
      bus.connect(meter);
      duck = c.createGain();
      duck.connect(bus);
      buffers.clear();
    }
    return c;
  }
  function load(line) {
    if (!ctx) return Promise.reject(new Error('no audio'));
    let p = buffers.get(line.file);
    if (!p) {
      p = fetch(new URL(line.file, AUDIO_URL)).then((r) => { if (!r.ok) throw new Error(r.status); return r.arrayBuffer(); })
        .then((b) => new Promise((ok, fail) => ctx.decodeAudioData(b, ok, fail)));
      p.catch(() => buffers.delete(line.file));
      buffers.set(line.file, p);
    }
    return p;
  }

  // repetition
  const lastPlayed = new Map(); // id → seconds
  const recent = []; // ids, newest last
  let clock = 0;
  const duckSet = { node: null, v: -1 }, mixSet = { node: null, v: -1 };
  function pick(character, category, filter = () => true) {
    const pool = (pools.get(`${character}/${category}`) || []).filter(filter);
    if (!pool.length) return null;
    const keep = Math.max(0, Math.ceil(pool.length * 0.6) - 1); // the most recent ~60% of the pool sits out
    const sitting = new Set(recent.filter((id) => pool.some((l) => l.id === id)).slice(-keep));
    const fresh = pool.filter((l) => !sitting.has(l.id) && clock - (lastPlayed.get(l.id) ?? -1e9) > COOLDOWN[category]);
    const from = fresh.length ? fresh : pool.filter((l) => !sitting.has(l.id));
    return (from.length ? from : pool)[Math.floor(Math.random() * (from.length || pool.length))];
  }
  function note(line) {
    lastPlayed.set(line.id, clock);
    recent.push(line.id);
    if (recent.length > 40) recent.shift();
  }

  // playing voices
  const active = []; // { line, ch, src, gain, panner, follow, pos, channel, prio, t, dur, sub, onEnd }
  const channelOf = (cat) => (cat === 'radio' ? 'radio' : cat === 'chat' ? 'ambient' : 'dialogue');
  function stop(v, fade = 0.08) {
    const i = active.indexOf(v);
    if (i < 0) return;
    active.splice(i, 1);
    if (v.utter) v.utter.end();
    if (v.sub) v.sub.remove();
    if (v.gain && ctx) {
      const now = ctx.currentTime;
      v.gain.gain.cancelScheduledValues(now);
      v.gain.gain.setValueAtTime(v.gain.gain.value, now);
      v.gain.gain.linearRampToValueAtTime(0, now + fade);
      try { v.src.stop(now + fade + 0.02); } catch { /* not started */ }
    }
    v.onEnd?.(false);
  }

  // The line being said, for the lips of whoever says it (js/lipsync.js, js/people.js setUtterance). A recording is measured once
  // and the words laid over it; `who` is the story name the cast knows them by
  let utter = null;
  const measured = new WeakMap(); // AudioBuffer -> its loudness and hiss
  const NAME_OF = { player: 'You', tess: 'Tess', vince: 'Vince', kaz: 'Kaz', mick: 'Mick', davo: 'Davo', gus: 'Gus', ruby: 'Ruby', nico: 'Nico', marsh: 'Marsh', terry: 'Terry', sully: 'Sully', shooter: 'Shooter', bouncer: 'Bouncer', little_g: 'Little G' };
  function measure(buffer) {
    let A = measured.get(buffer);
    if (!A) measured.set(buffer, A = analyse(buffer.getChannelData(0), buffer.sampleRate));
    return A;
  }

  /**
   * Play one line. opts: at ({x, y?, z} — followed if it moves, e.g. a ped), radio, phone, subtitle (default true),
   * name (override the speaker shown), onEnd(finished). Returns { line, duration } or null when it can't play.
   */
  function say(line, opts = {}) {
    if (!line) return null;
    if (hushed(line.text, opts.who || NAME_OF[line.character])) return hush(line.text, opts.who);
    const ch = characters[line.character];
    const cat = line.category;
    const prio = PRIORITY[cat] ?? 0;
    const channel = opts.channel || channelOf(cat);
    const listener = audioSystem.listener;
    // too far to hear: don't start
    if (opts.at && audioSystem.haveListener && Math.hypot(opts.at.x - listener.x, opts.at.z - listener.z) > ch.maxDistance) return null;
    // arbitration within the channel
    const same = active.filter((v) => v.channel === channel);
    if (channel === 'ambient') {
      if (same.length >= 2) return null;
    } else if (same.some((v) => v.prio > prio)) return null;
    else same.forEach((v) => stop(v));
    active.filter((v) => v.line.character === line.character && v.line.category !== 'chat' && cat !== 'chat').forEach((v) => stop(v));
    note(line);

    const v = { line, ch, channel, prio, follow: opts.at || null, t: 0, dur: (line.duration || 3) / speedOf(line), sub: null, onEnd: opts.onEnd, src: null, gain: null,
      opts, tag: opts.tag || null, starting: false, waitUntil: performance.now() + 8000, retryAt: 0, fetchTries: 0 };
    active.push(v);
    if (channel === 'dialogue') { v.utter = utter = createUtterance(line.text, opts.who || NAME_OF[line.character] || null, v.dur); if (waiting(v) || !context()) utter.silent(); }
    if (subtitles && opts.subtitle !== false) {
      const near = !opts.at || !audioSystem.haveListener || Math.hypot(opts.at.x - listener.x, opts.at.z - listener.z) < ch.refDistance * 4;
      if (near) {
        v.sub = document.createElement('div');
        v.sub.className = `vo-sub${line.radio || opts.radio ? ' radio' : ''}`;
        const b = document.createElement('b');
        b.textContent = opts.name || (line.radio ? 'Police radio' : ch.name);
        v.said = document.createElement('span');
        v.rest = document.createElement('span');
        v.rest.className = 'rest';
        v.words = line.text.split(' ');
        v.rest.textContent = line.text;
        v.sub.append(b, v.said, v.rest);
        subsEl.append(v.sub);
        while (subsEl.children.length > 3) subsEl.firstChild.remove();
      }
    }

    startSound(v);
    return { line, duration: v.dur };
  }

  // Playback rate per recorded voice (pitch moves with it, so kept within 0.9-1.2). Measured pace of the takes
  // (words/s over the whole clip, pauses included) x rate = what is heard. The player's takes were a slow read (2.3 w/s):
  // they are re-timed offline to ~3.0 w/s, pitch kept (tools/voices/retime.mjs), so play at 1.0. The women stay as they were
  // (1.18); the other men, whose takes already run near 2.8-3.0 w/s, come back to about natural.
  const RATE = { player: 1.0, ruby: 1.18, kaz: 1.18, marsh: 1.18, local_female: 1.18, local_female2: 1.18,
    davo: 0.95, vince: 1.0, mick: 1.0, local_male: 1.0, gus: 1.1, nico: 1.15, terry: 1.1, sully: 1.0, shooter: 1.0, bouncer: 1.1, police: 1.0 };
  const speedOf = (line) => (line.take === 'designed' || line.take === 'clone' ? 1 : RATE[line.character] ?? 1); // (the new story's voices were made at the pace they should have)
  // The sound of a voice: now if the audio is running, else as soon as it is (the browser only allows sound after the
  // player's first key or tap, and a cut scene may already be up by then): it then starts where the line has got to
  function startSound(v) {
    const c = context();
    if (!c || v.starting || v.src || v.gaveUp || performance.now() < v.retryAt) return;
    v.starting = true; v.fetchTries++;
    const { line, ch, channel, opts } = v;
    const t0 = performance.now();
    load(line).then((buffer) => {
      v.starting = false;
      if (!active.includes(v) || ctx !== c || v.gaveUp) return;
      // ambient chatter that took too long to load is no longer worth saying
      if (channel === 'ambient' && performance.now() - t0 > 1500) return stop(v, 0);
      const src = c.createBufferSource();
      src.buffer = buffer;
      src.playbackRate.value = speedOf(line);
      const gain = c.createGain();
      gain.gain.value = ch.gain ?? 1;
      let node = src;
      if (opts.phone) {
        const hp = c.createBiquadFilter(); hp.type = 'highpass'; hp.frequency.value = 380;
        const lp = c.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 3200;
        node.connect(hp).connect(lp);
        node = lp;
      }
      node.connect(gain);
      if (v.follow) {
        const p = c.createPanner();
        p.panningModel = PANNING;
        p.distanceModel = 'inverse';
        p.refDistance = ch.refDistance ?? 5;
        p.maxDistance = ch.maxDistance ?? 50;
        p.rolloffFactor = 1.3;
        const at = v.follow;
        if (p.positionX) { p.positionX.value = at.x; p.positionY.value = (at.y ?? 0) + 1.6; p.positionZ.value = at.z; } else p.setPosition(at.x, (at.y ?? 0) + 1.6, at.z);
        gain.connect(p).connect(channel === 'ambient' ? duck : bus);
        v.panner = p;
      } else gain.connect(channel === 'ambient' ? duck : bus);
      src.onended = () => { if (active.includes(v) && v.src === src) { v.onEnd?.(true); v.onEnd = null; stop(v, 0); } };
      v.src = src;
      v.gain = gain;
      v.dur = buffer.duration / speedOf(line);
      const offset = Math.min(v.t * speedOf(line), Math.max(0, buffer.duration - 0.2));
      if (v.utter) { // (what is heard now left the graph a moment ago: the lips wait for it)
        const t1 = c.currentTime, sp = speedOf(line), late = Math.min(0.25, c.outputLatency || c.baseLatency || 0);
        v.utter.recording(measure(buffer), () => (c.currentTime - t1 - late) * sp + offset);
      }
      src.start(0, offset);
    }).catch(() => { v.starting = false; v.retryAt = performance.now() + 400; if (v.fetchTries >= 3) v.gaveUp = true; v.utter?.silent(); /* retry bounded story fetch; then subtitle-only */ });
  }

  /** Fetch and decode the clips for these script lines ahead of their turn, so the next speaker starts the instant it is due */
  function preload(texts) {
    try {
      if (!context()) return;
      for (const text of texts) { const line = byText.get(key(text)); if (line) load(line).catch(() => {}); }
    } catch { /* preloading is only an optimisation: a failure must never stop a line */ }
  }

  /** A line by its exact script text (mission cut scenes, the intro); null when it has no clip */
  function sayText(text, opts = {}) {
    const line = byText.get(key(text));
    if (line) return say(line, opts);
    return opts.who ? speak(text, opts.who, opts.onEnd) : null; // no recording: the browser's own voice, if the caller says who speaks
  }

  // A clip by its path under assets/audio/ (no .mp3) for a script line outside data/character-voices.json (Little G's
  // calls, js/little-g-calls.js). Only the takes named in the folder's index.json are fetched, so none 404s
  const indexes = new Map(); // folder → Set of names
  const stopSpeech = () => { if (typeof speechSynthesis !== 'undefined') { lastUtterance = null; speechSynthesis.cancel(); } };
  function loadClips(dir) { // (ahead of the first line, so it isn't said in the browser's voice)
    if (indexes.has(dir)) return;
    indexes.set(dir, new Set());
    fetch(new URL(`${dir}index.json`, AUDIO_URL)).then((r) => (r.ok ? r.json() : [])).then((list) => indexes.set(dir, new Set(list))).catch(() => {});
  }
  function sayClip(path, text, opts = {}) {
    const cut = path.lastIndexOf('/') + 1, dir = path.slice(0, cut), name = path.slice(cut);
    loadClips(dir);
    const character = characters.little_g ? 'little_g' : Object.keys(characters)[0];
    if (!indexes.get(dir).has(name) || !context()) return speak(text, opts.who, opts.onEnd);
    return say({ id: name, file: `${path}.mp3`, text, character, category: 'story', duration: 0.4 + text.split(' ').length / 2.7 }, opts);
  }

  // A line with no recording (the new story's) is spoken by the browser's own speech voice: an Australian one if the
  // device has it. Recordings, made offline with the Orpheus TTS (tools/voices/generate.py), replace this line by line.
  // (rate 1 is about 2.7 words/s: the men near natural, You a little brisk, the women as they were)
  const SPEECH = { Davo: { pitch: 0.75, rate: 1.0, male: true }, You: { pitch: 0.85, rate: 1.2, male: true },
    Vince: { pitch: 0.7, rate: 0.95, male: true }, Kaz: { pitch: 1.05, rate: 1.15, male: false }, Mick: { pitch: 0.9, rate: 1.0, male: true },
    Marsh: { pitch: 1.0, rate: 1.15, male: false }, Ruby: { pitch: 1.1, rate: 1.17, male: false },
    Gus: { pitch: 0.8, rate: 0.95, male: true }, Nico: { pitch: 1.1, rate: 1.0, male: true }, Terry: { pitch: 0.82, rate: 0.95, male: true },
    Sully: { pitch: 0.72, rate: 0.92, male: true }, Shooter: { pitch: 1.2, rate: 1.05, male: true }, Bouncer: { pitch: 0.65, rate: 0.95, male: true },
    Jules: { pitch: 1.12, rate: 1.12, male: false }, Dazza: { pitch: 0.68, rate: 0.88, male: true }, Inspector: { pitch: 0.95, rate: 1.2, male: true },
    Collector: { pitch: 0.9, rate: 0.98, male: true }, Shane: { pitch: 1.05, rate: 1.25, male: true },
    Kez: { pitch: 1.15, rate: 1.2, male: false }, LocalM: { pitch: 0.92, rate: 1.12, male: true }, LocalF: { pitch: 1.12, rate: 1.15, male: false }, Spud: { pitch: 0.85, rate: 1.1, male: true }, Rhys: { pitch: 1.1, rate: 1.3, male: true },
    'Little G': { pitch: 1.08, rate: 1.2, male: true }, Brayden: { pitch: 0.95, rate: 1.1, male: true },
    Tess: { pitch: 1.05, rate: 1.18, male: false }, Bev: { pitch: 0.95, rate: 1.05, male: false }, Frank: { pitch: 0.7, rate: 0.95, male: true },
    Deb: { pitch: 1.0, rate: 1.1, male: false }, Hamish: { pitch: 1.0, rate: 1.15, male: true }, Kirra: { pitch: 1.14, rate: 1.24, male: false } };
  let speechVoices = null;
  function pickVoice(male) {
    const all = (typeof speechSynthesis !== 'undefined' && speechSynthesis.getVoices()) || [];
    if (!all.length) return null;
    speechVoices = all;
    const rank = (v) => {
      const lang = (v.lang || '').replace('_', '-').toLowerCase();
      let r = lang === 'en-au' ? 0 : lang === 'en-nz' ? 1 : lang === 'en-gb' ? 2 : lang.startsWith('en') ? 3 : 9;
      const name = v.name.toLowerCase();
      const isMale = /male(?!.*female)|\b(lee|daniel|james|gordon|oliver|rishi|arthur|fred|alex)\b/.test(name) && !/female/.test(name);
      const isFemale = /female|\b(karen|catherine|kate|serena|samantha|susan|fiona|moira|tessa|zira|libby)\b/.test(name);
      if (male && isFemale) r += 4;
      if (!male && isMale) r += 4;
      return r;
    };
    return [...all].sort((a, b) => rank(a) - rank(b))[0];
  }
  let lastUtterance = null;
  function hush(text, who) { utter = createUtterance(text, who || null, 0.4 + text.split(/\s+/).length / 2.7); utter.silent(); return null; } // (kids mode: on screen only)
  function speak(text, who, onEnd = null) {
    if (hushed(text, who)) return hush(text, who);
    const cfg = SPEECH[who] || { pitch: 1, rate: 1, male: true }, len = 0.4 + text.split(/\s+/).length / (2.7 * cfg.rate);
    const mouth = utter = createUtterance(text, who, len);
    // (off unless the "Computer voice" option is on: a line with no recording is read as a subtitle, no robot)
    if (!settings.get('computerVoice') || typeof speechSynthesis === 'undefined' || typeof SpeechSynthesisUtterance === 'undefined' || volume <= 0) { mouth.silent(); return null; }
    try {
      lastUtterance = null;
      speechSynthesis.cancel(); // one story voice at a time
      const u = new SpeechSynthesisUtterance(text);
      const v = pickVoice(cfg.male);
      if (v) { u.voice = v; u.lang = v.lang; } else u.lang = 'en-AU';
      u.pitch = cfg.pitch;
      u.rate = cfg.rate;
      u.volume = Math.min(1, volume);
      // the browser says when it has finished; a line cut off by the next one (cancel) does not count as said
      lastUtterance = u;
      // the browser says when it has finished, but some never do (no voice installed, a paused engine): a timer calls the
      // end anyway, so the line after this one is never blocked
      let ended = false;
      const finish = () => { if (ended) return; ended = true; mouth.end(); clearTimeout(fallback); if (lastUtterance === u) { lastUtterance = null; onEnd?.(true); } };
      const fallback = setTimeout(finish, (0.4 + text.split(/\s+/).length / (2.7 * cfg.rate)) * 1400 + 2500);
      // the lips: from the moment it starts, word by word where the browser says which one it is at
      u.onstart = () => { if (!ended) mouth.began(); };
      u.onboundary = (e) => { if (!ended && (!e.name || e.name === 'word')) mouth.boundary(e.charIndex); };
      setTimeout(() => { if (!ended && mouth.mode === 'wait') mouth.began(); }, 700); // (some never say that they began)
      u.onend = finish;
      u.onerror = () => { if (lastUtterance === u) finish(); };
      speechSynthesis.speak(u);
      return { line: null, duration: len, speech: true };
    } catch { mouth.silent(); return null; }
  }
  if (typeof speechSynthesis !== 'undefined') speechSynthesis.addEventListener?.('voiceschanged', () => { speechVoices = null; });

  /** What a pedestrian says when you talk to them: a fresh line for their voice, played when you call play() */
  // A passer-by's recorded voice: two men's and two women's voices, fixed per person (their cast model / id), so the same
  // person always sounds the same. category: 'talk' (a reply to a chat), 'plead' (a hold-up), 'defy' (mouthing off first),
  // 'flee' (running off). Returns { text, duration, play } or null when there is no recording.
  const VOICES_OF = { male: ['local_male', 'local_male2'], female: ['local_female', 'local_female2'] };
  const hashOf = (s) => { let h = 7; for (const c of String(s)) h = (h * 31 + c.charCodeAt(0)) >>> 0; return h; };
  function localLine(ped, category = 'talk') {
    const group = VOICES_OF[ped?.female ? 'female' : 'male'];
    const first = hashOf(ped?.castId ?? ped?.id ?? ped?.x ?? 0) % group.length;
    let line = null;
    for (let i = 0; i < group.length && !line; i++) line = pick(group[(first + i) % group.length], category); // (their own voice first)
    if (!line) return null;
    return { text: line.text, id: line.id, character: line.character, duration: (line.duration || 3) / speedOf(line), play: () => say(line, { at: ped, subtitle: false }) };
  }
  const talkLine = (ped) => localLine(ped, 'talk');
  /** The bad cop's line for a stage of the arrest ('close', 'cuff', 'walk', 'seat', 'release'): { text, duration, play } or null */
  function bustLine(stage, at = null) {
    const line = pick('dolan', 'bust', (l) => l.id.startsWith(`dolan_${stage}_`));
    if (!line) return null;
    return { text: line.text, id: line.id, duration: (line.duration || 3) / speedOf(line), play: () => say(line, { at, subtitle: true }) };
  }

  // World events: police radio after gunfire or a carjacking, and a nearby police car's officer shouting
  const eventAt = { gunfire: -1e9, carjack: -1e9, bark: -1e9 };
  function nearestPolice(x, z, r) {
    let best = null, bd = r;
    for (const c of trafficSystem?.cars || []) {
      if (!c.isPolice || c.driven || !(c.edge || c.parked)) continue;
      const d = Math.hypot(c.x - x, c.z - z);
      if (d < bd) { bd = d; best = c; }
    }
    return best;
  }
  function event(kind, pos) {
    if (isCinematic()) return; // nobody talks over a cut scene: no police barks or radio while one plays
    if (!settings.get('police')) return; // Police: OFF: no police barks or radio
    if (kind === 'gunfire' || kind === 'carjack') {
      const cop = pos && nearestPolice(pos.x, pos.z, 45);
      if (cop && clock - eventAt.bark > 6) {
        eventAt.bark = clock;
        say(pick('police', 'bark', (l) => l.id !== 'police_bark_move'), { at: { x: cop.x, y: 0, z: cop.z } });
      }
      if (clock - eventAt[kind] < 40) return;
      eventAt[kind] = clock;
      const want = kind === 'gunfire' ? ['radio_shots_cbd', 'radio_kestrel'] : ['radio_stolen_car'];
      // a moment later, as if someone called it in
      setTimeout(() => say(pick('police', 'radio', (l) => want.includes(l.id)), { radio: true }), kind === 'gunfire' ? 2500 : 4000);
    }
  }

  // Random pedestrian conversations
  let nextChat = 3 + Math.random() * 4;
  let nextRemark = 4;
  const remarked = new WeakMap(); // ped → clock when they last spoke to the player
  function startConversation() {
    const L = audioSystem.listener;
    const peds = trafficSystem?.peds;
    if (!peds || !audioSystem.haveListener) return;
    const near = [];
    for (const q of peds) {
      if (!q.placed || q.dead || q.fleeing) continue;
      const d = Math.hypot(q.x - L.x, q.z - L.z);
      if (d > 3 && d < 30) near.push(q);
    }
    for (let tries = 0; tries < 8 && near.length > 1; tries++) {
      const a = near[Math.floor(Math.random() * near.length)];
      const b = near.find((q) => q !== a && Math.hypot(q.x - a.x, q.z - a.z) < 7);
      if (!b) continue;
      const voiceOf = (q) => (q.female ? 'local_female' : 'local_male');
      const chatty = (l) => l.ambient !== false;
      const first = pick(voiceOf(a), 'chat', chatty) || pick(voiceOf(a), 'talk', chatty);
      if (!first) return;
      say(first, {
        at: a,
        onEnd: (finished) => {
          if (!finished) return;
          const reply = pick(voiceOf(b), 'chat', (l) => chatty(l) && l.id !== first.id) || pick(voiceOf(b), 'talk', chatty);
          setTimeout(() => say(reply, { at: b }), 350 + Math.random() * 400);
        }
      });
      return;
    }
  }

  function update(dt) {
    clock += dt;
    const c = context();
    // story lines push the murmur down
    const storyOn = active.some((v) => v.prio >= PRIORITY.story);
    // Under a story line (and through a cut scene) everything else dims: the people chatting go quiet and the city's
    // sounds (traffic, crowds, wind) drop well down, so the voice-over is clear
    const hush = storyOn || isCinematic();
    // (only on a change: a new automation event every frame piled up ~18,000 per 5 minutes on each gain)
    const duckTo = hush ? 0 : 1, mixTo = storyOn ? 0.15 : hush ? 0.35 : 1;
    if (duck && c && (duck !== duckSet.node || duckTo !== duckSet.v)) { duckSet.node = duck; duckSet.v = duckTo; duck.gain.setTargetAtTime(duckTo, c.currentTime, 0.15); }
    if (c && audioSystem.mix && (audioSystem.mix !== mixSet.node || mixTo !== mixSet.v)) { mixSet.node = audioSystem.mix; mixSet.v = mixTo; audioSystem.mix.gain.setTargetAtTime(mixTo, c.currentTime, storyOn ? 0.12 : 0.5); }
    for (const v of [...active]) {
      // Hold the story timeline during cold audio startup instead of skipping its
      // opening words. A bounded grace period still lets a missing clip continue silently.
      if (waiting(v)) { if (c) startSound(v); continue; }
      if (v.prio >= PRIORITY.story && !v.src && v.waitUntil && performance.now() >= v.waitUntil) { v.gaveUp = true; v.starting = false; }
      v.t += dt;
      if (v.panner && v.follow) {
        const at = v.follow;
        if (v.panner.positionX) {
          v.panner.positionX.setTargetAtTime(at.x, c.currentTime, 0.05);
          v.panner.positionZ.setTargetAtTime(at.z, c.currentTime, 0.05);
        } else v.panner.setPosition(at.x, (at.y ?? 0) + 1.6, at.z);
        // a speaker who dies or wanders out of range stops
        if (at.dead || (audioSystem.haveListener && Math.hypot(at.x - audioSystem.listener.x, at.z - audioSystem.listener.z) > v.ch.maxDistance * 1.2)) { stop(v, 0.3); continue; }
      }
      if (v.sub) {
        const n = Math.min(v.words.length, Math.ceil((v.t / Math.max(0.5, v.dur * 0.92)) * v.words.length));
        if (n !== v.shown) {
          v.shown = n;
          v.said.textContent = v.words.slice(0, n).join(' ') + (n < v.words.length ? ' ' : '');
          v.rest.textContent = v.words.slice(n).join(' ');
        }
      }
      // no sound yet: start it once the audio runs (story lines only, while there's a fair part of the line left)
      if (!v.src && c && v.prio >= PRIORITY.story && v.t < v.dur - 0.8) startSound(v);
      // no sound (muted, or not started): end on the clip's length
      if (!v.src && !v.starting && v.t > v.dur + 0.1) { v.onEnd?.(true); v.onEnd = null; stop(v, 0); }
    }
    if (ambient && c && !isCinematic() && !storyOn && settings.get('voices')) {
      nextChat -= dt;
      if (nextChat <= 0) {
        nextChat = 7 + Math.random() * 9;
        if (!active.some((v) => v.channel === 'ambient')) startConversation();
      }
      // passers-by: walk close past someone and now and then they say something to you
      nextRemark -= dt;
      const me = controllerManager?.activeMode === 'person' ? controllerManager.entities.person.position : null;
      if (me && nextRemark <= 0 && trafficSystem?.peds && !hush && !active.some((v) => v.channel === 'dialogue')) {
        for (const q of trafficSystem.peds) {
          if (!q.placed || q.dead) continue;
          if (Math.hypot(q.x - me.x, q.z - me.z) > 2.6 || clock - (remarked.get(q) ?? -1e9) < 120) continue;
          remarked.set(q, clock);
          nextRemark = 6 + Math.random() * 6;
          if (Math.random() < 0.55) say(pick(q.female ? 'local_female' : 'local_male', 'talk'), { at: q });
          break;
        }
      }
    }
  }

  return {
    ready: true,
    lines,
    /** How long a recorded line is heard, at its speaker's playback rate */
    playSeconds: (line) => (line.duration || 3) / speedOf(line),
    characters,
    say,
    sayText,
    sayClip, loadClips,
    stopSpeech,
    preload,
    talkLine,
    localLine,
    bustLine,
    event,
    update,
    /** End the story line that's playing (a skipped cut scene) */
    stopStory(tag = null) { active.filter((v) => v.prio >= PRIORITY.story && (!tag || v.tag === tag)).forEach((v) => stop(v)); if (!tag && typeof speechSynthesis !== "undefined") { lastUtterance = null; speechSynthesis.cancel(); if (utter && !active.some((v) => v.utter === utter)) utter.end(); } },
    stopAll() { [...active].forEach((v) => stop(v)); if (typeof speechSynthesis !== "undefined") { lastUtterance = null; speechSynthesis.cancel(); if (utter && !active.some((v) => v.utter === utter)) utter.end(); } },
    /** Whether a story line (a cut scene's or the intro's) is being spoken */
    get pendingStory() { return active.some(waiting); },
    get speaking() { return active.some((v) => v.prio >= PRIORITY.story && v.src); },
    /** The line being said (js/lipsync.js createUtterance), or null: lips follow it */
    get utterance() { if (utter && (utter.done || utter.mode === 'free' && utter.time() > utter.track.dur + 0.3)) utter = null; return utter; },
    /** The voices' loudness now, 0..1 */
    get level() {
      if (!meter) return 0;
      meter.getFloatTimeDomainData(meterBuf);
      let sum = 0;
      for (let i = 0; i < meterBuf.length; i++) sum += meterBuf[i] * meterBuf[i];
      return Math.min(1, Math.sqrt(sum / meterBuf.length) * 6);
    },
    get active() { return active.map((v) => ({ id: v.line.id, channel: v.channel, t: v.t, sound: !!v.src })); },
    get volume() { return volume; },
    setVolume(x) {
      if (!Number.isFinite(+x)) return;
      volume = Math.min(1, Math.max(0, +x));
      if (bus && ctx) bus.gain.setTargetAtTime(volume * BOOST, ctx.currentTime, 0.05);
      try { localStorage.setItem(VOLUME_KEY, String(volume)); } catch { /* storage unavailable */ }
    },
    get subtitles() { return subtitles; },
    setSubtitles(on) {
      subtitles = !!on;
      if (!subtitles) subsEl.replaceChildren();
      try { localStorage.setItem(SUBS_KEY, subtitles ? 'on' : 'off'); } catch { /* storage unavailable */ }
    },
    get ambient() { return ambient; },
    setAmbient(on) { ambient = !!on; },
    /** for testing: start a pedestrian conversation now */
    chatNow() { nextChat = 0; }
  };
}
