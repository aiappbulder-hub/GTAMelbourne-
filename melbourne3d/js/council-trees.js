// The City of Melbourne's surveyed trees (js/council-trees.bin.gz, tools/melbourne/build-council-trees.py; CC BY 4.0),
// filtered with the game's own geometry: nothing on a roadway or tram track, in the water or inside a building.
import { blockAt } from './city-config.js';
import { inWater } from './melbourne-config.js';

export const SHAPES = ['plane', 'elm', 'redgum', 'lemongum', 'fig', 'sheoak', 'wattle', 'palm', 'broadleaf', 'conifer'];
// the nearest of the detailed species (js/trees.js: 0 plane, 1 honey locust, 2 elm, 3 eucalypt, 4 palm, 5 oak)
const DETAILED = [0, 2, 3, 3, 5, 1, 1, 4, 5, 5];

async function load() {
  const response = await fetch(new URL('./council-trees.bin.gz', import.meta.url));
  if (!response.ok) throw new Error(`Council tree data request failed: ${response.status}`);
  const body = new Uint8Array(await response.arrayBuffer());
  const data = body[0] === 0x1f && body[1] === 0x8b
    ? new Uint8Array(await new Response(new Response(body).body.pipeThrough(new DecompressionStream('gzip'))).arrayBuffer())
    : body;
  const head = new DataView(data.buffer);
  if (head.getUint32(0, true) !== 0x3152544d) throw new Error('Invalid council tree data.');
  const count = head.getUint32(4, true);
  let c = 16;
  const read = () => {
    let v = 0, shift = 0, byte;
    do { byte = data[c++]; v |= (byte & 127) << shift; shift += 7; } while (byte & 128);
    return (v >>> 1) ^ -(v & 1);
  };
  const xs = new Float32Array(count), zs = new Float32Array(count);
  for (let i = 0, v = 0; i < count; i++) xs[i] = (v += read()) * 0.5;
  for (let i = 0, v = 0; i < count; i++) zs[i] = (v += read()) * 0.5;
  return Array.from({ length: count }, (_, i) => ({ x: xs[i], z: zs[i], shape: data[c + i] >> 4, size: data[c + i] & 15 }));
}

const SURVEY = await load();

// The game's streets are wider than some real ones: a street tree just over the kerb steps back onto the footpath
function toKerb(t) {
  if (blockAt(t.x, t.z)) return true;
  for (let r = 1; r <= 4; r++) {
    for (let k = 0; k < 8; k++) {
      const x = t.x + Math.cos(k * 0.7854) * r, z = t.z + Math.sin(k * 0.7854) * r;
      if (blockAt(x, z) && blockAt(x + Math.cos(k * 0.7854) * 0.6, z + Math.sin(k * 0.7854) * 0.6)) {
        t.x = x + Math.cos(k * 0.7854) * 0.6; t.z = z + Math.sin(k * 0.7854) * 0.6;
        return true;
      }
    }
  }
  return false;
}

