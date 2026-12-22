"""Flinders Street Station for melbourne3d, built headless in Blender (4.2, or `pip install bpy`) and exported as glTF.

  blender -b -P build_fss.py -- TEX_DIR OUT.glb
  (then: gltfpack -i OUT.glb -o ../../assets/landmarks/flinders-station.glb -c -kn -km)

TEX_DIR holds fss_color.png / fss_emit.png from paint_textures.py (the trim sheet; LAYOUT there must match ROWS here).
Everything is placed from the OSM footprint in js/melbourne-geodata.js (landmarks["Flinders Street Station"].ring), in the
game's frame (x = grid east, z = grid south, y up, metres) relative to ORIGIN, the site centre the game places the model at.
One mesh per level of detail and one material (the trim sheet), so the whole station is one draw call:
  FSS_LOD0  the full model (facades per 7.5 m bay with pilasters, sills and hoods in relief, the street awning, dome, clock
            towers, pavilions). The platforms behind are the game's own: js/station-platforms.js
No two faces may lie in one plane: that is what made the old platform canopies flicker (each roof's underside was its top
turned over). The material is single-sided for the same reason, and check_coplanar() stops the build if any do.
  FSS_LOD1  the far model (the same masses as plain boxes, the dome and towers simplified)
"""
import math
import sys

import bpy

argv = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else ['.', 'fss.glb']
TEX_DIR, OUT = argv[0], argv[1]

ORIGIN = (-177.5, 264.7)  # LANDMARK_SITES['Flinders Street Station'] (x, z)
SHEET = 2048.0
PX = 34.0
# trim sheet rows (px, top-down) from paint_textures.py
ROWS = {'A': (0, 714), 'B': (720, 1026), 'C': (1032, 1338), 'D': (1344, 1600), 'E': (1606, 1734), 'F': (1740, 2048)}
SWATCH = {'cream': (1600, 1660), 'ochre': (1666, 1726), 'red': (1732, 1792), 'dark': (1798, 1858), 'glass': (1864, 1924),
          'stone': (1930, 1990), 'green': (1534, 1594), 'gold': (1468, 1528), 'soffit': (1402, 1462)}
AWNING = (330, 1354, 1760, 1788)  # the awning's fascia with the station's name (x0, x1, y0, y1)
BAYW = 256 / PX  # 7.53 m

# OSM footprint, game frame
FRONT_W, FRONT_E = (-332.5, 254.2), (-40.0, 249.0)  # Flinders St frontage
BACK_W, BACK_E = (-332.4, 266.6), (-71.0, 260.2)
H_MAIN = 21.0
SKIRT = 6.0


def lerp(a, b, t):
    return a + (b - a) * t


def front_z(x):
    return lerp(FRONT_W[1], FRONT_E[1], (x - FRONT_W[0]) / (FRONT_E[0] - FRONT_W[0]))


def back_z(x):
    return lerp(BACK_W[1], BACK_E[1], (x - BACK_W[0]) / (BACK_E[0] - BACK_W[0]))


