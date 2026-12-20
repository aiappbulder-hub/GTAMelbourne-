// tools/melbourne/build-tram-timetable.mjs: js/tram-timetable.js, the real Yarra Trams timetable boiled down for js/trams.js.
// Source: Transport Victoria GTFS Schedule (https://opendata.transport.vic.gov.au/dataset/gtfs-schedule), CC BY 4.0.
// Usage: node tools/melbourne/build-tram-timetable.mjs <dir with the unzipped tram GTFS (routes/trips/stop_times/calendar/stops .txt)>
// For every route the game runs (js/melbourne-geodata.js `trams`) and for Mon-Thu, Fri, Sat and Sun (a normal term-time
// date of each): the headway in minutes (0 = no service) of every hour 0..28 (24+ = after midnight, belonging to the day
// before) for each GTFS direction, plus the stops (name, world x/z) that lie on the game's line. Positions are projected
// to the world frame with toWorld (osm.mjs); js/trams.js projects them on each line and reads the direction from their order.
import fs from 'node:fs';
import readline from 'node:readline';
import path from 'node:path';
import { toWorld } from './osm.mjs';
import { GEO } from '../../js/melbourne-geodata.js';

const dir = process.argv[2];
if (!dir) { console.error('usage: node build-tram-timetable.mjs <gtfs tram dir>'); process.exit(1); }
const OUT = new URL('../../js/tram-timetable.js', import.meta.url);
const DAYS = { wk: ['20270216', 2], fri: ['20270219', 5], sat: ['20270220', 6], sun: ['20270221', 0] }; // [date, JS weekday]
const csv = (line) => { const o = []; let c = '', q = false; for (const ch of line) { if (ch === '"') q = !q; else if (ch === ',' && !q) { o.push(c); c = ''; } else c += ch; } o.push(c); return o; };
async function* rows(file) {
  const rl = readline.createInterface({ input: fs.createReadStream(path.join(dir, file)), crlfDelay: Infinity });
  let head = null;
  for await (const l of rl) {
    if (!l) continue;
    const f = csv(l.replace(/^\uFEFF/, ''));
    if (!head) { head = f; continue; }
    const o = {}; head.forEach((h, i) => (o[h] = f[i])); yield o;
  }
}
const hms = (t) => { const [h, m, s] = t.split(':').map(Number); return h * 3600 + m * 60 + s; };

// the game's lines
const lines = {};
for (const r of GEO.trams) {
  const P = []; for (let i = 0; i < r.pts.length; i += 2) P.push([r.pts[i], r.pts[i + 1]]);
  (lines[r.ref] ||= []).push(P);
}
const refs = new Set(Object.keys(lines));
function distToLine(P, x, z) { let best = 1e9; for (let i = 0; i + 1 < P.length; i++) { const [ax, az] = P[i], [bx, bz] = P[i + 1]; const dx = bx - ax, dz = bz - az; const t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz || 1))); best = Math.min(best, Math.hypot(x - ax - dx * t, z - az - dz * t)); } return best; }

const routeRef = new Map();
for await (const r of rows('routes.txt')) if (refs.has(r.route_short_name)) routeRef.set(r.route_id, r.route_short_name);

// the service_ids running on each sample date
const svc = {};
for await (const c of rows('calendar.txt')) {
  const names = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];
  for (const [k, [date, wd]] of Object.entries(DAYS)) if (c[names[wd]] === '1' && c.start_date <= date && c.end_date >= date) (svc[k] ||= new Set()).add(c.service_id);
}
const trips = new Map(); // trip_id -> { ref, dir, day, first, n, stops: [] }
for await (const t of rows('trips.txt')) {
  const ref = routeRef.get(t.route_id); if (!ref) continue;
  for (const k of Object.keys(DAYS)) if (svc[k]?.has(t.service_id)) { trips.set(t.trip_id, { ref, dir: +t.direction_id, day: k, first: 1e9, n: 0, stops: [] }); break; }
}
console.log('trips', trips.size);
for await (const s of rows('stop_times.txt')) {
  const t = trips.get(s.trip_id); if (!t) continue;
  const seq = +s.stop_sequence, d = hms(s.departure_time);
  if (seq === 1 || (t.n === 0)) { /* first stop below */ }
  t.stops.push([seq, s.stop_id, d]);
}
const stopInfo = new Map();
for await (const s of rows('stops.txt')) stopInfo.set(s.stop_id, s);

const out = {};
for (const ref of refs) out[ref] = { hw: {}, stops: [] };
const counts = {}; // ref|day|dir|hour -> trips starting
const repr = {}; // ref -> trip with most stops (direction 0 preferred)
for (const [, t] of trips) {
  t.stops.sort((a, b) => a[0] - b[0]);
  const start = t.stops[0][2], h = Math.min(28, Math.floor(start / 3600));
  const key = `${t.ref}|${t.day}|${t.dir}|${h}`;
  counts[key] = (counts[key] || 0) + 1;
  if (t.day === 'wk' && (!repr[t.ref + t.dir] || t.stops.length > repr[t.ref + t.dir].stops.length)) repr[t.ref + t.dir] = t;
}
const sizeNote = [];
for (const ref of refs) {
  for (const day of Object.keys(DAYS)) {
    out[ref].hw[day] = [0, 1].map((dr) => Array.from({ length: 29 }, (_, h) => { const n = counts[`${ref}|${day}|${dr}|${h}`] || 0; return n ? Math.max(1, Math.round(60 / n)) : 0; }));
  }
  // stops of both directions that sit on the game's lines (within 30 m), one entry per ~70 m
  const kept = [];
  let n0 = 0;
  for (const dr of [0, 1]) {
    if (dr === 1) n0 = kept.length; // (the first n0 stops are direction 0's, in running order: js/trams.js reads each line's direction from them)
    const t = repr[ref + dr]; if (!t) continue;
    for (const [, id] of t.stops) {
      const s = stopInfo.get(id); if (!s) continue;
      const [x, z] = toWorld(+s.stop_lon, +s.stop_lat);
      if (!lines[ref].some((P) => distToLine(P, x, z) < 30)) continue;
      const name = s.stop_name.replace(/\s*#\d+\w*$/, '').replace(/\s+/g, ' ');
      if (kept.some((k) => Math.hypot(k[1] - x, k[2] - z) < 70)) continue;
      kept.push([name, Math.round(x), Math.round(z)]);
    }
  }
  if (!n0) n0 = kept.length;
  out[ref].n0 = n0;
  out[ref].stops = kept;
  sizeNote.push(`${ref}: ${kept.length} stops, wk 8am ${out[ref].hw.wk[0][8]}/${out[ref].hw.wk[1][8]} min, 23h ${out[ref].hw.wk[0][23]}/${out[ref].hw.wk[1][23]}`);
}
console.log(sizeNote.join('\n'));
const body = JSON.stringify(out).replace(/\],"/g, '],\n"');
fs.writeFileSync(OUT, `// js/tram-timetable.js: GENERATED by tools/melbourne/build-tram-timetable.mjs, do not edit by hand.
// Yarra Trams timetable from the Transport Victoria GTFS Schedule (CC BY 4.0, https://opendata.transport.vic.gov.au/dataset/gtfs-schedule).
// hw[day][direction][hour 0..28] = minutes between trams leaving the terminus (0 = none); day wk = Mon-Thu, fri, sat, sun;
// hours 24..28 are after midnight and belong to the day before. stops = [name, world x, world z], the first n0 of them direction 0's in running order.
export const TRAM_TIMETABLE = ${body};
`);
console.log('wrote', fs.statSync(OUT).size, 'bytes');