// Street trees on paved footpaths line the kerb: a fixed step in from it, on a 9 m spacing, one size per kerb, each in a
// pit (t.pit: its turn along the kerb). Parks, medians and trees well back from the kerb stay where surveyed.
function lineStreets(trees) {
  const out = [], kerbs = new Map();
  for (const t of trees) {
    const block = blockAt(t.x, t.z);
    let best = null;
    if (block && !block.median && !(block.park > 0.6)) {
      for (let j = 0; j < block.poly.length; j++) {
        const a = block.poly[j], b = block.poly[(j + 1) % block.poly.length];
        const dx = b.x - a.x, dz = b.z - a.z, len = Math.hypot(dx, dz);
        if (len < 4) continue;
        const s = Math.max(0, Math.min(len, ((t.x - a.x) * dx + (t.z - a.z) * dz) / len));
        const d = Math.hypot(a.x + (dx / len) * s - t.x, a.z + (dz / len) * s - t.z);
        if (d < 5 && (!best || d < best.d)) best = { d, s, j, a, ux: dx / len, uz: dz / len, len };
      }
    }
    if (!best) { out.push(t); continue; }
    let edges = kerbs.get(block);
    if (!edges) kerbs.set(block, edges = new Map());
    let e = edges.get(best.j);
    if (!e) edges.set(best.j, e = { ...best, list: [] });
    e.list.push({ t, s: best.s });
  }
  const taken = new Map(); // (kerbs meet at corners)
  const crowded = (x, z) => {
    const i = Math.floor(x / 6), j = Math.floor(z / 6);
    for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) {
      for (const q of taken.get((i + a) * 100000 + j + b) || []) if (Math.hypot(q.x - x, q.z - z) < 6) return true;
    }
    return false;
  };
  for (const [block, edges] of kerbs) {
    for (const e of edges.values()) {
      const sizes = e.list.map((q) => q.t.size).sort((p, q) => p - q);
      const size = Math.min(10, sizes[sizes.length >> 1]); // (pruned: crowns stay clear of the road)
      let nx = -e.uz, nz = e.ux;
      const mid = e.len / 2;
      if (blockAt(e.a.x + e.ux * mid + nx * 1.1, e.a.z + e.uz * mid + nz * 1.1) !== block) { nx = -nx; nz = -nz; }
      const used = new Set();
      for (const { t, s } of e.list.sort((p, q) => p.s - q.s)) {
        const slot = Math.round((s - 3) / 9), at = 3 + slot * 9;
        if (used.has(slot) || at < 1.5 || at > e.len - 1.5) continue;
        const x = e.a.x + e.ux * at + nx * 1.1, z = e.a.z + e.uz * at + nz * 1.1;
        if (blockAt(x, z) !== block || crowded(x, z)) continue;
        used.add(slot);
        const k = Math.floor(x / 6) * 100000 + Math.floor(z / 6);
        (taken.get(k) || taken.set(k, []).get(k)).push({ x, z });
        out.push({ x, z, shape: t.shape, size, pit: Math.atan2(e.ux, e.uz) });
      }
    }
  }
  return out;
}

// Trees standing clear: `clear(box)` is trees.js' building test, applied to the trunk alone (crowns may overhang a facade)
export function councilTrees(clear) {
  return lineStreets(SURVEY.filter((t) => !inWater(t.x, t.z) && toKerb(t)))
    .filter((t) => clear({ min: { x: t.x - 0.5, y: 0.3, z: t.z - 0.5 }, max: { x: t.x + 0.5, y: 3, z: t.z + 0.5 } }));
}

// The existing sites that the survey doesn't replace (none of its trees within 30 m), e.g. beyond the council boundary
export function outsideSurvey(sites, surveyed) {
  const cells = new Map();
  for (const t of surveyed) {
    const k = Math.floor(t.x / 30) * 100000 + Math.floor(t.z / 30);
    (cells.get(k) || cells.set(k, []).get(k)).push(t);
  }
  return sites.filter((s) => {
    for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) {
      for (const t of cells.get((Math.floor(s.x / 30) + i) * 100000 + Math.floor(s.z / 30) + j) || []) {
        if ((t.x - s.x) ** 2 + (t.z - s.z) ** 2 < 900) return false;
      }
    }
    return true;
  });
}

// Sites for the detailed field (Medium and High): the right species, thinned to 7 m so the fuller models stay affordable
export function detailedSites(surveyed) {
  const taken = new Set();
  const out = [];
  for (const t of surveyed) {
    const k = Math.floor(t.x / 7) * 100000 + Math.floor(t.z / 7);
    if (taken.has(k)) continue;
    taken.add(k);
    const scale = (t.shape === 6 ? 0.3 : 0.4) + (t.size / 15) * (t.shape === 6 ? 0.3 : 0.55);
    out.push({ x: t.x, y: 0.22, z: t.z, scale, species: DETAILED[t.shape], fixed: true, tier: 1, pit: t.pit });
  }
  return out;
}
