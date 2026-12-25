// Multiplayer (first version): friends see each other in the same Melbourne. There is no game server: players connect
// peer to peer over WebRTC data channels, finding each other through the public relays of Trystero
// (https://github.com/dmotz/trystero, MIT; the torrent-tracker strategy, then nostr). Everything here is optional: the
// module is only imported by js/main.js behind a try/catch, and Trystero itself is only fetched when a room is opened,
// so the game plays unchanged if multiplayer is never used or the CDN or the relays fail.
//
// Each player sends a small state packet about 10 times a second (position, heading, mode, speed, animation) and the
// others draw them from an interpolation buffer. Position is not validated: this is a friends-only toy, there is nothing
// to cheat for. Events (a horn, a gunshot) play locally at the sender's position; a hit on a friend is sent to them
// alone and their own game takes it off their health ('hit'), then tells whoever did it if it killed them ('died').
//
// Test only: ?mpLocal swaps the transport for a BroadcastChannel between same-origin tabs, with the same messages.
import * as THREE from 'three/webgpu';
import { WEAPON_BY_ID } from './weapons.js';
import { sharedAudioContext } from './audio-context.js';

/** Every sync number lives here. Bandwidth: one 'st' packet is about 90 bytes of JSON at 10 Hz, so roughly 0.9 kB/s up per
 *  peer (a 4-player room: ~2.7 kB/s up, ~2.7 kB/s down). Priority tiers: state (unreliable-ish, latest wins, 10 Hz) over events
 *  (rare, sent at once, rate-limited). */
export const MP_CONFIG = {
  version: 1,                 // protocol version in every packet; others' packets of a different version are ignored
  appId: 'gta-melbourne-mp-v1',
  trysteroVersion: '0.21.5',  // pinned (MIT)
  strategies: ['torrent', 'nostr'],
  sendHz: 10,                 // state packets per second
  interpMs: 100,              // remote players are drawn this far in the past (one packet + jitter)
  smoothRate: 16,             // 1/s: how fast the drawn position eases to the interpolated one
  staleMs: 400,               // no packet for this long: they are shown standing, not running on the spot
  snapDist: 15,               // m: further than this from the interpolated spot the drawn copy jumps (a teleport) instead of gliding
  timeoutMs: 10000,           // a peer silent this long is dropped
  helloMs: 1000,              // ?mpLocal: how often a tab announces itself
  labelRange: 400,            // m: name tags further than this are hidden
  eventMinGapMs: 150,         // own horn / shot packets at most this often
  eventRange: 220,            // m: sounds further than this are skipped
  maxPeers: 7,
  nameMax: 16,
  importTimeoutMs: 12000
};
const RING = 10, STRIDE = 6; // samples kept per peer; t, x, y, z, heading, speed
const NAME_KEY = 'gta-melbourne3d-mp-name';
const CAR_IDS = new Set(['taxi', 'clubbie', 'comodo', 'police', 'strainger', 'barrina', 'territorial', 'motorbike']);
const COLORS = ['#3f8cff', '#43c463', '#ffc21a', '#c46bff', '#ff8a3d', '#2fd6d0', '#ff5fa2', '#9bd13f'];
const CODE_CHARS = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
const TAU = Math.PI * 2;
const finite = (v) => typeof v === 'number' && Number.isFinite(v);

const randomId = () => Math.random().toString(36).slice(2, 10) + Math.random().toString(36).slice(2, 6);
const hashStr = (s) => { let h = 2166136261; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return h >>> 0; };
export function makeRoomCode() {
  let s = '';
  for (let i = 0; i < 4; i++) s += CODE_CHARS[Math.floor(Math.random() * CODE_CHARS.length)];
  return 'MELB-' + s;
}
export const cleanCode = (s) => String(s || '').toUpperCase().replace(/[^A-Z0-9-]/g, '').slice(0, 12);
const cleanName = (s) => String(s ?? '').replace(/[\u0000-\u001f<>]/g, '').trim().slice(0, MP_CONFIG.nameMax);

// ---------------------------------------------------------------------------------------------------------------------
// Transports. Both give the same small interface: { selfId, strategy, send(type, data), on(type, fn), onJoin, onLeave, leave() }
// ---------------------------------------------------------------------------------------------------------------------
async function withTimeout(p, ms, what) {
  let t;
  try { return await Promise.race([p, new Promise((_, rej) => { t = setTimeout(() => rej(new Error(what + ' timed out')), ms); })]); } finally { clearTimeout(t); }
}

