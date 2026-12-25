// Young & Jackson's front bar on plan: where its floor, walls, steps and furniture are. Numbers only (no meshes), so the walls you
// walk into (js/young-jackson.js), the room you see (js/pub-interior.js) and the way it plays (js/pub.js) all agree.
//
// The room is an L: the hall along Flinders St with the bar down its back wall, and a snug up three steps along Swanston St. The way in
// is the cut corner: `s` runs in from the corner's face, `t` across it. The floor is F over the doorstep (the footpath under the
// building climbs to the north and west, so the boards must clear it) and five steps climb to it inside the doors.
// Heights are over the doorstep (plan.Y in the world).
export const F = 0.72, WING = 1.22, H = 4.35, DOOR = { half: 0.8, deep: 0.8, top: 2.72 }, RUN = { s0: 0.05, s1: 2.0, half: 0.92, n: 5 };

export function pubLayout(p) {
  const { x0, x1, z0, z1, Y, CUT, SB, EB } = p;
  const XL = x0 + 0.3, IX = x1 - p.DEEP - 0.02, ZF = z1 - p.DEEP - 0.02, ZB = 210.9, WX = IX - 4.5, WN = z0 + 0.35, STEP_Z = ZB - 1;
  // the corner: its middle, the way in, the way across
  const r = Math.SQRT1_2, mx = x1 - CUT / 2, mz = z1 - CUT / 2;
  const st = (x, z) => { const dx = x - mx, dz = z - mz; return [-(dx + dz) * r, (dx - dz) * r]; }, at = (s, t) => [mx - s * r + t * r, mz - s * r - t * r];
  const D = DOOR.deep, k = 2 * (mx + mz) / 2 - D / r; // the inner face of the corner lies on x + z = k
  const cs = [IX, k - IX], cw = [k - ZF, ZF]; // where it meets the two street walls
  const room = [at(D, DOOR.half), cs, [IX, WN], [WX, WN], [WX, ZB], [XL, ZB], [XL, ZF], cw, at(D, -DOOR.half)];
  const walls = [[x0, z0], [x1, z0], [x1, z1 - CUT], at(0, DOOR.half), ...room, at(0, -DOOR.half), [x1 - CUT, z1], [x0, z1]];
  const hole = [at(0, DOOR.half), ...room, at(0, -DOOR.half)];
  const inPoly = (P, x, z) => { let c = false; for (let i = 0, j = P.length - 1; i < P.length; j = i++) { const [ax, az] = P[i], [bx, bz] = P[j]; if ((az > z) !== (bz > z) && x < ax + ((bx - ax) * (z - az)) / (bz - az)) c = !c; } return c; };
  const inside = (x, z) => x > x0 && x < x1 && z > z0 && z < z1 && inPoly(hole, x, z);

  /** the floor under a pair of feet (over the doorstep), or null outside */
  function floor(x, z) {
    if (!inside(x, z)) return null;
    const [s, t] = st(x, z);
    if (s < RUN.s1 && Math.abs(t) < RUN.half + 0.03) return F * Math.min(1, Math.max(0, (s - RUN.s0) / (RUN.s1 - RUN.s0 - 0.25)));
    if (z < ZB) return F + (WING - F) * Math.min(1, (ZB - z) / (ZB - STEP_Z));
    return F;
  }

  // ---- the furniture -------------------------------------------------------------------------------------------------------------
  const bar = { x0: XL + 2.1, x1: -27.4, z0: ZB, back: ZB + 0.45, front: ZB + 1.35, edge: ZB + 1.95, top: 1.1 };
  const booths = [0, 1, 2, 4, 5].map((i) => ({ x: p.S.P(SB[i].c, 0)[0], z: ZF, along: 'x', y: F })).concat([3, 4].map((i) => ({ x: IX, z: p.E.P(EB[i].c, 0)[2], along: 'z', y: WING })));
  const high = [[-24.7, 213.4], [IX - 0.85, 212.7], [XL + 1.0, 214.4]], low = [[WX + 0.95, 206.4]];
  const stools = []; for (let x = bar.x0 + 0.7; x < bar.x1 - 0.9; x += 2.35) stools.push([x, bar.edge + 0.34], [x + 0.8, bar.edge + 0.34]);
  const fire = { x: -22.3, z: WN, w: 1.7, d: 0.42 };
  const box = (ax, bx, az, bz) => ({ minX: ax, maxX: bx, minZ: az, maxZ: bz, minY: Y - 1, maxY: Y + H });
  const furniture = [box(bar.x0 - 0.08, bar.x1 + 0.08, ZB - 0.1, bar.edge + 0.06),
    ...booths.map((b) => (b.along === 'x' ? box(b.x - 1.32, b.x + 1.32, b.z - 1.5, b.z + 0.1) : box(b.x - 1.5, b.x + 0.1, b.z - 1.32, b.z + 1.32))),
    ...high.map(([x, z]) => box(x - 0.34, x + 0.34, z - 0.34, z + 0.34)), ...low.map(([x, z]) => box(x - 0.42, x + 0.42, z - 0.42, z + 0.42)),
    ...stools.map(([x, z]) => box(x - 0.13, x + 0.13, z - 0.15, z + 0.13)), box(fire.x - fire.w / 2, fire.x + fire.w / 2, fire.z, fire.z + fire.d)];
  // the brass rails each side of the steps, inside
  for (const e of [-1, 1]) { const [cx, cz] = at((D + RUN.s1) / 2, e * (RUN.half + 0.05)), hs = (RUN.s1 - D) / 2, m = (hs + 0.04) * r; furniture.push({ minX: cx - m, maxX: cx + m, minZ: cz - m, maxZ: cz + m, minY: Y - 1, maxY: Y + H, obb: { cx, cz, hx: hs, hz: 0.04, cs: r, sn: -r } }); }

  /** may the camera be here? (y over the doorstep) */
  function open(x, y, z) {
    if (x < x0 - 0.15 || x > x1 + 0.15 || z < z0 - 0.15 || z > z1 + 0.15) return y > 0.1 || floor(x, z) === null;
    const [s, t] = st(x, z);
    if (s < -0.12) return true;
    const e = 0.2, f = floor(x, z);
    if (s < D + e) return Math.abs(t) < DOOR.half - 0.12 && y < DOOR.top - 0.12 && y > (f ?? 0) + 0.2;
    if (f === null || y < f + 0.25 || y > H - 0.3) return false;
    for (const [ax, az] of [[e, 0], [-e, 0], [0, e], [0, -e]]) if (!inside(x + ax, z + az)) return false;
    if (x > bar.x0 - e && x < bar.x1 + e && z < bar.edge && (y < F + 1.35 || z < bar.back + e)) return false;
    for (const b of booths) if (b.along === 'x' ? Math.abs(x - b.x) < 1.4 && z > b.z - 1.55 : Math.abs(z - b.z) < 1.4 && x > b.x - 1.55) return false; // (a lamp hangs over each)
    return true;
  }
  return { XL, IX, ZF, ZB, WX, WN, STEP_Z, st, at, cs, cw, room, walls, inside, floor, open, bar, booths, high, low, stools, fire, furniture, door: { x: mx, z: mz } };
}
