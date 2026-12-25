// A car thrown by a blast: one rigid body (a real tensor, spin, bounces that lose energy, friction) against the ground under it and the walls
// beside it, until it lies still on its wheels, its side or its roof. Plain numbers, no three.js: js/car-wreck.js draws it, and
// tools/melbourne/test-boom.cjs throws hundreds of them in node.
//  - The shape is a handful of outermost points of the model (js/car-wreck.js hullOf), so what touches the road is what you see touch it.
//  - The ground is a plane fitted under the car once a frame (five height look-ups), not one look-up per point per step.
export const TUMBLE = { g: 13, bounce: 0.34, grip: 0.6, step: 1 / 90, stillFor: 0.3, tooLong: 7 };

/** A plain car's outermost points (metres, wheels at y = 0, +z forward): bumpers, sills, bonnet, roof */
export function boxHull(halfW = 0.92, halfL = 2.2, height = 1.45) {
  const out = [], w = halfW, l = halfL, h = height;
  for (const s of [-1, 1]) {
    out.push([s * w * 0.92, 0, l * 0.62], [s * w * 0.92, 0, -l * 0.62], [s * w * 0.9, h * 0.22, l], [s * w * 0.9, h * 0.22, -l], [s * w, h * 0.45, l * 0.5], [s * w, h * 0.45, -l * 0.5],
      [s * w * 0.88, h * 0.52, l * 0.96], [s * w * 0.88, h * 0.62, -l * 0.95], [s * w * 0.68, h, l * 0.08], [s * w * 0.68, h, -l * 0.42]);
  }
  return out;
}

const rot = (q, x, y, z) => { // q (x, y, z, w) applied to a vector
  const tx = 2 * (q[1] * z - q[2] * y), ty = 2 * (q[2] * x - q[0] * z), tz = 2 * (q[0] * y - q[1] * x);
  return [x + q[3] * tx + q[1] * tz - q[2] * ty, y + q[3] * ty + q[2] * tx - q[0] * tz, z + q[3] * tz + q[0] * ty - q[1] * tx];
};
const mul = (a, b) => [a[3] * b[0] + a[0] * b[3] + a[1] * b[2] - a[2] * b[1], a[3] * b[1] - a[0] * b[2] + a[1] * b[3] + a[2] * b[0], a[3] * b[2] + a[0] * b[1] - a[1] * b[0] + a[2] * b[3], a[3] * b[3] - a[0] * b[0] - a[1] * b[1] - a[2] * b[2]];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];

/**
 * o: { x, y, z (the point on the road under the car's middle), yaw, hull, vel [x, y, z], spin [about the car's own right, up, forward axes: rad/s],
 *      ground(x, z, y) -> height, walls(body) (optional: pushes it out of buildings, may change x, z, v, w), onHit(speed) }
 */