async function trysteroTransport(code, strategy) {
  const url = `https://cdn.jsdelivr.net/npm/trystero@${MP_CONFIG.trysteroVersion}/src/${strategy}.js/+esm`;
  const mod = await withTimeout(import(/* @vite-ignore */ url), MP_CONFIG.importTimeoutMs, 'trystero ' + strategy);
  const room = mod.joinRoom({ appId: MP_CONFIG.appId }, code);
  const t = { selfId: mod.selfId, strategy, onJoin: null, onLeave: null, actions: {}, handlers: {} };
  room.onPeerJoin((id) => t.onJoin?.(id));
  room.onPeerLeave((id) => t.onLeave?.(id));
  t.send = (type, data) => {
    let a = t.actions[type];
    if (!a) { const [send, recv] = room.makeAction(type); a = t.actions[type] = send; recv((d, id) => t.handlers[type]?.(d, id)); }
    try { a(data); } catch (e) { /* a channel closing mid-send */ }
  };
  t.on = (type, fn) => { t.handlers[type] = fn; if (!t.actions[type]) { const [send, recv] = room.makeAction(type); t.actions[type] = send; recv((d, id) => t.handlers[type]?.(d, id)); } };
  t.leave = () => { try { room.leave(); } catch (e) { /* already gone */ } };
  return t;
}

function localTransport(code) {
  const bc = new BroadcastChannel('gta-mp-' + code);
  const t = { selfId: randomId(), strategy: 'local', onJoin: null, onLeave: null, handlers: {} };
  const known = new Map(); // id → last heard
  const hear = (id) => { if (!known.has(id)) { known.set(id, 0); t.onJoin?.(id); } known.set(id, performance.now()); };
  bc.onmessage = (e) => {
    const m = e.data;
    if (!m || m.from === t.selfId) return;
    if (m.t === 'hello') hear(m.from);
    else if (m.t === 'bye') { if (known.delete(m.from)) t.onLeave?.(m.from); }
    else if (m.t === 'msg') { hear(m.from); t.handlers[m.type]?.(m.data, m.from); }
  };
  const hello = () => bc.postMessage({ t: 'hello', from: t.selfId });
  hello();
  const iv = setInterval(hello, MP_CONFIG.helloMs);
  t.send = (type, data) => { try { bc.postMessage({ t: 'msg', from: t.selfId, type, data }); } catch (e) { /* closed */ } };
  t.on = (type, fn) => { t.handlers[type] = fn; };
  t.leave = () => { clearInterval(iv); try { bc.postMessage({ t: 'bye', from: t.selfId }); } catch (e) { /* closed */ } bc.close(); };
  return t;
}

