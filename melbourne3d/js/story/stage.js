// js/story/stage.js: bits of business shared by the story's filmed scenes (js/story/shots.js).
import * as THREE from 'three/webgpu';

const found = new Map();
/** A spot near (cx, cz) with a building's wall behind it and footpath in front: { x, z (on the wall), turn (deg, out from the wall) } */
export function findDoorstep(cx, cz, { left = -1.6, right = 1.6, out = 4 } = {}) {
  const key = `${cx},${cz},${left},${right},${out}`;
  if (found.has(key)) return found.get(key);
  const staging = window.__city.missions.staging;
  let best = null;
  for (let r = 2; r <= 60 && !best; r += 2) {
    const A = staging.around(cx, cz, r + 12);
    for (let i = 0; i < 48 && !best; i++) {
      const x = cx + Math.cos((i / 48) * Math.PI * 2) * r, z = cz + Math.sin((i / 48) * Math.PI * 2) * r;
      if (!A.clear(x, z, 0)) continue;
      for (let j = 0; j < 36 && !best; j++) {
        const t = j * 10, nx = Math.sin((t * Math.PI) / 180), nz = Math.cos((t * Math.PI) / 180), rx = nz, rz = -nx;
        const at = (side, out) => [x + rx * side + nx * out, z + rz * side + nz * out];
        // a wall right behind across its width, and room in front
        if (![-1.1, 0, 1.1].every((s) => !A.clear(...at(s, -0.9), 0))) continue;
        let free = true;
        for (let s = left; free && s <= right + 0.01; s += 0.8) for (let o = 0.35; o <= out; o += 0.9) if (!A.clear(...at(s, o), 0.2)) { free = false; break; }
        if (!free) continue;
        best = { x, z, turn: t };
      }
    }
  }
  if (!best) { console.warn('[stage] no wall near', cx, cz); best = { x: cx, z: cz, turn: 0 }; }
  found.set(key, best);
  return best;
}
const _m = new THREE.Vector3();
/** A worried person's `reach`: one hand holding the other wrist still, low in front, barely moving with their breathing */
export function clasp(who) {
  return (t, api) => {
    const q = api.person(who);
    if (!q) return null;
    const sway = Math.sin(t * 0.7) * 0.012, at = (x, y, z, left) => ({ x: q.x + Math.cos(q.h) * (x + sway) + Math.sin(q.h) * z, y: q.y + y, z: q.z - Math.sin(q.h) * (x + sway) + Math.cos(q.h) * z, w: 1, left });
    return [at(0.02, 0.91, 0.19, true), at(-0.03, 0.93, 0.22, false)];
  };
}
/** A person's `reach`: every `period` s the hand comes up to their mouth (from `dip` [x, y, z] in the scene, if given) */
export function handToMouth(who, period = 3, dip = null) {
  return (t, api) => {
    const k = ((api.time?.() ?? t) % period) / period;
    const mouth = api.cast.mouthAt(api.key(who), _m);
    if (!mouth) return null;
    const ease = (x) => { const c = Math.min(1, Math.max(0, x)); return c * c * (3 - 2 * c); };
    if (dip && k < 0.38) { const p = api.world(...dip); return { x: p.x, y: p.y, z: p.z, w: Math.sin((k / 0.38) * Math.PI) ** 2, left: false }; }
    const u = (k - (dip ? 0.4 : 0.06)) / (dip ? 0.58 : 0.8);
    if (u <= 0 || u >= 1) return null;
    return { x: mouth.x, y: mouth.y - 0.06, z: mouth.z, w: ease(u / 0.38) * ease((1 - u) / 0.38), left: false, out: true };
  };
}
/** What stands about a front door: a wheelie bin, a couch left on the nature strip and a bit of hedge (props for a scene) */
export const FRONT_YARD = [{ key: 'bin', kind: 'bin', at: [-1.75, 0, 0.45] }, { key: 'couch', kind: 'couch', at: [-3.1, 0, 0.75], turn: 12 }, { key: 'hedge', kind: 'hedge', at: [2.1, 0, 0.25] }];
/** The nearest spot to (x, z), at least `off` m from it, with `r` m clear all round (beside a car that has just pulled up) */
export function clearSpot(x, z, off = 3, r = 1.5) {
  const A = window.__city.missions.staging.around(x, z, off + 12);
  for (let d = off; d < off + 9; d += 0.6) for (let i = 0; i < 24; i++) {
    const px = x + Math.cos((i / 24) * Math.PI * 2) * d, pz = z + Math.sin((i / 24) * Math.PI * 2) * d;
    if (A.clear(px, pz, r)) return { x: px, z: pz };
  }
  return { x: x + off, z };
}
