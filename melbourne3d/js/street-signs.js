import * as THREE from 'three/webgpu';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { terrainHeight } from './terrain.js';

// Street name blades on the Hoddle Grid's signal masts, with the real names: white on City of Melbourne blue, the
// cross street's name on the blade facing the traffic along the street you are on, so every corner reads
// "Collins St" over "Swanston St". One canvas atlas (one slot per name), every blade merged into a single mesh:
// one draw call for the whole grid. js/street-details.js collects the corners (its signal masts) and calls this.

const SLOT_W = 512, SLOT_H = 128, COLS = 2;
const BLUE = '#123f8c';

function makeAtlas(names) {
  const rows = Math.ceil((names.length + 1) / COLS); // (+1: a plain blue slot for the blade's edges)
  const c = document.createElement('canvas');
  c.width = SLOT_W * COLS;
  c.height = SLOT_H * rows;
  const ctx = c.getContext('2d');
  ctx.fillStyle = BLUE;
  ctx.fillRect(0, 0, c.width, c.height);
  const slots = new Map();
  [...names, ''].forEach((name, i) => {
    const x = (i % COLS) * SLOT_W, y = Math.floor(i / COLS) * SLOT_H;
    slots.set(name, [x / c.width, 1 - (y + SLOT_H) / c.height, SLOT_W / c.width, SLOT_H / c.height]);
    if (!name) return;
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 7;
    ctx.strokeRect(x + 9, y + 9, SLOT_W - 18, SLOT_H - 18);
    ctx.fillStyle = '#ffffff';
    let size = 70;
    ctx.font = `700 ${size}px Arial, Helvetica, sans-serif`;
    while (ctx.measureText(name).width > SLOT_W - 60 && size > 30) { size -= 4; ctx.font = `700 ${size}px Arial, Helvetica, sans-serif`; }
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(name, x + SLOT_W / 2, y + SLOT_H / 2 + 4);
  });
  const tex = new THREE.CanvasTexture(c);
  tex.userData.minCap = 1024; // street names stay readable on Potato
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return { tex, slots };
}

// one blade, 1.3 x 0.3 m, centred on the origin, spanning local X (its faces look along +-Z); both faces read left to right
function bladeGeo(slot, edge) {
  const W = 1.3, H = 0.3, T = 0.035;
  const setUV = (g, [u, v, w, h]) => {
    const a = g.attributes.uv;
    for (let i = 0; i < a.count; i++) a.setXY(i, u + a.getX(i) * w, v + a.getY(i) * h);
    return g;
  };
  const front = setUV(new THREE.PlaneGeometry(W, H), slot).translate(0, 0, T / 2 + 0.001);
  const back = setUV(new THREE.PlaneGeometry(W, H), slot).rotateY(Math.PI).translate(0, 0, -T / 2 - 0.001);
  const core = new THREE.BoxGeometry(W, H, T);
  const a = core.attributes.uv;
  for (let i = 0; i < a.count; i++) a.setXY(i, edge[0] + edge[2] * 0.5, edge[1] + edge[3] * 0.5); // plain blue
  return mergeGeometries([front, back, core.toNonIndexed()].map((g) => (g.index ? g.toNonIndexed() : g)), false);
}

/**
 * corners: [{ x, z, y, dx, dz, street, avenue }]: the pole (x, z), the blades' height above the ground, and which way
 * each blade reaches out from the pole (dx: the street's blade along x, dz: the avenue's along z, +-1); street = the
 * east-west street's name, avenue = the north-south one's. Adds one mesh to `group`; returns it (or null).
 */
export function buildStreetNameBlades(group, corners) {
  if (!corners.length || typeof document === 'undefined') return null;
  const names = [...new Set(corners.flatMap((c) => [c.street, c.avenue]))].sort();
  const { tex, slots } = makeAtlas(names);
  const edge = slots.get('');
  const cache = new Map();
  const blade = (name) => cache.get(name) || cache.set(name, bladeGeo(slots.get(name), edge)).get(name);
  const geos = [];
  for (const c of corners) {
    const y = terrainHeight(c.x, c.z) + c.y;
    // the street's name across the avenue's traffic (faces +-Z), the avenue's name above it across the street's (+-X)
    geos.push(blade(c.street).clone().translate(c.x + c.dx * 0.72, y, c.z));
    geos.push(blade(c.avenue).clone().rotateY(Math.PI / 2).translate(c.x, y + 0.34, c.z + c.dz * 0.72));
  }
  const mesh = new THREE.Mesh(mergeGeometries(geos, false), new THREE.MeshStandardNodeMaterial({ map: tex, roughness: 0.35, metalness: 0.1 }));
  mesh.name = 'StreetNameBlades';
  mesh.castShadow = false;
  mesh.receiveShadow = true;
  group.add(mesh);
  return mesh;
}