// ---------------------------------------------------------------------------------------------------------------------
export function createMultiplayer({ scene, controllerManager: cm, gameplay, cast, mapSystem, cameraSystem }) {
  const params = new URLSearchParams(location.search);
  const $ = (id) => document.getElementById(id);
  const ui = {
    btn: $('btn-multiplayer'), label: $('mp-label'), name: $('mp-name'), lobby: $('mp-lobby'), room: $('mp-room'),
    code: $('mp-code'), codeIn: $('mp-code-input'), create: $('mp-create'), join: $('mp-join'), leave: $('mp-leave'),
    copy: $('mp-copy'), status: $('mp-status'), list: $('mp-list'), tags: $('mp-tags')
  };

  let name = cleanName(localStorage.getItem(NAME_KEY)) || 'Player' + (100 + Math.floor(Math.random() * 900));
  let transport = null, roomCode = '', status = '', connecting = false;
  const peers = new Map();     // id → peer
  const peerList = [];         // the same peers in an array, for the update loop
  const pool = [];             // peers dropped, kept for reuse (their DOM tag and ring)
  const blips = [];            // radar dots handed to the map each frame (grown, never rebuilt)
  let blipCount = 0;

  // temps (the update loop allocates nothing)
  const tmp = { t: 0, x: 0, y: 0, z: 0, h: 0, sp: 0 };
  const proj = new THREE.Vector3();
  let lastSend = 0, lastEventSent = 0, lastPos = null, lastPosT = 0, ownSpeed = 0;
  let nextCheck = 0, waitNoted = false, lastUpdate = 0;

  // ---- avatars -------------------------------------------------------------------------------------------------------
  const carTemplates = new Map(); // id → Promise<Object3D>
  let GLTFLoaderCtor = null;
  function carTemplate(id) {
    let p = carTemplates.get(id);
    if (p) return p;
    p = (async () => {
      if (id === 'motorbike') { const mb = await import('./motorbike.js'); return mb.buildMotorbike().root; }
      if (!GLTFLoaderCtor) GLTFLoaderCtor = (await import('three/addons/loaders/GLTFLoader.js')).GLTFLoader;
      const g = await new GLTFLoaderCtor().loadAsync(new URL(`../../models/custom/${id}.json`, import.meta.url).href);
      g.scene.traverse((o) => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
      (await import('./occupants.js')).addOccupants(g.scene, 1);
      return g.scene;
    })().catch((e) => { console.warn('[multiplayer] no model for', id, e); carTemplates.delete(id); return null; });
    carTemplates.set(id, p);
    return p;
  }
  /** The body shown for a remote player in a vehicle (kind 'car:<id>', 'bike', 'heli'); built once per peer and kind */
  function wantBody(p, kind) {
    if (p.bodyKind === kind) return;
    p.bodyKind = kind;
    if (p.body) { scene.remove(p.body); p.body = null; }
    const mine = kind;
    const done = (obj) => {
      if (!obj || p.bodyKind !== mine || p.gone) return;
      const wrap = new THREE.Group();
      wrap.rotation.order = 'YXZ';
      wrap.add(obj);
      p.body = wrap;
      scene.add(wrap);
    };
    if (kind.startsWith('car:')) carTemplate(kind.slice(4)).then((tpl) => done(tpl && tpl.clone(true)));
    else {
      const src = kind === 'bike' ? cm.entities.cyclist?.mesh : cm.entities.helicopter?.mesh;
      if (src) { const c = src.clone(true); c.visible = true; c.position.set(0, 0, 0); c.rotation.set(0, 0, 0); done(c); }
    }
  }

  // ---- peers ---------------------------------------------------------------------------------------------------------
  function addPeer(id) {
    if (peers.has(id) || peers.size >= MP_CONFIG.maxPeers) return peers.get(id) || null;
    const p = pool.pop() || { ring: new Float64Array(RING * STRIDE), tag: null, blip: { x: 0, z: 0, kind: 'friend', color: '#3f8cff', size: 4, edge: true } };
    p.id = id; p.key = 'mp_' + id; p.name = 'Player'; p.color = COLORS[hashStr(id) % COLORS.length];
    p.head = 0; p.count = 0; p.lastSeen = performance.now(); p.gone = false;
    p.mode = 'foot'; p.car = 'comodo'; p.anim = 'idle'; p.speed = 0; p.fall = 0;
    p.sx = p.sy = p.sz = p.sh = 0; p.fresh = true; p.body = null; p.bodyKind = ''; p.shown = '';
    p.weapon = 'pistol'; p.armed = p.aiming = p.fired = false; p.ay = p.ap = 0; p.muzzle = null; p.hitT = 0;
    p.flash = 0; p.flashMesh = null; p.hasState = false;
    p.blip.color = p.color;
    if (!p.tag && ui.tags) { p.tag = document.createElement('div'); p.tag.className = 'mp-tag'; ui.tags.appendChild(p.tag); }
    if (p.tag) { p.tag.textContent = p.name; p.tag.style.setProperty('--mp-col', p.color); p.tag.hidden = true; p.tx = p.ty = -1; }
    peers.set(id, p); peerList.push(p);
    renderList();
    sendState(true); // so the newcomer sees us at once
    return p;
  }
  function dropPeer(id) {
    const p = peers.get(id);
    if (!p) return;
    p.gone = true;
    peers.delete(id);
    peerList.splice(peerList.indexOf(p), 1);
    cast?.setActor(p.key, cast.playerModel, null);
    if (p.body) { scene.remove(p.body); p.body = null; }
    cast?.setGunman?.(p.key, cast.playerModel, null);
    if (p.flashMesh) p.flashMesh.visible = false;
    if (p.tag) p.tag.hidden = true;
    pool.push(p);
    renderList();
  }

  // ---- receiving -----------------------------------------------------------------------------------------------------
  function onState(d, id) {
    if (!d || d.v !== MP_CONFIG.version || !finite(d.x) || !finite(d.y) || !finite(d.z) || !finite(d.h)) return;
    const p = peers.get(id) || addPeer(id);
    if (!p) return;
    const now = performance.now();
    p.lastSeen = now;
    if (typeof d.n === 'string') { const n = cleanName(d.n) || 'Player'; if (n !== p.name) { p.name = n; if (p.tag) p.tag.textContent = n; renderList(); } }
    // what they hold and where they point it: seen from here as they are, not just running about
    p.weapon = typeof d.w === 'string' && Object.hasOwn(WEAPON_BY_ID, d.w) ? d.w : 'pistol';
    p.armed = d.g === 1; p.aiming = d.g === 1 && d.i === 1;
    p.ay = finite(d.ay) ? d.ay : d.h; p.ap = finite(d.ap) ? Math.max(-1.5, Math.min(1.5, d.ap)) : 0;
    p.mode = d.m === 'car' || d.m === 'bike' || d.m === 'heli' ? d.m : 'foot';
    if (typeof d.c === 'string' && CAR_IDS.has(d.c)) p.car = d.c;
    p.anim = d.a === 'run' || d.a === 'walk' || d.a === 'dead' ? d.a : 'idle';
    const o = p.head * STRIDE, r = p.ring;
    r[o] = now; r[o + 1] = d.x; r[o + 2] = d.y; r[o + 3] = d.z; r[o + 4] = d.h; r[o + 5] = finite(d.s) ? d.s : 0;
    p.head = (p.head + 1) % RING;
    if (p.count < RING) p.count++;
    p.hasState = true;
  }
  // Friends shooting friends. The shooter's game decides what was hit (what they saw under the crosshair), the victim's what it costs
  function onHit(d, p) {
    if (d.to !== transport?.selfId || !finite(d.d) || d.d <= 0 || !gameplay || cm.activeMode !== 'person' || gameplay.state.dying) return;
    gameplay.hurtPlayer(Math.min(200, d.d), p.sx, p.sz);
    p.hitT = 1.6; // (an arrow points to them: update())
    if (!gameplay.state.dying) return;
    say(`${p.name} took you out`);
    transport.send('ev', { v: MP_CONFIG.version, k: 'died', by: p.id });
    sendState(true);
  }
  // Which way a friend's shots are coming from: a red arrow round the crosshair, pointing at them, while they are hitting you
  let elFrom = null;
  function showFrom(p, on) {
    if (!elFrom) {
      if (!on) return;
      elFrom = document.createElement('div');
      elFrom.style.cssText = 'position:fixed;left:50%;top:50%;width:0;height:0;z-index:61;pointer-events:none';
      elFrom.innerHTML = '<i style="position:absolute;left:-26px;top:-128px;width:52px;height:22px;background:#ff3b30;clip-path:polygon(50% 0,100% 100%,50% 70%,0 100%)"></i>';
      document.body.append(elFrom);
    }
    elFrom.hidden = !on;
    if (!on) return;
    const c = cameraSystem.camera, e = c.matrixWorld.elements, dx = p.sx - c.position.x, dz = p.sz - c.position.z;
    elFrom.style.transform = `rotate(${Math.atan2(dx * e[0] + dz * e[2], -(dx * e[8] + dz * e[10]))}rad)`;
    elFrom.style.opacity = Math.min(1, p.hitT);
  }
  let elSay = null, sayT = 0;
  function say(text) {
    if (!elSay) { elSay = document.createElement('div'); elSay.style.cssText = 'position:fixed;left:50%;top:24%;transform:translateX(-50%);z-index:62;pointer-events:none;padding:8px 16px;border-radius:999px;background:rgba(10,12,16,.75);color:#fff;font:800 16px/1.2 Inter,system-ui,sans-serif;transition:opacity .3s'; document.body.append(elSay); }
    elSay.textContent = text; elSay.style.opacity = '1';
    clearTimeout(sayT); sayT = setTimeout(() => { elSay.style.opacity = '0'; }, 2800);
  }
  if (gameplay) {
    const onFoot = [];
    /** The friends a shot can hit: on foot and alive */
    gameplay.friends = () => { onFoot.length = 0; if (transport) for (const p of peerList) if (p.hasState && p.mode === 'foot' && p.anim !== 'dead') onFoot.push(p); return onFoot; };
    gameplay.hitFriend = (p, dmg) => { if (transport) transport.send('ev', { v: MP_CONFIG.version, k: 'hit', to: p.id, d: Math.round(dmg * 10) / 10 }); };
  }
  const flashGeo = new THREE.SphereGeometry(0.22, 8, 6);
  const flashMat = new THREE.MeshBasicMaterial({ color: 0xffd27a });
  function onEvent(d, id) {
    if (!d || d.v !== MP_CONFIG.version) return;
    const p = peers.get(id);
    if (!p || !p.hasState) return;
    if (d.k === 'hit') { onHit(d, p); return; }
    if (d.k === 'died') { say(d.by === transport?.selfId ? `You took out ${p.name}` : `${p.name} went down`); if (d.by === transport?.selfId) gameplay?.killMark?.(); return; }
    const ent = cm.getActiveEntity();
    const dist = Math.hypot(p.sx - ent.position.x, p.sz - ent.position.z);
    if (dist > MP_CONFIG.eventRange) return;
    if (d.k === 'horn') beep(dist);
    else if (d.k === 'shot') {
      bang(dist);
      if (!p.flashMesh) { p.flashMesh = new THREE.Mesh(flashGeo, flashMat); p.flashMesh.frustumCulled = false; scene.add(p.flashMesh); }
      p.flash = 0.07; p.fired = true;
      const m = p.muzzle, y = p.aiming ? p.ay : p.sh, c = Math.cos(p.ap || 0), x0 = m ? m.x : p.sx + Math.sin(y) * 0.7, y0 = m ? m.y : p.sy + 1.4, z0 = m ? m.z : p.sz + Math.cos(y) * 0.7;
      if (p.mode === 'foot') gameplay?.tracer?.(x0, y0, z0, x0 + Math.sin(y) * c * 60, y0 + Math.sin(p.ap || 0) * 60, z0 + Math.cos(y) * c * 60);
    }
  }

  // ---- sounds: synthesised, through the game's one AudioContext (null before the first click: then silent) ----------------
  function beep(dist) {
    const ctx = sharedAudioContext();
    if (!ctx) return;
    const t = ctx.currentTime, g = ctx.createGain();
    g.gain.setValueAtTime(0.18 / (1 + dist / 25), t);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.45);
    g.connect(ctx.destination);
    for (const f of [392, 494]) { const o = ctx.createOscillator(); o.type = 'sawtooth'; o.frequency.value = f; o.connect(g); o.start(t); o.stop(t + 0.5); }
  }
  function bang(dist) {
    const ctx = sharedAudioContext();
    if (!ctx) return;
    const t = ctx.currentTime, len = 0.18, n = Math.floor(ctx.sampleRate * len);
    const buf = ctx.createBuffer(1, n, ctx.sampleRate), d = buf.getChannelData(0);
    for (let i = 0; i < n; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / n, 3);
    const src = ctx.createBufferSource(); src.buffer = buf;
    const f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 1800;
    const g = ctx.createGain(); g.gain.value = 0.5 / (1 + dist / 25);
    src.connect(f).connect(g).connect(ctx.destination);
    src.start(t);
  }

  // ---- sending -------------------------------------------------------------------------------------------------------
  const r2 = (v) => Math.round(v * 100) / 100;
  function sendState(force) {
    if (!transport) return;
    const now = performance.now();
    if (!force && now - lastSend < 1000 / MP_CONFIG.sendHz) return;
    const dtS = (now - lastSend) / 1000;
    lastSend = now;
    const am = cm.activeMode, ent = cm.getActiveEntity();
    if (!ent) return;
    const pos = ent.position;
    if (lastPos && dtS > 0 && dtS < 1) ownSpeed = Math.hypot(pos.x - lastPos.x, pos.z - lastPos.z) / dtS;
    else ownSpeed = 0;
    if (!lastPos) lastPos = new THREE.Vector3();
    lastPos.copy(pos);
    const mode = am === 'car' ? 'car' : am === 'cyclist' ? 'bike' : am === 'helicopter' ? 'heli' : 'foot';
    let car = '';
    if (mode === 'car') { const id = gameplay?.carInfo?.()?.id; car = id && CAR_IDS.has(id) ? id : 'comodo'; }
    const gs = mode === 'foot' ? gameplay?.state : null, aim = !!(gs?.armed && cm.aiming);
    transport.send('st', {
      v: MP_CONFIG.version, x: r2(pos.x), y: r2(pos.y), z: r2(pos.z), h: r2(ent.heading || 0), s: r2(ownSpeed),
      m: mode, c: car, a: mode === 'foot' && gameplay?.state.dying ? 'dead' : ownSpeed > 4.2 ? 'run' : ownSpeed > 0.4 ? 'walk' : 'idle', n: name,
      ...(gs ? { w: gs.weapon, g: gs.armed ? 1 : 0, i: aim ? 1 : 0, ...(aim ? { ay: r2(cm.aimYaw), ap: r2(cm.aimPitch || 0) } : null) } : null)
    });
  }
  function sendEvent(kind) {
    if (!transport) return;
    const now = performance.now();
    if (now - lastEventSent < MP_CONFIG.eventMinGapMs) return;
    lastEventSent = now;
    transport.send('ev', { v: MP_CONFIG.version, k: kind });
  }
  window.addEventListener('mp-horn', () => { if (transport) { sendState(true); sendEvent('horn'); } });
  window.addEventListener('mp-shot', () => { if (transport) { sendState(true); sendEvent('shot'); } });

  // ---- per frame -----------------------------------------------------------------------------------------------------
  function sampleRing(p, rt) {
    const r = p.ring;
    let a = -1, b = -1;
    for (let k = 0; k < p.count; k++) {
      const j = (p.head - 1 - k + RING * 2) % RING;
      if (r[j * STRIDE] <= rt) { a = j; break; }
      b = j;
    }
    if (a < 0) a = b; // all newer than the render time (just joined): the oldest
    const oa = a * STRIDE;
    if (b < 0 || b === a) { tmp.x = r[oa + 1]; tmp.y = r[oa + 2]; tmp.z = r[oa + 3]; tmp.h = r[oa + 4]; tmp.sp = r[oa + 5]; return; }
    const ob = b * STRIDE;
    const span = r[ob] - r[oa];
    const f = span > 0 ? Math.min(1, Math.max(0, (rt - r[oa]) / span)) : 1;
    tmp.x = r[oa + 1] + (r[ob + 1] - r[oa + 1]) * f;
    tmp.y = r[oa + 2] + (r[ob + 2] - r[oa + 2]) * f;
    tmp.z = r[oa + 3] + (r[ob + 3] - r[oa + 3]) * f;
    tmp.sp = r[oa + 5] + (r[ob + 5] - r[oa + 5]) * f;
    const dh = Math.atan2(Math.sin(r[ob + 4] - r[oa + 4]), Math.cos(r[ob + 4] - r[oa + 4]));
    tmp.h = r[oa + 4] + dh * f;
  }

  function update(dt) {
    if (!transport) return;
    const now = performance.now();
    sendState(false);
    if (now > nextCheck) {
      nextCheck = now + 1000;
      for (let i = peerList.length - 1; i >= 0; i--) if (now - peerList[i].lastSeen > MP_CONFIG.timeoutMs) dropPeer(peerList[i].id);
      if (!peerList.length && !waitNoted && roomCode && !connecting && now - roomT > 10000) { waitNoted = true; setStatus(`Waiting for friends (code ${roomCode}). If nobody can join, the public relays may be blocked on this network.`); }
    }
    const rt = now - MP_CONFIG.interpMs;
    const wall = Math.min(0.25, (now - lastUpdate) * 0.001); lastUpdate = now; // (wall-clock: the game's dt is capped, which would slow the easing on a slow frame)
    if (wall > dt) dt = wall;
    const k = 1 - Math.exp(-MP_CONFIG.smoothRate * dt);
    blipCount = 0;
    for (let i = 0; i < peerList.length; i++) {
      const p = peerList[i];
      if (!p.hasState) continue;
      sampleRing(p, rt);
      if (now - p.lastSeen > MP_CONFIG.staleMs) tmp.sp = 0;
      const ox = p.sx, oz = p.sz;
      if (p.fresh || Math.hypot(tmp.x - p.sx, tmp.z - p.sz) > MP_CONFIG.snapDist) { p.sx = tmp.x; p.sy = tmp.y; p.sz = tmp.z; p.sh = tmp.h; p.speed = tmp.sp; p.fresh = false; }
      else {
        p.sx += (tmp.x - p.sx) * k; p.sy += (tmp.y - p.sy) * k; p.sz += (tmp.z - p.sz) * k;
        p.sh += Math.atan2(Math.sin(tmp.h - p.sh), Math.cos(tmp.h - p.sh)) * k;
        p.speed += (tmp.sp - p.speed) * k;
      }
      if (p.mode === 'foot') {
        if (p.body) p.body.visible = false;
        p.bodyKind = '';
if (cast) {
          // the way they go against the way they face: gun up, they step sideways or back
          const vx = p.sx - ox, vz = p.sz - oz, dead = p.anim === 'dead';
          if (Math.hypot(vx, vz) > 0.25 * dt) p.go = Math.atan2(vx, vz);
          const rel = Math.atan2(Math.sin((p.go ?? p.sh) - p.sh), Math.cos((p.go ?? p.sh) - p.sh)), r = Math.abs(rel);
          const g = cast.setGunman(p.key, cast.playerModel, { x: p.sx, y: p.sy, z: p.sz, heading: p.sh, speed: dead ? 0 : p.speed, dt, dead,
            weapon: p.weapon, armed: p.armed, aiming: p.aiming && !dead, yaw: p.aiming ? p.ay : p.sh, pitch: p.aiming ? p.ap : 0, fire: p.fired, hurt: false,
            step: p.aiming && p.speed > 0.3 ? (r > 2.1 ? 'back' : r > 1.05 ? (rel > 0 ? 'strafe_left' : 'strafe_right') : null) : null });
          p.fired = false;
          p.muzzle = g?.muzzle || null;
        }
        p.shown = 'foot';
      } else {
        cast?.setGunman?.(p.key, cast.playerModel, null);
        p.muzzle = null;
        wantBody(p, p.mode === 'car' ? 'car:' + p.car : p.mode);
        if (p.body) {
          p.body.visible = true;
          p.body.position.set(p.sx, p.sy, p.sz);
          p.body.rotation.y = p.sh;
        }
        p.shown = p.mode;
      }
      if (p.flash > 0) {
        p.flash -= dt;
        if (p.flashMesh) {
          p.flashMesh.visible = p.flash > 0;
          if (p.muzzle && p.mode === 'foot') p.flashMesh.position.copy(p.muzzle);
          else p.flashMesh.position.set(p.sx + Math.sin(p.sh) * 0.7, p.sy + 1.4, p.sz + Math.cos(p.sh) * 0.7);
        }
      } else if (p.flashMesh?.visible) p.flashMesh.visible = false;
      const b = p.blip;
      b.x = p.sx; b.z = p.sz;
      if (blipCount < blips.length) blips[blipCount] = b; else blips.push(b);
      blipCount++;
    }
    blips.length = blipCount;
    let from = null;
    for (const p of peerList) if (p.hitT > 0) { p.hitT -= dt; if (!from || p.hitT > from.hitT) from = p; }
    showFrom(from, !!from && from.hitT > 0);
  }

  /** After the camera has moved: float each name tag over its player */
  function updateLabels() {
    if (!transport || !peerList.length) return;
    const cam = cameraSystem.camera;
    const W = innerWidth, H = innerHeight;
    const ent = cm.getActiveEntity();
    for (let i = 0; i < peerList.length; i++) {
      const p = peerList[i], el = p.tag;
      if (!el) continue;
      if (!p.hasState) { el.hidden = true; continue; }
      const above = p.mode === 'heli' ? 4 : p.mode === 'car' ? 2.3 : p.mode === 'bike' ? 2.4 : 2.25;
      proj.set(p.sx, p.sy + above, p.sz).project(cam);
      const d = ent ? Math.hypot(p.sx - ent.position.x, p.sz - ent.position.z) : 0;
      const on = proj.z < 1 && proj.z > -1 && Math.abs(proj.x) < 1.1 && Math.abs(proj.y) < 1.1 && d < MP_CONFIG.labelRange;
      if (el.hidden === on) el.hidden = !on;
      if (!on) continue;
      const x = Math.round((proj.x * 0.5 + 0.5) * W), y = Math.round((-proj.y * 0.5 + 0.5) * H);
      if (x !== p.tx || y !== p.ty) { p.tx = x; p.ty = y; el.style.transform = `translate(${x}px, ${y}px) translate(-50%, -100%)`; }
    }
  }

  // ---- rooms ---------------------------------------------------------------------------------------------------------
  let roomT = 0;
  function setStatus(s) { status = s; if (ui.status) ui.status.textContent = s; }
  function refreshUi() {
    const inRoom = !!roomCode;
    if (ui.lobby) ui.lobby.hidden = inRoom;
    if (ui.room) ui.room.hidden = !inRoom;
    if (ui.code) ui.code.textContent = roomCode;
    if (ui.label) ui.label.textContent = inRoom ? `MP ${1 + peerList.length}` : 'Multiplayer';
    ui.btn?.classList.toggle('active', inRoom);
    renderList();
  }
  function renderList() {
    if (ui.label && roomCode) ui.label.textContent = `MP ${1 + peerList.length}`;
    if (!ui.list) return;
    ui.list.textContent = '';
    const add = (n, color, extra) => {
      const li = document.createElement('div');
      li.className = 'mp-row';
      const dot = document.createElement('span'); dot.className = 'mp-dot'; dot.style.background = color;
      const nm = document.createElement('span'); nm.className = 'pop-name'; nm.textContent = n + extra;
      li.append(dot, nm);
      ui.list.appendChild(li);
    };
    if (roomCode) add(name, '#ffffff', ' (you)');
    for (const p of peerList) add(p.name, p.color, '');
  }

  async function join(rawCode) {
    const code = cleanCode(rawCode);
    if (!code || connecting) return false;
    if (transport) leave();
    connecting = true;
    roomCode = code;
    roomT = performance.now(); waitNoted = false;
    setStatus('Connecting...');
    refreshUi();
    try {
      if (params.has('mpLocal')) transport = localTransport(code);
      else {
        const order = params.get('mpStrategy') ? [params.get('mpStrategy')] : MP_CONFIG.strategies;
        let err = null;
        for (const s of order) { try { transport = await trysteroTransport(code, s); break; } catch (e) { err = e; console.warn('[multiplayer]', s, e); } }
        if (!transport) throw err || new Error('no transport');
      }
    } catch (e) {
      console.warn('[multiplayer] could not connect', e);
      connecting = false; roomCode = ''; transport = null;
      setStatus('Could not reach the matchmaking relays (blocked or offline). Multiplayer is unavailable right now.');
      refreshUi();
      if (ui.status) ui.status.hidden = false;
      return false;
    }
    transport.onJoin = (id) => { addPeer(id); };
    transport.onLeave = (id) => dropPeer(id);
    transport.on('st', onState);
    transport.on('ev', onEvent);
    connecting = false;
    lastSend = 0; lastPos = null;
    setStatus(`Connected (${transport.strategy}). Share the code ${code}.`);
    mapUnsub = mapSystem?.addBlipSource?.(() => blips) || null;
    refreshUi();
    sendState(true);
    return true;
  }
  let mapUnsub = null;
  function leave() {
    if (transport) { try { transport.leave(); } catch (e) { /* ignore */ } }
    transport = null; roomCode = ''; connecting = false;
    for (let i = peerList.length - 1; i >= 0; i--) dropPeer(peerList[i].id);
    blips.length = 0; blipCount = 0;
    if (mapUnsub) { mapUnsub(); mapUnsub = null; }
    setStatus('');
    refreshUi();
  }
  const inviteUrl = () => `${location.origin}${location.pathname}?room=${roomCode}`;

  // ---- UI wiring -----------------------------------------------------------------------------------------------------
  if (ui.name) {
    ui.name.value = name;
    ui.name.addEventListener('input', () => {
      const n = cleanName(ui.name.value);
      if (!n) return;
      name = n;
      try { localStorage.setItem(NAME_KEY, n); } catch (e) { /* private mode */ }
      renderList();
    });
  }
  ui.create?.addEventListener('click', () => join(makeRoomCode()));
  ui.join?.addEventListener('click', () => { if (ui.codeIn?.value) join(ui.codeIn.value); });
  ui.codeIn?.addEventListener('keydown', (e) => { if (e.key === 'Enter' && ui.codeIn.value) join(ui.codeIn.value); });
  ui.leave?.addEventListener('click', leave);
  ui.copy?.addEventListener('click', async () => {
    const url = inviteUrl();
    try { await navigator.clipboard.writeText(url); ui.copy.querySelector('.pop-name').textContent = 'Copied!'; }
    catch (e) { ui.copy.querySelector('.pop-name').textContent = url; }
    setTimeout(() => { const n = ui.copy.querySelector('.pop-name'); if (n) n.textContent = 'Copy invite link'; }, 2500);
  });
  if (ui.btn) ui.btn.hidden = false;
  refreshUi();

  const api = {
    update, updateLabels, join, leave,
    create: () => join(makeRoomCode()),
    get room() { return roomCode; },
    get connected() { return !!transport; },
    get selfId() { return transport?.selfId || null; },
    get name() { return name; },
    /** Debug / tests: the remote players and what is drawn for each */
    peers() {
      return peerList.map((p) => ({
        id: p.id, name: p.name, anim: p.anim, x: p.sx, y: p.sy, z: p.sz, mode: p.mode, car: p.car, shown: p.shown,
        avatar: p.mode === 'foot' ? !!cast?.actor?.(p.key)?.group?.visible : !!p.body?.visible,
        label: !!p.tag && !p.tag.hidden
      }));
    }
  };
  const want = cleanCode(params.get('room'));
  if (want) join(want);
  return api;
}
