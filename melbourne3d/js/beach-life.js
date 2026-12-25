// St Kilda beach on a summer's day: the sand below the promenade south of the pier, running down under the water with a wet edge and
// small waves breaking on it; adults sunbathing, sitting under umbrellas, chatting, walking the water line, paddling and playing beach
// cricket (bodies, swimwear and poses: js/beach-people.js); towels, umbrellas, eskies, the lifesavers' tower and flags, an ice cream
// van, palms along the top, gulls after the chips, and the sound of the waves.
//  - Always there: the sand and the foam (2 draws). The rest is built when the player first comes within NEAR m, hidden past FAR.
//  - The sand is walkable: a 1 m height grid read by controllerManager.extraGround and the cameras' floor (js/terrain.js groundHooks).
//  - People get up and run from shots, blasts and crashes (they hear what trafficSystem.scarePeds hears) and from cars on the sand, and
//    come back to their towels. After dark only a few walkers are left.
import { peopleSources } from './shootables.js';
import * as THREE from 'three/webgpu';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { attribute, color, exp, float, fract, max, min, mix, positionWorld, sin, smoothstep, texture, time, uniform, uv, vec2, vec3 } from 'three/tsl';
import { groundHooks } from './terrain.js';
import { ISLAND_BOUNDS } from './melbourne-config.js';
import { QUALITY } from './quality.js';
import { playReal } from './real-sounds.js';
import { OUTFIT, POSES, createSwimCrowd, createSwimmer, headMatrix, reach, strike } from './beach-people.js';

const WL = ISLAND_BOUNDS.waterLevel;
// the shore (OSM's coastline, world metres), north to south, sea on the right of it
const COAST = [[-1490, 5289], [-1465, 5337], [-1442, 5369], [-1422, 5434], [-1398, 5477]];
// metres down the beach from the promenade -> height (the first row is the footpath's own level)
const PROFILE = [[0, 0.24], [2.5, -0.1], [6, -0.55], [12, -1.15], [22, -2.2], [32, -3.35], [38, -4.02], [43, WL], [50, WL - 0.55], [58, WL - 1.0], [66, WL - 1.7]];
const ROWS = [-3, -2.2, -1, 0, 1.2, 2.5, 4, 6, 9, 12, 17, 22, 27, 32, 35, 38, 40, 42, 43, 44.5, 47, 50, 54, 58, 66];
const EDGE = 43, WADE = WL - 1.15;
const NEAR = 230, FAR = 290, SEE = 130;
const hash = (i, k = 0) => { const s = Math.sin(i * 127.1 + k * 311.7) * 43758.5453; return s - Math.floor(s); };
/** A triangle wound so it faces up */
const up3 = (p, a, b, c) => { const X = (i) => p[i * 3], Z = (i) => p[i * 3 + 2]; return (Z(b) - Z(a)) * (X(c) - X(a)) - (X(b) - X(a)) * (Z(c) - Z(a)) > 0 ? [a, b, c] : [a, c, b]; };
const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
const ss = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
const profile = (d) => { for (let i = 1; i < PROFILE.length; i++) if (d <= PROFILE[i][0]) { const [a, p] = PROFILE[i - 1], [b, q] = PROFILE[i]; return p + (q - p) * Math.max(0, (d - a) / (b - a)); } return PROFILE.at(-1)[1]; };

