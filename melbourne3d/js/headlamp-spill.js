import * as THREE from 'three/webgpu';
import { settings } from './settings.js';

// Highvale's low-beam pool (tools/highvale-src/src/headlights.js): an additive decal on the road in front of the
// player's car, shaped by a baked cookie of the two overlapping beams, so the beam reads on the asphalt at night even
// where the clustered spot lights are dim. One small textured quad (one draw call, no extra light).
const REACH = 9.6;
let cookie;
function lowBeamMap() {
  if (cookie) return cookie;
  const n = 128, data = new Uint8Array(n * n * 4);
  const ss = (x, a, b) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
  for (let y = 0; y < n; y++) {
    const d = (y + 0.5) * REACH / n; // metres from the nose
    const near = ss(d, 0, 0.34), falloff = 1 - ss(d, 1.18, REACH), spread = 0.46 + 0.194 * d, axis = 0.68 + 0.022 * d;
    for (let x = 0; x < n; x++) {
      const offset = Math.abs(((x + 0.5) / n - 0.5) * 6);
      const l = (offset - axis) / spread, r = (offset + axis) / spread;
      const a = (0.79 + 0.19 * Math.exp(-d * d)) * near * falloff * (1 - ss(offset, 2.15, 3)) * (Math.exp(-l * l) + Math.exp(-r * r));
      data.set([255, 255, 255, Math.round(255 * Math.min(1, a))], 4 * (y * n + x));
    }
  }
  cookie = new THREE.DataTexture(data, n, n);
  cookie.magFilter = cookie.minFilter = THREE.LinearFilter;
  cookie.needsUpdate = true;
  return cookie;
}

/** Adds the pool under `parent` (the chassis, +z forward), lamps `halfSpacing` m either side of centre at nose z `front` */
export function createHeadlampSpill(parent, front, halfSpacing) {
  const mat = new THREE.MeshBasicNodeMaterial({ map: lowBeamMap(), color: 0xd7e6ff, transparent: true, depthWrite: false,
    blending: THREE.AdditiveBlending, polygonOffset: true, polygonOffsetFactor: -1, fog: false });
  const geo = new THREE.PlaneGeometry(1, REACH);
  geo.rotateX(-Math.PI / 2); // lies flat; uv v=1 at -z, so flip to put the near edge (cookie row 0) at the nose
  geo.rotateY(Math.PI);
  const fill = new THREE.Mesh(geo, mat);
  fill.name = 'Headlamp spill';
  fill.position.set(0, 0.03, front + REACH * 0.5 - 0.28);
  fill.scale.x = 6 * halfSpacing / 0.68;
  fill.renderOrder = 997;
  fill.frustumCulled = false;
  fill.visible = false;
  parent.add(fill);
  /** beam: 0..1.28 (the headlamps' time-of-day scale); the pool is part of the Highvale look */
  return (beam) => {
    const on = beam > 0.01 && settings.get('highvaleLook');
    fill.visible = on;
    if (on) mat.opacity = Math.min(1, beam) * 0.32;
  };
}
