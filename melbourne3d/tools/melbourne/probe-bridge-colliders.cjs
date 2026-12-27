// tools/melbourne/probe-bridge-colliders.cjs: finds every collider that reaches into a drivable lane on a bridge.
// Serve melbourne3d/ (python3 -m http.server 8766 from melbourne3d/, or the repo root with PORT=8765 and ROOT=/melbourne3d),
// then: PORT=8766 node tools/melbourne/probe-bridge-colliders.cjs   (JSON=1 for the full hit list)
// 1. For every bridge (js/bridges.js BRIDGES) and every freeway way that crosses the Yarra (js/freeways.js, the Bolte and West
//    Gate viaducts among them): a car-sized body (the game's own buildingContact, js/controllers.js) is placed along each drivable
//    lane's centre, and at +-(lane half width - 0.3 m), every 1 m, at the deck's height, heading along the road; every static
//    collider that overlaps it is listed with the collider's own tag (the builder), position and how far it reaches into the lane.
// 2. A test car is driven across each bridge both ways at ~60 km/h through the car controller (controllerManager.update):
//    any speed loss over 2 m/s in a step, and any collision event, is logged with its position.
const { chromium } = require('playwright');
const log = (...a) => console.log(...a);
(async () => {
  const b = await chromium.launch();
  const ctx = await b.newContext({ viewport: { width: 320, height: 200 }, deviceScaleFactor: 1 });
  const p = await ctx.newPage();
  const errs = [];
  p.on('pageerror', (e) => errs.push(e.message.slice(0, 200)));
  const root = process.env.ROOT || '';
  await p.goto(`http://localhost:${process.env.PORT || 8765}${root}/index.html?old&webgl&quality=low&nointro&nofilm&story`, { timeout: 120000 });
  await p.waitForFunction(() => window.__city && __city.bridges && __city.freeways && __city.missions, null, { timeout: 480000 });
  await p.waitForTimeout(2000);

  const res = await p.evaluate(async (root) => {
    const { buildingContact, collisionBody } = await import(root + '/js/controllers.js');
    const m = await import(root + '/js/melbourne-config.js');
    const cm = __city.controllerManager;
    const contact = { nx: 0, nz: 0, depth: 0 };
    // which builder made a collider: its own tag, else the arrays the main pieces hand back
    const sets = [['bridge railing', new Set(__city.bridges.colliders)], ['freeway', new Set(__city.freeways.colliders)], ['rail overpass', new Set(__city.railOverpasses?.colliders || [])]];
    const tagOf = (c) => {
      if (c.bridge) return `bridges.js railing (${c.bridge})`;
      if (c.freeway) return `freeways.js${c.what ? ' ' + c.what : ''}`;
      if (c.railBridge) return `rail-overpasses.js (${c.railBridge} ${c.kind || ''})`;
      if (c.name) return c.name;
      for (const [n, s] of sets) if (s.has(c)) return n;
      return 'other: ' + Object.keys(c).filter((k) => !/^(min|max)[XYZ]$|^_/.test(k)).join(',');
    };
    const hitsAt = (x, y, z, heading, lateral) => {
      const body = collisionBody('car', 0, heading);
      const out = [];
      for (const c of cm.nearColliders(x, z, 8)) {
        if (buildingContact(c, x, y, z, body, contact)) {
          // how far into the lane it reaches: the contact depth along its normal
          out.push({ c, depth: +contact.depth.toFixed(2) });
        }
      }
      return out;
    };
    const specs = []; // { name, kind, pts: [{x,y,z,h,lane}] }
    // bridges
    for (const f of __city.bridges.bridges) {
      if (f.road === 0) continue;
      const nLanes = Math.max(1, Math.floor(f.road / 3.5)), lw = f.road / nLanes;
      const lanes = [];
      for (let i = 0; i < nLanes; i++) lanes.push({ o: -f.road / 2 + (i + 0.5) * lw, hw: lw / 2 });
      specs.push({ name: f.name, kind: 'bridge', f, lanes });
    }
    const samples = [];
    const perBridge = {};
    const GRAZE = 0.3; // a body that reaches less than this into the lane is a graze (the lane edge sample puts the car's side on the barrier's face), not a hit
    const record = (name, kind, c, x, z, depth, lane, off) => {
      if (depth < GRAZE) { (perBridge[name] ||= { kind, hits: new Map(), samples: 0 }).grazes = ((perBridge[name] || {}).grazes || 0) + 1; return; }
      const t = tagOf(c);
      const key = `${name}|${t}|${Math.round(c.minX)},${Math.round(c.minZ)}`;
      const r = perBridge[name] ||= { kind, hits: new Map(), samples: 0 };
      const e = r.hits.get(key) || r.hits.set(key, { source: t, at: [+((c.minX + c.maxX) / 2).toFixed(1), +((c.minZ + c.maxZ) / 2).toFixed(1)], y: [c.minY, +c.maxY.toFixed(1)], maxDepth: 0, samples: 0, obb: c.obb ? [+c.obb.hx.toFixed(2), +c.obb.hz.toFixed(2)] : null }).get(key);
      e.maxDepth = Math.max(e.maxDepth, depth); e.samples++;
    };
    for (const s of specs) {
      const f = s.f, r = (perBridge[s.name] ||= { kind: 'bridge', hits: new Map(), samples: 0 });
      const ext = /\(east/.test(s.name) ? 0 : 6; // (the two bent pieces overlap: past one's end, its straight lanes leave the road)
      for (let sd = f.s0 - ext; sd <= f.s1 + ext; sd += 1) for (const ln of s.lanes) for (const k of [-1, 0, 1]) {
        const o = ln.o + k * Math.max(0, ln.hw - 0.3);
        const x = f.ax + f.ux * sd + f.uz * o, z = f.az + f.uz * sd - f.ux * o;
        r.samples++;
        for (const dir of [1]) for (const h of hitsAt(x, 0, z, Math.atan2(f.ux, f.uz), o)) record(s.name, 'bridge', h.c, x, z, h.depth, ln, o);
      }
    }
    // freeway ways over the Yarra (any sample over water, or on the Bolte / West Gate): every lane, every sample
    for (const w of __city.freeways.ways) {
      const S = w.S;
      let wet = S.map((q) => m.inWater(q.x, q.z));
      if (!wet.some(Boolean)) continue;
      const near = (i) => { for (let j = Math.max(0, i - 40); j <= Math.min(S.length - 1, i + 40); j++) if (wet[j]) return true; return false; }; // (about 40 samples either side of the water)
      const nl = Math.max(1, Math.min(5, Math.round(w.lanes)));
      const r = (perBridge[`freeway: ${w.name}`] ||= { kind: 'freeway', hits: new Map(), samples: 0 });
      for (let i = 0; i + 1 < S.length; i++) {
        if (!near(i) || S[i].cov) continue;
        const a = S[i], bb = S[i + 1], L = Math.hypot(bb.x - a.x, bb.z - a.z);
        for (let t = 0; t < L; t += 1) {
          const q = t / L, x = a.x + (bb.x - a.x) * q, z = a.z + (bb.z - a.z) * q, y = a.y + (bb.y - a.y) * q;
          const hd = Math.atan2(a.ux, a.uz);
          for (let k = 0; k < nl; k++) for (const kk of [-1, 0, 1]) {
            const o = -w.hw + 0.7 + w.laneW * (k + 0.5) + kk * Math.max(0, w.laneW / 2 - 0.3);
            r.samples++;
            for (const h of hitsAt(x + a.nx * o, y, z + a.nz * o, hd, o)) record(`freeway: ${w.name}`, 'freeway', h.c, x, z, h.depth);
          }
        }
      }
    }
    // collider with no visible mesh / much bigger than its mesh: bridge railings are compared with their railing runs by hand; here we list
    // every collider that sits inside a bridge's footprint but is not a railing, with its size
    const notes = [];
    for (const f of __city.bridges.bridges) {
      for (const c of cm.colliders) {
        if (c.bridge) continue;
        const cx = (c.minX + c.maxX) / 2, cz = (c.minZ + c.maxZ) / 2, dx = cx - f.ax, dz = cz - f.az;
        const sd = dx * f.ux + dz * f.uz, o = dx * f.uz - dz * f.ux;
        if (sd > f.s0 - 8 && sd < f.s1 + 8 && Math.abs(o) < f.half + 3 && c.minY < 3) notes.push(`${f.name}: ${tagOf(c)} at (${cx.toFixed(0)}, ${cz.toFixed(0)}) s=${sd.toFixed(0)} o=${o.toFixed(1)} size ${(c.maxX - c.minX).toFixed(1)}x${(c.maxZ - c.minZ).toFixed(1)} y ${c.minY}..${c.maxY.toFixed(1)}`);
      }
    }
    // 2. drive the test car over each bridge both ways at ~60 km/h
    const drives = [];
    const driveLine = (name, P, dir0) => {
      // P(s) -> {x, y, z}; s runs 0..L; heading from the line itself
    };
    const events = [];
    const prevL = cm._collisionListener;
    cm.setCollisionListener((e) => { events.push({ x: +e.x.toFixed(1), z: +e.z.toFixed(1), speed: +e.speed.toFixed(1), kind: e.kind, src: e.b && e.b.minX !== undefined ? tagOf(e.b) : String(e.b) }); prevL && prevL(e); });
    const V = 60 / 3.6;
    const run = (name, pts, label) => {
      // pts: [{x, y, z}] a polyline; the car starts 10 m before its first point's start and follows it by steering the heading at a point 6 m ahead
      cm.resetInput && cm.resetInput();
      cm.setMode('car');
      const e = cm.entities.car;
      const p0 = pts[0], p1 = pts[Math.min(5, pts.length - 1)];
      const h0 = Math.atan2(p1.x - p0.x, p1.z - p0.z);
      e.position.set(p0.x, p0.y, p0.z); e.heading = h0; e.speed = V; e.vx = e.vz = 0; e.angularVel = e.steerAngle = 0;
      cm.cameraYaw = h0;
      events.length = 0;
      let idx = 0, lastSpeed = V, t = 0, drops = [], minSpeed = V, reached = false;
      for (; t < 90 && !reached; t += 0.05) {
        { let bd = Infinity, bi = idx; for (let q = idx; q < Math.min(pts.length, idx + 12); q++) { const d = Math.hypot(pts[q].x - e.position.x, pts[q].z - e.position.z); if (d < bd) { bd = d; bi = q; } } idx = bi; }
        let j = idx; while (j + 1 < pts.length && Math.hypot(pts[j].x - e.position.x, pts[j].z - e.position.z) < 6) j++;
        e.heading = Math.atan2(pts[j].x - e.position.x, pts[j].z - e.position.z);
        cm.keys.forward = (e.speed || 0) < V ? 1 : 0;
        cm.update(0.05, t);
        const sp = e.speed || 0;
        if (lastSpeed - sp > 2) drops.push({ at: [+e.position.x.toFixed(1), +e.position.z.toFixed(1)], from: +lastSpeed.toFixed(1), to: +sp.toFixed(1) });
        minSpeed = Math.min(minSpeed, sp);
        lastSpeed = sp;
        if (Math.hypot(pts[pts.length - 1].x - e.position.x, pts[pts.length - 1].z - e.position.z) < 8) reached = true;
      }
      cm.keys.forward = 0; cm.resetInput && cm.resetInput();
      drives.push({ name, label, endAt: [+e.position.x.toFixed(0), +e.position.z.toFixed(0)], reached, t: +t.toFixed(1), minSpeed: +minSpeed.toFixed(1), drops: drops.slice(0, 4), events: events.slice(0, 4), nEvents: events.length });
    };
    for (const s of specs) {
      const f = s.f;
      const lane = f.spec.lane || 0;
      for (const o of [lane, s.lanes[0].o, s.lanes[s.lanes.length - 1].o]) for (const dir of [1, -1]) {
        const pts = [];
        const bent = /\(east/.test(s.name);
        if (bent && Math.abs(o) > 0.1) continue; // (the bent pair is driven as one road below)
        const a = dir > 0 ? f.s0 - (bent ? 0 : 12) : f.s1 + (bent ? 0 : 12), z1 = dir > 0 ? f.s1 + (bent ? 0 : 12) : f.s0 - (bent ? 0 : 12);
        for (let sd = a; dir > 0 ? sd <= z1 : sd >= z1; sd += dir * 2) pts.push({ x: f.ax + f.ux * sd + f.uz * o, y: 0, z: f.az + f.uz * sd - f.ux * o });
        run(s.name, pts, `o=${o.toFixed(1)} ${dir > 0 ? 'there' : 'back'}`);
      }
    }
    { // the bent Charles Grimes pair as one road: south half's axis to its end, then north half's
      const fs = __city.bridges.bridges.find((f) => f.name.endsWith('south half)')), fn = __city.bridges.bridges.find((f) => f.name.endsWith('north half)'));
      if (fs && fn) {
        const pts = [];
        for (let sd = fs.s0 - 12; sd <= fs.s1 - 1.5; sd += 2) pts.push({ x: fs.ax + fs.ux * sd, y: 0, z: fs.az + fs.uz * sd });
        for (let sd = fn.s0 + 1.5; sd <= fn.s1 + 12; sd += 2) pts.push({ x: fn.ax + fn.ux * sd, y: 0, z: fn.az + fn.uz * sd });
        run('Charles Grimes Bridge (bent pair)', pts, 'there');
        run('Charles Grimes Bridge (bent pair)', pts.slice().reverse(), 'back');
      }
    }
    for (const w of __city.freeways.ways) {
      if (!w.S.some((q) => m.inWater(q.x, q.z))) continue;
      const wet = w.S.map((q) => m.inWater(q.x, q.z));
      const i0 = Math.max(0, wet.indexOf(true) - 30), i1 = Math.min(w.S.length - 1, wet.lastIndexOf(true) + 30);
      const nl = Math.max(1, Math.min(5, Math.round(w.lanes)));
      for (const k of [0, nl - 1]) for (const dir of [1, -1]) {
        const o = -w.hw + 0.7 + w.laneW * (k + 0.5);
        const pts = [];
        for (let i = dir > 0 ? i0 : i1; dir > 0 ? i <= i1 : i >= i0; i += dir) { const q = w.S[i]; if (!q.cov) pts.push({ x: q.x + q.nx * o, y: q.y, z: q.z + q.nz * o }); }
        if (pts.length > 4) run(`freeway: ${w.name}`, pts, `lane ${k} ${dir > 0 ? 'fwd' : 'rev'}`);
      }
    }
    cm.setCollisionListener(prevL);
    cm.setMode('car');
    const out = {};
    for (const [n, r] of Object.entries(perBridge)) out[n] = { grazes: r.grazes || 0, kind: r.kind, samples: r.samples, hitSamples: [...r.hits.values()].reduce((a, h) => a + h.samples, 0), hits: [...r.hits.values()] };
    return { out, notes, drives };
  }, root);

  if (process.env.JSON) log(JSON.stringify(res, null, 1));
  let total = 0;
  log('\n== lane hits (sample points where a car body overlaps a collider) ==');
  for (const [n, r] of Object.entries(res.out)) {
    total += r.hitSamples;
    log(`${n}: ${r.hitSamples} hit samples of ${r.samples} (${r.grazes} grazes under 0.3 m ignored), ${r.hits.length} colliders`);
    for (const h of r.hits.slice().sort((a, b) => b.maxDepth - a.maxDepth).slice(0, +process.env.TOP || 12)) log(`   ${h.source} at ${h.at} y ${h.y} reaches ${h.maxDepth} m (${h.samples} samples)${h.obb ? ' obb half ' + h.obb : ''}`);
  }
  log(`TOTAL lane hit samples: ${total}`);
  log('\n== other colliders inside a bridge footprint ==');
  for (const n of [...new Set(res.notes)].slice(0, 80)) log('  ' + n);
  log('\n== drives (60 km/h) ==');
  let bad = 0;
  for (const d of res.drives) {
    const flag = !d.reached || d.drops.length || d.nEvents;
    if (flag) bad++;
    if (flag || process.env.VERBOSE) log(`${flag ? 'BAD ' : 'ok  '}${d.name} ${d.label}: reached=${d.reached} t=${d.t} minSpeed=${d.minSpeed} endAt=${d.endAt} drops=${JSON.stringify(d.drops)} events=${d.nEvents} ${JSON.stringify(d.events)}`);
  }
  log(`drives: ${res.drives.length}, with a problem: ${bad}`);
  log('page errors: ' + JSON.stringify(errs.slice(0, 3)));
  await b.close();
})().catch((e) => { console.error('ERR', e.message.slice(0, 400)); process.exit(1); });