export function createBeachLife({ scene, cm, trafficSystem, gameplay, night, getAudio = () => null }) {
  // ---- the lie of the beach: s metres along the shore, d metres down it -----------------------------------------------
  const cum = [0]; for (let i = 1; i < COAST.length; i++) cum.push(cum[i - 1] + Math.hypot(COAST[i][0] - COAST[i - 1][0], COAST[i][1] - COAST[i - 1][1]));
  const LEN = cum.at(-1);
  const on = (s) => { s = clamp(s, 0, LEN); let i = 1; while (i < COAST.length - 1 && s > cum[i]) i++; const t = (s - cum[i - 1]) / (cum[i] - cum[i - 1]), a = COAST[i - 1], b = COAST[i]; return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]; };
  const wide = (s) => 0.42 + 0.58 * ss(0, 34, s) * ss(0, 34, LEN - s); // (it narrows into the plain shore at both ends)
  const frame = (s) => { // the point on the shore, and the way down to the sea (smoothed, so the rows don't cross at a corner)
    const p = on(s), a = on(s - 28), b = on(s + 28), L = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
    return { x: p[0], z: p[1], nx: -(b[1] - a[1]) / L, nz: (b[0] - a[0]) / L, w: wide(s) };
  };
  const P = (s, d) => { const f = frame(s), m = d > 0 ? d * f.w : d; return { x: f.x + f.nx * m, z: f.z + f.nz * m }; };
  const seaYaw = (s) => { const f = frame(s); return Math.atan2(f.nx, f.nz); };

  // ---- sand ------------------------------------------------------------------------------------------------------------
  const top = (x, z) => cm.getGroundHeight(x, z, 'person');
  const cols = []; for (let i = 1; i < COAST.length; i++) { const L = cum[i] - cum[i - 1], n = Math.round(L / 4); for (let k = 0; k < n; k++) cols.push(cum[i - 1] + (L * k) / n); } cols.push(LEN);
  const NC = cols.length, NR = ROWS.length, pos = [], sh = [], idx = [];
  cols.forEach((s, c) => { const f = frame(s), g0 = top(f.x, f.z); ROWS.forEach((d, r) => {
    const back = d < 0 && r < 2 ? d - 1.6 * hash(c, 3) : d, q = P(s, back), lump = d > 3 && d < 38 ? (hash(c, r) - 0.5) * 0.13 : 0;
    const step = (e) => { const k = P(s, back - e); return top(k.x, k.z); }; // (over the kerb, not into it)
    const y = d <= 0 ? (r === 0 ? top(q.x, q.z) - 0.06 : Math.max(top(q.x, q.z), step(1.1), step(2.2)) + 0.035) : profile(d) + (g0 - 0.22) * (1 - ss(0, 6, d)) + lump;
    pos.push(q.x, y, q.z); sh.push((d - EDGE) * f.w, s);
    if (c && r) { const a = (c - 1) * NR + r - 1, b = a + 1, e = c * NR + r - 1, h = e + 1; idx.push(...up3(pos, a, e, b), ...up3(pos, b, e, h)); }
  }); });
  const sandGeo = new THREE.BufferGeometry();
  sandGeo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); sandGeo.setAttribute('shore', new THREE.Float32BufferAttribute(sh, 2)); sandGeo.setIndex(idx);
  sandGeo.computeVertexNormals();
  sandGeo.computeBoundingSphere();
  // the height grid
  const box = new THREE.Box3().setFromBufferAttribute(sandGeo.attributes.position), GX = Math.floor(box.min.x), GZ = Math.floor(box.min.z), GW = Math.ceil(box.max.x) - GX + 2, GH = Math.ceil(box.max.z) - GZ + 2;
  const grid = new Float32Array(GW * GH).fill(NaN);
  for (let t = 0; t < idx.length; t += 3) {
    const [a, b, c] = [0, 1, 2].map((k) => { const v = idx[t + k] * 3; return [pos[v] - GX, pos[v + 1], pos[v + 2] - GZ]; });
    const det = (b[2] - c[2]) * (a[0] - c[0]) + (c[0] - b[0]) * (a[2] - c[2]); if (Math.abs(det) < 1e-6) continue;
    for (let z = Math.ceil(Math.min(a[2], b[2], c[2])); z <= Math.max(a[2], b[2], c[2]); z++) for (let x = Math.ceil(Math.min(a[0], b[0], c[0])); x <= Math.max(a[0], b[0], c[0]); x++) {
      const u = ((b[2] - c[2]) * (x - c[0]) + (c[0] - b[0]) * (z - c[2])) / det, v = ((c[2] - a[2]) * (x - c[0]) + (a[0] - c[0]) * (z - c[2])) / det, w = 1 - u - v;
      if (u > -1e-3 && v > -1e-3 && w > -1e-3) grid[z * GW + x] = u * a[1] + v * b[1] + w * c[1];
    }
  }
  { // at both ends this sand runs down under the plain strip along the shore (js/city-grid.js: 26 m wide, to 0.7 m under water)
    const C = [[-1516, 5296], ...COAST.slice(0, -1), [-1370, 5527]];
    for (let j = 0; j < GH; j++) for (let i = 0; i < GW; i++) {
      const o = j * GW + i; if (grid[o] !== grid[o]) continue; let d = 26;
      for (let k = 1; k < C.length; k++) { const [ax, az] = C[k - 1], dx = C[k][0] - ax, dz = C[k][1] - az, t = clamp(((i + GX - ax) * dx + (j + GZ - az) * dz) / (dx * dx + dz * dz), 0, 1); d = Math.min(d, Math.hypot(i + GX - ax - dx * t, j + GZ - az - dz * t)); }
      if (d < 26) grid[o] = Math.max(grid[o], 0.02 + ((WL - 0.72) * d) / 26);
    }
  }
  /** The sand's height at (x, z), or null off it */
  function sandAt(x, z) {
    x -= GX; z -= GZ; if (!(x >= 0 && z >= 0 && x < GW - 1 && z < GH - 1)) return null;
    const i = Math.floor(x), j = Math.floor(z), o = j * GW + i, u = x - i, v = z - j;
    const h = (grid[o] * (1 - u) + grid[o + 1] * u) * (1 - v) + (grid[o + GW] * (1 - u) + grid[o + GW + 1] * u) * v;
    return h === h ? h : null;
  }
  // (first in the list: this sand lies over the plain strip others may stand people on; past wading depth it is the sea's again)
  (cm.extraGround ||= []).unshift((x, z) => { const h = sandAt(x, z); return h !== null && h > WADE ? h : null; });
  const under = groundHooks.under;
  groundHooks.under = (x, z, y) => { const h = sandAt(x, z); return h !== null ? Math.max(h, WL) : under ? under(x, z, y) : null; };
  const ground = (x, z) => sandAt(x, z) ?? top(x, z);

  const noiseTex = (() => { // tileable value noise: fine grains in r, soft blotches in g
    const N = 128, d = new Uint8Array(N * N * 4), val = (x, y, n, k) => { const X = (x / N) * n, Y = (y / N) * n, i = Math.floor(X), j = Math.floor(Y), u = ss(0, 1, X - i), v = ss(0, 1, Y - j), h = (a, b) => hash((a % n) * 57 + (b % n) * 131, k); return (h(i, j) * (1 - u) + h(i + 1, j) * u) * (1 - v) + (h(i, j + 1) * (1 - u) + h(i + 1, j + 1) * u) * v; };
    for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) { const o = (y * N + x) * 4; d[o] = 255 * (val(x, y, 64, 1) * 0.55 + val(x, y, 32, 2) * 0.45); d[o + 1] = 255 * (val(x, y, 8, 3) * 0.5 + val(x, y, 16, 4) * 0.3 + val(x, y, 32, 5) * 0.2); d[o + 2] = d[o + 1]; d[o + 3] = 255; }
    const t = new THREE.DataTexture(d, N, N); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter; t.generateMipmaps = true; t.needsUpdate = true; return t;
  })();
  const shore = attribute('shore', 'vec2'), XZ = positionWorld.xz;
  // how far up the sand the water has run (m, negative is up), uneven along the shore
  const reachUp = sin(time.mul(0.62).add(shore.y.mul(0.05))).mul(1.1).add(sin(shore.y.mul(0.21).add(time.mul(0.17))).mul(0.45)).sub(1.5);
  const sandMat = new THREE.MeshStandardNodeMaterial({ roughness: 0.95 });
  {
    const n = texture(noiseTex, XZ.div(3.4)), big = texture(noiseTex, XZ.div(31)).g, mid2 = texture(noiseTex, XZ.div(11)).g;
    const wet = smoothstep(-6.2, -3.2, shore.x.add(big.mul(2.4)).sub(0.8)), weed = smoothstep(0.62, 0.74, n.g).mul(smoothstep(1.1, 0, shore.x.add(7.2).add(big.mul(3)).abs())).mul(0.55);
    const dry = mix(color(0xbf9f6c), color(0xdcbf8c), smoothstep(0.3, 0.7, big.add(mid2).mul(0.5))).mul(n.r.mul(0.28).add(0.8)).mul(smoothstep(0.38, 0.56, n.g).mul(0.24).add(0.82));
    sandMat.colorNode = mix(mix(dry, color(0x8f7650), wet), color(0x4a3f28), weed);
    sandMat.roughnessNode = mix(float(0.97), float(0.38), wet);
  }
  const group = new THREE.Group(); group.name = 'BeachLife'; scene.add(group);
  const sand = new THREE.Mesh(sandGeo, sandMat); sand.name = 'BeachSand'; sand.receiveShadow = true; group.add(sand);

  // ---- the water's edge: clear shallows, a film running up the sand with a line of lace, and low waves rolling in -----------
  {
    const at = [-5, -3.6, -2.4, -1.2, 0, 1.5, 4, 8, 13, 19, 26], fp = [], fs = [], fi = [];
    cols.forEach((s, c) => { const f = frame(s); at.forEach((m, r) => {
      const q = { x: f.x + f.nx * (EDGE * f.w + m), z: f.z + f.nz * (EDGE * f.w + m) };
      fp.push(q.x, Math.max((sandAt(q.x, q.z) ?? -9) + 0.03, WL + 0.035), q.z); fs.push(m, s);
      if (c && r) { const n = at.length, a = (c - 1) * n + r - 1, b = a + 1, e = c * n + r - 1, h = e + 1; fi.push(...up3(fp, a, e, b), ...up3(fp, b, e, h)); }
    }); });
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(fp, 3)); g.setAttribute('shore', new THREE.Float32BufferAttribute(fs, 2));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(fp.map((_, i) => (i % 3 === 1 ? 1 : 0)), 3)); g.setIndex(fi);
    const m = new THREE.MeshStandardNodeMaterial({ transparent: true, depthWrite: false, side: THREE.DoubleSide, roughness: 0.35, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -4 });
    const x = shore.x, lace = texture(noiseTex, vec2(shore.y.div(5.2), x.div(4.1).sub(time.mul(0.03)))).g, fine = texture(noiseTex, XZ.div(1.7).add(vec2(time.mul(0.02), 0))).g;
    const ends = smoothstep(0, 12, shore.y).mul(smoothstep(LEN, LEN - 12, shore.y));
    const run = x.sub(reachUp).add(lace.sub(0.5).mul(1.1)); // metres behind the edge of the film
    const line = smoothstep(0, 0.1, run).mul(smoothstep(0.75, 0.15, run)).mul(smoothstep(0.25, 0.5, fine).mul(0.6).add(0.4));
    const web = smoothstep(0, 0.4, run).mul(smoothstep(5, 0.6, run)).mul(smoothstep(0.5, 0.62, fine)).mul(0.6);
    let foam = max(line, web);
    for (const k of [0, 0.5]) {
      const u = fract(time.div(11).add(k).add(sin(shore.y.mul(0.037 + k * 0.02)).mul(0.07))), front = mix(float(17), float(0.3), u), b = x.sub(front).add(lace.sub(0.5).mul(1.6));
      const crest = smoothstep(-0.25, 0.05, b).mul(exp(b.mul(-1.5))).mul(smoothstep(0.35, 0.8, u)).mul(smoothstep(0.32, 0.55, lace.add(fine).mul(0.5)));
      foam = max(foam, crest.mul(smoothstep(1, 0.93, u)));
    }
    const film = smoothstep(0, 0.3, run).mul(smoothstep(22, 0, x)).mul(0.6);
    m.colorNode = mix(mix(color(0x8fb9a6), color(0x3f8f92), smoothstep(-1, 9, x)), color(0xffffff), min(foam.mul(1.4), 1));
    m.opacityNode = max(film, foam.mul(0.92)).mul(ends);
    const mesh = new THREE.Mesh(g, m); mesh.name = 'BeachFoam'; mesh.renderOrder = 3; mesh.receiveShadow = true; group.add(mesh);
  }

  // ---- solid things ----------------------------------------------------------------------------------------------------
  const mid = LEN / 2, VAN = { s: mid - 26, d: -5.6 }, TOWER = { s: mid + 4, d: 15 };
  const centre = P(mid, 20);
  const solid = (q, yaw, hx, hz, h) => { const c = Math.cos(yaw), n = Math.sin(yaw), ex = Math.abs(c) * hx + Math.abs(n) * hz, ez = Math.abs(n) * hx + Math.abs(c) * hz, y = ground(q.x, q.z);
    cm.colliders.push({ minX: q.x - ex, maxX: q.x + ex, minZ: q.z - ez, maxZ: q.z + ez, minY: y - 1, maxY: y + h, obb: { cx: q.x, cz: q.z, hx, hz, cs: c, sn: n } }); };
  solid(P(VAN.s, VAN.d), seaYaw(VAN.s) , 2.5, 1.05, 2.7);
  solid(P(TOWER.s, TOWER.d), seaYaw(TOWER.s), 1.2, 1.2, 4.2);
  cm._colliderCells = null;

  let life = null, shown = false, sweep = 0, dark = 0;
  const api = { group, sandAt, P, seaYaw, LEN, centre, scare, update, get life() { return life; }, get built() { return !!life; } };
  // people here hear what the street's people hear
  const streetScare = trafficSystem?.scarePeds;
  if (streetScare) trafficSystem.scarePeds = (x, z, r, ...a) => { scare(x, z, r); return streetScare(x, z, r, ...a); };
  function scare(x, z, r = 40) { if (life && shown) life.scare(x, z, r); }
  peopleSources.add({ // they can be shot (js/shootables.js); the others already run at gunfire (scarePeds above)
    each(cb) { if (life && shown) for (const a of life.people) if (!a.dead && !a.off) cb(a, a.x, top(a.x, a.z), a.z, a.pose && a.up < 1 ? (['sit', 'chair'].includes(a.pose) ? 0.5 : 1.2) : 0); },
    hit(a, fromX, fromZ) { a.dead = 1e-3; a.lay = a.pose && a.up < 0.5; if (!a.lay) a.yaw = Math.atan2(a.x - fromX, a.z - fromZ); a.st = 'dead'; },
    scare(x, z) { scare(x, z, 30); }
  });

  function update(dt, cam) {
    if (!cam) return;
    if ((sweep -= dt) <= 0) {
      sweep = 0.4; dark = night?.value ?? 0;
      const e = cm.getActiveEntity?.()?.position || cam, d = Math.min(Math.hypot(e.x - centre.x, e.z - centre.z), Math.hypot(cam.x - centre.x, cam.z - centre.z));
      if (!life && d < NEAR) life = createLife();
      shown = !!life && d < (shown ? FAR : NEAR); if (life) life.group.visible = shown;
    }
    if (shown) life.update(dt, cam);
  }
  return api;

  // ======================================================================================================================
  function createLife() {
    const g = new THREE.Group(); g.name = 'BeachLifePeople'; group.add(g);
    const small = QUALITY === 'low' || QUALITY === 'potato';
    const props = [], C = new THREE.Color(), M4 = new THREE.Matrix4(), O = new THREE.Object3D();
    const paint = (geo, hex) => { geo = geo.index ? geo.toNonIndexed() : geo; const n = geo.attributes.position.count, a = new Float32Array(n * 3); for (let i = 0; i < n; i++) C.set(typeof hex === 'function' ? hex(i, geo.attributes.position) : hex).toArray(a, i * 3); geo.setAttribute('color', new THREE.BufferAttribute(a, 3)); geo.deleteAttribute('uv'); return geo; };
    const add = (geo, hex, m) => { const p = paint(geo, hex); if (m) p.applyMatrix4(m); props.push(p); };
    const cyl = (a, b, h, n = 8) => new THREE.CylinderGeometry(a, b, h, n), bx = (w, h, d) => new THREE.BoxGeometry(w, h, d);
    /** A place to model at: x to the left, y up, z ahead along yaw */
    const spot = (x, y, z, yaw, tilt = 0) => { O.position.set(x, y, z); O.rotation.set(tilt, yaw, 0, 'YXZ'); O.updateMatrix(); return O.matrix.clone(); };
    const put = (m, geo, hex, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0) => { geo.rotateZ(rz).rotateX(rx).rotateY(ry).translate(x, y, z); add(geo, hex, m); };

    // ---- who is where -------------------------------------------------------------------------------------------------
    const people = [], shadows = []; // shadows: [x, y, z, w, l, yaw, alpha] fixed ones
    const person = (s, d, o) => {
      const i = people.length, female = o.female ?? hash(i, 11) < 0.55, q = o.at || P(s, d), r = hash(i, 12);
      const outfit = o.outfit ?? (female ? (r < 0.58 ? OUTFIT.bikini : r < 0.86 ? OUTFIT.onepiece : OUTFIT.rashie) : r < 0.76 ? OUTFIT.boardies : r < 0.88 ? OUTFIT.tee : OUTFIT.rashie);
      const rig = createSwimmer({ seed: 3.7 + i * 7.31, female, outfit, scale: (female ? 0.935 : 0.99) + hash(i, 13) * 0.075, girth: 0.92 + hash(i, 14) ** 1.6 * 0.34, hair: female ? 0.35 + hash(i, 15) * 0.65 : hash(i, 15) * 0.3 });
      const a = { i, s, d, x: q.x, z: q.z, hx: q.x, hz: q.z, yaw: o.yaw ?? seaYaw(s), pose: null, up: 0, st: 'home', t: 0, v: 0, hat: hash(i, 16) < 0.22 && !['front', 'back', 'knee'].includes(o.pose), ...o, rig, female };
      a.hyaw = a.yaw; people.push(a); return a;
    };
    // towels: scattered over the dry sand, in ones and twos, clear of the cricket, the tower and each other
    const PITCH = mid + 34, taken = [], TOWEL = [0xd8443c, 0x2f78b8, 0xf0c23c, 0x3fa58c, 0xe88aa0, 0xf1ece0, 0x6a4c9c, 0xe07a2c], SHADE = [[0xd8302c, 0xf6f2e6], [0x1f6fb0, 0xf6f2e6], [0xf0b72c, 0x1f8a80], [0xe0607a, 0xfaf0e0], [0x2f7a4a, 0xf4e6b0]];
    const free = (s, d, r) => !(Math.abs(s - PITCH) < 14 && d > 19) && Math.hypot(s - TOWER.s, d - TOWER.d) > 6 && !(Math.abs(s - VAN.s) < 5 && d < 7) && taken.every(([a, b]) => Math.hypot(a - s, b - d) > r);
    const LIE = ['back', 'front', 'read', 'knee', 'prop', 'sit', 'back', 'sit'];
    const towel = (s, d, yaw, hex, i) => { // follows the sand
      const q = P(s, d), t = new THREE.PlaneGeometry(0.92, 1.9, 2, 5).rotateX(-Math.PI / 2).rotateY(yaw).translate(q.x, 0, q.z), v = t.attributes.position;
      for (let k = 0; k < v.count; k++) v.setY(k, ground(v.getX(k), v.getZ(k)) + 0.035); t.computeVertexNormals();
      const two = TOWEL[(i * 3 + 2) % TOWEL.length]; add(t, (k) => (Math.floor(k / 12) % 2 ? hex : two));
    };
    const umbrella = (s, d, k) => {
      const q = P(s, d), y = ground(q.x, q.z), m = spot(q.x, y, q.z, k * 1.3, 0.14), n = 8, R = 1.25;
      put(m, cyl(0.02, 0.02, 2.2, 5), 0xe8e6e0, 0, 1.05, 0);
      const cone = new THREE.ConeGeometry(R, 0.42, n, 1, true), [a, b] = SHADE[k % SHADE.length]; put(m, cone, (v) => (Math.floor(v / 6) % 2 ? a : b), 0, 2.1, 0);
      put(m, new THREE.CylinderGeometry(R, R, 0.12, n, 1, true), (v) => (Math.floor(v / 6) % 2 ? a : b), 0, 1.84, 0);
      shadows.push([q.x - 0.5, y, q.z + 0.4, 2.7, 2.7, 0, 0.42]);
    };
    const esky = (s, d, hex) => { const q = P(s, d), m = spot(q.x, ground(q.x, q.z), q.z, s * 2.1); put(m, bx(0.52, 0.3, 0.32), hex, 0, 0.16, 0); put(m, bx(0.55, 0.07, 0.35), 0xf4f2ec, 0, 0.345, 0); put(m, bx(0.03, 0.03, 0.38), 0xd8d6d0, 0.2, 0.42, 0); put(m, bx(0.03, 0.03, 0.38), 0xd8d6d0, -0.2, 0.42, 0); shadows.push([q.x, m.elements[13], q.z, 0.75, 0.55, 0, 0.4]); };
    const bag = (s, d, hex) => { const q = P(s, d), m = spot(q.x, ground(q.x, q.z), q.z, s); put(m, cyl(0.2, 0.16, 0.3, 7).scale(1.2, 1, 0.7), hex, 0, 0.15, 0); put(m, new THREE.TorusGeometry(0.11, 0.012, 4, 8, Math.PI), hex, 0, 0.3, 0); for (const x of [0, 0.12]) put(m, bx(0.09, 0.02, 0.25), 0x1c2024, 0.45 + x, 0.012, 0.1 + x, 0, 0.3); };
    const chair = (s, d, yaw, hex) => { const q = P(s, d), m = spot(q.x, ground(q.x, q.z), q.z, yaw); put(m, bx(0.52, 0.03, 0.46), hex, 0, 0.27, 0.05, -0.12); put(m, bx(0.52, 0.62, 0.03), hex, 0, 0.55, -0.32, -0.42); for (const x of [-0.29, 0.29]) { put(m, bx(0.05, 0.03, 0.5), 0xe8e6e0, x, 0.47, 0.02); for (const [z, r] of [[-0.15, 0.4], [0.2, -0.35]]) put(m, bx(0.025, 0.5, 0.025), 0xc8ccd0, x, 0.23, z, r); } shadows.push([q.x, m.elements[13], q.z, 0.9, 0.9, yaw, 0.35]); };
    const groups = small ? 12 : 16; let made = 0;
    for (let k = 0; k < 400 && made < groups; k++) {
      const s = mid + (hash(k, 1) - 0.5) * 142, d = 7 + hash(k, 2) * 24, pair = hash(k, 4) < 0.62;
      if (!free(s, d, 6.8) || !free(s + 1.4, d, 5)) continue;
      taken.push([s, d]); const yaw = seaYaw(s) + (hash(k, 5) - 0.5) * 0.5, n = made++;
      for (let j = 0; j < (pair ? 2 : 1); j++) {
        const a = person(s + j * 1.45, d + (hash(k, 6 + j) - 0.5) * 0.7, { pose: LIE[(n * 3 + j * 5) % LIE.length], yaw: 0 }), flip = a.pose === 'front' || a.pose === 'read';
        a.yaw = a.hyaw = yaw + (flip && hash(k, 8) < 0.7 ? Math.PI : 0);
        towel(a.s, a.d, a.yaw, TOWEL[(n * 2 + j * 3) % TOWEL.length], n + j);
      }
      if (hash(k, 9) < 0.55) umbrella(s - 1.15, d - 0.4, n);
      if (hash(k, 10) < 0.6) esky(s + (pair ? 2.6 : 1.1), d - 0.5, [0x1f6fb0, 0xc8302c, 0x2f8a6a][n % 3]); else bag(s - 0.9, d + 0.9, TOWEL[(n + 4) % 8]);
    }
    // two camps on folding chairs under an umbrella, talking
    for (const [s, d, k] of [[mid - 14, 17, 1], [mid + 58, 13, 3]].slice(0, small ? 1 : 2)) {
      umbrella(s, d - 0.6, k); esky(s + 0.1, d + 0.6, 0x2f8a6a); taken.push([s, d]);
      for (const e of [-1, 1]) { const yaw = seaYaw(s) + e * -0.45, a = person(s + e * 1.05, d, { pose: 'chair', yaw, talk: true }); chair(a.s, a.d, yaw, e > 0 ? 0x2f78b8 : 0xe07a2c); }
    }
    // standing about in twos and threes
    const chat = (s, d, n) => { taken.push([s, d]); const c = P(s, d); for (let j = 0; j < n; j++) { const a = (j / n) * 6.28 + s, at = { x: c.x + Math.sin(a) * 0.72, z: c.z + Math.cos(a) * 0.72 }; person(s, d, { at, yaw: a + Math.PI, talk: true, stand: true }); } };
    chat(mid - 40, 34, 2); chat(mid + 16, 25, 3); if (!small) chat(mid - 4, 33, 2);
    // the ice cream queue
    const vq = P(VAN.s, VAN.d), vy = seaYaw(VAN.s);
    for (let j = 0; j < 3; j++) person(VAN.s + 0.6 + j * 0.95, VAN.d + 2.05 + j * 0.25, { yaw: vy + Math.PI + (j ? -0.75 : 0), stand: true, talk: j > 0 });
    // the water line: walkers up and down it, and people in up to the knees
    for (let j = 0; j < (small ? 5 : 7); j++) { const two = j % 3 === 1, s = 20 + ((j * 47) % (LEN - 40)); person(s, 39 + (two ? 1 : 0), { walk: [16, LEN - 16], dir: j % 2 ? 1 : -1, v: j === 4 ? 2.7 : 1.05 + hash(j, 21) * 0.3, stand: true, ...(j === 4 ? { outfit: OUTFIT.tee, female: false } : {}) }); }
    for (let j = 0; j < (small ? 5 : 8); j++) person(mid - 52 + j * 19 + hash(j, 22) * 8, 47 + hash(j, 23) * 5, { paddle: true, stand: true, yaw: hash(j, 24) * 6.28 });
    // the lifesavers, in yellow and red: one by the tower, one down at the flags
    person(TOWER.s + 2.6, TOWER.d + 1.5, { outfit: OUTFIT.lifeguard, stand: true, guard: true, hat: true }); person(TOWER.s - 6, 37, { outfit: OUTFIT.lifeguard, female: true, stand: true, guard: true, hat: true });
    // beach cricket along the hard sand
    const game = { t: 0, n: 0, d: 29, bat: PITCH - 7, bowl: PITCH + 7, stump: PITCH - 8.1 };
    const cr = (s, d, face, o) => person(s, d, { stand: true, cricket: true, yaw: 0, hat: hash(s, 3) < 0.4, face, ...o });
    game.batter = cr(game.bat, game.d, 1, { female: false, outfit: OUTFIT.boardies }); game.bowler = cr(game.bowl + 4.5, game.d, -1, { female: true, outfit: OUTFIT.rashie }); game.keeper = cr(PITCH - 11.5, game.d, 1, { female: true, outfit: OUTFIT.onepiece });
    game.field = [cr(PITCH + 3, game.d - 7, -1, { female: false }), cr(PITCH - 1, game.d + 8, -1, { female: true, outfit: OUTFIT.bikini })]; if (!small) game.field.push(cr(PITCH + 11, game.d - 4, -1, { female: false }));
    const along = (s, sign) => { const a = P(s, game.d), b = P(s + sign * 2, game.d); return Math.atan2(b.x - a.x, b.z - a.z); };
    for (const a of people) if (a.cricket) a.yaw = a.hyaw = along(a.s, a.face);
    { const q = P(game.stump, game.d), m = spot(q.x, ground(q.x, q.z), q.z, along(game.stump, 1)); for (const x of [-0.1, 0, 0.1]) put(m, cyl(0.018, 0.018, 0.72, 5), 0xe8c23a, x, 0.36, 0); put(m, bx(0.32, 0.04, 0.12), 0x1c3f6e, 0, 0.02, 0); const e = P(game.bowl - 0.4, game.d); put(spot(e.x, ground(e.x, e.z), e.z, 0), bx(0.5, 0.3, 0.32), 0xc8302c, 0, 0.15, 0); }

    // ---- the tower, the flags, the van, the palms --------------------------------------------------------------------------
    {
      const q = P(TOWER.s, TOWER.d), yaw = seaYaw(TOWER.s), y = ground(q.x, q.z), m = spot(q.x, y, q.z, yaw), W = 0xf4f1e8, R = 0xc8282c, Yl = 0xf2c21c;
      for (const x of [-1, 1]) for (const z of [-1, 1]) put(m, bx(0.12, 2.7, 0.12), W, x * 0.95, 1.05, z * 0.95);
      for (const z of [-0.95, 0.95]) put(m, bx(2.4, 0.08, 0.06), W, 0, 1.1, z, 0, 0, z > 0 ? 0.75 : -0.75);
      put(m, bx(2.5, 0.12, 2.9), 0xa98a62, 0, 2.2, 0.2); put(m, bx(2.2, 1.0, 1.9), Yl, 0, 2.75, -0.2); put(m, bx(2.22, 0.2, 1.92), R, 0, 2.5, -0.2);
      put(m, bx(1.96, 0.82, 1.7), 0x2a3a42, 0, 3.62, -0.2); for (const x of [-1.04, 1.04]) for (const z of [-1.08, 0.68]) put(m, bx(0.1, 0.9, 0.1), W, x, 3.65, z);
      put(m, bx(2.7, 0.1, 2.6), R, 0, 4.14, -0.1, 0.06); for (const x of [-1.2, 1.2]) put(m, bx(0.05, 0.05, 0.75), W, x, 3.1, 1.25); put(m, bx(2.4, 0.05, 0.05), W, 0, 3.1, 1.62); for (const x of [-1.2, -0.4, 0.4, 1.2]) put(m, bx(0.05, 0.9, 0.05), W, x, 2.68, 1.62);
      for (const x of [-0.3, 0.3]) put(m, bx(0.06, 2.9, 0.06), W, x, 1.05, -1.75, 0.38); for (let k = 0; k < 7; k++) put(m, bx(0.6, 0.05, 0.08), W, 0, 0.2 + k * 0.33, -2.18 + k * 0.135);
      put(m, bx(0.5, 0.12, 2.6), 0xf0c420, 1.7, 0.18, 0.2, 0, 0.12); put(m, bx(0.52, 0.125, 0.5), R, 1.62, 0.182, -0.6, 0, 0.12); // the rescue board
      shadows.push([q.x, y, q.z, 3.2, 3.4, yaw, 0.45]);
    }
    const flags = [];
    for (const s of [TOWER.s - 14, TOWER.s + 14]) { const q = P(s, 38), y = ground(q.x, q.z); put(spot(q.x, y, q.z, 0), cyl(0.025, 0.03, 2.9, 6), 0xf0eee6, 0, 1.35, 0); flags.push([q.x, y, q.z]); shadows.push([q.x, y, q.z, 0.3, 0.3, 0, 0.4]); }
    {
      const y = ground(vq.x, vq.z), m = spot(vq.x, y, vq.z, vy), cream = 0xf8efd8, pink = 0xf08aa4, dk = 0x1c1f22; // (its long side to the sea)
      put(m, bx(3.5, 1.75, 1.9), cream, -0.55, 1.45, 0); put(m, bx(3.52, 0.5, 1.92), pink, -0.55, 0.75, 0); put(m, bx(1.2, 0.85, 1.86), pink, 1.75, 0.9, 0); put(m, bx(0.95, 0.72, 1.78), cream, 1.55, 1.62, 0);
      put(m, bx(0.05, 0.62, 1.6), 0x24343c, 1.98, 1.62, 0, 0, 0, 0.34); put(m, bx(0.5, 0.45, 1.8), 0x24343c, 1.55, 1.65, 0); put(m, bx(3.6, 0.1, 2.0), 0xffffff, -0.55, 2.36, 0);
      put(m, bx(1.9, 0.85, 0.06), 0x33251e, -0.6, 1.62, 0.95); put(m, bx(2.1, 0.06, 0.34), 0xe8e6e0, -0.6, 1.17, 1.1); for (let k = 0; k < 8; k++) put(m, bx(0.265, 0.03, 0.8), k % 2 ? pink : 0xffffff, -1.53 + k * 0.265, 2.2, 1.3, 0.35);
      put(m, bx(0.4, 0.5, 0.05), 0xfff3da, -1.2, 1.6, 0.99); for (const x of [-1.6, 1.5]) for (const z of [-0.85, 0.85]) { put(m, cyl(0.36, 0.36, 0.24, 14), dk, x, 0.36, z, Math.PI / 2); put(m, cyl(0.18, 0.18, 0.26, 10), 0xd8d8d4, x, 0.36, z, Math.PI / 2); }
      put(m, bx(0.08, 0.14, 0.3), 0xfff6d8, 2.36, 0.85, 0.65); put(m, bx(0.08, 0.14, 0.3), 0xfff6d8, 2.36, 0.85, -0.65); put(m, bx(0.1, 0.16, 1.9), 0xd8d8d4, 2.36, 0.52, 0);
      put(m, new THREE.ConeGeometry(0.27, 0.8, 10), 0xd9a25a, 0.7, 2.8, 0, Math.PI); put(m, new THREE.SphereGeometry(0.31, 10, 7), 0xfff4e4, 0.7, 3.3, 0); put(m, new THREE.SphereGeometry(0.22, 9, 6), 0xfff4e4, 0.7, 3.58, 0); put(m, new THREE.SphereGeometry(0.1, 7, 5), 0xd8303c, 0.7, 3.82, 0);
      shadows.push([vq.x, y, vq.z, 5, 2.6, vy, 0.55]);
    }
    const palms = small ? 11 : 14;
    for (let k = 0; k < palms; k++) {
      const s = 10 + (k * (LEN - 20)) / (palms - 1), q = P(s, -8.2 - hash(k, 31)); if (Math.abs(s - VAN.s) < 4.5 || (cm.nearColliders(q.x, q.z, 2) || []).some((b) => q.x > b.minX - 1 && q.x < b.maxX + 1 && q.z > b.minZ - 1 && q.z < b.maxZ + 1)) continue;
      const y = top(q.x, q.z), h = 7.5 + hash(k, 32) * 3.5, lean = (hash(k, 33) - 0.5) * 0.7, m = spot(q.x, y, q.z, k * 2.4);
      for (let j = 0; j < 4; j++) { const seg = cyl(0.17 - j * 0.015, 0.2 - j * 0.015, h / 4 + 0.05, 7); put(m, seg, j % 2 ? 0x77644c : 0x6b5942, lean * ((j + 0.5) / 4) ** 2, (h * (j + 0.5)) / 4, 0); }
      put(m, new THREE.SphereGeometry(0.42, 7, 5), 0x7d6a3e, lean, h, 0); const N = 18, fr = [], seg = 5;
      for (let f = 0; f < N; f++) { // fronds: two leaflet strips hung off an arching rib
        const a = (f / N) * 6.283 * 2.02 + hash(f, k), up = f < N / 2 ? 0.95 : 0.25, L = 2.5 + hash(f, 34) * 0.7, at = (t) => { const r = L * t; return [Math.cos(a) * r, up * r - (0.34 + up * 0.12) * r * r, Math.sin(a) * r]; }, wd = (t) => 0.5 * Math.sin(Math.PI * Math.min(1, t * 0.9 + 0.12)) + 0.02;
        for (let e = 0; e < seg; e++) { const t0 = e / seg, t1 = (e + 1) / seg, A = at(t0), B1 = at(t1), px = -Math.sin(a), pz = Math.cos(a); for (const sd of [-1, 1]) { const w0 = wd(t0) * sd, w1 = wd(t1) * sd, D = [B1[0] + px * w1, B1[1] - Math.abs(w1) * 0.55, B1[2] + pz * w1], E2 = [A[0] + px * w0, A[1] - Math.abs(w0) * 0.55, A[2] + pz * w0]; const T = sd > 0 ? [A, E2, B1, E2, D, B1] : [A, B1, E2, E2, B1, D]; for (const p of T) fr.push(...p); } }
      }
      const F = new THREE.BufferGeometry(); F.setAttribute('position', new THREE.Float32BufferAttribute(fr, 3)); F.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array((fr.length / 3) * 2), 2)); F.computeVertexNormals();
      { const nn = F.attributes.normal; for (let i = 0; i < nn.count; i++) if (nn.getY(i) < 0) nn.setXYZ(i, -nn.getX(i), -nn.getY(i), -nn.getZ(i)); }
      put(m, F, (i) => (Math.floor(i / 60) % 3 ? 0x4d7431 : 0x64883c), lean, h + 0.2, 0);
      shadows.push([q.x, y, q.z, 4, 4, 0, 0.32]);
    }
    // chips for the gulls, by the van
    const chips = P(VAN.s + 7, 3.2); { const y = ground(chips.x, chips.z); put(spot(chips.x, y, chips.z, 0.7), bx(0.3, 0.02, 0.24), 0xf4f0e2, 0, 0.03, 0); for (let k = 0; k < 14; k++) put(spot(chips.x + (hash(k, 41) - 0.5) * 0.9, y + 0.04, chips.z + (hash(k, 42) - 0.5) * 0.9, k), bx(0.015, 0.015, 0.08), 0xe8b84a); }

    const propMat = new THREE.MeshStandardNodeMaterial({ vertexColors: true, roughness: 0.8, side: THREE.DoubleSide });
    const propMesh = new THREE.Mesh(mergeGeometries(props), propMat); propMesh.name = 'BeachProps'; propMesh.receiveShadow = true; propMesh.castShadow = !small; g.add(propMesh);
    // the flags fly: halved red over yellow, their free edge waving
    const fg = mergeGeometries(flags.map(([x, y, z]) => new THREE.PlaneGeometry(0.95, 0.75, 6, 2).translate(0.5, 0, 0).rotateY(0.6).translate(x, y + 2.4, z)));
    const fm = new THREE.MeshStandardNodeMaterial({ side: THREE.DoubleSide, roughness: 0.85 }); fm.colorNode = mix(color(0xf6c81c), color(0xd0202a), smoothstep(0.495, 0.505, uv().y)); fm.positionNode = attribute('position', 'vec3').add(vec3(0.3, 0.1, 0.8).mul(sin(time.mul(6).sub(uv().x.mul(7))).mul(uv().x).mul(0.13)));
    const flagMesh = new THREE.Mesh(fg, fm); flagMesh.name = 'BeachFlags'; g.add(flagMesh);
    // signs: the van's side and the tower's
    { const c = document.createElement('canvas'); c.width = 256; c.height = 128; const x = c.getContext('2d'); x.fillStyle = '#f8efd8'; x.fillRect(0, 0, 256, 64); x.fillStyle = '#c8284c'; x.font = 'italic 700 34px Georgia, serif'; x.textAlign = 'center'; x.textBaseline = 'middle'; x.fillText('Soft Serve & Chips', 128, 33, 240); x.fillStyle = '#c8282c'; x.fillRect(0, 64, 256, 64); x.fillStyle = '#fff'; x.font = '700 38px Arial, sans-serif'; x.fillText('LIFEGUARD', 128, 97, 236);
      const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; const sign = (w, h, m, half, x0, y0, z0, ry = 0) => { const p = new THREE.PlaneGeometry(w, h), u = p.attributes.uv; for (let i = 0; i < 4; i++) u.setY(i, u.getY(i) * 0.5 + (half ? 0 : 0.5)); return p.rotateY(ry).translate(x0, y0, z0).applyMatrix4(m); };
      const tq = P(TOWER.s, TOWER.d), tm = spot(tq.x, ground(tq.x, tq.z), tq.z, seaYaw(TOWER.s)), vm = spot(vq.x, ground(vq.x, vq.z), vq.z, vy);
      const mesh = new THREE.Mesh(mergeGeometries([sign(1.9, 0.44, vm, false, -0.6, 0.79, 0.975), sign(3.2, 0.7, vm, false, -0.6, 1.6, -0.965, Math.PI), sign(1.7, 0.42, tm, true, 0, 2.82, 0.76), sign(1.7, 0.42, tm, true, 0, 2.82, -1.16, Math.PI)]), new THREE.MeshStandardNodeMaterial({ map: t, roughness: 0.7 })); mesh.name = 'BeachSigns'; g.add(mesh); }

    // ---- moving parts --------------------------------------------------------------------------------------------------
    const crowd = createSwimCrowd(people.length, small ? 20 : 34); crowd.meshes.forEach((m) => g.add(m));
    const inst = (geo, mat, n, name) => { const m = new THREE.InstancedMesh(geo, mat, n); m.name = name; m.frustumCulled = false; m.count = 0; m.instanceMatrix.setUsage(THREE.DynamicDrawUsage); g.add(m); return m; };
    const blobMat = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -6 }); const uShade = uniform(1);
    blobMat.colorNode = vec3(0.05, 0.035, 0.02); blobMat.opacityNode = smoothstep(1, 0.35, uv().mul(2).sub(1).length()).mul(0.5).mul(uShade);
    const blobs = inst(new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2), blobMat, shadows.length + people.length, 'BeachShade'); blobs.renderOrder = 2;
    const fixed = shadows.map(([x, y, z, w, l, yaw]) => { O.position.set(x, y + 0.045, z); const f = ground(x + 0.5, z) - ground(x - 0.5, z), h = ground(x, z + 0.5) - ground(x, z - 0.5); O.rotation.set(-h, 0, f, 'XZY'); O.scale.set(w, 1, l); O.updateMatrix(); const m = O.matrix.clone().multiply(M4.makeRotationY(yaw)); O.scale.setScalar(1); return m; });
    const hatGeo = mergeGeometries([paint(new THREE.CylinderGeometry(0.21, 0.225, 0.012, 14), 0xd9bf86), paint(new THREE.CylinderGeometry(0.085, 0.112, 0.11, 12), 0xdcc48e).translate(0, 0.055, 0), paint(new THREE.CylinderGeometry(0.111, 0.115, 0.028, 12), 0x3a2c24).translate(0, 0.018, 0)]).rotateX(-0.12).translate(0, 1.692, -0.012);
    const hats = inst(hatGeo, propMat, people.length, 'BeachHats');
    const kit = inst(mergeGeometries([paint(bx(0.11, 0.55, 0.045), 0xe0c08a).translate(0, -0.55, 0), paint(cyl(0.018, 0.018, 0.32, 6), 0x2a2c30).translate(0, -0.13, 0)]), propMat, 1, 'BeachBat');
    const ball = inst(new THREE.IcosahedronGeometry(0.05, 1), new THREE.MeshStandardNodeMaterial({ color: 0xc8e03a, roughness: 0.8 }), 1, 'BeachBall');
    // gulls: a body and a pair of wings, folded along it on the ground
    const G = 8, gullBody = mergeGeometries([paint(new THREE.SphereGeometry(0.1, 8, 6).scale(0.75, 0.72, 1.7), 0xf4f4f0).translate(0, 0.17, 0), paint(new THREE.SphereGeometry(0.055, 7, 5), 0xfafaf6).translate(0, 0.27, 0.15), paint(new THREE.ConeGeometry(0.014, 0.07, 5).rotateX(Math.PI / 2), 0xc8402c).translate(0, 0.262, 0.225), paint(bx(0.09, 0.015, 0.14), 0xf0f0ec).translate(0, 0.17, -0.2), paint(cyl(0.007, 0.007, 0.12, 4), 0xc8402c).translate(0.03, 0.05, 0), paint(cyl(0.007, 0.007, 0.12, 4), 0xc8402c).translate(-0.03, 0.05, 0)]);
    const wing = (sd) => { const p = new THREE.BufferGeometry(); p.setAttribute('position', new THREE.Float32BufferAttribute([0, 0, 0.09, sd * 0.24, 0, 0.12, 0, 0, -0.09, sd * 0.24, 0, 0.12, sd * 0.24, 0, -0.06, 0, 0, -0.09, sd * 0.24, 0, 0.12, sd * 0.55, 0, -0.08, sd * 0.24, 0, -0.06], 3)); p.setAttribute('normal', new THREE.Float32BufferAttribute(new Array(27).fill(0).map((_, i) => (i % 3 === 1 ? 1 : 0)), 3)); p.setAttribute('uv', new THREE.Float32BufferAttribute(new Array(18).fill(0), 2)); return paint(p, (i) => (i === 7 ? 0x1c1e20 : 0xb4bac0)); };
    const bodies = inst(gullBody, propMat, G, 'BeachGulls'), wings = [inst(wing(1), propMat, G, 'BeachWings'), inst(wing(-1), propMat, G, 'BeachWings')];
    const gulls = Array.from({ length: G }, (_, i) => ({ i, x: chips.x + (hash(i, 51) - 0.5) * 3.4, z: chips.z + (hash(i, 52) - 0.5) * 3.4, y: 0, yaw: hash(i, 53) * 6.28, t: hash(i, 54) * 3, air: 0, peck: 0, tx: chips.x, tz: chips.z }));

    let clock = 0, waveT = 1, gullT = 5, noise = null, frameN = 0;
    const PM = new THREE.Matrix4(), out = new THREE.Matrix4(), QW = new THREE.Quaternion(), EU = new THREE.Euler(0, 0, 0, 'YXZ'), VP = new THREE.Vector3(), VS = new THREE.Vector3();
    const groundOf = (o, x, z) => ground(x, z);
    const frustum = new THREE.Frustum();

    // ---- behaviour -----------------------------------------------------------------------------------------------------
    function scareAll(x, z, r) {
      for (const a of people) {
        if (a.off || Math.hypot(a.x - x, a.z - z) > r + 8) continue;
        if (a.dead) continue;
        a.fear = 7 + hash(a.i, clock) * 4; a.fx = x; a.fz = z;
        if (a.st !== 'run') { a.st = 'run'; a.wait = hash(a.i, 61) * 0.5; a.t = 0; }
      }
    }
    /** Along the shore and up or down it: where (x, z) is on the beach */
    function where(x, z) { let best = 0, bd = 1e9; for (let i = 0; i < NC; i += 2) { const f = frame(cols[i]), dx = x - f.x, dz = z - f.z, dn = dx * f.nx + dz * f.nz, q = Math.abs(dx * f.nz - dz * f.nx); if (q < bd) { bd = q; best = i; api._d = dn / f.w; } } return { s: cols[best], d: api._d }; }
    const go = (a, tx, tz, v, dt) => { const dx = tx - a.x, dz = tz - a.z, d = Math.hypot(dx, dz), m = Math.min(d, v * dt); if (d < 0.05) return true; a.x += (dx / d) * m; a.z += (dz / d) * m; a.yaw = Math.atan2(dx, dz); return d - m < 0.06; };
    function step(a, dt) {
      if (a.dead) return;
      const lying = a.pose && a.up < 1;
      if (a.st === 'run') {
        if (a.wait > 0) { a.wait -= dt; return; }
        if (lying) { a.up = Math.min(1, a.up + dt * 1.5); return; }
        a.fear -= dt;
        if ((a.t -= dt) <= 0) { // away from it, along the beach rather than into the sea
          a.t = 0.5; const h = where(a.x, a.z), f = where(a.fx, a.fz); a.gs = clamp(h.s + (h.s >= f.s ? 14 : -14), 6, LEN - 6); a.gd = clamp(h.d + (h.d > 34 ? -10 : (hash(a.i, 62) - 0.55) * 8), 2, 34);
          const q = P(a.gs, a.gd); a.gx = q.x; a.gz = q.z;
        }
        go(a, a.gx, a.gz, 3.6 + hash(a.i, 63) * 1.2, dt);
        if (a.fear <= 0) a.st = 'back';
      } else if (a.st === 'back') { if (a.walk) { const q = P(a.s, a.d); a.hx = q.x; a.hz = q.z; } if (go(a, a.hx, a.hz, 1.45, dt)) { a.st = 'home'; a.yaw = a.hyaw; a.t = 0; } }
      else if (a.pose) { if (a.up > 0) a.up = Math.max(0, a.up - dt * 0.8); }
      else if (a.walk) {
        a.s += a.dir * a.v * dt; if (a.s < a.walk[0] || a.s > a.walk[1]) { a.dir = -a.dir; a.s = clamp(a.s, ...a.walk); }
        const q = P(a.s, a.d); go(a, q.x, q.z, a.v * 1.6, dt); a.hx = q.x; a.hz = q.z;
      } else if (a.paddle) {
        if (a.pt === undefined || (a.pt -= dt) <= 0) { a.pt = 5 + hash(a.i, clock) * 9; const q = P(a.s + (hash(a.i, clock + 1) - 0.5) * 7, clamp(a.d + (hash(a.i, clock + 2) - 0.5) * 5, 45, 53)); a.gx = q.x; a.gz = q.z; a.moving = true; }
        if (a.moving && go(a, a.gx, a.gz, 0.55, dt)) a.moving = false;
      } else if (a.guard && (a.t -= dt) <= 0) { a.t = 4 + hash(a.i, clock) * 5; a.yaw = seaYaw(a.s) + (hash(a.i, clock + 3) - 0.5) * 1.6; }
    }
    // cricket: a ball every ten seconds. The bowler runs in, it bounces, the batter hits it out (or it goes through to the
    // keeper), a fielder fetches it and throws it back
    const arc = (a, b, k, h, o) => { o.x = a.x + (b.x - a.x) * k; o.z = a.z + (b.z - a.z) * k; o.y = a.y + (b.y - a.y) * k + h * 4 * k * (1 - k); return o; };
    const bp = { x: 0, y: 0, z: 0 }, at = (s, d, h) => { const q = P(s, d); return { x: q.x, y: ground(q.x, q.z) + h, z: q.z }; };
    function cricket(dt) {
      const all = [game.batter, game.bowler, game.keeper, ...game.field], b = game.bowler; game.swing = 0; game.arm = 0;
      if (all.some((a) => a.st !== 'home')) { game.t = 0; game.ball = false; return; }
      game.t += dt; const t = game.t; game.ball = true;
      if (!game.to || t > 10.5) { game.t = 0; game.n++; game.miss = hash(game.n, 71) < 0.25; game.who = game.miss ? game.keeper : game.field[Math.floor(hash(game.n, 72) * game.field.length)]; const h = game.who; game.to = game.miss ? { x: h.hx, z: h.hz } : P(h.s + (hash(game.n, 73) - 0.5) * 5, h.d + (hash(game.n, 74) - 0.5) * 4); game.to.y = ground(game.to.x, game.to.z) + (game.miss ? 0.7 : 0.05); return; }
      const start = P(game.bowl + 4.5, game.d), crease = P(game.bowl, game.d), hold = () => { bp.x = b.x + Math.sin(b.yaw - 0.8) * 0.3; bp.z = b.z + Math.cos(b.yaw - 0.8) * 0.3; bp.y = ground(b.x, b.z) + 0.8; };
      if (t < 2) { hold(); b.yaw = b.hyaw; }
      else if (t < 3.6) { go(b, crease.x, crease.z, 3.1, dt); b.yaw = b.hyaw; game.arm = ss(3.0, 3.7, t); hold(); if (game.arm > 0) bp.y = ground(b.x, b.z) + 0.8 + Math.sin(game.arm * Math.PI * 0.75) * 1.3; }
      else if (t < 4.05) { game.arm = ss(3.0, 3.7, t) - ss(3.75, 4.05, t); arc(at(game.bowl, game.d, 2.05), at(game.bat + 3.2, game.d, 0.05), (t - 3.6) / 0.45, 0.1, bp); }
      else if (t < 4.35) { arc(at(game.bat + 3.2, game.d, 0.05), at(game.bat + 0.4, game.d - 0.35, 0.62), (t - 4.05) / 0.3, 0.12, bp); }
      else if (t < 5.7) arc(at(game.bat + 0.4, game.d - 0.35, 0.62), game.to, Math.min(1, (t - 4.35) / (game.miss ? 0.35 : 1.35)), game.miss ? 0 : 1.6, bp);
      else if (t < 7.6) Object.assign(bp, game.to);
      else if (t < 8.7) arc({ x: game.to.x, y: game.to.y + 1.2, z: game.to.z }, { x: start.x, y: ground(start.x, start.z) + 1.1, z: start.z }, (t - 7.6) / 1.1, 1.4, bp);
      else hold();
      if (t > 4.6 && t < 7.6 && !game.miss) go(game.who, game.to.x, game.to.z, 2.6, dt); else if (t >= 7.6 && t < 8.1) game.who.yaw = Math.atan2(start.x - game.who.x, start.z - game.who.z); else if (t >= 8.1 && go(game.who, game.who.hx, game.who.hz, 1.3, dt)) game.who.yaw = game.who.hyaw;
      if (t > 5 && go(b, start.x, start.z, 1.3, dt)) b.yaw = b.hyaw;
      game.swing = game.miss ? ss(4.15, 4.5, t) * (1 - ss(5, 6, t)) : ss(4.1, 4.42, t) * (1 - ss(5, 6, t));
    }

    function update2(dt, cam) {
      clock += dt; frameN++;
      const L = ss(0.75, 0.25, dark); uShade.value = L * 0.95 + 0.05;
      const e = cm.getActiveEntity?.(), driving = e && cm.activeMode !== 'person' && cm.activeMode !== 'helicopter' && Math.abs(e.speed || 0) > 2.5 && sandAt(e.position.x, e.position.z) !== null;
      if (driving) for (const a of people) if (!a.dead && a.st !== 'run' && Math.hypot(a.x - e.position.x, a.z - e.position.z) < 16) { a.st = 'run'; a.wait = 0; a.fear = 6; a.fx = e.position.x; a.fz = e.position.z; }
      const lens = window.__city?.cameraSystem?.camera; if (lens) frustum.setFromProjectionMatrix(PM.multiplyMatrices(lens.projectionMatrix, lens.matrixWorldInverse));
      cricket(dt);
      let nb = fixed.length, nh = 0; crowd.begin();
      for (const a of people) {
        a.off = dark > 0.6 && a.st === 'home' && !(a.walk && a.i % 2); if (a.off) continue;
        step(a, dt);
        const far = Math.hypot(a.x - cam.x, a.z - cam.z); if (far > SEE) { if (a.dead) { a.dead = 0; a.st = 'back'; } continue; }
        const y = ground(a.x, a.z), r = a.rig, down = a.pose && a.up < 1;
        const seen = !lens || frustum.intersectsSphere(_s.set(VP.set(a.x, y + 0.9, a.z), 1.6));
        r.wantTalk = a.talk && a.st === 'home' ? 1 : 0;
        if (a.dead && !a.lay) { // shot on their feet: they crumple and lie there (one shot lying down just stays put)
          a.dead += dt; r.update(dt, a.x, a.z, a.yaw, groundOf, { dead: true }, 0, true, Math.min(a.dead, 0.9));
        } else if (down) {
          if (seen && (a.up > 0 || !a.struck || (frameN + a.i) % (far < 25 ? 2 : 8) === 0)) { // lying still costs next to nothing
            a.struck = true; const f = Math.sin(a.yaw), h = Math.cos(a.yaw), slope = Math.atan((ground(a.x - f * 0.8, a.z - h * 0.8) - ground(a.x + f * 0.8, a.z + h * 0.8)) / 1.6), home = POSES[a.pose], k = a.up;
            const breath = Math.sin(clock * 1.6 + a.i) * 0.012 * (1 - k), look = Math.sin(clock * 0.23 + a.i * 2) * (a.pose === 'chair' || a.pose === 'sit' || a.pose === 'prop' ? 0.45 : 0.06) * (1 - k);
            if (k < 0.55) strike(r, home, POSES.crouch, ss(0, 0.55, k), a.x, y + 0.03, a.z, a.yaw, slope, breath, look); else strike(r, POSES.crouch, POSES.stand, ss(0.55, 1, k), a.x, y + 0.02, a.z, a.yaw, 0);
          }
        } else {
          r.update(dt, a.x, a.z, a.yaw, groundOf, null, 0, seen, -1);
          if (seen && a === game.batter && a.st === 'home') { // both hands on the bat: held back, then through the ball
            const k = game.swing, s = Math.sin(a.yaw), c = Math.cos(a.yaw), lx = 0.05 - 0.42 * ss(0, 0.4, k) + 0.75 * ss(0.4, 1, k), fz = 0.3 + 0.1 * Math.sin(k * 3.1), hx = a.x + c * lx + s * fz, hz = a.z - s * lx + c * fz, hy = y + 0.86 + 0.28 * Math.abs(k - 0.45) * (k > 0 ? 1 : 0);
            reach(r, 0, hx, hy + 0.05, hz); reach(r, 1, hx, hy - 0.05, hz);
            kit.setMatrixAt(0, out.compose(VP.set(hx, hy + 0.08, hz), QW.setFromEuler(EU.set(-0.25 - 0.7 * k, a.yaw, (0.5 * (1 - k) - 1.5 * ss(0.3, 1, k)) * -1)), VS.setScalar(1))); kit.count = 1; kit.instanceMatrix.needsUpdate = true;
          } else if (seen && a === game.bowler && game.arm > 0) reach(r, 1, a.x + Math.sin(a.yaw) * (0.5 * game.arm - 0.2), y + 0.8 + Math.sin(game.arm * Math.PI * 0.75) * 1.3, a.z + Math.cos(a.yaw) * (0.5 * game.arm - 0.2));
        }
        if (!seen) continue;
        crowd.add(r, far);
        if (a.hat && far < 70) hats.setMatrixAt(nh++, headMatrix(r, out));
        if (y > WL - 0.05) { const long = down && !['sit', 'chair'].includes(a.pose); blobs.setMatrixAt(nb++, out.compose(VP.set(a.x, y + 0.05, a.z), QW.setFromEuler(EU.set(0.1 * Math.cos(a.yaw - seaYaw(a.s)), a.yaw, 0.1 * Math.sin(a.yaw - seaYaw(a.s)))), VS.set(long ? 1.05 : 0.85, 1, long ? 2.2 : 0.85))); }
      }
      crowd.end();
      hats.count = nh; hats.instanceMatrix.needsUpdate = true;
      if (!fixed.done) { fixed.forEach((m, i) => blobs.setMatrixAt(i, m)); fixed.done = true; } blobs.count = nb; blobs.instanceMatrix.needsUpdate = true;
      kit.visible = !game.batter.off && game.batter.st === 'home'; ball.visible = !!game.ball && !game.batter.off; ball.count = 1; ball.setMatrixAt(0, out.makeTranslation(bp.x, bp.y, bp.z)); ball.instanceMatrix.needsUpdate = true;
      birds(dt, e?.position || cam); sounds(dt, cam);
    }
    const _s = { set(c, r) { this.center = c; this.radius = r; return this; }, center: null, radius: 1 };

    function birds(dt, who) {
      let n = 0;
      for (const b of gulls) {
        if (dark > 0.6) continue;
        const near = Math.hypot(b.x - who.x, b.z - who.z);
        if (b.air <= 0 && (near < 3.6 || b.spook)) { b.air = 7 + hash(b.i, clock) * 5; b.dur = b.air; b.spook = false; b.a0 = hash(b.i, clock + 2) * 6.28; b.sx = b.x; b.sz = b.z; }
        if (b.air > 0) { // up, round over the water's edge and down again
          b.air -= dt; const k = 1 - Math.max(0, b.air) / b.dur, rr = Math.sin(k * Math.PI), a = b.a0 + k * 7 * (b.i % 2 ? 1 : -1), px = b.x, pz = b.z;
          b.x = b.sx + Math.cos(a) * 13 * rr; b.z = b.sz + Math.sin(a) * 13 * rr; b.y = ground(b.x, b.z) * (1 - rr) + (ground(b.sx, b.sz) + 6 + b.i * 0.4) * rr; if (Math.hypot(b.x - px, b.z - pz) > 1e-4) b.yaw = Math.atan2(b.x - px, b.z - pz);
          if (b.air <= 0 && Math.hypot(b.x - who.x, b.z - who.z) < 4) b.air = 0.01, b.dur = 1, b.spook = true;
        } else {
          if ((b.t -= dt) <= 0) { b.t = 0.6 + hash(b.i, clock) * 2.2; b.tx = chips.x + (hash(b.i, clock + 4) - 0.5) * 3; b.tz = chips.z + (hash(b.i, clock + 5) - 0.5) * 3; b.hop = hash(b.i, clock + 6) < 0.55; }
          if (b.hop) { const dx = b.tx - b.x, dz = b.tz - b.z, d = Math.hypot(dx, dz); if (d > 0.1) { b.x += (dx / d) * dt * 0.7; b.z += (dz / d) * dt * 0.7; b.yaw = Math.atan2(dx, dz); } } b.peck = b.hop ? 0 : Math.max(0, Math.sin(b.t * 9)) * 0.7; b.y = ground(b.x, b.z);
        }
        const fly = b.air > 0; QW.setFromEuler(EU.set(fly ? 0 : b.peck, b.yaw, 0)); bodies.setMatrixAt(n, out.compose(VP.set(b.x, b.y, b.z), QW, VS.setScalar(1.15)));
        for (const [w, sd] of [[wings[0], 1], [wings[1], -1]]) { QW.setFromEuler(EU.set(fly ? 0 : b.peck * 0.8, b.yaw, 0)); const flap = fly ? Math.sin(clock * 15 + b.i) * 0.6 + 0.12 : 0; _q.setFromEuler(_e.set(0, fly ? 0 : sd * 1.35, sd * flap)); QW.multiply(_q); VP.set(sd * 0.055, 0.24, 0.02).applyAxisAngle(_y, b.yaw); w.setMatrixAt(n, out.compose(VP.add(_t.set(b.x, b.y, b.z)), QW, VS.set(fly ? 1.25 : 0.62, 1, fly ? 1.25 : 0.7))); }
        n++;
      }
      for (const m of [bodies, ...wings]) { m.count = n; m.instanceMatrix.needsUpdate = true; }
    }
    const _q = new THREE.Quaternion(), _e = new THREE.Euler(), _y = new THREE.Vector3(0, 1, 0), _t = new THREE.Vector3();

    // One wave at a time (a noise burst swelling and drawing back, two sources at most) and a gull's cry now and then
    function sounds(dt, cam) {
      waveT -= dt; gullT -= dt; if (waveT > 0 && gullT > 0) return;
      const au = getAudio(), ctx = au?.context, w = where(cam.x, cam.z), off = Math.abs(w.d - EDGE), dist = Math.hypot(off, cam.y - WL, Math.max(0, Math.hypot(cam.x - centre.x, cam.z - centre.z) - LEN / 2));
      const ready = ctx && ctx.state === 'running' && au.mix && dist < 90;
      if (waveT <= 0) {
        waveT = 3.6 + Math.random() * 2;
        if (ready) {
          if (!noise) { noise = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate); const n = noise.getChannelData(0); let b = 0; for (let i = 0; i < n.length; i++) { b = b * 0.94 + (Math.random() * 2 - 1) * 0.24; n[i] = b; } }
          const src = ctx.createBufferSource(), f = ctx.createBiquadFilter(), v = ctx.createGain(), t = ctx.currentTime, dur = 4.6 + Math.random(), loud = 0.2 / (1 + dist / 14);
          src.buffer = noise; src.loop = true; f.type = 'lowpass'; f.frequency.setValueAtTime(350, t); f.frequency.linearRampToValueAtTime(2100, t + 1.7); f.frequency.exponentialRampToValueAtTime(420, t + dur);
          v.gain.setValueAtTime(0.0001, t); v.gain.linearRampToValueAtTime(loud, t + 1.6); v.gain.exponentialRampToValueAtTime(0.0002, t + dur); src.connect(f); f.connect(v); v.connect(au.mix); src.start(t, Math.random()); src.stop(t + dur); src.onended = () => { v.disconnect(); f.disconnect(); }; api.waves = (api.waves || 0) + 1;
        }
      }
      if (gullT <= 0) { gullT = 9 + Math.random() * 14; if (ready && dark < 0.6) { const v = ctx.createGain(); v.gain.value = 0.22 / (1 + Math.hypot(cam.x - chips.x, cam.z - chips.z) / 16); v.connect(au.mix); const s = playReal(ctx, v, 'gulls', { gain: 0.7, rate: 0.95 + Math.random() * 0.1 }); if (s) api.cries = (api.cries || 0) + 1; else v.disconnect(); } }
    }
    const cost = () => { let tris = 0, draws = 0; group.traverse((o) => { if (!o.isMesh || !o.visible || (o.isInstancedMesh && !o.count)) return; const n = (o.geometry.index ? o.geometry.index.count : o.geometry.attributes.position.count) / 3; tris += n * (o.isInstancedMesh ? o.count : o.name.startsWith('BeachPeople') ? o.count : 1); draws++; }); return { tris: Math.round(tris), draws, people: people.length }; };
    return { group: g, people, game, gulls, cost, scare(x, z, r) { scareAll(x, z, r); for (const b of gulls) if (Math.hypot(b.x - x, b.z - z) < r) b.spook = true; }, update: update2 };
  }
}