export function createTumble(o) {
  const hull = o.hull || boxHull();
  let x0 = 1e9, x1 = -1e9, y0 = 1e9, y1 = -1e9, z0 = 1e9, z1 = -1e9;
  for (const p of hull) { x0 = Math.min(x0, p[0]); x1 = Math.max(x1, p[0]); y0 = Math.min(y0, p[1]); y1 = Math.max(y1, p[1]); z0 = Math.min(z0, p[2]); z1 = Math.max(z1, p[2]); }
  const com = [(x0 + x1) / 2, y0 + (y1 - y0) * 0.42, (z0 + z1) / 2], pts = hull.map((p) => [p[0] - com[0], p[1] - com[1], p[2] - com[2]]);
  const W = x1 - x0, H = y1 - y0, L = z1 - z0, inv = [12 / (H * H + L * L), 12 / (W * W + L * L), 12 / (W * W + H * H)]; // (1 / inertia, for a mass of 1)
  const b = {
    p: [0, 0, 0], q: [0, Math.sin(o.yaw / 2), 0, Math.cos(o.yaw / 2)], v: [...(o.vel || [0, 0, 0])], w: [0, 0, 0], halfW: W / 2, halfL: L / 2,
    t: 0, still: 0, rest: false, airborne: true, hits: 0, peak: 0, floor: 0, n: [0, 1, 0], yaw: o.yaw, x: 0, y: 0, z: 0
  };
  { const c = rot(b.q, ...com); b.p = [o.x + c[0], o.y + c[1], o.z + c[2]]; b.w = rot(b.q, ...(o.spin || [0, 0, 0])); }
  const invI = (v) => { // world inverse inertia times v
    const c = [-b.q[0], -b.q[1], -b.q[2], b.q[3]], l = rot(c, v[0], v[1], v[2]);
    return rot(b.q, l[0] * inv[0], l[1] * inv[1], l[2] * inv[2]);
  };
  function plane() { // the ground under it: a height and a slope (a sudden step, the edge of a deck, counts as flat)
    const [x, y, z] = b.p, g = (a, c) => o.ground(x + a, z + c, y), h = g(0, 0), r = 1.4;
    let gx = (g(r, 0) - g(-r, 0)) / (2 * r), gz = (g(0, r) - g(0, -r)) / (2 * r);
    if (!(Math.abs(gx) < 0.45)) gx = 0; if (!(Math.abs(gz) < 0.45)) gz = 0;
    const k = 1 / Math.hypot(gx, 1, gz);
    b.floor = h; b.n = [-gx * k, k, -gz * k];
  }
  const height = (r) => (b.p[0] + r[0] - b.ox) * b.n[0] + (b.p[1] + r[1] - b.floor) * b.n[1] + (b.p[2] + r[2] - b.oz) * b.n[2];
  function push(r, d, j) { // an impulse j along d at r from the middle
    b.v[0] += d[0] * j; b.v[1] += d[1] * j; b.v[2] += d[2] * j;
    const t = invI(cross(r, [d[0] * j, d[1] * j, d[2] * j])); b.w[0] += t[0]; b.w[1] += t[1]; b.w[2] += t[2];
  }
  const velAt = (r) => { const c = cross(b.w, r); return [b.v[0] + c[0], b.v[1] + c[1], b.v[2] + c[2]]; };
  const soft = (r, d) => { const c = cross(invI(cross(r, d)), r); return 1 + c[0] * d[0] + c[1] * d[1] + c[2] * d[2]; };
  function sub(dt) {
    b.v[1] -= TUMBLE.g * dt;
    for (let i = 0; i < 3; i++) b.p[i] += b.v[i] * dt;
    const dq = mul([b.w[0], b.w[1], b.w[2], 0], b.q);
    for (let i = 0; i < 4; i++) b.q[i] += dq[i] * dt * 0.5;
    const k = 1 / Math.hypot(...b.q); for (let i = 0; i < 4; i++) b.q[i] *= k;
    const on = [], n = b.n; let deep = 0;
    for (const pt of pts) {
      const r = rot(b.q, pt[0], pt[1], pt[2]), h = height(r);
      if (h > 0.004) continue;
      const v = velAt(r), vn = v[0] * n[0] + v[1] * n[1] + v[2] * n[2];
      on.push({ r, k: soft(r, n), want: vn < -1.3 ? -vn * TUMBLE.bounce : 0, j: 0, hit: -vn });
      deep = Math.min(deep, h);
    }
    b.airborne = !on.length;
    if (on.length) {
      const hit = Math.max(...on.map((c) => c.hit));
      if (hit > 2) { b.hits++; o.onHit?.(hit); }
      for (let it = 0; it < 8; it++) for (const c of on) {
        let v = velAt(c.r); const vn = v[0] * n[0] + v[1] * n[1] + v[2] * n[2];
        const j = Math.max(0, c.j + (c.want - vn) / c.k); push(c.r, n, j - c.j); c.j = j;
        v = velAt(c.r); const vn2 = v[0] * n[0] + v[1] * n[1] + v[2] * n[2], t = [v[0] - n[0] * vn2, v[1] - n[1] * vn2, v[2] - n[2] * vn2], s = Math.hypot(...t);
        if (s > 1e-4) { const d = [-t[0] / s, -t[1] / s, -t[2] / s]; push(c.r, d, Math.min(s / soft(c.r, d), TUMBLE.grip * j / 4)); }
      }
      const lift = Math.max(0, -deep - 0.003) * 0.5; b.p[0] += n[0] * lift; b.p[1] += n[1] * lift; b.p[2] += n[2] * lift;
      // scraping and crumpling take the rest of it, more so the longer it goes on
      const e = Math.exp(-(1.1 + (b.t > TUMBLE.tooLong ? 6 : b.t * 0.35)) * dt), ev = Math.exp(-0.5 * dt);
      b.w[0] *= e; b.w[1] *= e; b.w[2] *= e; b.v[0] *= ev; b.v[2] *= ev;
    }
    const sp = Math.hypot(...b.v), sw = Math.hypot(...b.w);
    b.still = on.length && sp < 0.3 && sw < 0.3 ? b.still + dt : 0;
    if (b.still > TUMBLE.stillFor) settle();
  }
  function settle() { // still: its lowest point exactly on the road
    let low = 1e9; for (const pt of pts) low = Math.min(low, height(rot(b.q, pt[0], pt[1], pt[2])));
    b.p[1] -= low / b.n[1]; b.v = [0, 0, 0]; b.w = [0, 0, 0]; b.rest = true; b.airborne = false;
  }
  function place() { // what the drawing wants: the model's origin, and which way its nose points over the ground
    const c = rot(b.q, com[0], com[1], com[2]); b.x = b.p[0] - c[0]; b.y = b.p[1] - c[1]; b.z = b.p[2] - c[2];
    const f = rot(b.q, 0, 0, 1); if (Math.hypot(f[0], f[2]) > 0.25) b.yaw = Math.atan2(f[0], f[2]);
    b.peak = Math.max(b.peak, b.p[1] - b.floor);
  }
  b.step = (dt) => {
    if (b.rest) return;
    dt = Math.min(dt, 0.1); b.t += dt;
    plane(); b.ox = b.p[0]; b.oz = b.p[2];
    const n = Math.max(1, Math.ceil(dt / TUMBLE.step));
    for (let i = 0; i < n && !b.rest; i++) sub(dt / n);
    if (!b.rest) o.walls?.(b);
    place();
  };
  b.up = () => rot(b.q, 0, 1, 0)[1];
  /** The gap (m) between its lowest point and the ground plane */
  b.gap = () => { plane(); b.ox = b.p[0]; b.oz = b.p[2]; let low = 1e9; for (const pt of pts) low = Math.min(low, height(rot(b.q, pt[0], pt[1], pt[2]))); return low; };
  plane(); b.ox = b.p[0]; b.oz = b.p[2]; place();
  return b;
}
