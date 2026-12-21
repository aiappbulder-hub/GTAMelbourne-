// tools/melbourne/build-train-lines.mjs: the Melbourne metro train routes for js/trains.js, from the OpenStreetMap
// route=train relations (each direction of a line is its own relation: its ways in running order, and its stops).
// Each relation's ways are chained into a polyline (cut where a way is missing from the tiles, in a tunnel, or on a bridge
// that js/rail-overpasses.js owns only for height), its stops are projected onto it, and the places it crosses a road at
// grade (level crossings) are listed. V/Line country services, the Metro Tunnel (underground) and the express variants
// are left out. Writes js/train-data.js.
//
// usage: GEO_DATA=<dir with osm-tiles> node tools/melbourne/build-train-lines.mjs   (after fetch-osm.mjs)
// Data (c) OpenStreetMap contributors (ODbL).
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { loadOSM, wayPts, log } from './osm.mjs';

const JS = new URL('../../js/', import.meta.url);
const OUT = fileURLToPath(new URL('train-data.js', JS));
const { GEO } = await import(new URL('melbourne-geodata.js', JS));
const { nodes, ways, relations, taggedNodes } = loadOSM();
const { toWorld } = await import('./osm.mjs');
const KEEP = /Cross City|Werribee|Williamstown|Craigieburn|Upfield|Sunbury|Pakenham|Cranbourne|Glen Waverley|Belgrave|Lilydale|Alamein|Frankston|Sandringham|Hurstbridge|South Morang|Mernda|Flemington|Showgrounds|Broadmeadows|Newport/i;
const DROP = /V\/Line|Metro Tunnel|XPT|Overland|Express|Ballarat|Geelong|Warrnambool|Bendigo|Seymour|Albury|Swan Hill|Echuca|Ararat|Shuttle|Metro 2/i;
const yes = (v) => v && v !== 'no';
const MIN_LEN = 700;

// roads at grade, for the level crossings
const segs = [];
for (const r of GEO.roads) { const w = r[1], f = r[5]; if (w < 5) continue; for (let i = 0; i + 3 < f.length; i += 2) segs.push([f[i], f[i + 1], f[i + 2], f[i + 3], r[0]]); }
const inter = (a, b, c, d) => {
  const rx = b[0] - a[0], rz = b[1] - a[1], sx = d[0] - c[0], sz = d[1] - c[1], den = rx * sz - rz * sx;
  if (Math.abs(den) < 1e-9) return null;
  const t = ((c[0] - a[0]) * sz - (c[1] - a[1]) * sx) / den, u = ((c[0] - a[0]) * rz - (c[1] - a[1]) * rx) / den;
  return t >= 0 && t <= 1 && u >= 0 && u <= 1 ? t : null;
};

// where the stations are: platform ways' centres (with the name of the nearest station node/way within 400 m)
const stationPts = []; // [x, z, name]
const platforms = []; // [x, z]
const centroid = (w) => { const p = wayPts(w, nodes); if (!p.length) return null; return [p.reduce((a, q) => a + q[0], 0) / p.length, p.reduce((a, q) => a + q[1], 0) / p.length]; };
for (const w of ways.values()) {
  const t = w.tags || {};
  if (t.railway === 'platform' || (t.public_transport === 'platform' && t.train === 'yes')) { const c = centroid(w); if (c) platforms.push(c); }
  if ((t.railway === 'station' || t.public_transport === 'station') && t.name) { const c = centroid(w); if (c) stationPts.push([c[0], c[1], t.name]); }
}
for (const [id, n] of taggedNodes) {
  const t = n.tags || {};
  if ((t.railway === 'station' || t.railway === 'halt') && t.name && nodes.has(id)) { const p = toWorld(...nodes.get(id)); stationPts.push([p[0], p[1], t.name]); }
}
const stationName = (x, z) => { let b = 400, name = ''; for (const s of stationPts) { const d = Math.hypot(s[0] - x, s[1] - z); if (d < b) { b = d; name = s[2]; } } return name.replace(/ (Railway )?Station.*$/i, ''); };