class MeshB:
    def __init__(self):
        self.v, self.f, self.uv = [], [], []

    def vert(self, x, y, z):
        self.v.append((x - ORIGIN[0], -(z - ORIGIN[1]), y))
        return len(self.v) - 1

    def face(self, pts, uvs):
        """pts: game (x, y, z) in counter-clockwise order seen from outside; uvs: per point (px_x, px_y) on the sheet"""
        idx = [self.vert(*p) for p in pts]
        self.f.append(idx)
        self.uv.append([(u / SHEET, 1.0 - w / SHEET) for (u, w) in uvs])

    # --- helpers -----------------------------------------------------------------------------------------------
    def quad(self, p0, p1, y0, y1, u0, u1, r0, r1):
        """vertical quad from plan point p0 to p1 (outside on the left when walking p0 -> p1 seen from above, i.e. the
        face looks at the viewer standing outside with p0 on their left... see wall()), heights y0..y1,
        sheet px u0..u1 and rows r0 (top, at y1) .. r1 (bottom, at y0)"""
        (x0, z0), (x1, z1) = p0, p1
        self.face([(x0, y0, z0), (x1, y0, z1), (x1, y1, z1), (x0, y1, z0)], [(u0, r1), (u1, r1), (u1, r0), (u0, r0)])

    def wall(self, p0, p1, y0, y1, strip, inside, m0=None, m1=None, variants=6, start=0, bay=BAYW, u_off=0, holes=()):
        """A wall split into whole bays of the strip, with openings left in it (holes: [(s0, s1, y0, y1)] in metres along
        p0 -> p1 and up). inside: a plan point inside the building (fixes the winding).
        m0..m1: the strip's metres (from its bottom) shown between y0..y1 (default: 0..y1-y0)."""
        (x0, z0), (x1, z1) = p0, p1
        # outward normal of p0->p1 must point away from inside
        nx, nz = (z1 - z0), -(x1 - x0)
        mx, mz = (x0 + x1) / 2, (z0 + z1) / 2
        if nx * (mx - inside[0]) + nz * (mz - inside[1]) < 0:
            # we want the face's front (CCW from outside); with Blender's Y flip, swapping keeps the rule simple
            pass
        L = math.hypot(x1 - x0, z1 - z0)
        if y0 == 0:
            # a stone skirt 6 m into the ground: the game lifts the model rigidly to the highest ground under it
            t0, t1 = SWATCH['stone']
            self.holed_quad(p0, p1, 0.0, L, L, -SKIRT, 0.0, t0 + 2, t1 - 2, 1882, 2038, inside, holes)
        n = max(1, round(L / bay))
        rt, rb = ROWS[strip]
        if m0 is None:
            m0, m1 = 0.0, y1 - y0
        r_top, r_bot = rb - m1 * PX, rb - m0 * PX
        for k in range(n):
            a, b = k / n, (k + 1) / n
            v = (start + k) % variants
            u0, u1 = u_off + v * 256 + 0.5, u_off + (v + 1) * 256 - 0.5
            self.holed_quad(p0, p1, a * L, b * L, L, y0, y1, u0, u1, r_top, r_bot, inside, holes)

    def holed_quad(self, p0, p1, s0, s1, L, y0, y1, u0, u1, r_top, r_bot, inside, holes):
        """the wall p0 -> p1 from s0 to s1 m along it and y0 to y1 up it, less the holes"""
        S, Y = {s0, s1}, {y0, y1}
        for (a, b, c, d) in holes:
            if a < s1 and b > s0 and c < y1 and d > y0:
                S |= {min(s1, max(s0, a)), min(s1, max(s0, b))}
                Y |= {min(y1, max(y0, c)), min(y1, max(y0, d))}
        S, Y = sorted(S), sorted(Y)
        at = lambda s: (lerp(p0[0], p1[0], s / L), lerp(p0[1], p1[1], s / L))
        for i in range(len(S) - 1):
            for j in range(len(Y) - 1):
                ms, my = (S[i] + S[i + 1]) / 2, (Y[j] + Y[j + 1]) / 2
                if any(a < ms < b and c < my < d for (a, b, c, d) in holes):
                    continue
                f = lambda s: lerp(u0, u1, (s - s0) / (s1 - s0))
                g = lambda y: lerp(r_bot, r_top, (y - y0) / (y1 - y0))
                self.oriented_quad(at(S[i]), at(S[i + 1]), Y[j], Y[j + 1], f(S[i]), f(S[i + 1]), g(Y[j + 1]), g(Y[j]), inside)

    def oriented_quad(self, q0, q1, y0, y1, u0, u1, r_top, r_bot, inside):
        """vertical quad q0 -> q1 facing away from the plan point inside"""
        self.quad(q0, q1, y0, y1, u0, u1, r_top, r_bot)
        bx, by = inside[0] - ORIGIN[0], -(inside[1] - ORIGIN[1])
        self._fix(lambda c: (c[0] - bx, c[1] - by, 0.0))

    def swatch_box(self, cx, cz, hx, hz, y0, y1, sw, ang=0.0, top=True, bottom=False, top_sw=None):
        """an axis-aligned (or turned by ang radians about y) box painted with a flat swatch"""
        ca, sa = math.cos(ang), math.sin(ang)
        P = lambda lx, lz: (cx + lx * ca - lz * sa, cz + lx * sa + lz * ca)
        c = [P(-hx, -hz), P(hx, -hz), P(hx, hz), P(-hx, hz)]
        s0, s1 = SWATCH[sw]
        u0, u1, r0, r1 = s0 + 2, s1 - 2, 1882, 2038
        for i in range(4):
            self.oriented_quad(c[i], c[(i + 1) % 4], y0, y1, u0, u1, r0, r1, (cx, cz))
        if top:
            t0, t1 = SWATCH[top_sw or sw]
            self.flat(c, y1, (t0 + 2, t1 - 2, 1882, 2038), up=True)
        if bottom:
            self.flat(c, y0, (u0, u1, r0, r1), up=False)

    def flat(self, ring, y, uvbox, up=True):
        """horizontal polygon (plan points), facing up or down, painted with one swatch / region"""
        u0, u1, r0, r1 = uvbox
        xs = [p[0] for p in ring]
        zs = [p[1] for p in ring]
        mnx, mxx, mnz, mxz = min(xs), max(xs), min(zs), max(zs)
        uv = [(lerp(u0, u1, (p[0] - mnx) / max(1e-6, mxx - mnx)), lerp(r0, r1, (p[1] - mnz) / max(1e-6, mxz - mnz))) for p in ring]
        pts = [(p[0], y, p[1]) for p in ring]
        # seen from above (+y) with x east and z south, a ring with positive signed area in (x, z) is clockwise...
        area = sum(ring[i][0] * ring[(i + 1) % len(ring)][1] - ring[(i + 1) % len(ring)][0] * ring[i][1] for i in range(len(ring)))
        ccw_from_above = area < 0
        if ccw_from_above != up:
            pts, uv = pts[::-1], uv[::-1]
        self.face(pts, uv)

    def revolve(self, cx, cz, prof, n, strip_rows, u_span=(0, 2048), cap=True, ang0=0.0):
        """surface of revolution: prof = [(radius, y), ...] bottom to top; rows map bottom->top of strip_rows"""
        rt, rb = strip_rows
        # arc-length parameter along the profile for v
        acc = [0.0]
        for i in range(1, len(prof)):
            acc.append(acc[-1] + math.hypot(prof[i][0] - prof[i - 1][0], prof[i][1] - prof[i - 1][1]))
        tot = acc[-1] or 1
        for j in range(n):
            a0 = ang0 + 2 * math.pi * j / n
            a1 = ang0 + 2 * math.pi * (j + 1) / n
            u0 = lerp(u_span[0], u_span[1], j / n)
            u1 = lerp(u_span[0], u_span[1], (j + 1) / n)
            for i in range(len(prof) - 1):
                (ra, ya), (rb_, yb) = prof[i], prof[i + 1]
                va, vb = lerp(rb, rt, acc[i] / tot), lerp(rb, rt, acc[i + 1] / tot)
                p00 = (cx + ra * math.cos(a0), ya, cz + ra * math.sin(a0))
                p10 = (cx + ra * math.cos(a1), ya, cz + ra * math.sin(a1))
                p11 = (cx + rb_ * math.cos(a1), yb, cz + rb_ * math.sin(a1))
                p01 = (cx + rb_ * math.cos(a0), yb, cz + rb_ * math.sin(a0))
                if rb_ < 1e-4:
                    self.face([p00, p10, p01], [(u0, va), (u1, va), ((u0 + u1) / 2, vb)])
                    self.fix_tri_winding(cx, cz)
                    continue
                self.face([p00, p01, p11, p10], [(u0, va), (u0, vb), (u1, vb), (u1, va)])
                self.fix_winding(cx, ya, cz)

    def fix_winding(self, cx, cy, cz):
        """make the last face's normal point away from the axis (cx, *, cz)"""
        self._fix(lambda c: (c[0] - (cx - ORIGIN[0]), c[1] - (-(cz - ORIGIN[1])), 0.0))

    def fix_tri_winding(self, cx, cz):
        self._fix(lambda c: (c[0] - (cx - ORIGIN[0]), c[1] - (-(cz - ORIGIN[1])), 0.3))

    def _fix(self, out_of):
        f = self.f[-1]
        P = [self.v[i] for i in f]
        ax, ay, az = (P[1][k] - P[0][k] for k in range(3))
        bx, by, bz = (P[2][k] - P[0][k] for k in range(3))
        n = (ay * bz - az * by, az * bx - ax * bz, ax * by - ay * bx)
        c = [sum(p[k] for p in P) / len(P) for k in range(3)]
        o = out_of(c)
        if n[0] * o[0] + n[1] * o[1] + n[2] * o[2] < 0:
            f.reverse()
            self.uv[-1].reverse()

    def frustum(self, cx, cz, levels, rows, u=(0, 512), cap=None):
        """a four-sided roof on a rectangle: levels = [(half x, half z, y), ...] bottom to top"""
        rt, rb = rows
        for i in range(len(levels) - 1):
            (ax, az, ya), (bx, bz, yb) = levels[i], levels[i + 1]
            A = [(cx - ax, cz - az), (cx + ax, cz - az), (cx + ax, cz + az), (cx - ax, cz + az)]
            B = [(cx - bx, cz - bz), (cx + bx, cz - bz), (cx + bx, cz + bz), (cx - bx, cz + bz)]
            va, vb = lerp(rb, rt, i / (len(levels) - 1)), lerp(rb, rt, (i + 1) / (len(levels) - 1))
            for k in range(4):
                a, b, c, d = A[k], A[(k + 1) % 4], B[(k + 1) % 4], B[k]
                w = math.hypot(b[0] - a[0], b[1] - a[1]) * PX
                self.face([(a[0], ya, a[1]), (b[0], ya, b[1]), (c[0], yb, c[1]), (d[0], yb, d[1])],
                          [(u[0], va), (u[0] + w, va), (u[0] + w * 0.8, vb), (u[0] + w * 0.2, vb)])
                self.fix_tri_winding(cx, cz)
        if cap:
            (hx, hz, y) = levels[-1]
            self.flat([(cx - hx, cz - hz), (cx + hx, cz - hz), (cx + hx, cz + hz), (cx - hx, cz + hz)], y, sw_uv(cap))

    def proud(self, p0, p1, inside, a, b, y0, y1, out, sw, top=True, bottom=True):
        """a block standing `out` m proud of the wall p0 -> p1, from a to b m along it and y0 to y1 up it (no back face)"""
        (x0, z0), (x1, z1) = p0, p1
        L = math.hypot(x1 - x0, z1 - z0)
        # (at a wall's ends each block stops at its own depth's distance from the corner, so no two end faces share a plane)
        if a < 0.03:
            a = 0.01 + 0.3 * out
        if b > L - 0.03:
            b = L - 0.01 - 0.3 * out
        ux, uz = (x1 - x0) / L, (z1 - z0) / L
        nx, nz = uz, -ux
        if nx * (inside[0] - x0) + nz * (inside[1] - z0) > 0:
            nx, nz = -nx, -nz
        P = lambda s, o: (x0 + ux * s + nx * o, z0 + uz * s + nz * o)
        s0, s1 = SWATCH[sw]
        uv = (s0 + 2, s1 - 2, 1882, 2038)
        c = (P((a + b) / 2, out / 2))
        self.oriented_quad(P(a, out), P(b, out), y0, y1, *uv, c)
        self.oriented_quad(P(a, 0), P(a, out), y0, y1, *uv, c)
        self.oriented_quad(P(b, 0), P(b, out), y0, y1, *uv, c)
        ring = [P(a, 0), P(b, 0), P(b, out), P(a, out)]
        if top:
            self.flat(ring, y1, uv, up=True)
        if bottom:
            self.flat(ring, y0, uv, up=False)

    def relief(self, p0, p1, inside, bay=BAYW, edges=True):
        """the main facade's stonework in relief over strip A: pilasters at the bay edges, sills and hoods at the windows,
        keystones over the ground floor arches"""
        L = math.hypot(p1[0] - p0[0], p1[1] - p0[1])
        n = max(1, round(L / bay))
        w = L / n
        for k in range(n + 1):
            s = k * w
            a, b = max(0.02, s - 0.46), min(L - 0.02, s + 0.46)
            if not edges and k in (0, n):
                continue
            self.proud(p0, p1, inside, a, b, 0.9, 6.78, 0.16, 'cream', top=False)
            self.proud(p0, p1, inside, a, b, 7.32, 17.58, 0.16, 'cream', top=False, bottom=False)
            self.proud(p0, p1, inside, max(0.02, a - 0.1), min(L - 0.02, b + 0.1), 16.95, 17.4, 0.26, 'cream')
            self.proud(p0, p1, inside, max(0.02, a - 0.1), min(L - 0.02, b + 0.1), 0.0, 1.05, 0.24, 'stone', bottom=False)
        for k in range(n):
            c = (k + 0.5) * w
            self.proud(p0, p1, inside, c - 0.3, c + 0.3, 5.75, 6.72, 0.2, 'cream')
            for o in (-1.35, 1.35):
                o *= w / BAYW
                self.proud(p0, p1, inside, c + o - 1.02, c + o + 1.02, 7.72, 7.9, 0.2, 'cream')
                self.proud(p0, p1, inside, c + o - 0.95, c + o + 0.95, 13.42, 13.6, 0.2, 'cream')
                self.proud(p0, p1, inside, c + o - 0.18, c + o + 0.18, 11.7, 12.2, 0.14, 'cream')
                self.proud(p0, p1, inside, c + o - 0.18, c + o + 0.18, 16.72, 16.93, 0.14, 'cream')
        self.proud(p0, p1, inside, 0.02, L - 0.02, 12.55, 12.95, 0.21, 'cream')

    def to_object(self, name, mat):
        me = bpy.data.meshes.new(name)
        me.from_pydata(self.v, [], self.f)
        uvl = me.uv_layers.new(name='UVMap')
        li = 0
        for poly, uvs in zip(me.polygons, self.uv):
            for k, loop in enumerate(poly.loop_indices):
                uvl.data[loop].uv = uvs[k]
        me.materials.append(mat)
        for p in me.polygons:
            p.use_smooth = False
        me.validate()
        ob = bpy.data.objects.new(name, me)
        bpy.context.scene.collection.objects.link(ob)
        return ob


