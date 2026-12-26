// Trailer 2: the new story's own scenes (and a few free shots from ../trailer/shots.js), filmed by ../trailer/shots.js's __film.
(() => {
const C = window.__city, cm = C.controllerManager, O = window.SHOTS;
const raf = () => new Promise((r) => requestAnimationFrame(r));
const wait = async (n, dt = 0.05) => { for (let i = 0; i < n; i++) { window.__fixedDt = dt; await raf(); } };
const L = window.LINES; // id -> { who, text, dur, pcm (base64 wav) | null }
// the game's voice player stubbed: a line lasts as long as its recording, and the mouth follows it
const V = C.voices; let U = null, clock = -9;
V.sayText = () => ({ duration: curDur, speech: false });
let curDur = 2;
const setU = C.cast.setUtterance.bind(C.cast);
C.cast.setUtterance = (u, from) => setU(U || u, from);
async function mouth(id) {
  U = null; if (!id) return;
  const l = L[id], Lip = await import('./js/lipsync.js');
  curDur = l.dur;
  const u = Lip.createUtterance(l.text, l.who, l.dur, () => clock);
  if (l.pcm) { const ac = new OfflineAudioContext(1, 1, 48000), buf = await ac.decodeAudioData(Uint8Array.from(atob(l.pcm), (c) => c.charCodeAt(0)).buffer); u.recording(Lip.analyse(buf.getChannelData(0), buf.sampleRate), () => clock); }
  U = u;
}
let light = null;
async function addLight() { const T = await import('three/webgpu'); if (!light) { light = new T.PointLight(0xffe4c4, 0, 9, 1.6); C.scene.add(light); } return light; }
const fillAt = (k) => { if (!light) return; const c = C.cameraSystem.camera; light.position.copy(c.position); light.position.y += 0.35; light.intensity = k; };
const job = (id) => C.missions.missions.findIndex((m) => m.id === id);
async function goInside(x, z) {
  C.teleportTo(-952, 470, 0); await wait(40);
  await Promise.race([C.casino.propsReady, wait(120)]); C.casino.enter(); cm.placePerson(x, 1600, z, 0); await wait(40);
}
async function startJob(id) {
  C.missions.startNow(job(id));
  for (let i = 0; i < 160; i++) { window.__fixedDt = 0.1; await raf(); if (i > 20 && !document.querySelector('.gm-black.on')) break; }
}
// one shot of a scene, with everybody where the shots before it left them
function one(scene, k, over) {
  const def = typeof scene === 'function' ? scene() : scene;
  const seen = {};
  for (let j = 0; j <= k; j++) {
    const here = new Set();
    for (const p of def.shots[j].people || []) {
      const n = p.as || p.who; here.add(n);
      const o = seen[n] ||= {};
      if (p.at) o.at = p.at;
      if (p.path && j < k && p.path.length) o.at = p.path[p.path.length - 1];
    }
    for (const n of Object.keys(seen)) if (!here.has(n)) delete seen[n];
  }
  const s = def.shots[k], people = (s.people || []).map((p) => ({ ...p, at: p.at || seen[p.as || p.who]?.at, ...(over.people?.[p.who] || {}) }));
  const shot = { ...s, card: undefined, html: undefined, seconds: 99, people, cam: over.cam || s.cam, lines: over.id ? [[L[over.id].who, L[over.id].text, over.lineAt]] : [] };
  const d = { get at() { return def.at; }, get turn() { return def.turn; }, time: over.time || def.time, end: def.end, shots: [shot] };
  return { def: d, shot };
}
/** a story shot: { job, scene: nth scripted scene of the job, k: shot, at: [x, z] to stand the player, id: line, lineAt, ... } */
function story(o) {
  let made = null;
  return { dur: o.dur, time: o.time, pre: 4,
    setup: async (S) => {
      await startJob(o.job);
      if (o.inside) await goInside(...o.inside);
      if (o.tp) { o.tp.length === 3 ? cm.placePerson(o.tp[0], o.tp[1], o.tp[2], 0) : C.teleportTo(o.tp[0], o.tp[1], 0); }
      await wait(60);
      const scenes = C.missions.missions[job(o.job)].steps.filter((s) => s.shots);
      made = one(scenes[o.scene].shots, o.k, o);
      if (o.upd) { const u = made.shot.update; made.shot.update = (t, api, dt) => { u?.(t, api, dt); o.upd(t, api, dt, S); }; }
      await mouth(o.id);
      await addLight();
    },
    start: async () => {
      C.shots.play(made.def, () => {});
      for (let i = 0; i < 600 && C.shots.shot < 0; i++) { window.__fixedDt = 0.03; await raf(); }
      if (o.warm) await wait(o.warm, 0.05);
    },
    tick: (t) => { clock = C.shots.at - (o.clockAt ?? o.lineAt ?? 0.3); fillAt(o.fill ?? 2.2); },
    cam: () => null,
    end: () => { C.shots.stop(); U = null; fillAt(0); }
  };
}
window.SHOTS = {
  vince: story({ job: 'R8', scene: 0, k: 3, tp: [470, -1310], time: 'golden', id: 'n002', lineAt: 0.35, dur: 2.5,
    cam: { from: [0.55, 1.36, 0.95], look: [-0.03, 1.24, 2.35], to: [0.42, 1.34, 1.1], fov: 33 } }),
  callum: story({ job: 'R8', scene: 0, k: 2, tp: [470, -1310], time: 'golden', id: 'n003', lineAt: 0.15, dur: 2.6,
    warm: 40,
    cam: { from: [0.32, 1.36, 1.7], look: [0, 1.25, 0.75], to: [0.26, 1.35, 1.55], fov: 30 } }),
  brayden: story({ job: 'R4', scene: 0, k: 1, tp: [-800, 485], time: 'twilight', id: 'n025', lineAt: 0.15, dur: 4.2, warm: 4,
    cam: { from: [0.6, 1.62, 1.9], look: [0.12, 1.36, -0.35], to: [0.45, 1.58, 1.6], fov: 34 } }),
  ham: story({ job: 'R4', scene: 1, k: 1, inside: [-989.4, 594.2], id: 'n026', lineAt: 0.05, clockAt: -2.62, dur: 1.4,
    cam: { from: [1.55, 1.68, 1.05], look: [-0.45, 1.3, -0.1], to: [1.35, 1.64, 0.95], fov: 40 }, fill: 1 }),
  arrest: story({ job: 'R5', scene: 2, k: 2, tp: [-1500, 900], time: 'twilight', id: 'n037', lineAt: 0.1, dur: 2.4, warm: 40,
    people: { Marsh: { at: [0.15, -1.6] }, You: { reach: undefined } },
    cam: { from: [0.7, 1.68, 0.55], look: [0.2, 1.52, -1.6], to: [0.6, 1.66, 0.3], fov: 32 } }),
  tess: story({ job: 'R8', scene: 3, k: 0, tp: [470, -1310], time: 'golden', dur: 0.9, warm: 30,
    cam: { from: [-0.2, 1.55, 3.0], look: [0.3, 1.32, 1.1], to: [-0.1, 1.5, 2.6], fov: 44 },
    people: { You: { at: [-9, -9] }, Tess: { face: 20, reach: (t, api) => { const q = api.person('Tess'); return { x: q.x + Math.sin(q.h) * 0.5 - Math.cos(q.h) * 0.1, y: q.y + 1.38, z: q.z + Math.cos(q.h) * 0.5 + Math.sin(q.h) * 0.1, w: 1 }; } } },
    upd: () => { C.scene.traverse((m) => { if (m.name === 'Prop:sedan') m.visible = false; if (m.geometry?.type === 'SphereGeometry' && m.material?.transparent && [0.5, 0.08].includes(m.geometry.parameters.radius)) m.visible = false; }); } }),
  paper: story({ job: 'R8', scene: 2, k: 2, tp: [470, -1310], time: 'golden', id: 'n107', lineAt: 2.35, warm: 44, dur: 1.3 }),
  boom: story({ job: 'R8', scene: 2, k: 4, tp: [470, -1310], time: 'twilight', dur: 1.3, fill: 0.5 }),
  dish: story({ job: 'R9', scene: 0, k: 14, id: 'n098', lineAt: 1.3, dur: 2.1, warm: 24, fill: 1 }),
  gee: story({ job: 'R9', scene: 0, k: 15, id: 'n099', lineAt: 0.15, dur: 2.8, fill: 1 }),
  face: story({ job: 'R9', scene: 0, k: 16, dur: 1.2, fill: 1 }),
  casino: { dur: 0.9, pre: 40, setup: async () => { await startJob('R4'); await goInside(-952.5, 564.8); await wait(60); },
    cam: (t, S, k) => [[-952.5 - 1 - k * 2, 1603.0, 564.8 + 8], [-956, 1601.2, 578], 62] },
  yard: { dur: 0.9, pre: 30, setup: async () => { await startJob('R6'); C.missions.debugGotoStep(1); await wait(60); },
    cam: (t, S, k) => { const c = C.pentridge.ensure().centre, g = cm.getGroundHeight(c.x, c.z, 'person'); return [[c.x - 6 + k * 2, g + 2.4, c.z - 16], [c.x + 24, g + 6.5, c.z + 10], 58]; } },
  snake: { dur: 2.3, pre: 1, setup: async () => { await startJob('R6'); await addLight(); await mouth('n046'); clock = -9; C.missions.debugGotoStep(2);
      for (let i = 0; i < 200 && C.missions.step?.run?.q.phase !== 'talk'; i++) { window.__fixedDt = 0.05; await raf(); } },
    tick: (t) => { clock = t - 0.15; fillAt(1.2); }, cam: () => null, end: () => { U = null; fillAt(0); } },
  car: { dur: 2.1, pre: 1, setup: async () => { await startJob('R6'); await addLight(); C.missions.debugGotoStep(4); await wait(60);
      C.missions.nextCutLine(); await wait(4, 0.02); await mouth('n049'); clock = -9; },
    tick: (t) => { clock = t - 0.1; fillAt(2.5); C.cast.setConversation?.({ k: 1, speaker: 'Little G', addressee: 'You', mood: 'angry', lineT: t, left: 3 - t }); }, cam: () => { const c = C.pentridge.ensure().centre, at = (x, z, up) => [c.x + x, cm.getGroundHeight(c.x + x, c.z + z, 'person') + up, c.z + z]; return [at(43.1, 8.25, 1.6), at(43.9, 9.35, 1.1), 50]; }, end: () => { U = null; fillAt(0); } },
  drone: { ...O.drone, dur: 0.9 }, drift: { ...O.drift, dur: 1.2 }, police: { ...O.police, dur: 1.2 }, night: { ...O.night, dur: 2.1, time: 'midnight' }
};
// loading and settling in a small picture, filming in the big one
for (const s of Object.values(window.SHOTS)) {
  const { setup, start } = s;
  s.setup = async (S) => { await window.setBig(false); await setup?.(S); };
  s.start = async (S) => { await start?.(S); await window.setBig(true); await wait(6, 0.001); };
}
})();