const routes = [];
const seen = new Set();
const accepted = [];
for (const r of relations.values()) {
  const t = r.tags || {};
  if (t.route !== 'train' || !t.name || !KEEP.test(t.name) || DROP.test(t.name)) continue;
  // The relation's rail ways chained by shared end nodes (member order is not always geographic), each chain turned to run
  // the way the members' order runs. Tunnel ways are left out, so a chain ends at a portal.
  const mw = [];
  r.members.forEach((m, idx) => {
    if (m.type !== 'way') return;
    const w = ways.get(m.ref);
    if (!w || !w.tags || !(w.tags.railway === 'rail' || w.tags.railway === 'light_rail') || yes(w.tags.tunnel)) return;
    const ids = w.nodes.filter((n) => nodes.has(n));
    if (ids.length > 1 && !mw.some((q) => q.ref === m.ref)) mw.push({ ref: m.ref, idx, ids, br: !!yes(w.tags.bridge), used: false });
  });
  const byEnd = new Map();
  for (const q of mw) for (const e of [q.ids[0], q.ids[q.ids.length - 1]]) (byEnd.get(e) || byEnd.set(e, []).get(e)).push(q);
  const chains = [];
  for (const q0 of mw) {
    if (q0.used) continue;
    q0.used = true;
    const seq = [{ q: q0, rev: false }];
    for (const dir of [1, -1]) {
      for (;;) {
        const tip = dir === 1 ? seq[seq.length - 1] : seq[0];
        const e = dir === 1 ? (tip.rev ? tip.q.ids[0] : tip.q.ids[tip.q.ids.length - 1]) : (tip.rev ? tip.q.ids[tip.q.ids.length - 1] : tip.q.ids[0]);
        const cand = (byEnd.get(e) || []).filter((q) => !q.used).sort((p, q) => Math.abs(p.idx - tip.q.idx) - Math.abs(q.idx - tip.q.idx))[0];
        if (!cand) break;
        cand.used = true;
        // forward: the candidate must start at e; backward: it must end at e
        const rev = dir === 1 ? cand.ids[0] !== e : cand.ids[cand.ids.length - 1] !== e;
        if (dir === 1) seq.push({ q: cand, rev }); else seq.unshift({ q: cand, rev });
      }
    }
    if (seq[0].q.idx > seq[seq.length - 1].q.idx) { seq.reverse(); for (const e of seq) e.rev = !e.rev; }
    const ids = [], br = [];
    for (const e of seq) {
      const w = e.rev ? e.q.ids.slice().reverse() : e.q.ids;
      for (let i = ids.length ? 1 : 0; i < w.length; i++) { ids.push(w[i]); if (ids.length > 1) br.push(e.q.br); }
    }
    chains.push({ ids, br });
  }
  for (const c of chains) {
    const key = c.ids[0] + '_' + c.ids[c.ids.length - 1] + '_' + c.ids.length;
    if (seen.has(key)) continue;
    // world points; thin to >= 1.5 m
    const P = [], B = [];
    for (let i = 0; i < c.ids.length; i++) {
      const [lon, lat] = nodes.get(c.ids[i]);
      const p = toWorld(lon, lat);
      if (P.length && Math.hypot(p[0] - P[P.length - 1][0], p[1] - P[P.length - 1][1]) < 1.5 && i < c.ids.length - 1) continue;
      P.push(p); B.push(i > 0 ? c.br[i - 1] : c.br[0]);
    }
    const cum = [0];
    for (let i = 1; i < P.length; i++) cum.push(cum[i - 1] + Math.hypot(P[i][0] - P[i - 1][0], P[i][1] - P[i - 1][1]));
    const L = cum[cum.length - 1];
    if (L < MIN_LEN) continue;
    seen.add(key);
    // stops: platforms within 25 m of the line, their centres projected onto it, merged within 150 m
    const stops = [];
    for (const q of platforms) {
      let best = 1e9, bs = 0;
      for (let i = 0; i + 1 < P.length; i++) {
        if (Math.abs(q[0] - P[i][0]) > 400 || Math.abs(q[1] - P[i][1]) > 400) continue;
        const dx = P[i + 1][0] - P[i][0], dz = P[i + 1][1] - P[i][1], L2 = dx * dx + dz * dz || 1e-6;
        const u = Math.max(0, Math.min(1, ((q[0] - P[i][0]) * dx + (q[1] - P[i][1]) * dz) / L2));
        const d = Math.hypot(q[0] - P[i][0] - dx * u, q[1] - P[i][1] - dz * u);
        if (d < best) { best = d; bs = cum[i] + Math.sqrt(L2) * u; }
      }
      if (best < 25 && bs > 40 && bs < L - 25 && !stops.some((s) => Math.abs(s[1] - bs) < 150)) stops.push([stationName(q[0], q[1]), +bs.toFixed(1)]);
    }
    stops.sort((a, b) => a[1] - b[1]);
    // level crossings: where an at-grade piece of the line crosses a road
    const cross = [];
    for (let i = 0; i + 1 < P.length; i++) {
      if (B[i + 1]) continue;
      for (const sg of segs) {
        if (Math.abs(sg[0] - P[i][0]) > 400 && Math.abs(sg[2] - P[i][0]) > 400) continue;
        const u = inter(P[i], P[i + 1], [sg[0], sg[1]], [sg[2], sg[3]]);
        if (u === null) continue;
        const s = cum[i] + (cum[i + 1] - cum[i]) * u;
        if (!cross.some((c) => Math.abs(c[0] - s) < 25)) cross.push([+s.toFixed(1), +(P[i][0] + (P[i + 1][0] - P[i][0]) * u).toFixed(1), +(P[i][1] + (P[i + 1][1] - P[i][1]) * u).toFixed(1)]);
      }
    }
    cross.sort((a, b) => a[0] - b[0]);
    const line = t.name.replace(/:.*$/, '').replace(/ \(.*$/, '');
    // the same track run by another line's relation: skip it
    const samp = [];
    for (let d = 0; d < L; d += 40) { let i = 1; while (i < cum.length - 1 && cum[i] < d) i++; samp.push([P[i][0], P[i][1], P[i][0] - P[i - 1][0], P[i][1] - P[i - 1][1]]); }
    const dup = accepted.some((A) => {
      let hit = 0;
      for (const q of samp) for (const a of A) if (Math.abs(a[0] - q[0]) < 8 && Math.abs(a[1] - q[1]) < 8 && Math.hypot(a[0] - q[0], a[1] - q[1]) < 6 && a[2] * q[2] + a[3] * q[3] > 0) { hit++; break; }
      return hit >= samp.length * 0.8;
    });
    if (dup) continue;
    accepted.push(samp);
    routes.push({ name: t.name, line, from: t.from || '', to: t.to || '', len: Math.round(L), stops, cross, pts: P.flatMap((p) => [+p[0].toFixed(1), +p[1].toFixed(1)]) });
  }
}
routes.sort((a, b) => a.name.localeCompare(b.name));
for (const r of routes) log(r.name, r.len + ' m', r.stops.length + ' stops', r.cross.length + ' crossings');
const out = `// js/train-data.js: GENERATED by tools/melbourne/build-train-lines.mjs, do not edit by hand.
// Melbourne's metro train routes: each direction of a line as a polyline in the world frame (flat [x, z, ...], running
// order), its stops ([name, metres along]) and its level crossings ([metres along, x, z]).
// Source: OpenStreetMap route=train relations (c) OpenStreetMap contributors (ODbL).
export const TRAIN_ROUTES = ${JSON.stringify(routes)};
`;
fs.writeFileSync(OUT, out);
log(`${routes.length} routes, ${(out.length / 1024).toFixed(0)} KB -> ${OUT}`);
