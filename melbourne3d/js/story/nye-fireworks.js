// js/story/nye-fireworks.js: the New Year's Eve show over the city behind the last scene (js/story/rat9.js). A line of rooftops
// across the CBD fires together, in phases that change the colour of the whole skyline (gold, white and pink with lasers,
// crimson, orange, violet, then a white and gold finale), with a bank of smoke lit from under. Everything is one instanced
// draw call: the whole show is worked out once when it starts, and the vertex shader moves every star from its birth time,
// so nothing is uploaded or allocated while it plays. Blended as colour already multiplied by its cover: sparks give no cover (they
// only add light), smoke does (grey billows from one 64px noise texture made here). dispose() takes all of it away.
import * as THREE from 'three/webgpu';
import { attribute, uniform, uniformArray, varying, positionGeometry, cameraProjectionMatrix, cameraViewMatrix, texture, float, int, vec2, vec3, vec4, exp, sin, cos, fract, max, min, mix, step, smoothstep, length, clamp, select, Fn } from 'three/tsl';

/** Where they're fired from: [x, z, roof height if no building is found there] */
const SITES = [[-1120, -492, 284], [-980, -200, 190], [-872, 76, 264], [-730, -30, 205], [-600, -270, 180], [-420, -776, 273], [-321, -521, 235],
  [-230, -250, 190], [-142, -733, 290], [40, -330, 200], [162, -559, 160], [286, -63, 283]];
const RIVER = [-930, 385, 0];
const C = { gold: [1.0, 0.52, 0.14], warm: [1.0, 0.72, 0.36], white: [0.92, 0.94, 1.0], silver: [0.72, 0.8, 1.0], pink: [1.0, 0.24, 0.5], crimson: [0.8, 0.0, 0.008], magenta: [0.7, 0.0, 0.1], orange: [1.0, 0.27, 0.015], violet: [0.34, 0.07, 1.0], blue: [0.05, 0.2, 1.0], green: [0.1, 1.0, 0.28] };
/** [from (s), the colour of the light on the smoke from below] */
const SMOKE = [[0, [0.2, 0.105, 0.045]], [6, [0.2, 0.12, 0.17]], [11, [0.27, 0.0, 0.006]], [15.2, [0.36, 0.11, 0.01]], [16.8, [0.11, 0.05, 0.36]], [18.4, [0.25, 0.245, 0.25]], [27.5, [0.27, 0.16, 0.2]]];
export const SHOW = { lead: 4, finale: 18.4, end: 32 };
const KIND = { streak: 0, glow: 1, smoke: 2, laser: 3, strobe: 4 };

