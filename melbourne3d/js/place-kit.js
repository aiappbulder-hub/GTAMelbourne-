// js/place-kit.js: a tiny geometry builder for the story's built places (js/pentridge.js, js/yacht.js). Quads go into one
// non-indexed list with a colour per vertex and UVs in metres, so a whole place merges into a few meshes.
import * as THREE from 'three/webgpu';

export class Kit {
  constructor(uvScale = 1) { this.p = []; this.n = []; this.u = []; this.c = []; this.s = uvScale; this.col = new THREE.Color(); }
  get tris() { return this.p.length / 9; }
  /** A triangle (a, b, c anticlockwise seen from the front), each [x, y, z]. */
  tri(a, b, c, color) {
    const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2], vx = c[0] - a[0], vy = c[1] - a[1], vz = c[2] - a[2];
    let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    const l = Math.hypot(nx, ny, nz) || 1; nx /= l; ny /= l; nz /= l;
    this.col.set(color);
    for (const q of [a, b, c]) {
      this.p.push(q[0], q[1], q[2]); this.n.push(nx, ny, nz); this.c.push(this.col.r, this.col.g, this.col.b);
      if (Math.abs(ny) > 0.7) this.u.push(q[0] * this.s, q[2] * this.s);
      else this.u.push((Math.abs(nx) > Math.abs(nz) ? q[2] : q[0]) * this.s, q[1] * this.s);
    }
  }
  quad(a, b, c, d, color) { this.tri(a, b, c, color); this.tri(a, c, d, color); }
  /** A box; `skip` lists faces to leave out: b(ottom) t(op) w e n s. */
  box(x0, x1, y0, y1, z0, z1, color, skip = 'b') {
    if (!skip.includes('t')) this.quad([x0, y1, z1], [x1, y1, z1], [x1, y1, z0], [x0, y1, z0], color);
    if (!skip.includes('b')) this.quad([x0, y0, z0], [x1, y0, z0], [x1, y0, z1], [x0, y0, z1], color);
    if (!skip.includes('s')) this.quad([x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1], color);
    if (!skip.includes('n')) this.quad([x1, y0, z0], [x0, y0, z0], [x0, y1, z0], [x1, y1, z0], color);
    if (!skip.includes('e')) this.quad([x1, y0, z1], [x1, y0, z0], [x1, y1, z0], [x1, y1, z1], color);
    if (!skip.includes('w')) this.quad([x0, y0, z0], [x0, y0, z1], [x0, y1, z1], [x0, y1, z0], color);
  }
  /** An upright prism of `sides` faces, radius r (to the flats), with an optional cap. */
  prism(x, z, r, y0, y1, sides, color, cap = true, r1 = r) {
    const k = 1 / Math.cos(Math.PI / sides), at = (i, rr, y) => { const a = (i + 0.5) / sides * Math.PI * 2; return [x + Math.sin(a) * rr * k, y, z + Math.cos(a) * rr * k]; };
    for (let i = 0; i < sides; i++) {
      this.quad(at(i, r, y0), at(i + 1, r, y0), at(i + 1, r1, y1), at(i, r1, y1), color);
      if (cap && r1 > 0.01) this.tri([x, y1, z], at(i, r1, y1), at(i + 1, r1, y1), color);
    }
  }
  geometry() {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.p, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.n, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(this.u, 2));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.c, 3));
    g.computeBoundingSphere();
    return g;
  }
  mesh(material, name) { const m = new THREE.Mesh(this.geometry(), material); m.name = name; m.matrixAutoUpdate = false; return m; }
}

/** An axis-aligned collider in the game's form (js/controllers.js buildingContact). */
export const solid = (x0, x1, z0, z1, y0, y1, landmark) => ({ minX: x0, maxX: x1, minZ: z0, maxZ: z1, minY: y0 - 3, groundY: y0 - 3, maxY: y1, landmark });

/** Puts colliders into the running game (its grid is indexed again on the next query). */
export function addColliders(cm, list) {
  cm.colliders.push(...list);
  cm._colliderCells = null;
}