def material():
    m = bpy.data.materials.new('FSS')
    m.use_nodes = True
    m.use_backface_culling = True  # single-sided in the game
    nt = m.node_tree
    bsdf = nt.nodes['Principled BSDF']
    col = nt.nodes.new('ShaderNodeTexImage')
    col.image = bpy.data.images.load(TEX_DIR + '/fss_color.png')
    col.extension = 'EXTEND'
    emi = nt.nodes.new('ShaderNodeTexImage')
    emi.image = bpy.data.images.load(TEX_DIR + '/fss_emit.png')
    emi.image.colorspace_settings.name = 'sRGB'
    emi.extension = 'EXTEND'
    nt.links.new(col.outputs['Color'], bsdf.inputs['Base Color'])
    nt.links.new(emi.outputs['Color'], bsdf.inputs['Emission Color'])
    bsdf.inputs['Emission Strength'].default_value = 1.0
    bsdf.inputs['Roughness'].default_value = 0.82
    bsdf.inputs['Metallic'].default_value = 0.0
    return m


SWROW = (1884, 2036)


def SWU(name):
    return (SWATCH[name][0] + 3, SWATCH[name][1] - 3)


def sw_uv(name):
    s0, s1 = SWATCH[name]
    return (s0 + 2, s1 - 2, 1882, 2038)


# ---------------------------------------------------------------------------------------------------------------
DOME_C = (-39.0, 265.5)  # the dome's axis: behind the corner entrance (the chamfer from (-36.2,250.4) to (-23.3,263.2))
CLOCK_X = -96.0  # the main clock tower on the Flinders St front, west of the dome pavilion
ELIZ_X = -242.1  # Elizabeth St
PAVILIONS = [-318.0, -276.0, -205.0, -160.0, -128.0]  # projecting pavilions along the front with copper caps


def tower(mb, cx, cz, half, y0, y1, clock_y, cap_h, lod=0, strip='B'):
    """square red-brick tower shaft, clock faces on 4 sides, cornice, copper ogee cap with a finial"""
    c = [(cx - half, cz - half), (cx + half, cz - half), (cx + half, cz + half), (cx - half, cz + half)]
    # shaft in strip B, 9 m rows stacked
    y = y0
    k = 0
    while y < y1 - 0.01:
        top = min(y1, y + 9.0)
        for i in range(4):
            mb.wall(c[i], c[(i + 1) % 4], y, top, strip, (cx, cz), 0.0, top - y, variants=8, start=k + i, bay=half * 2 + 0.01)
        y, k = top, k + 1
    # cornice band
    mb.swatch_box(cx, cz, half + 0.35, half + 0.35, y1, y1 + 0.9, 'cream')
    if lod == 0 and clock_y is not None:
        r = min(half * 0.72, 2.3)
        # clock faces, 0.12 m proud of each side, on the tower clock region of strip F
        u0, u1, v0, v1 = 12, 288, 1756, 2032
        for (nx, nz) in ((0, -1), (1, 0), (0, 1), (-1, 0)):
            px_, pz_ = cx + nx * (half + 0.12), cz + nz * (half + 0.12)
            tx, tz = -nz, nx  # along the face
            q0 = (px_ - tx * r, pz_ - tz * r)
            q1 = (px_ + tx * r, pz_ + tz * r)
            # (the face on a cream square standing 0.3 m proud, the dial 6 cm in front of it)
            g0 = (cx + nx * half - tx * half, cz + nz * half - tz * half)
            g1 = (cx + nx * half + tx * half, cz + nz * half + tz * half)
            mb.proud(g0, g1, (cx, cz), half - r - 0.35, half + r + 0.35, clock_y - r - 0.35, clock_y + r + 0.35, 0.3, 'cream')
            n_ = 24
            face, fuv = [], []
            for q in range(n_):
                a = 2 * math.pi * q / n_
                ca, sa = math.cos(a), math.sin(a)
                face.append((cx + nx * (half + 0.36) + tx * r * ca, clock_y + r * sa, cz + nz * (half + 0.36) + tz * r * ca))
                fuv.append(((u0 + u1) / 2 + (u1 - u0) / 2 * 0.985 * ca, (v0 + v1) / 2 - (v1 - v0) / 2 * 0.985 * sa))
            mb.face(face, fuv)
            mb._fix(lambda c, a_=nx, b_=nz: (a_, -b_, 0.0))
            for e in (0.02, half * 2 - 0.52):  # corner piers
                mb.proud(g0, g1, (cx, cz), e, e + 0.5, max(y0, H_MAIN) + 0.0, y1 - 0.02, 0.15, 'cream', top=False, bottom=False)
    # cap: square base, ogee profile in copper (4 or 8 sides)
    yb = y1 + 0.9
    prof = [(half * 1.42, yb), (half * 1.3, yb + cap_h * 0.18), (half * 1.0, yb + cap_h * 0.45), (half * 0.55, yb + cap_h * 0.75),
            (half * 0.22, yb + cap_h * 0.9), (0.0, yb + cap_h)]
    mb.revolve(cx, cz, prof, 4 if lod else 8, ROWS['D'], (0, 512), ang0=math.pi / 4 if lod else math.pi / 8)
    if lod == 0:
        mb.revolve(cx, cz, [(0.12, yb + cap_h - 0.3), (0.12, yb + cap_h + 0.7), (0.34, yb + cap_h + 1.0), (0.12, yb + cap_h + 1.35), (0.0, yb + cap_h + 3.0)], 8, SWROW, SWU('gold'))


