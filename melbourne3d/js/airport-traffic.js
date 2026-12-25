// The airliners at Melbourne Airport (js/airport.js): most stand at their gates; a few fly a loop: down the approach
// from the east, a landing roll, off at the west end, along the taxiway to a gate, a wait, a push back, out to the east
// end and off again to the west. Two rules keep them apart: one at a time on the runway, one at a time on the taxiway.
// Every airliner is one instance of one mesh, so the whole lot is one draw.
import * as THREE from 'three/webgpu';
import { sharedAudioContext } from './audio-context.js';
import { AP, RUNWAY, TAXI, GATES } from './airport-data.js';
import { jetGeometry, jetMaterial, herd, AIRLINES } from './airport-models.js';

const WEST = -3400, EAST = -2130, R = 24; // the end taxiways, and how wide the planes turn
const ease = (a, b, k) => a + (b - a) * k;

/** A path of straights with rounded corners, sampled every 2 m: { pts: [x, z, heading], len } */
function path(P, r = R) {
  const raw = [P[0]];
  for (let i = 1; i + 1 < P.length; i++) {
    const [a, b, c] = [P[i - 1], P[i], P[i + 1]], d1 = Math.hypot(a[0] - b[0], a[1] - b[1]), d2 = Math.hypot(c[0] - b[0], c[1] - b[1]), q = Math.min(r, d1 / 2.01, d2 / 2.01);
    const s = [b[0] + ((a[0] - b[0]) / d1) * q, b[1] + ((a[1] - b[1]) / d1) * q], e = [b[0] + ((c[0] - b[0]) / d2) * q, b[1] + ((c[1] - b[1]) / d2) * q];
    for (let k = 0; k <= 12; k++) { const t = k / 12, u = 1 - t; raw.push([u * u * s[0] + 2 * u * t * b[0] + t * t * e[0], u * u * s[1] + 2 * u * t * b[1] + t * t * e[1]]); }
  }
  raw.push(P[P.length - 1]);
  const cum = [0];
  for (let i = 1; i < raw.length; i++) cum.push(cum[i - 1] + Math.hypot(raw[i][0] - raw[i - 1][0], raw[i][1] - raw[i - 1][1]));
  const len = cum[cum.length - 1];
  return { len, at(s, o) {
    s = Math.max(0, Math.min(len, s));
    let i = 1; while (i < raw.length - 1 && cum[i] < s) i++;
    const t = (s - cum[i - 1]) / Math.max(1e-6, cum[i] - cum[i - 1]);
    o.x = ease(raw[i - 1][0], raw[i][0], t); o.z = ease(raw[i - 1][1], raw[i][1], t);
    return o;
  } };
}