export function createNyeFireworks({ scene, camera, renderer, colliders = [], density = 1, calm = false, audio = null, origin }) {
  let seed = 2027;
  const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const between = (a, b) => a + rnd() * (b - a);
  // on each site, the tallest roof near the mark
  const far = camera.far * 0.85;
  const place = ([x, z, y], river) => {
    let top = -Infinity;
    if (!river) for (const c of colliders) if (c.maxX > x - 45 && c.minX < x + 45 && c.maxZ > z - 45 && c.minZ < z + 45 && c.maxY > top && c.maxY < 400 && c.maxX - c.minX > 10) { top = c.maxY; }
    if (!(top > 100)) top = y;
    // (a short view: the whole thing drawn in closer, smaller by as much, so it looks the same)
    const d = Math.hypot(x - origin.x, z - origin.z), s = Math.min(1, far / d);
    return { x: origin.x + (x - origin.x) * s, z: origin.z + (z - origin.z) * s, y: river ? top : origin.y + (Math.max(top, origin.y - 75) - origin.y) * s, s };
  };
  const sites = SITES.map((s) => place(s));
  const river = place(RIVER, true);
  const all = [...sites, river];

  // ---- the show, worked out ----------------------------------------------------------------------------------------
  const list = []; // 16 numbers each
  const events = []; // { t, site, color, big, kind }: for the light, the smoke's glow and the sound
  const add = (ox, oy, oz, t0, vx, vy, vz, life, c, k, width, drag, grav, trail, kind) => list.push([ox, oy, oz, t0, vx, vy, vz, life, c[0] * k, c[1] * k, c[2] * k, width, drag, grav, trail, kind]);
  const sphere = () => { const u = rnd() * 2 - 1, a = rnd() * Math.PI * 2, q = Math.sqrt(1 - u * u); return [q * Math.cos(a), u, q * Math.sin(a)]; };
  const many = (n) => Math.max(5, Math.round(n * density));
  // a big soft flash of light in the air
  const flash = (x, y, z, t, c, k, size, life) => add(x, y, z, t, 0, 0, 0, life, c, k, size, 1, 0, 0, KIND.glow);
  // a spark of silver that droops: three short pieces after each other, so its path bends
  const droop = (x, y, z, t, dir, v, life, col, width, s, bright) => { for (let q = 0; q < 3; q++) add(x, y, z, t + q * 0.2, dir[0] * v, dir[1] * v, dir[2] * v, life, col, (4.2 - q * 1.2) * bright, (width - q * 0.45) * s, 1.3, 20 * s, 0.24, KIND.streak); };
  /** A round shell over site i: kind 'peony' | 'chrys' | 'willow' | 'palm' | 'ring' | 'crackle' */
  function shell(i, t, kind, color, { rise = between(45, 120), r = between(48, 78), dx = between(-45, 45), bright = 1 } = {}) {
    const S = all[i], s = S.s, x = S.x + dx * s, y = S.y + rise * s, z = S.z + between(-35, 35) * s, T = 0.75;
    if (t > 0) { // the shell going up, flickering
      const k = 1.5, f = k / (1 - Math.exp(-k * T));
      add(S.x, S.y, S.z, t - T, (x - S.x) * f, (y - S.y) * f, (z - S.z) * f, T, C.warm, 1.3, 1.6 * s, k, 0, 0.22, KIND.streak);
    }
    r *= s * 1.35;
    events.push({ t, site: i, color, big: r > 84 * s });
    flash(x, y, z, t, color, 0.55 * bright, r * 1.9, 0.7);
    flash(x, y, z, t, C.white, 3.2 * bright, r * 0.55, 0.4);
    const star = (dir, speed, k, g, life, trail, width, col = color, boost = 4.4, delay = 0, type = KIND.streak) => add(x, y, z, t + delay, dir[0] * speed, dir[1] * speed, dir[2] * speed, life, col, boost * bright, width * 1.5 * s, k, g * s, trail * 1.3, type);
    if (kind === 'silver') for (let n = many(55); n--;) droop(x, y, z, t, sphere(), r * 1.5 * between(0.7, 1.1), between(2.2, 3.2), n % 3 ? C.silver : C.white, 2.1, s, bright);
    else if (kind === 'peony') for (let n = many(140); n--;) star(sphere(), r * 2.1 * between(0.82, 1.05), 2.1, 9, between(1.3, 2), 0.13, 1.9);
    else if (kind === 'chrys') for (let n = many(125); n--;) star(sphere(), r * 2.0 * between(0.86, 1.06), 1.75, 8, between(1.7, 2.4), 0.55, 1.35);
    else if (kind === 'willow') for (let n = many(60); n--;) { const d = sphere(), v = r * 1.25 * between(0.75, 1.1), life = between(2.8, 4.2); for (let q = 0; q < 3; q++) star(d, v, 1.25, 15, life, 0.3, 1.5 - q * 0.35, C.gold, 2.6 - q * 0.8, q * 0.28); }
    else if (kind === 'palm') for (let a = 0; a < 9; a++) { const an = (a / 9) * Math.PI * 2 + rnd() * 0.4, el = between(0.1, 0.75); for (let n = many(8); n--;) star([Math.cos(an) * Math.cos(el) + between(-0.04, 0.04), Math.sin(el) + between(-0.04, 0.04), Math.sin(an) * Math.cos(el)], r * 2.1 * between(0.6, 1), 1.7, 16, between(1.8, 2.5), 0.4, 2.4, color, 2.8); }
    else if (kind === 'ring') { const tilt = between(-0.5, 0.5); for (let n = many(60), m = n; n--;) { const a = (n / m) * Math.PI * 2; star([Math.cos(a), Math.sin(a) * Math.cos(tilt), Math.sin(a) * Math.sin(tilt)], r * 2.1, 2.1, 7, 1.7, 0.12, 2.3); } }
    if (kind === 'crackle' || kind === 'willow') for (let n = many(kind === 'crackle' ? 100 : 30); n--;) star(sphere(), r * 2.2 * between(0.3, 1), 2.3, 12, between(0.5, 1.3), 0.03, 2.1, C.white, 3.4, between(0.25, 1.1) + (kind === 'willow' ? 0.9 : 0), KIND.strobe);
  }
  /** Low fans and mines straight off a roof: comets thrown up and out, a white-hot mouth under them */
  function fan(i, t, color, { n = 40, spread = 0.75, speed = between(140, 215), trail = 0.42, tilt = between(-0.25, 0.25), tail = false } = {}) {
    const S = all[i], s = S.s, m = many(n);
    for (let q = 0; q < m; q++) {
      const a = tilt + (q / (m - 1) - 0.5) * 2 * spread + between(-0.06, 0.06), v = speed * between(0.5, 1) * s;
      add(S.x, S.y, S.z, t + rnd() * 0.3, Math.sin(a) * v, Math.cos(a) * v, between(-0.15, 0.15) * v, between(1, 1.9), color, 4.4, 2.7 * s, 1.5, 18 * s, trail, KIND.streak);
      // feathery silver: pieces that tip over and fall from the top of the fan
      if (tail && q % 2 === 0) droop(S.x + Math.sin(a) * v * 0.45, S.y + Math.cos(a) * v * 0.45, S.z, t + 0.7 + rnd() * 0.35, [Math.sin(a + between(-0.5, 0.5)), between(-0.1, 0.5), between(-0.4, 0.4)], v * between(0.18, 0.4), between(1.4, 2.4), C.silver, 1.7, s, 0.75);
    }
    events.push({ t, site: i, color, big: false, soft: true });
    flash(S.x, S.y + 14 * s, S.z, t, color, 0.8, 85 * s, 1);
    flash(S.x, S.y + 5 * s, S.z, t, C.white, 4.5, 30 * s, 0.8);
  }
  const N = sites.length;
  const every = (fn) => { for (let i = 0; i < N; i++) fn(i); };
  const skip = (i, step_) => (i * step_) % N; // (hopping along the line, so neighbours don't go together)

  // 1. warm gold off single roofs, already going when the scene starts
  for (let t = -SHOW.lead + 0.3, k = 0; t < 6; t += 0.13, k++) {
    const i = skip(k, 5);
    if (k % 3 === 0) fan(i, t, C.gold, { n: 36, speed: between(105, 160) }); else shell(i, t, k % 7 === 1 ? 'willow' : k % 5 === 2 ? 'crackle' : 'peony', k % 4 === 1 ? C.warm : C.gold, { r: between(42, 66) });
    fan((i + 6) % N, t + 0.07, C.warm, { n: 22, spread: 0.45, speed: between(95, 140) });
  }
  // 2. long-spoked white and pink chrysanthemums
  for (let t = 6, k = 0; t < 10.8; t += 0.2, k++) {
    const i = skip(k, 7);
    shell(i, t, k % 6 === 5 ? 'ring' : 'chrys', k % 2 ? C.pink : C.white, { r: between(60, 88), rise: between(70, 130) });
    if (k % 3 === 0) fan((i + 4) % N, t + 0.1, C.white, { n: 16, spread: 0.5 });
  }
  // 3. the whole line at once in crimson and magenta
  for (let t = 10.9, w = 0; t < 14.8; t += 0.48, w++) every((i) => {
    fan(i, t + rnd() * 0.12, w % 2 ? C.magenta : C.crimson, { n: 30, spread: 0.85, tilt: w % 2 ? 0.18 : -0.18 });
    if ((i + w) % 2 === 0) shell(i, t + 0.25 + rnd() * 0.15, w % 4 === 2 ? 'chrys' : 'peony', (i + w) % 4 === 0 ? C.magenta : C.crimson, { rise: between(55, 115), r: between(54, 78), bright: 0.8 });
  });
  // 4. a short orange, then violet and blue
  for (let t = 15.1, w = 0; t < 18; t += 0.55, w++) {
    const violet = t > 16.6;
    every((i) => { if ((i + w) % 2) fan(i, t + rnd() * 0.2, violet ? (i % 3 ? C.violet : C.blue) : C.orange, { n: 24 }); else if ((i + w) % 4 === 0) shell(i, t + rnd() * 0.3, w % 2 ? 'palm' : 'peony', violet ? (i % 8 ? C.violet : C.blue) : C.orange); });
  }
  // 5. the finale: every roof, nonstop, white, silver and gold, and a touch of pink to end
  const lastly = (c, t, k) => (t > 27.5 && k % 4 === 0 ? C.pink : c);
  for (let t = SHOW.finale - 0.2, w = 0; t < SHOW.end - 1.2; t += 0.55, w++) every((i) => {
    const tt = t + rnd() * 0.3, k = i + w;
    fan(i, tt, lastly(k % 3 === 0 ? C.warm : k % 3 === 1 ? C.silver : C.white, tt, k), { n: 26, spread: between(0.35, 0.9), tail: k % 3 === 0 });
    if (k % 2 === 0) shell(i, tt + 0.2, ['chrys', 'silver', 'chrys', 'silver', 'willow', 'peony'][((k / 2 | 0) + w) % 6], lastly(k % 8 === 2 ? C.gold : k % 4 ? C.warm : C.white, tt, w), { rise: between(65, 135), r: between(60, 90), bright: 0.85 });
  });
  // white-hot roofs for the finale
  every((i) => { const S = sites[i]; for (let t = SHOW.finale; t < SHOW.end; t += 1.3) { flash(S.x, S.y + 8 * S.s, S.z, t + rnd() * 0.4, C.warm, 1.5, 62 * S.s, 2); flash(S.x, S.y + 4 * S.s, S.z, t + rnd() * 0.4, C.white, 3.5, 22 * S.s, 1.8); } });
  // the river, a little
  for (let t = 1; t < SHOW.end - 2; t += 1.8) fan(N, t, t < 11 ? C.gold : t < 15 ? C.magenta : C.white, { n: 22, speed: 110, spread: 0.6 });
  // two roofs' lasers, white and green, while the chrysanthemums are up
  for (const [i, c, base] of [[3, C.white, 0.5], [9, C.green, -0.4]]) for (let q = 0; q < 4; q++) {
    const S = sites[i];
    add(S.x, S.y, S.z, 5.5 + q * 0.12, 0.45, 0.55 + q * 0.09, q * 1.7, 9.5, c, 0.3, 0.5 * S.s, base + (q - 1.5) * 0.36, 700 * S.s, 0, KIND.laser);
  }
  // the smoke: round billows along the roofs and between them, a bank that fills in all the way through, rising a little and
  // drifting east (c: cover, height in the bank 0..1, the roof that lights it)
  const puffs = many(40), banked = [];
  const line = [...sites].map((S, i) => ({ S, i })).sort((p, q) => p.S.x - q.S.x);
  line.forEach(({ S, i }, n) => {
    const s = S.s, T = line[Math.min(N - 1, n + 1)].S;
    for (let q = 0; q < puffs; q++) {
      const born = -SHOW.lead - 2 + (SHOW.end - 5 + SHOW.lead) * Math.pow((q + rnd()) / puffs, 0.8);
      // most round its own roof, the rest bridging to the next; the higher up, the smaller and fewer (a lumpy top edge)
      const to = q % 3 === 0 ? rnd() : 0, h = Math.pow(rnd(), 1.5);
      banked.push([S.x + (T.x - S.x) * to + between(-45, 45) * s, S.y + (T.y - S.y) * to + (6 + h * 140) * s, S.z + (T.z - S.z) * to + between(-45, 25) * s, born,
        between(3, 7) * s, between(0.7, 2) * s, 0, 45, between(0.7, 1), h, i, between(78, 135) * (1 - h * 0.4) * s, rnd() * 6.28, 0, 0, KIND.smoke]);
    }
  });
  // (smoke is drawn first, the far of it first, so every spark is laid over it)
  banked.sort((a, b) => Math.hypot(b[0] - origin.x, b[2] - origin.z) - Math.hypot(a[0] - origin.x, a[2] - origin.z));

  // ---- one instanced quad for all of it ----------------------------------------------------------------------------
  list.sort((a, b) => a[3] - b[3]);
  const born = Float32Array.from(list, (q) => q[3]); // (the sparks, by when: those still to come aren't drawn at all)
  const count = banked.length + list.length, data = new Float32Array(count * 16);
  for (let i = 0; i < count; i++) data.set(i < banked.length ? banked[i] : list[i - banked.length], i * 16);
  events.sort((a, b) => a.t - b.t);
  const geo = new THREE.InstancedBufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute([-0.5, -0.5, 0, 0.5, -0.5, 0, 0.5, 0.5, 0, -0.5, 0.5, 0], 3));
  geo.setIndex([0, 1, 2, 0, 2, 3]);
  const buf = new THREE.InstancedInterleavedBuffer(data, 16);
  ['fa', 'fb', 'fc', 'fd'].forEach((n, i) => geo.setAttribute(n, new THREE.InterleavedBufferAttribute(buf, 4, i * 4)));
  geo.instanceCount = count;
  // the noise: lumps (red) and a finer mottle (green), wrapping
  const noise = noiseTexture(rnd);

  const uT = uniform(0), uRes = uniform(new THREE.Vector2(960, 540)), uSmoke = uniform(new THREE.Color()), uMin = uniform(1.5);
  const glows = Array.from({ length: all.length }, () => new THREE.Vector3());
  const uGlow = uniformArray(glows, 'vec3');
  const a = attribute('fa', 'vec4'), b = attribute('fb', 'vec4'), c = attribute('fc', 'vec4'), d = attribute('fd', 'vec4');
  const is = (k) => d.w.greaterThan(k - 0.5).and(d.w.lessThan(k + 0.5));
  const isGlow = is(KIND.glow), isSmoke = is(KIND.smoke), isLaser = is(KIND.laser), isStrobe = is(KIND.strobe);
  const age = uT.sub(a.w);
  const u01 = clamp(age.div(b.w), 0, 1);
  const hash = fract(sin(a.w.mul(91.7).add(b.x.mul(13.13)).add(b.y.mul(7.7))).mul(4375.85));

  const vN = varying(vec2(0), 'nyeN'), vT = varying(vec3(0), 'nyeT'), vA = varying(float(0), 'nyeA');
  const vP = varying(vec2(0), 'nyeP'), vS = varying(vec3(0), 'nyeS'), vCol = varying(vec3(0), 'nyeC');
  const vertex = Fn(() => {
    // where a star is s seconds after it was born (drag, and gravity as its terminal speed)
    const at = (s) => {
      const vt = vec3(0, d.y.div(max(d.x, 0.01)).negate(), 0);
      return a.xyz.add(vt.mul(s)).add(b.xyz.sub(vt).mul(float(1).sub(exp(d.x.mul(s).negate())).div(max(d.x, 0.01))));
    };
    const still = a.xyz.add(b.xyz.mul(vec3(age, age, 0)));
    const head = at(age).toVar(), tail = at(max(age.sub(d.z), 0)).toVar();
    head.assign(select(isGlow, a.xyz, head)); tail.assign(select(isGlow, a.xyz, tail));
    head.assign(select(isSmoke, still, head)); tail.assign(select(isSmoke, still, tail));
    // a laser: swung slowly about its roof (b: sweep, up, phase; d.x the middle of the swing, d.y its length)
    const an = d.x.add(sin(uT.mul(0.55).add(b.z)).mul(b.x));
    const beam = vec3(sin(an).mul(cos(b.y)), sin(b.y), cos(an).mul(cos(b.y)));
    head.assign(select(isLaser, a.xyz.add(beam.mul(d.y)), head)); tail.assign(select(isLaser, a.xyz, tail));
    const view = cameraProjectionMatrix.mul(cameraViewMatrix);
    const h = view.mul(vec4(head, 1)).toVar(), t = view.mul(vec4(tail, 1)).toVar();
    const half = uRes.mul(0.5);
    const hp = h.xy.div(max(h.w, 1)).mul(half), tp = t.xy.div(max(t.w, 1)).mul(half);
    const along = hp.sub(tp);
    const len = length(along);
    const ax = select(len.greaterThan(0.01), along.div(max(len, 0.01)), vec2(1, 0));
    const nx = vec2(ax.y.negate(), ax.x);
    const metres = select(isSmoke, c.w.mul(min(age.mul(0.04).add(0.6), 1.45)), select(isGlow, c.w.mul(u01.mul(0.5).add(0.7)), c.w));
    const px0 = max(metres.mul(cameraProjectionMatrix.element(1).element(1)).mul(half.y).div(max(h.w, 1)), uMin).toVar();
    // a laser is a fine line, however near its roof
    const px = select(isLaser, uMin.mul(1.25), px0);
    const q = positionGeometry.xy;
    const lx = q.x.add(0.5).mul(len.add(px)).sub(px.mul(0.5)); // along the streak from its tail, px
    const ly = q.y.mul(px);
    const k = clamp(lx.div(max(len, 0.01)), 0, 1);
    const m = mix(t, h, k);
    const at2 = tp.add(ax.mul(lx)).add(nx.mul(ly));
    // round things are not turned along anything
    const flat = hp.add(q.mul(px));
    const round = isGlow.or(isSmoke);
    const p = select(round, flat, at2);
    vP.assign(select(round, q.mul(2), vec2(lx, ly)));
    vS.assign(vec3(len, px.mul(0.5), d.w.add(hash.mul(0.4))));
    // ---- its colour now
    const fade = float(1).sub(u01);
    const twinkle = select(isStrobe, step(0.55, fract(hash.mul(17).add(uT.mul(calm ? 0 : 9).mul(hash.add(0.6))))).mul(1.4), float(1));
    const starCol = mix(vec3(dotWhite(c.xyz)), c.xyz, smoothstep(0, 0.16, u01)).mul(fade.mul(fade.oneMinus().mul(0.5).add(0.5))).mul(twinkle);
    const glowCol = c.xyz.mul(fade.mul(fade)).mul(smoothstep(0, 0.04, age));
    // smoke: grey, lit from below by the phase's colour and by its own roof, dark at the top of the bank
    const low = float(1).sub(c.y);
    const lit = uGlow.element(int(c.z));
    const under = uSmoke.mul(low.mul(low).mul(0.85).add(0.15)).add(lit.mul(low.mul(low).mul(0.07)));
    // (less grey of its own under a strong colour, or red turns pink)
    const strong = max(uSmoke.x, max(uSmoke.y, uSmoke.z)).sub(min(uSmoke.x, min(uSmoke.y, uSmoke.z))).div(max(uSmoke.x, max(uSmoke.y, max(uSmoke.z, 0.01))));
    const grey = vec3(0.028, 0.032, 0.044).add(vec3(0.038, 0.038, 0.044).mul(low)).mul(float(1).sub(strong.mul(0.75)));
    vT.assign(under);
    vA.assign(select(isSmoke, c.x.mul(0.8).mul(smoothstep(0, 2.5, age)).mul(mix(float(1), float(0.7), u01)), float(0)));
    // each billow turns its own way, slowly, and takes its own patch of the noise
    const turn = d.x.add(age.mul(hash.sub(0.5).mul(0.09)));
    const cs = cos(turn), sn = sin(turn), o = q.mul(0.62);
    vN.assign(vec2(o.x.mul(cs).sub(o.y.mul(sn)), o.x.mul(sn).add(o.y.mul(cs))).add(vec2(hash.mul(7.3), hash.mul(3.1))));
    const laserCol = c.xyz.mul(smoothstep(0, 1.2, age)).mul(smoothstep(0, 1.2, b.w.sub(age)));
    vCol.assign(select(isSmoke, grey, select(isGlow, glowCol, select(isLaser, laserCol, starCol))));
    const alive = age.greaterThan(0).and(age.lessThan(b.w)).and(h.w.greaterThan(2)).and(t.w.greaterThan(2));
    return select(alive, vec4(p.div(half).mul(m.w), select(round, h.z.div(h.w).mul(m.w), m.z), m.w), vec4(3, 3, 0.5, 1));
  });
  function dotWhite(v) { return max(v.x, max(v.y, v.z)).mul(0.85); } // (born white-hot)

  const fragment = Fn(() => {
    const kind = vS.z.add(0.1).floor(), seedF = fract(vS.z.add(0.1)).mul(40);
    // a streak: soft across, brightest at its head
    const off = vec2(vP.x.sub(clamp(vP.x, 0, vS.x)), vP.y);
    const core = max(float(1).sub(length(off).div(max(vS.y, 0.01))), 0);
    const alongK = mix(float(0.06), float(1), clamp(vP.x.add(vS.y).div(vS.x.add(vS.y.mul(2))), 0, 1));
    const star = core.mul(core.add(0.35)).mul(alongK);
    const r = length(vP);
    const glow = max(float(1).sub(r), 0).pow(2.2);
    // a billow: a round patch with its edge broken by the noise, brighter underneath and in its lumps
    const n1 = texture(noise, vN), n2 = texture(noise, vN.mul(2.6).add(vec2(0.37, 0.11)));
    const dense = float(1).sub(r).add(n1.r.sub(0.5).mul(1.5)).add(n2.g.sub(0.5).mul(0.55));
    const cover = smoothstep(0.08, 0.62, dense).mul(smoothstep(1, 0.72, r)).mul(vA);
    const belly = clamp(float(0.62).sub(vP.y.mul(0.55)).add(n1.g.sub(0.5).mul(1.7)), 0.05, 1.35);
    const smoke = vCol.mul(n2.r.mul(0.8).add(0.6)).add(vT.mul(belly));
    const along = clamp(vP.x.div(max(vS.x, 1)), 0, 1);
    const laser = max(float(1).sub(vP.y.abs().div(max(vS.y, 0.01))), 0).mul(smoothstep(0, 0.3, along).mul(0.75).add(0.25)).mul(float(1).sub(along.mul(0.8)));
    const shape = select(kind.equal(KIND.glow), glow, select(kind.equal(KIND.laser), laser, star));
    return select(kind.equal(KIND.smoke), vec4(smoke.mul(cover), cover), vec4(vCol.mul(shape), 0));
  });

  const mat = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, fog: false, side: THREE.DoubleSide,
    blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor });
  mat.forceSinglePass = true; // (a see-through two-sided quad would be drawn twice)
  mat.vertexNode = vertex();
  mat.colorNode = fragment();
  const mesh = new THREE.Mesh(geo, mat);
  mesh.name = 'NyeFireworks';
  mesh.frustumCulled = false;
  mesh.renderOrder = 5;
  scene.add(mesh);

  // ---- as it plays -------------------------------------------------------------------------------------------------
  let time = 0, next = 0;
  const light = new THREE.Color(), size = new THREE.Vector2();
  const sound = audio ? sounds(audio) : null;
  let level = 0;
  function update(dt) {
    time += dt;
    uT.value = time;
    let lo = 0, hi = born.length;
    while (lo < hi) { const mid = (lo + hi) >> 1; if (born[mid] <= time) lo = mid + 1; else hi = mid; }
    geo.instanceCount = banked.length + lo;
    renderer.getDrawingBufferSize(size);
    uRes.value.copy(size);
    uMin.value = Math.max(1.3, size.y / 420);
    // the smoke's colour: the phase's, eased into
    let k = 0;
    while (k + 1 < SMOKE.length && SMOKE[k + 1][0] <= time) k++;
    const want = SMOKE[k][1], ease = 1 - Math.exp(-dt * 3.5);
    uSmoke.value.r += (want[0] - uSmoke.value.r) * ease; uSmoke.value.g += (want[1] - uSmoke.value.g) * ease; uSmoke.value.b += (want[2] - uSmoke.value.b) * ease;
    // the light from each roof, dying away
    const die = Math.exp(-dt * 2.4);
    for (const g of glows) g.multiplyScalar(die);
    light.multiplyScalar(Math.exp(-dt * 3));
    level *= Math.exp(-dt * 3);
    while (next < events.length && events[next].t <= time) {
      const e = events[next++];
      if (e.t < time - 0.6) continue;
      const g = glows[e.site], n = e.soft ? 0.45 : 1;
      g.x = Math.min(2.2, g.x + e.color[0] * n); g.y = Math.min(2.2, g.y + e.color[1] * n); g.z = Math.min(2.2, g.z + e.color[2] * n);
      light.r += (e.color[0] - light.r) * 0.22; light.g += (e.color[1] - light.g) * 0.22; light.b += (e.color[2] - light.b) * 0.22;
      level = Math.min(1, level + 0.14);
      sound?.event(e, Math.hypot(all[e.site].x - origin.x, all[e.site].z - origin.z));
    }
  }
  /** Jump straight to `t` seconds into the scene (checks) */
  function seek(t) {
    time = Math.max(0, t - 1.5); next = 0; glows.forEach((g) => g.set(0, 0, 0)); light.setRGB(0, 0, 0); level = 0;
    let k = 0; while (k + 1 < SMOKE.length && SMOKE[k + 1][0] <= time) k++; uSmoke.value.fromArray(SMOKE[k][1]);
    while (next < events.length && events[next].t < time) next++;
    for (let i = 0; i < 30; i++) update(0.05);
  }
  seek(0);
  time = 0; uT.value = 0; geo.instanceCount = count;
  return {
    update, seek, mesh, count, events,
    get time() { return time; },
    /** booms, crackles and whistles started so far */
    get sounded() { return sound?.played || 0; },
    /** the colour in the sky just now, and how strong (0..1), for the faces on the balcony */
    light, get level() { return level * (calm ? 0.35 : 1); },
    /** shells and fans still burning */
    alive: () => events.reduce((n, e) => n + (e.t <= time && e.t > time - 1.5 ? 1 : 0), 0),
    dispose() { mesh.removeFromParent(); geo.dispose(); mat.dispose(); noise.dispose(); sound?.stop(); }
  };
}