def portal(mb, p0, p1, inside):
    """the corner entrance in relief: the great arch's voussoirs, pilasters, the cornice, and the row of clocks"""
    L = math.hypot(p1[0] - p0[0], p1[1] - p0[1])
    ux, uz = (p1[0] - p0[0]) / L, (p1[1] - p0[1]) / L
    nx, nz = uz, -ux
    if nx * (inside[0] - p0[0]) + nz * (inside[1] - p0[1]) > 0:
        nx, nz = -nx, -nz
    k = L / 15.06  # (the panel is painted 15.06 m wide)
    P = lambda s, y, o: (p0[0] + ux * s + nx * o, y, p0[1] + uz * s + nz * o)
    out = lambda c: (nx, -nz, 0.0)
    c, r, y0 = L / 2, 4.7, 16.8 - 4.7
    s0, s1 = SWATCH['cream']
    UV = [(s0 + 4, 1890), (s1 - 4, 1890), (s1 - 4, 2030), (s0 + 4, 2030)]
    n = 26
    ri, ro, o = r + 0.02, r + 0.78, 0.35
    for i in range(n):
        a, b = math.pi * i / n, math.pi * (i + 1) / n
        A = lambda R, t, off: P(c + R * k * math.cos(t), y0 + R * math.sin(t), off)
        mb.face([A(ri, a, o), A(ro, a, o), A(ro, b, o), A(ri, b, o)], UV)
        mb._fix(out)
        m = (a + b) / 2
        up = (ux * math.cos(m), -uz * math.cos(m), math.sin(m))
        mb.face([A(ro, a, 0), A(ro, b, 0), A(ro, b, o), A(ro, a, o)], UV)
        mb._fix(lambda q, d=up: d)
        mb.face([A(ri, a, 0), A(ri, b, 0), A(ri, b, o), A(ri, a, o)], UV)
        mb._fix(lambda q, d=up: (-d[0], -d[1], -d[2]))
    for sgn in (-1, 1):
        a, b = sorted((c + sgn * ri * k, c + sgn * ro * k))
        mb.proud(p0, p1, inside, a, b, 0.0, y0, o, 'cream', top=False, bottom=False)
        mb.proud(p0, p1, inside, a - 0.12, b + 0.12, y0 - 0.45, y0 - 0.05, o + 0.12, 'cream')
        a = 0.02 if sgn < 0 else L - 0.62
        mb.proud(p0, p1, inside, a, a + 0.6, 0.9, 17.58, 0.2, 'cream', top=False)
    mb.proud(p0, p1, inside, c - 0.45, c + 0.45, 16.75, 17.68, 0.55, 'cream')  # keystone
    mb.proud(p0, p1, inside, 0.02, L - 0.02, 18.68, 19.05, 0.7, 'cream')  # cornice over the name
    mb.proud(p0, p1, inside, 0.02, L - 0.02, 20.65, 21.05, 0.25, 'cream')
    # the clocks: nine dials on a dark board across the arch, a little canopy over the doors under them
    mb.proud(p0, p1, inside, c - 4.4 * k, c + 4.4 * k, 5.9, 7.6, 0.3, 'dark')
    for i in range(9):
        s, R = c + (i - 4) * 0.95 * k, 0.42
        ring, uv = [], []
        for q in range(16):
            a = 2 * math.pi * q / 16
            # (seen from the street: p0 -> p1 runs right to left on this corner, so the dial's x is turned about)
            ring.append(P(s - R * math.cos(a) * SIDE, 6.8 + R * math.sin(a), 0.34))
            uv.append((150 + 136 * math.cos(a), 1894 - 136 * math.sin(a)))
        mb.face(ring, uv)
        mb._fix(out)
    mb.proud(p0, p1, inside, c - 4.6 * k, c + 4.6 * k, 5.35, 5.6, 1.6, 'green')
    # the wall itself, with the way in under the clocks left open and the great window set back 0.9 m inside its arch
    # (the hall behind it, its floor, walls and doors' sides: js/flinders-concourse.js)
    a0, a1, D = c - r * k, c + r * k, PORTAL_DEEP
    U = lambda s: lerp(1536.5, 2047.5, s / L)
    V = lambda y: lerp(714, 0, y / H_MAIN)
    def pane(pts, o, toward=out):
        mb.face([P(s, y, o) for (s, y) in pts], [(U(s), V(y)) for (s, y) in pts])
        mb._fix(toward)
    pane([(0, 0), (a0, 0), (a0, y0), (a0, H_MAIN), (0, H_MAIN)], 0)
    pane([(a1, 0), (L, 0), (L, H_MAIN), (a1, H_MAIN), (a1, y0)], 0)
    pane([(a0, PORTAL_H), (a1, PORTAL_H), (a1, 7.6), (a0, 7.6)], 0)
    arc = [(c + r * k * math.cos(math.pi * i / n), y0 + r * math.sin(math.pi * i / n)) for i in range(n + 1)]
    for i in range(n):
        (sa, ya), (sb, yb) = arc[i], arc[i + 1]
        pane([(sa, ya), (sb, yb), (sb, H_MAIN), (sa, H_MAIN)], 0)
    pane([(a0, 7.6), (a1, 7.6)] + arc, -D)
    for i in range(n):  # the arch's own soffit
        (sa, ya), (sb, yb) = arc[i], arc[i + 1]
        m = math.pi * (i + 0.5) / n
        mb.face([P(sa, ya, 0), P(sb, yb, 0), P(sb, yb, -D), P(sa, ya, -D)], UV)
        mb._fix(lambda q, d=(-ux * math.cos(m), uz * math.cos(m), -math.sin(m)): d)
    for (s, sg) in ((a0, 1), (a1, -1)):  # its sides, over the clocks and beside the way in
        for (ya, yb) in ((7.6, y0), (0.0, PORTAL_H)):
            mb.face([P(s, ya, 0), P(s, yb, 0), P(s, yb, -D), P(s, ya, -D)], UV)
            mb._fix(lambda q, g=sg: (g * ux, -g * uz, 0.0))
    for (y, up) in ((7.6, 1.0), (PORTAL_H, -1.0)):
        mb.face([P(a0, y, 0), P(a1, y, 0), P(a1, y, -D), P(a0, y, -D)], UV)
        mb._fix(lambda q, g=up: (0.0, 0.0, g))
    # flagpoles on the parapet over the entrance
    for sgn in (-1, 1):
        q = P(c + sgn * 5.6, 0, -0.6)
        mb.swatch_box(q[0], q[2], 0.06, 0.06, H_MAIN, 28.0, 'cream')
        mb.revolve(q[0], q[2], [(0.02, 27.9), (0.16, 28.08), (0.0, 28.3)], 6, SWROW, SWU('gold'))


SIDE = 1
# the ways in (js/flinders-concourse.js has the same numbers): the great arch's opening under the clocks; the Flinders St
# door, s0..s1 along the wall from (-40, 249) going west; and the passage out to the platforms in the west wall
PORTAL_H, PORTAL_DEEP = 5.3, 0.9
FLINDERS_DOOR = (9.65, 13.6, -1.6, 4.0)
STEPS = (3.0, 15.17, 0.6, 0.33, 0.165)  # from..to along the wall, the landing's depth, a tread's depth, a riser's height
PLATFORM_DOOR = (276.05, 279.6, -1.62, 1.9)  # (z0, z1, y0, y1)