export function createAirportTraffic({ parent, night, uNight, movers = 2, parked = 4 }) {
  const Y = AP.y + 0.05, N = movers + parked;
  const geo = jetGeometry(), mat = jetMaterial(uNight);
  const liv = Array.from({ length: N }, (_, i) => i % AIRLINES.length);
  const mesh = herd(geo, mat, N, liv.map((l) => AIRLINES[l].tint), liv);
  mesh.name = 'AirportJets'; mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  // soft shadows on the ground, and lamps
  const blobTex = (() => { const c = document.createElement('canvas'); c.width = c.height = 64; const g = c.getContext('2d'), r = g.createRadialGradient(32, 32, 4, 32, 32, 32); r.addColorStop(0, 'rgba(0,0,0,.62)'); r.addColorStop(1, 'rgba(0,0,0,0)'); g.fillStyle = r; g.fillRect(0, 0, 64, 64); return new THREE.CanvasTexture(c); })();
  const blob = new THREE.InstancedMesh(new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ map: blobTex, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 }), N * 2);
  blob.frustumCulled = false; blob.renderOrder = 3; blob.name = 'AirportJetShadows';
  const LAMPS = [[-17, 4.2, -4.4, 0xff2418, 0], [17, 4.2, -4.4, 0x20ff50, 0], [0, 11.9, -17.5, 0xffffff, 1], [0, 6.1, 1, 0xff2a1a, 2], [2, 2.6, 3.6, 0xfff4d8, 3], [-2, 2.6, 3.6, 0xfff4d8, 3]];
  const lamps = new THREE.InstancedMesh(new THREE.SphereGeometry(0.2, 6, 4), new THREE.MeshBasicMaterial({ fog: false, toneMapped: false }), movers * LAMPS.length);
  lamps.frustumCulled = false; lamps.name = 'AirportJetLamps';
  { const c = new THREE.Color(); for (let i = 0; i < movers; i++) LAMPS.forEach((l, k) => lamps.setColorAt(i * LAMPS.length + k, c.set(l[3]))); }
  parent.add(mesh, blob, lamps);

  const M = new THREE.Matrix4(), Q = new THREE.Quaternion(), E = new THREE.Euler(0, 0, 0, 'YXZ'), P = new THREE.Vector3(), S1 = new THREE.Vector3(1, 1, 1), V = new THREE.Vector3(), S = new THREE.Vector3();
  function set(i, j) {
    E.set(-(j.pitch || 0), j.h, j.roll || 0); Q.setFromEuler(E);
    M.compose(P.set(j.x, j.y, j.z), Q, S1); mesh.setMatrixAt(i, M);
    const up = j.y - Y, k = up > 60 ? 0 : 1 + up / 40;
    E.set(0, j.h, 0); Q.setFromEuler(E);
    blob.setMatrixAt(i * 2, M.compose(P.set(j.x, AP.y + 0.1, j.z), Q, S.set(7 * k, 1, 42 * k)));
    blob.setMatrixAt(i * 2 + 1, M.compose(P.set(j.x - Math.sin(j.h), AP.y + 0.1, j.z - Math.cos(j.h)), Q, S.set(36 * k, 1, 9 * k)));
  }
  const homes = GATES.map((_, i) => i), jets = [];
  // the movers' gates are kept free for them; the rest stand at the others
  const own = [2, 6, 4].slice(0, movers), rest = homes.filter((g) => !own.includes(g)).filter((_, k) => k % 2 === 0 || parked > 4).slice(0, parked);
  const still = rest.map((g) => ({ x: GATES[g].x, y: Y, z: GATES[g].z, h: 0, gate: g }));
  still.forEach((j, k) => set(movers + k, j));

  const hold = { runway: null, taxi: null };
  const take = (k, j) => { if (hold[k] && hold[k] !== j) return false; hold[k] = j; return true; };
  const drop = (k, j) => { if (hold[k] === j) hold[k] = null; };
  const TOUCH = -2230, FAR = 3600, SLOPE = Math.tan((3.4 * Math.PI) / 180), o = { x: 0, z: 0 }, o2 = { x: 0, z: 0 };
  for (let i = 0; i < movers; i++) {
    const G = GATES[own[i]];
    const j = { i, gate: own[i], x: 0, y: Y, z: 0, h: 0, v: 0, s: 0, t: 0, pitch: 0, roll: 0, state: '', thrust: 0.2 };
    j.inn = path([[WEST + 30, RUNWAY.z], [WEST, RUNWAY.z], [WEST, TAXI.z], [G.x, TAXI.z], [G.x, G.z]]);
    j.back = path([[G.x, G.z], [G.x, TAXI.z], [G.x - 46, TAXI.z]]); // pushed back, tail to the west
    j.out = path([[G.x - 46, TAXI.z], [EAST, TAXI.z], [EAST, RUNWAY.z + 45]]);
    j.line = path([[EAST, RUNWAY.z + 45], [EAST, RUNWAY.z], [EAST - 60, RUNWAY.z]]);
    jets.push(j);
  }
  const go = (j, state) => { j.state = state; j.s = 0; j.t = 0; };
  // along a path nose first, or tail first; the heading comes from where it is going
  function follow(j, p, target, dt, tail = false) {
    const left = p.len - j.s, want = Math.min(target, Math.sqrt(Math.max(0, 2 * 1.1 * left)) + 0.25);
    j.v += Math.max(-3 * dt, Math.min(1.1 * dt, want - j.v));
    j.s = Math.min(p.len, j.s + j.v * dt);
    p.at(j.s, o); p.at(Math.min(p.len, j.s + 5), o2);
    if (left > 5.2) { const h = Math.atan2(o2.x - o.x, o2.z - o.z) + (tail ? Math.PI : 0), d = ((h - j.h + Math.PI * 5) % (Math.PI * 2)) - Math.PI; j.h += d * Math.min(1, dt * 2.2); }
    j.x = o.x; j.z = o.z; j.y = Y; j.pitch = 0;
    return j.s >= p.len - 0.05;
  }
  function step(j, dt) {
    j.t += dt;
    switch (j.state) {
      case 'approach': { // down the slope, a flare, wheels on
        if (hold.runway !== j && !take('runway', j) && j.x < TOUCH + 3000) j.x = TOUCH + FAR; // (someone on the runway: it holds, far out in the haze)
        j.x -= j.v * dt; j.h = -Math.PI / 2; j.z = RUNWAY.z;
        const up = Math.max(0, (j.x - TOUCH) * SLOPE);
        j.y = Y + (up < 9 ? (up * up) / 18 + up * 0.5 : up);
        j.pitch = 0.045 + 0.05 * Math.max(0, 1 - up / 14); j.thrust = 0.45;
        if (up <= 0) { go(j, 'roll'); j.puff = 1; }
        break;
      }
      case 'roll': {
        j.v = Math.max(Math.min(22, Math.sqrt(81 + 2.4 * Math.max(0, j.x - WEST - 30))), j.v - (j.t < 1 ? 1.5 : 4.4) * dt); j.x -= j.v * dt; j.y = Y; j.pitch = Math.max(0, j.pitch - dt * 0.06); j.thrust = j.t < 8 ? 0.8 : 0.25;
        if (j.x <= WEST + 30) { j.x = WEST + 30; go(j, 'exit'); }
        break;
      }
      case 'exit': { // clear of the runway, then wait for the taxiway
        j.thrust = 0.2;
        const stop = 78, wait = !take('taxi', j);
        if (wait && j.s > stop) { j.v = 0; if (j.s > stop) drop('runway', j); break; }
        if (j.s > stop) drop('runway', j);
        if (follow(j, j.inn, 12, dt)) { drop('taxi', j); go(j, 'gate'); }
        break;
      }
      case 'gate': j.v = 0; j.h = 0; j.thrust = 0.06; if (j.t > 26 + j.i * 9 && take('taxi', j)) go(j, 'push'); break;
      case 'push': j.thrust = 0.12; if (follow(j, j.back, 3.6, dt, true)) { j.v = 0; go(j, 'start'); } break;
      case 'start': j.thrust = 0.2; if (j.t > 5) go(j, 'out'); break;
      case 'out': j.thrust = 0.24; if (follow(j, j.out, 13, dt)) go(j, 'hold'); break;
      case 'hold': j.v = 0; if (j.t > 2 && take('runway', j)) { drop('taxi', j); go(j, 'line'); } break;
      case 'line': j.thrust = 0.25; if (follow(j, j.line, 6, dt)) go(j, 'takeoff'); break;
      case 'takeoff': {
        j.h = -Math.PI / 2; j.z = RUNWAY.z; j.thrust = j.t < 2 ? 0.6 : 1;
        if (j.t > 2) j.v = Math.min(92, j.v + 5.2 * dt);
        j.x -= j.v * dt;
        if (j.v > 66) { j.pitch = Math.min(0.24, j.pitch + dt * 0.07); if (j.pitch > 0.1) j.climb = Math.min(15, (j.climb || 0) + dt * 5); }
        j.y += (j.climb || 0) * dt;
        if (j.x < AP.x0 - 200) drop('runway', j);
        if (j.x < AP.x0 - 3200) { j.climb = 0; go(j, 'away'); }
        break;
      }
      case 'away': j.y = -400; if (j.t > 14 + j.i * 7) { j.x = TOUCH + FAR; j.v = 66; go(j, 'approach'); } break;
    }
  }
  // where each starts, so there is something to see at once: one on its approach, one about to be pushed back
  jets.forEach((j, i) => {
    if (i === 0) { j.x = TOUCH + 1500; j.v = 66; go(j, 'approach'); } else { const G = GATES[j.gate]; j.x = G.x; j.z = G.z; go(j, 'gate'); j.t = i === 1 ? 22 : 0; }
  });

  // sound: one roar for the loudest jet, filtered noise
  let snd = null;
  function sound(cam, on) {
    let best = null, vol = 0;
    if (on) for (const j of jets) {
      if (j.state === 'away') continue;
      const d = Math.hypot(j.x - cam.x, j.y - cam.y, j.z - cam.z), v = (j.thrust * j.thrust * 0.9 + 0.03) / (1 + (d / 90) ** 1.6);
      if (v > vol) { vol = v; best = j; }
    }
    if (!snd) {
      if (vol < 0.004) return;
      const ctx = sharedAudioContext(); if (!ctx) return;
      const buf = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate), d = buf.getChannelData(0); let b = 0;
      for (let i = 0; i < d.length; i++) { b = b * 0.94 + (Math.random() * 2 - 1) * 0.06; d[i] = b * 4 + (Math.random() * 2 - 1) * 0.12; }
      const src = ctx.createBufferSource(), lp = ctx.createBiquadFilter(), g = ctx.createGain(); src.buffer = buf; src.loop = true; lp.type = 'lowpass'; g.gain.value = 0;
      src.connect(lp).connect(g).connect(ctx.destination); src.start(); snd = { ctx, src, lp, g };
    }
    const T = snd.ctx.currentTime;
    snd.g.gain.setTargetAtTime(Math.min(0.5, vol), T, 0.25);
    if (best) { snd.lp.frequency.setTargetAtTime(500 + best.thrust * 2600, T, 0.4); snd.src.playbackRate.setTargetAtTime(0.7 + best.thrust * 0.5, T, 0.4); }
  }

  let clock = 0;
  function update(dt, cam, loud) {
    clock += dt;
    for (const j of jets) { step(j, dt); set(j.i, j); }
    mesh.instanceMatrix.needsUpdate = blob.instanceMatrix.needsUpdate = true;
    const dark = night() > 0.25, flash = clock % 1.2 < 0.12;
    for (const j of jets) {
      mesh.getMatrixAt(j.i, M);
      const d = Math.hypot(j.x - cam.x, j.y - cam.y, j.z - cam.z), k = Math.max(1, d * 0.006), active = j.state !== 'gate' && j.state !== 'away', runway = /approach|roll|takeoff|line/.test(j.state);
      LAMPS.forEach((l, n) => {
        const on = l[4] === 0 ? dark && active : l[4] === 1 ? active && flash : l[4] === 2 ? active && clock % 1.2 > 0.6 && clock % 1.2 < 0.75 : runway;
        V.set(l[0], l[1], l[2]).applyMatrix4(M);
        lamps.setMatrixAt(j.i * LAMPS.length + n, _L.makeScale(on ? k : 0, on ? k : 0, on ? k : 0).setPosition(V));
      });
    }
    lamps.instanceMatrix.needsUpdate = true;
    sound(cam, loud);
  }
  const _L = new THREE.Matrix4();
  /** Push a body of radius r at (p.x, p.y, p.z) out of any airliner's fuselage; true if it touched one */
  function solid(p, r) {
    let hit = false;
    for (const j of [...jets, ...still]) {
      if (p.y > j.y + 6.5 || p.y + 1.8 < j.y + 1.6) continue;
      const sx = Math.sin(j.h), sz = Math.cos(j.h), dx = p.x - j.x, dz = p.z - j.z, along = dx * sx + dz * sz, side = dx * sz - dz * sx, over = 2 + r - Math.abs(side);
      if (Math.abs(along) > 18 || over <= 0) continue;
      const s = Math.sign(side) || 1; p.x += sz * s * over; p.z -= sx * s * over; hit = true;
    }
    return hit;
  }
  function dispose() {
    parent.remove(mesh, blob, lamps);
    for (const m of [mesh, blob, lamps]) { m.geometry.dispose(); m.material.dispose(); m.dispose(); }
    geo.dispose(); blobTex.dispose();
    if (snd) { snd.src.stop(); snd.g.disconnect(); snd = null; }
  }
  return { update, solid, dispose, jets, still, hold, mesh, mute: () => snd?.g.gain.setTargetAtTime(0, snd.ctx.currentTime, 0.1) };
}
