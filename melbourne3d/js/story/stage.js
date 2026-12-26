// js/story/stage.js: bits of business shared by the story's filmed scenes (js/story/shots.js).
import * as THREE from 'three/webgpu';

const found = new Map();
/** A spot near (cx, cz) with a building's wall behind it and footpath in front: { x, z (on the wall), turn (deg, out from the wall) } */
export function findDoorstep(cx, cz) {
  const key = `${cx},${cz}`;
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
        if (![-1.1, 0, 1.1].every((s) => !A.clear(...at(s, -0.9), 0) && [0.15, 1, 2, 3, 4].every((o) => A.clear(...at(s * 1.6, o), 0.2)))) continue;
        best = { x, z, turn: t };
      }
    }
  }
  if (!best) { console.warn('[stage] no wall near', cx, cz); best = { x: cx, z: cz, turn: 0 }; }
  found.set(key, best);
  return best;
}
const _m = new THREE.Vector3();
/** A person's `reach`: every `period` s the hand comes up to their mouth (from `dip` [x, y, z] in the scene, if given) */
export function handToMouth(who, period = 3, dip = null) {
  return (t, api) => {
    const k = (t % period) / period;
    const mouth = api.cast.mouthAt(api.key(who), _m);
    if (!mouth) return null;
    if (dip && k < 0.35) { const p = api.world(...dip); return { x: p.x, y: p.y, z: p.z, w: Math.sin((k / 0.35) * Math.PI), left: false }; }
    const u = (k - (dip ? 0.4 : 0.1)) / 0.5;
    if (u <= 0 || u >= 1) return null;
    return { x: mouth.x, y: mouth.y - 0.06, z: mouth.z, w: Math.min(1, Math.sin(u * Math.PI) * 1.5), left: false };
  };
}