def awning(mb, x0, x1, off):
    """the verandah over Flinders St's footpath, from x0 to x1: a thin roof falling to a green fascia with the station's
    name, a lit soffit, and tie rods up to the wall. off: how far the wall behind stands in front of the wing's line"""
    A, B = (x0, front_z(x0) - off), (x1, front_z(x1) - off)
    D = 2.5
    ya, yb = 5.15, 4.85  # its top at the wall and at the kerb
    inn = lambda p, d: (p[0], p[1] - d)
    top = [(A[0], ya, A[1]), (B[0], yb + 0.3, B[1]), (B[0], yb, B[1] - D), (A[0], yb, A[1] - D)]
    g0, g1 = SWATCH['dark']
    guv = [(g0 + 3, 1890), (g1 - 3, 1890), (g1 - 3, 2030), (g0 + 3, 2030)]
    mb.face(top, guv)
    mb._fix(lambda c: (0.0, 0.1, 1.0))
    s0, s1 = SWATCH['soffit']
    mb.face([(p[0], 4.62, p[2]) for p in top], [(s0 + 3, 1890), (s1 - 3, 1890), (s1 - 3, 2030), (s0 + 3, 2030)])
    mb._fix(lambda c: (0.0, 0.0, -1.0))
    L = x1 - x0
    n = max(1, round(L / 15.0))
    fx0, fx1, fy0, fy1 = AWNING
    mid = (fx0 + fx1) / 2
    for i in range(n):  # the fascia, one name to every 15 m
        q0, q1 = lerp(x0, x1, i / n), lerp(x0, x1, (i + 1) / n)
        span = min(511.0, (q1 - q0) * PX)
        c = (fx0 + mid) / 2
        P0, P1 = (q0, front_z(q0) - off - D - 0.02), (q1, front_z(q1) - off - D - 0.02)
        # (read from the street, to the north: its left is the east end)
        mb.oriented_quad(P1, P0, 4.45, 5.27, c - span / 2, c + span / 2, fy0 + 0.5, fy1 - 0.5, (q0, front_z(q0) + 5))
        mb.oriented_quad(P1, P0, 4.45, 5.27, SWATCH['green'][0] + 3, SWATCH['green'][1] - 3, 1890, 2030, (q0, front_z(q0) - 20))
        mb.v[-4:] = [(v[0], v[1] - 0.05, v[2]) for v in mb.v[-4:]]  # (its back, 5 cm behind)
    for (x, s) in ((x0, 1), (x1, -1)):  # closed ends
        z = front_z(x) - off
        mb.oriented_quad((x, z), (x, z - D), 4.45, 5.27, SWATCH['green'][0] + 3, SWATCH['green'][1] - 3, 1890, 2030, (x + s * 5, z - D / 2))
    k = max(1, round(L / 7.5))
    for i in range(k + 1):  # tie rods
        x = min(x1 - 0.1, max(x0 + 0.1, lerp(x0, x1, i / k)))
        z = front_z(x) - off
        w = 0.035
        a, b = (z - 0.05, 8.4), (z - D + 0.15, 5.1)
        for (dx0, dy0, dx1, dy1) in ((-w, w, w, w), (w, w, w, -w), (w, -w, -w, -w), (-w, -w, -w, w)):
            mb.face([(x + dx0, a[1] + dy0, a[0]), (x + dx1, a[1] + dy1, a[0]), (x + dx1, b[1] + dy1, b[0]), (x + dx0, b[1] + dy0, b[0])], guv)
            mb._fix(lambda c, d=(dx0 + dx1, 0.0, dy0 + dy1): d)


def check_coplanar(mb, name):
    """stop the build if two faces lie in one plane (within 1 cm, facing the same or opposite ways) and overlap: they would
    flicker in the game. Overlap is tested at each face's centre and near its corners."""
    from collections import defaultdict
    planes = defaultdict(list)
    for fi, f in enumerate(mb.f):
        P = [mb.v[i] for i in f]
        n = [0.0, 0.0, 0.0]
        for i in range(len(P)):  # Newell
            a, b = P[i], P[(i + 1) % len(P)]
            n[0] += (a[1] - b[1]) * (a[2] + b[2]); n[1] += (a[2] - b[2]) * (a[0] + b[0]); n[2] += (a[0] - b[0]) * (a[1] + b[1])
        l = math.sqrt(sum(c * c for c in n))
        if l < 2e-3:
            continue
        n = [c / l for c in n]
        s = -1 if (n[0], n[1], n[2]) < (0, 0, 0) else 1
        if max(abs(n[0]), abs(n[1])) < 1e-4:
            s = 1 if n[2] > 0 else -1
        same = s
        n = [c * s for c in n]
        d = sum(n[k] * P[0][k] for k in range(3))
        planes[(round(n[0], 2), round(n[1], 2), round(n[2], 2))].append((d, fi, P, n, same, l / 2))
    bad = []
    for fs in planes.values():
        fs.sort(key=lambda q: q[0])
        for i in range(len(fs)):
            for j in range(i + 1, len(fs)):
                if fs[j][0] - fs[i][0] > 0.35:
                    break
                A, B = fs[i][2], fs[j][2]
                n = fs[i][3]
                ax = max(range(3), key=lambda k: abs(n[k]))
                u, v = [k for k in range(3) if k != ax]
                if max(p[u] for p in A) < min(p[u] for p in B) + 0.03 or max(p[u] for p in B) < min(p[u] for p in A) + 0.03 or \
                   max(p[v] for p in A) < min(p[v] for p in B) + 0.03 or max(p[v] for p in B) < min(p[v] for p in A) + 0.03:
                    continue
                S, T = (A, B) if fs[i][5] < fs[j][5] else (B, A)
                c = [sum(p[k] for p in S) / len(S) for k in range(3)]
                hit = False
                for q in [c] + [[lerp(p[k], c[k], 0.12) for k in range(3)] for p in S]:
                    w = True
                    sg = 0
                    for m in range(len(T)):
                        a, b = T[m], T[(m + 1) % len(T)]
                        cr = (b[u] - a[u]) * (q[v] - a[v]) - (b[v] - a[v]) * (q[u] - a[u])
                        if abs(cr) < 1e-6:
                            continue
                        if sg == 0:
                            sg = 1 if cr > 0 else -1
                        elif (cr > 0) != (sg > 0):
                            w = False
                            break
                    if w and abs(sum(fs[i][3][k] * (q[k] - T[0][k]) for k in range(3))) < 0.01:
                        hit = True
                        break
                if hit and fs[i][4] == fs[j][4]:
                    bad.append((round(fs[i][5], 2), round(fs[j][5], 2), [round(x, 1) for x in (c[0] + ORIGIN[0], c[2], -c[1] + ORIGIN[1])], [round(x, 2) for x in fs[i][3]]))
    print(name, 'coplanar overlaps:', len(bad))
    for b in bad[:30]:
        print('  ', b)
    return bad