/** 64 px of wrapping value noise: red broad lumps, green finer ones */
function noiseTexture(rnd) {
  const N = 64, data = new Uint8Array(N * N * 4);
  const layer = (cells) => { const g = Array.from({ length: cells * cells }, rnd); return (x, y) => { const fx = (x / N) * cells, fy = (y / N) * cells, i = Math.floor(fx), j = Math.floor(fy), u = fx - i, v = fy - j, su = u * u * (3 - 2 * u), sv = v * v * (3 - 2 * v), at = (p, q) => g[((q % cells) * cells) + (p % cells)]; return (at(i, j) * (1 - su) + at(i + 1, j) * su) * (1 - sv) + (at(i, j + 1) * (1 - su) + at(i + 1, j + 1) * su) * sv; }; };
  const a = layer(4), b = layer(8), c = layer(16), d = layer(7), e = layer(21);
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const k = (y * N + x) * 4;
    data[k] = 255 * (a(x, y) * 0.55 + b(x, y) * 0.3 + c(x, y) * 0.15);
    data[k + 1] = 255 * (d(x, y) * 0.65 + e(x, y) * 0.35);
    data[k + 3] = 255;
  }
  const t = new THREE.DataTexture(data, N, N);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.magFilter = t.minFilter = THREE.LinearFilter;
  t.needsUpdate = true;
  return t;
}

// ---- the sound: booms late by their distance, whistles and crackle, made here, through the game's own mix (so mute and
// volume apply) -----------------------------------------------------------------------------------------------------
function sounds(audio) {
  let bus = null, noise = null, crack = null, lastBoom = 0, lastCrack = 0, lastWhistle = 0, n = 0;
  const live = new Set();
  function ready() {
    const A = audio.context;
    if (!audio.enabled || !A || !audio.mix || A.state !== 'running') return null;
    if (!bus) {
      bus = A.createGain(); bus.gain.value = 0.55; bus.connect(audio.mix);
      noise = A.createBuffer(1, Math.floor(A.sampleRate * 1.8), A.sampleRate);
      const d = noise.getChannelData(0);
      for (let i = 0; i < d.length; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / d.length) ** 3;
      crack = A.createBuffer(1, Math.floor(A.sampleRate * 1.3), A.sampleRate);
      const e = crack.getChannelData(0);
      for (let k = 0; k < 130; k++) { const at = Math.floor(Math.random() ** 1.4 * (e.length - 200)), v = 1 - at / e.length; for (let i = 0; i < 120; i++) e[at + i] += (Math.random() * 2 - 1) * v * (1 - i / 120) ** 2; }
    }
    return A;
  }
  function play(A, node, at, gain, filter, freq) {
    const g = A.createGain(), f = A.createBiquadFilter();
    f.type = filter; f.frequency.value = freq; g.gain.value = gain;
    node.connect(f).connect(g).connect(bus);
    live.add(node);
    node.onended = () => { live.delete(node); node.disconnect(); f.disconnect(); g.disconnect(); };
    node.start(at);
    played++;
    return g;
  }
  const source = (A, buffer, rate) => { const s = A.createBufferSource(); s.buffer = buffer; s.playbackRate.value = rate; return s; };
  let played = 0;
  return {
    get played() { return played; },
    event(e, dist) {
      const A = ready();
      if (!A) return;
      const now = A.currentTime, late = Math.min(2.2, dist / 343);
      n++;
      if (now - lastBoom > (e.big ? 0.14 : 0.3)) { lastBoom = now; play(A, source(A, noise, 0.55 + Math.random() * 0.5), now + late, (e.big ? 0.7 : 0.35) * Math.min(1, 500 / dist), 'lowpass', 300 + Math.random() * 300); }
      if (n % 9 === 0 && now - lastCrack > 0.9) { lastCrack = now; play(A, source(A, crack, 0.8 + Math.random() * 0.4), now + late + 0.4, 0.16, 'highpass', 1800); }
      if (n % 11 === 0 && now - lastWhistle > 1.4) {
        lastWhistle = now;
        const o = A.createOscillator();
        o.frequency.setValueAtTime(900 + Math.random() * 500, now); o.frequency.exponentialRampToValueAtTime(2300 + Math.random() * 500, now + 0.8);
        const g = play(A, o, now, 0, 'bandpass', 2000);
        g.gain.setValueAtTime(0, now); g.gain.linearRampToValueAtTime(0.022, now + 0.2); g.gain.linearRampToValueAtTime(0, now + 0.8);
        o.stop(now + 0.85);
      }
    },
    stop() { for (const s of live) { try { s.stop(); } catch { /* not started */ } } live.clear(); bus?.disconnect(); bus = null; }
  };
}