def build(lod):
    mb = MeshB()
    inside_wing = lambda x: (x, (front_z(x) + back_z(x)) / 2)
    xw, xe = FRONT_W[0], -71.0
    # ---- the long Flinders St wing ----------------------------------------------------------------------------
    # frontage, split around the projecting pavilions and towers so their faces carry the bays
    fz = front_z
    if lod == 0:
        mb.wall((xw, fz(xw)), (xe, fz(xe)), 0, H_MAIN, 'A', inside_wing(-200), m0=0, m1=21)
        cuts = sorted([(p - BAYW * 1.25, p + BAYW * 1.25) for p in PAVILIONS + [ELIZ_X]] + [(CLOCK_X - 4.4, CLOCK_X + 4.4)])
        # (whole bays only, between the pavilions and towers that stand in front of the wall)
        bays = round((xe - xw) / BAYW)
        bw = (xe - xw) / bays
        for k in range(bays):
            q0, q1 = xw + k * bw, xw + (k + 1) * bw
            if any(q1 > c0 + 0.3 and q0 < c1 - 0.3 for c0, c1 in cuts):
                continue
            mb.relief((q0, fz(q0)), (q1, fz(q1)), inside_wing((q0 + q1) / 2))
    else:
        mb.wall((xw, fz(xw)), (xe, fz(xe)), 0, H_MAIN, 'A', inside_wing(-200), m0=0, m1=21, bay=BAYW * 3)
    # back and west end: strip C stacked (0-9, 9-18), then 18-21 plain ochre
    for (y0, y1, m0, m1) in ((0, 9, 0, 9), (9, 18, 0, 9)):
        mb.wall((xw, back_z(xw)), (xe, back_z(xe)), y0, y1, 'C', inside_wing(-200), m0, m1, variants=8, bay=BAYW * (1 if lod == 0 else 3))
        mb.wall((xw, fz(xw)), (xw, back_z(xw)), y0, y1, 'C', inside_wing(-300), m0, m1, variants=8)
    s0, s1 = SWATCH['ochre']
    mb.oriented_quad((xw, back_z(xw)), (xe, back_z(xe)), 18, H_MAIN, s0 + 2, s1 - 2, 1882, 2038, inside_wing(-200))
    mb.oriented_quad((xw, fz(xw)), (xw, back_z(xw)), 18, H_MAIN, s0 + 2, s1 - 2, 1882, 2038, inside_wing(-300))
    if lod == 0:
        mb.proud((xw, back_z(xw)), (xe, back_z(xe)), inside_wing(-200), 0.02, -xw + xe - 0.02, 18.0, 18.5, 0.3, 'cream')
        mb.proud((xw, back_z(xw)), (xe, back_z(xe)), inside_wing(-200), 0.02, -xw + xe - 0.02, 20.5, 21.3, 0.35, 'cream')
        mb.proud((xw, back_z(xw)), (xe, back_z(xe)), inside_wing(-200), 0.02, -xw + xe - 0.02, 8.6, 9.05, 0.2, 'cream')
        for k in range(36):  # downpipes and piers
            mb.proud((xw, back_z(xw)), (xe, back_z(xe)), inside_wing(-200), 3.2 + k * 7.26, 3.6 + k * 7.26, 0.0, 17.98, 0.14, 'cream', top=False, bottom=False)
        # chimneys along the ridge
        for x in range(-300, -90, 30):
            zc = (fz(x) + back_z(x)) / 2 + 2.2
            mb.swatch_box(x, zc, 0.9, 0.55, 22.0, 26.4, 'red')
            mb.swatch_box(x, zc, 1.05, 0.7, 26.4, 26.8, 'cream', bottom=True)
            for o in (-0.45, 0.45):
                mb.swatch_box(x + o, zc, 0.2, 0.2, 26.8, 27.4, 'ochre')
    # hipped roof over the wing (slate), ridge 3.2 m above the parapet, set back 0.6 m inside it
    e0, e1 = ROWS['E']
    ins = 0.6
    a = (xw + ins, fz(xw) + ins)
    b = (xe, fz(xe) + ins)
    c = (xe, back_z(xe) - ins)
    d = (xw + ins, back_z(xw) - ins)
    rh = H_MAIN + 3.2
    ra = (xw + 6, (a[1] + d[1]) / 2)
    rb = (xe - 5, (b[1] + c[1]) / 2)
    E = (0, 2048, e0 + 2, e1 - 2)

    def tri_or_quad(pts3, out):
        uvs = [(lerp(E[0], E[1], (p[0] - xw) / (xe - xw)), lerp(E[3], E[2], (p[1] - H_MAIN) / 3.2)) for p in pts3]
        mb.face(pts3, uvs)
        mb._fix(lambda cc: out)
    # (blender frame: game north (-z) is +y)
    tri_or_quad([(a[0], H_MAIN, a[1]), (b[0], H_MAIN, b[1]), (rb[0], rh, rb[1]), (ra[0], rh, ra[1])], (0.0, 1.0, 0.3))
    tri_or_quad([(d[0], H_MAIN, d[1]), (c[0], H_MAIN, c[1]), (rb[0], rh, rb[1]), (ra[0], rh, ra[1])], (0.0, -1.0, 0.3))
    tri_or_quad([(a[0], H_MAIN, a[1]), (d[0], H_MAIN, d[1]), (ra[0], rh, ra[1])], (-1.0, 0.0, 0.3))
    tri_or_quad([(b[0], H_MAIN, b[1]), (c[0], H_MAIN, c[1]), (rb[0], rh, rb[1])], (1.0, 0.0, 0.3))
    # parapet top (the wall's thickness is not modelled: a cream cap strip on the front only)
    if lod == 0:
        # projecting cornice along the front: a long cream box at 17.6-18.7 m, 0.55 m proud
        ang = math.atan2(FRONT_E[1] - FRONT_W[1], FRONT_E[0] - FRONT_W[0])
        L = math.hypot(xe - xw, fz(xe) - fz(xw))
        mx, mz = (xw + xe) / 2, (fz(xw) + fz(xe)) / 2
        nx, nz = math.sin(ang), -math.cos(ang)  # outward (north, -z)
        mb.swatch_box(mx + nx * 0.25, mz + nz * 0.25, L / 2, 0.3, 17.6, 18.7, 'cream', ang=ang, bottom=True)
        mb.swatch_box(mx + nx * 0.1, mz + nz * 0.1, L / 2, 0.25, H_MAIN - 0.01, H_MAIN + 0.35, 'cream', ang=ang)
        # stringcourse ledge at 6.8 m
        mb.swatch_box(mx + nx * 0.12, mz + nz * 0.12, L / 2, 0.2, 6.8, 7.3, 'cream', ang=ang, bottom=True)
    # ---- pavilions: project 1.2 m, 2 bays wide, attic storey in red brick and a copper cap -----------------------
    for px_ in PAVILIONS + [ELIZ_X]:
        w = BAYW * 1.25
        z_f = fz(px_)
        p0, p1 = (px_ - w, z_f), (px_ + w, z_f)
        f0, f1 = (px_ - w, z_f - 1.2), (px_ + w, z_f - 1.2)
        inside = (px_, z_f + 3)
        top = H_MAIN + (4.0 if px_ != ELIZ_X else 0.0)
        if lod == 0:
            mb.wall(f0, f1, 0, H_MAIN, 'A', inside, 0, 21, start=2)
            mb.wall(p0, f0, 0, H_MAIN, 'A', inside, 0, 21, bay=1.2, start=1)
            mb.wall(f1, p1, 0, H_MAIN, 'A', inside, 0, 21, bay=1.2, start=1)
            mb.relief(f0, f1, inside)
            mb.proud(f0, f1, inside, 0.02, 2 * w - 0.02, 17.6, 18.7, 0.5, 'cream')
            mb.proud(f0, f1, inside, 0.02, 2 * w - 0.02, 6.8, 7.3, 0.3, 'cream')
            mb.proud(f0, f1, inside, 0.02, 2 * w - 0.02, 20.65, 21.05, 0.2, 'cream')
        else:
            mb.wall(f0, f1, 0, H_MAIN, 'A', inside, 0, 21, start=2, bay=w * 2)
        if px_ == ELIZ_X:
            continue
        # attic storey (red brick) above the parapet, on the pavilion's full depth (to 6 m back)
        bz0, bz1 = z_f - 1.2, z_f + 6.0
        cx, cz = px_, (bz0 + bz1) / 2
        hx, hz = w, (bz1 - bz0) / 2
        cc = [(cx - hx, cz - hz), (cx + hx, cz - hz), (cx + hx, cz + hz), (cx - hx, cz + hz)]
        for i in range(4):
            mb.wall(cc[i], cc[(i + 1) % 4], H_MAIN, top, 'B', (cx, cz), 4.6, 8.6, variants=8, start=i, bay=hx * 2 + 0.01)
        mb.swatch_box(cx, cz, hx + 0.3, hz + 0.3, top, top + 0.6, 'cream')
        # a steep copper mansard on the pavilion's own rectangle, with a flat iron-crested top and a finial at each end
        mb.frustum(cx, cz, [(hx + 0.05, hz + 0.05, top + 0.6), (hx - 0.9, hz - 0.9, top + 2.3), (hx - 1.5, hz - 1.5, top + 4.2)], ROWS['D'], cap='dark')
        if lod == 0:
            ty = top + 4.2
            for (ax, az, bx, bz) in ((-1, -1, 1, -1), (-1, 1, 1, 1), (-1, -1, -1, 1), (1, -1, 1, 1)):
                X0_, Z0_, X1_, Z1_ = cx + ax * (hx - 1.6), cz + az * (hz - 1.6), cx + bx * (hx - 1.6), cz + bz * (hz - 1.6)
                dy = 0.0 if az == bz else -0.025
                mb.swatch_box((X0_ + X1_) / 2, (Z0_ + Z1_) / 2, abs(X1_ - X0_) / 2 + (0.05 if az == bz else 0.03), abs(Z1_ - Z0_) / 2 + (0.05 if az == bz else -0.02), ty + 0.45 + dy, ty + 0.53 + dy, 'dark', bottom=True)
                L_ = max(abs(X1_ - X0_), abs(Z1_ - Z0_))
                for q in range(int(L_ / 1.2) + 1) if az == bz else range(1, int(L_ / 1.2)):
                    t = q / int(L_ / 1.2)
                    mb.swatch_box(lerp(X0_, X1_, t), lerp(Z0_, Z1_, t), 0.035, 0.035, ty, ty + 0.75, 'dark')
            for sx in (-1, 1):
                mb.revolve(cx + sx * (hx - 1.6), cz, [(0.22, ty), (0.1, ty + 0.9), (0.2, ty + 1.2), (0.0, ty + 2.4)], 6, SWROW, SWU('gold'))
    # ---- the Elizabeth St clock tower -----------------------------------------------------------------------------
    ez = fz(ELIZ_X) + 2.6
    tower(mb, ELIZ_X, ez, 3.2, H_MAIN, 30.0, 27.2 if lod == 0 else None, 6.0, lod, 'C')
    # ---- the main clock tower ---------------------------------------------------------------------------------
    cz_ = fz(CLOCK_X) + 3.2
    # tower base projects from the facade
    tower(mb, CLOCK_X, cz_, 4.4, 0.0 if lod == 0 else H_MAIN, 36.0, 33.0 if lod == 0 else None, 9.0, lod, 'C')
    # ---- the street awning, broken at the clock tower ----------------------------------------------------------------
    if lod == 0:
        edges = sorted([(p - BAYW * 1.25, p + BAYW * 1.25, 1.2) for p in PAVILIONS + [ELIZ_X]])
        x = xw + 0.3
        for (c0, c1, off) in edges + [(CLOCK_X - 4.4, CLOCK_X + 4.4, None), (xe, xe, None)]:
            if c0 - x > 3:
                awning(mb, x + 0.02, c0 - 0.02, 0.17)
            if off is not None and c1 > c0:
                awning(mb, max(c0, x), c1, off + 0.17)
            x = max(x, c1)
        awning(mb, xe + 0.02, -42.0, 0.17)
    # ---- the dome pavilion at Flinders and Swanston -----------------------------------------------------------
    ring = [(-71.0, 260.2), (-71.1, 262.7), (-67.3, 266.3), (-66.5, 280.3), (-22.5, 279.4), (-22.6, 270.2),
            (-26.5, 266.4), (-23.3, 263.2), (-36.2, 250.4), (-40.0, 249.0)]
    # clean: square off the small kinks
    ring = [(-71.0, fz(-71.0)), (-71.0, 280.3), (-22.5, 280.3), (-22.5, 263.2), (-23.3, 263.2), (-36.2, 250.4), (-40.0, fz(-40.0))]
    inside = (-45.0, 268.0)
    n = len(ring)
    for i in range(n):
        p0, p1 = ring[i], ring[(i + 1) % n]
        L = math.hypot(p1[0] - p0[0], p1[1] - p0[1])
        if L < 1.0:
            mb.wall(p0, p1, 0, H_MAIN, 'C', inside, 0, 9, variants=8)
            continue
        is_portal = abs(p0[0] + 23.3) < 0.01 and abs(p1[0] + 36.2) < 0.01
        is_front = p0[1] < 252.0 and p1[1] < 252.0  # Flinders St face
        is_swan = abs(p0[0] + 22.5) < 0.01 and abs(p1[0] + 22.5) < 0.01  # Swanston St face
        if is_portal:
            # one portal panel, the full 21 m
            if lod == 0:
                portal(mb, p0, p1, inside)
            else:
                mb.oriented_quad(p0, p1, 0, H_MAIN, 1536.5, 2047.5, 0, 714, inside)
            mb.oriented_quad(p0, p1, -SKIRT, 0.0, SWATCH['stone'][0] + 2, SWATCH['stone'][1] - 2, 1882, 2038, inside)
        elif is_front or is_swan:
            mb.wall(p0, p1, 0, H_MAIN, 'A', inside, 0, 21, bay=BAYW if lod == 0 else L, holes=[FLINDERS_DOOR] if lod == 0 and is_front and L > 20 else [])
            if lod == 0:
                if L > 6:
                    mb.relief(p0, p1, inside)
                for (y0, y1, o) in ((17.6, 18.7, 0.5), (6.8, 7.3, 0.3), (20.65, 21.05, 0.2)):
                    mb.proud(p0, p1, inside, 0.02, L - 0.02, y0, y1, o, 'cream')
        else:
            for (y0, y1) in ((0, 9), (9, 18)):
                west = lod == 0 and p0[0] == p1[0] == -71.0
                z0_, z1_, h0, h1 = PLATFORM_DOOR
                mb.wall(p0, p1, y0, y1, 'C', inside, 0, 9, variants=8, bay=BAYW if lod == 0 else L, holes=[(z0_ - p0[1], z1_ - p0[1], h0, h1)] if west else [])
            mb.oriented_quad(p0, p1, 18, H_MAIN, s0 + 2, s1 - 2, 1882, 2038, inside)
    # flat roof of the pavilion (dark), the drum sits on it
    mb.flat(ring, H_MAIN, sw_uv('dark'), up=True)
    dcx, dcz = DOME_C
    R = 10.5
    # square base under the drum: a cream-capped attic ring (octagon), 21 -> 23.5
    prof_attic = [(R + 1.6, H_MAIN), (R + 1.6, 23.5)]
    mb.revolve(dcx, dcz, prof_attic, 8, (ROWS['A'][0] + 30, ROWS['A'][0] + 30 + 2.5 * PX), (0, 1536), ang0=math.pi / 8)
    mb.flat([(dcx + (R + 1.6) * math.cos(math.pi / 8 + k * math.pi / 4), dcz + (R + 1.6) * math.sin(math.pi / 8 + k * math.pi / 4)) for k in range(8)], 23.5, sw_uv('cream'))
    # drum with arched windows (strip C, its upper storey), 23.5 -> 29.5
    nd = 16 if lod == 0 else 8
    mb.revolve(dcx, dcz, [(R, 23.5), (R, 30.5)], nd, (ROWS['C'][1] - 9.0 * PX, ROWS['C'][1] - 2.0 * PX), (0, 2048 if lod == 0 else 1024))
    # cornice ring
    mb.revolve(dcx, dcz, [(R, 30.5), (R + 0.6, 30.8), (R + 0.6, 31.4), (R, 31.6)], nd, (1882, 2038), (SWATCH['cream'][0] + 2, SWATCH['cream'][1] - 2))
    # the dome: a raised (slightly pointed) profile in copper with 32 ribs
    prof = []
    steps = 9 if lod == 0 else 4
    for i in range(steps + 1):
        t = i / steps
        ang = t * math.pi / 2
        r = R * math.cos(ang)
        y = 31.6 + 12.5 * math.sin(ang) ** 0.85
        prof.append((max(r, 1.5 if i == steps else r), y))
    prof[-1] = (1.5, prof[-1][1])
    mb.revolve(dcx, dcz, prof, 32 if lod == 0 else 12, ROWS['D'], (0, 2048))
    if lod == 0:
        for k in range(16):  # raised ribs, and round dormer windows low between every other pair
            a = 2 * math.pi * k / 16
            ca, sa = math.cos(a), math.sin(a)
            hw = 0.16
            for i in range(len(prof) - 1):
                (r0, h0), (r1, h1) = prof[i], prof[i + 1]
                q = lambda r, h, s_, o: (dcx + (r + o) * ca - sa * s_ * hw, h + o * 0.5, dcz + (r + o) * sa + ca * s_ * hw)
                u0, u1 = SWATCH['green']
                uv = [(4 , 1350), (20, 1350), (20, 1590), (4, 1590)]
                mb.face([q(r0, h0, -1, 0.16), q(r0, h0, 1, 0.16), q(r1, h1, 1, 0.16), q(r1, h1, -1, 0.16)], uv)
                mb._fix(lambda c, x=ca, z=sa: (x, -z, 0.4))
                for s_ in (-1, 1):
                    mb.face([q(r0, h0, s_, -0.1), q(r0, h0, s_, 0.16), q(r1, h1, s_, 0.16), q(r1, h1, s_, -0.1)], uv)
                    mb._fix(lambda c, x=-sa * s_, z=ca * s_: (x, -z, 0.0))
        for k in range(8):
            a = 2 * math.pi * (k + 0.25) / 8
            ca, sa = math.cos(a), math.sin(a)
            P_ = lambda s_, h, o: (dcx + (R + o) * ca - sa * s_, h, dcz + (R + o) * sa + ca * s_)
            yy, rr = 34.0, 0.75
            o_ = 0.12
            for (rad, off, sw) in ((rr + 0.28, o_, 'cream'), (rr, o_ + 0.08, 'glass')):
                t0, t1 = SWATCH[sw]
                ring_, uv_ = [], []
                for q_ in range(14):
                    b = 2 * math.pi * q_ / 14
                    ring_.append(P_(rad * math.cos(b), yy + rad * math.sin(b), off))
                    uv_.append(((t0 + t1) / 2 + 24 * math.cos(b), 1960 + 60 * math.sin(b)))
                mb.face(ring_, uv_)
                mb._fix(lambda c, x=ca, z=sa: (x, -z, 0.0))
            n_ = 14
            for q_ in range(n_):  # the frame's sides, back into the dome
                b0, b1 = 2 * math.pi * q_ / n_, 2 * math.pi * (q_ + 1) / n_
                R_ = rr + 0.28
                t0, t1 = SWATCH['cream']
                mb.face([P_(R_ * math.cos(b0), yy + R_ * math.sin(b0), o_), P_(R_ * math.cos(b1), yy + R_ * math.sin(b1), o_), P_(R_ * math.cos(b1), yy + R_ * math.sin(b1), -2.2), P_(R_ * math.cos(b0), yy + R_ * math.sin(b0), -2.2)], [(t0 + 4, 1890), (t1 - 4, 1890), (t1 - 4, 2030), (t0 + 4, 2030)])
                bm = (b0 + b1) / 2
                mb._fix(lambda c, d=(-sa * math.cos(bm), -ca * math.cos(bm), math.sin(bm)): d)
    ytop = prof[-1][1]
    # lantern: a small drum and cap
    if lod == 0:
        mb.revolve(dcx, dcz, [(1.5, ytop), (1.5, ytop + 2.4)], 8, (ROWS['C'][1] - 9.0 * PX, ROWS['C'][1] - 5.0 * PX), (0, 512))
        mb.revolve(dcx, dcz, [(1.9, ytop + 2.4), (1.2, ytop + 3.4), (0.0, ytop + 5.2)], 8, ROWS['D'], (0, 512))
        mb.revolve(dcx, dcz, [(0.1, ytop + 4.9), (0.1, ytop + 6.2), (0.4, ytop + 6.6), (0.1, ytop + 7.0), (0.0, ytop + 9.2)], 8, SWROW, SWU('gold'))
        # four small turrets around the drum's base, on the pavilion roof corners
        for k in range(4):
            a = k * math.pi / 2  # on the axes: two flank the corner portal, none stands in front of it
            tx, tz = dcx + (R + 3.4) * math.cos(a), dcz + (R + 3.4) * math.sin(a)
            mb.revolve(tx, tz, [(1.3, H_MAIN), (1.3, 26.0)], 8, (ROWS['B'][1] - 5 * PX, ROWS['B'][1]), (0, 256))
            mb.revolve(tx, tz, [(1.6, 26.0), (1.6, 26.5), (1.0, 27.8), (0.0, 29.6)], 8, ROWS['D'], (0, 256))
        # entrance steps in front of the corner portal: a landing level with the hall's floor and 17 treads down to the
        # footpath, which falls from 1.7 m under the model's base at the Flinders St end to 2.8 m at the Swanston St end
        # (js/flinders-concourse.js walks people up them, by the same numbers)
        q0, q1 = (-36.2, 250.4), (-23.3, 263.2)
        s0_, s1_, land, run, rise = STEPS
        for k in range(18):
            mb.proud(q0, q1, inside, s0_ - 0.3 + 0.012 * k, s1_ + 0.3 - 0.012 * k, -SKIRT + 0.05 * k, -0.02 - rise * k, land + run * k, 'stone', bottom=False)
            mb.proud(q0, q1, inside, s0_ + 0.02, s1_ - 0.02, -0.075 - rise * k, -0.055 - rise * k, land + run * k + 0.03, 'cream', top=False)
        for (a, b) in ((s0_ - 0.62, s0_), (s1_, s1_ + 0.62)):  # the low walls beside them, falling in three, with a coping
            for (o, h) in ((2.42, 0.55), (4.4, -0.45), (6.38, -1.42)):
                j = 0.01 * o
                mb.proud(q0, q1, inside, a + j, b - j, -SKIRT + 0.3 + j, h, o, 'stone', bottom=False)
                mb.proud(q0, q1, inside, a - 0.05 + j, b + 0.05 - j, h, h + 0.12, o + 0.05, 'cream')
    return mb


def main():
    for ob in list(bpy.data.objects):
        bpy.data.objects.remove(ob)
    mat = material()
    m0, m1 = build(0), build(1)
    if check_coplanar(m0, 'LOD0') + check_coplanar(m1, 'LOD1') and '--force' not in argv:
        sys.exit('coplanar faces would flicker: fix them first (or pass --force)')
    o0, o1 = m0.to_object('FSS_LOD0', mat), m1.to_object('FSS_LOD1', mat)
    for o in (o0, o1):
        print(o.name, 'verts', len(o.data.vertices), 'tris', sum(len(p.vertices) - 2 for p in o.data.polygons))
    bpy.ops.export_scene.gltf(filepath=OUT, export_format='GLB', export_yup=True, export_apply=False,
                              export_image_format='JPEG', export_jpeg_quality=86, export_normals=True,
                              export_materials='EXPORT')
    print('exported', OUT)


main()
