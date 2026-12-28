"""Callum's clothes and boots for tools/ara/callum_hq.py, painted on the outfit he had (same cut, colours and UVs): the navy shirt's
weave, seams, placket, buttons and collar thickness, the jeans' twill, stitching, pockets and wear, and the boots' scuffs."""
import numpy as np
from scipy.ndimage import binary_dilation, distance_transform_edt, label
from scipy.spatial import cKDTree
from callum_glb import arr, decimate, dist_to, islands, mix_normals, normal_map, polyline, raster, smooth, vnoise
from callum_head import occlusion


def lum(a):
    return a @ np.array([.3, .59, .11], a.dtype)


def seams(tri, hit, lab, N):
    """For each texel: how far (texels) it is inside its UV island, and how far along its edge"""
    isl = np.where(hit, lab[tri], -1)
    edge = (isl != np.roll(isl, 1, 0)) | (isl != np.roll(isl, 1, 1))
    d, i = distance_transform_edt(~edge, return_indices=True)
    return d * 2048 / N, (i[0] + i[1]) * 2048 / N, isl


def outfit(g, N, rng, what=('shirt', 'jeans')):
    part = g.parts['Outfit']
    ao = occlusion(part['at']['POSITION'], part['at']['NORMAL'], part['idx'], rng)
    used = decimate(part, 13200)
    ao = ao[used]
    at, T = part['at'], part['idx']
    P, Nr = at['POSITION'], at['NORMAL']
    A, tri, hit = raster(at['TEXCOORD_0'], T, [P, Nr, ao], N)
    p, n, AO = A[..., :3].copy(), A[..., 3:6], A[..., 6]
    a = arr(g.images[10], size=N).copy()
    nm = arr(g.images[11], size=N).copy()
    x, y, z = p[..., 0], p[..., 1], p[..., 2]
    ax = np.abs(x)
    # which island is shirt and which jeans: by height
    lab = islands(T, len(P))
    mid = np.array([np.median(P[np.unique(T[lab == k]), 1]) for k in range(lab.max() + 1)])
    top = np.array([P[np.unique(T[lab == k]), 1].max() for k in range(lab.max() + 1)])
    is_jeans = (mid < .99) & (top < 1.12)
    jeans = is_jeans[lab[tri]]
    d_edge, along, isl = seams(tri, hit, lab, N)
    shirt = ~jeans
    belt = jeans & (y > .985) & (lum(a) < .16)
    jeans &= ~belt
    k2 = 2048 / N
    ii, jj = np.mgrid[0:N, 0:N] * k2
    h = np.zeros((N, N), np.float32)  # height, in texels of 2048
    rough_dark = np.zeros((N, N), np.float32)

    def stitch(mask, dist, pos, colour, width=1.1, dash=9.0, strength=.85):
        nonlocal a, h
        k = np.exp(-((dist) / width) ** 2) * (np.mod(pos, dash) < dash * .68) * mask
        a = a * (1 - (k * strength)[..., None]) + np.array(colour) * (k * strength)[..., None]
        h += k * .9

    def line3(pts, mask, colour=None, width=.0012, depth=1.6, shade=.18, double=0.0, dashcol=None):
        """A seam drawn on the body: a groove, and stitching beside it"""
        nonlocal a, h
        l = polyline(pts)
        d = dist_to(p, l, .03)
        d = np.where(mask, d, 1)
        a *= 1 - (np.exp(-(d / width) ** 2) * shade)[..., None]
        h -= np.exp(-(d / (width * 1.3)) ** 2) * depth
        h += np.exp(-((d - width * 2.2) / (width * 1.2)) ** 2) * depth * .6
        if dashcol is not None:
            for off in (width * 2.0,) + ((width * 4.2,) if double else ()):
                k = np.exp(-((d - off) / .00065) ** 2) * (np.mod((p[..., 0] + p[..., 1] * 1.3 + p[..., 2] * .7), .0062) < .0044)
                a = a * (1 - (k * .8)[..., None]) + np.array(dashcol) * (k * .8)[..., None]
                h += k * .7

    def surf(pts, back=False, mask=None):
        """(x, y) guide points put on the front (or back) of the cloth"""
        out = []
        for cx, cy in pts:
            d = (P[:, 0] - cx) ** 2 + (P[:, 1] - cy) ** 2
            near = P[d < d.min() + 1.5e-4]
            out.append((cx, cy, near[:, 2].min() if back else near[:, 2].max()))
        return np.array(out)

    buttons = []
    if 'shirt' in what:
        S = shirt & hit
        base = np.median(a[S & (y > 1.1) & (lum(a) < .5)], 0)
        navy = base * np.array([.86, .90, .97])
        # the cloth's own marks softened, the colour deepened to navy
        l = lum(a)
        rel = np.clip(l / lum(base), .55, 1.5) ** .8
        a = np.where(S[..., None], navy * rel[..., None], a)
        weave = (np.sin(ii * np.pi / 2.1) * np.sin(jj * np.pi / 2.1)) * .7 + rng.normal(0, .55, (N, N))
        a *= 1 + (S * (weave * .055 + vnoise(p, .004, 31) * .035 + vnoise(p, .05, 32) * .05))[..., None]
        h += S * weave * .34
        # creases: the elbows, the waist where it tucks in, the armpits
        warp = vnoise(p, .035, 33) * .018 + vnoise(p, .012, 34) * .006
        side = np.sign(x)
        elbow = np.exp(-((ax - .365) ** 2 + (y - 1.205) ** 2) / .0035)
        sleeve_t = (ax - .365) * .66 - (y - 1.205) * .75  # metres along the arm
        waist = smooth(1.17, 1.07, y) * (ax < .2)
        fold = S * (elbow * np.sin((sleeve_t + warp) * 2 * np.pi / .030) * 2.0 + waist * np.sin((y + warp * .8 + ax * .10) * 2 * np.pi / .045) * .55)
        h += fold * 2.4 * N / 2048
        a *= 1 + (fold * .018)[..., None]
        # seams: round every panel, and the shoulder line
        stitch(S, d_edge - 7, along, navy * 1.22, width=1.0, strength=.45)
        h -= S * np.exp(-((d_edge - 2.5) / 2.0) ** 2) * 1.6
        a *= 1 - (S * np.exp(-((d_edge - 2.5) / 2.0) ** 2) * .16)[..., None]
        # the buttons it had (pale spots down the front), and the band they sit on
        front = S & (ax < .045) & (y > 1.03) & (y < 1.40) & (z > .06) & (n[..., 2] > .5)
        spots, count = label(front & (lum(arr(g.images[10], size=N)) > lum(base) + .09))
        for i in range(1, count + 1):
            m = spots == i
            if m.sum() > 14 * (N / 2048) ** 2:
                buttons.append(np.median(p[m], 0))
        merged = []
        for b in sorted(buttons, key=lambda b: -b[1]):
            if not merged or merged[-1][1] - b[1] > .05:
                merged.append(b)
        buttons = merged
        if len(buttons) > 1:
            bx = np.polyfit([b[1] for b in buttons], [b[0] for b in buttons], 1)
            off = x - np.polyval(bx, y)
            band = S & (z > .04) & (y > 1.0) & (y < 1.385)
            for e in (-.0155, .0155):
                d = np.abs(off - e)
                k = np.where(band, np.exp(-(d / .0011) ** 2), 0)
                a *= 1 - (k * .25)[..., None]
                h -= k * 2.4
                k = np.where(band, np.exp(-((np.abs(off) - .0125) / .0007) ** 2) * (np.mod(y, .0065) < .0046), 0)
                a = a * (1 - (k * .5)[..., None]) + navy * 1.22 * (k * .5)[..., None]
            h += np.where(band & (np.abs(off) < .0155), 1.4, 0)
            for b in buttons:  # the hole's shade round each
                d = np.linalg.norm(p - b, axis=-1)
                a *= 1 - (np.where(S, np.exp(-((d - .0068) / .0022) ** 2), 0) * .35)[..., None]
        # cuffs
        cuff = S & (ax > .44) & (y < 1.16)
        if cuff.any():
            hand = g.bone['LeftHand']
            fore = hand - g.bone['LeftForeArm']
            fore = fore / np.linalg.norm(fore)
            t = (np.stack([ax, y, z], -1) - hand) @ fore
            end = np.percentile(t[cuff], 99.3)
            k = np.where(cuff, np.exp(-((t - (end - .052)) / .0016) ** 2), 0)
            a *= 1 - (k * .35)[..., None]
            h -= k * 3
            for off in (end - .046, end - .008):
                k = np.where(cuff, np.exp(-((t - off) / .0007) ** 2), 0)
                a = a * (1 - (k * .5)[..., None]) + navy * 1.22 * (k * .5)[..., None]
            h += np.where(cuff & (t > end - .052), 1.2, 0)

    if 'jeans' in what:
        J = jeans & hit
        denim = a.copy()
        # pale blots in the old texture above the ankles (they read as holes): back to denim
        blot = binary_dilation(J & (y < .25) & (lum(a) > .40), iterations=max(1, N // 512)) & J
        denim[blot] = np.median(a[J & (y > .15) & (y < .3)], 0)
        twill = np.sin((jj + ii * .9) * 2 * np.pi / 5.2 + vnoise(p, .01, 41) * 2)
        slub = vnoise(p * np.array([1, .08, 1]), .0022, 42)
        a = np.where(J[..., None], denim * (1 + (twill * .065 + slub * .08 + rng.normal(0, .045, (N, N)) + vnoise(p, .03, 43) * .07))[..., None], a)
        h += J * (twill * .55 + slub * .25)
        front = smooth(.1, .6, n[..., 2])
        back = smooth(.1, .6, -n[..., 2])
        legx = np.abs(ax - np.interp(y, [.07, .516, .933], [.19, .15, .09]))
        wear = (front * np.exp(-((y - .72) / .11) ** 2 - (legx / .045) ** 2) * .75 + front * np.exp(-((y - .505) / .045) ** 2 - (legx / .05) ** 2)
                + back * np.exp(-((y - .86) / .05) ** 2 - ((ax - .075) / .05) ** 2) * .8 + np.exp(-((y - .50) / .05) ** 2 - (legx / .055) ** 2) * back * .2)
        wear = np.clip(wear * (.75 + .5 * vnoise(p, .012, 44) + .25 * vnoise(p * np.array([1, .2, 1]), .004, 45)), 0, 1) * J
        pale = np.array([.46, .52, .60])
        a = a * (1 - (wear * .42)[..., None]) + pale * (wear * .42)[..., None]
        # whiskers at the hips, honeycombs behind the knees, stacking at the ankles
        v = np.clip((ax - .02) / .13, 0, 1)
        wh = np.where(J & (n[..., 2] > .3), np.clip(np.sin((y - (.855 - (ax - .02) * .5 * -1) + vnoise(p, .02, 46) * .008) * 2 * np.pi / .030), 0, 1) ** 4, 0)
        wh = wh * np.exp(-((y - .87) / .05) ** 2) * np.sin(v * np.pi)
        a = a * (1 - (wh * .22)[..., None]) + pale * (wh * .22)[..., None]
        h += wh * 4 * N / 2048
        knee = back * np.exp(-((y - .515) / .05) ** 2) * J
        stack = smooth(.27, .15, y) * J
        warp = vnoise(p, .03, 47) * .022 + vnoise(p, .01, 48) * .006
        fold = (knee * np.sin((y + warp + x * .2) * 2 * np.pi / .028) * 2.4 + stack * np.sin((y + warp) * 2 * np.pi / .040) * .8)
        h += fold * 2.2 * N / 2048
        a *= 1 + (fold * .03)[..., None]
        gold = (.53, .38, .19)
        # seams: down every panel edge, double stitched in tobacco thread
        k = np.exp(-((d_edge - 3) / 2.2) ** 2) * J
        a *= 1 - (k * .22)[..., None]
        h -= k * 2
        stitch(J, d_edge - 8, along, gold, width=1.15, strength=.7)
        stitch(J, d_edge - 14, along, gold, width=1.0, strength=.5)
        a = a * (1 - (np.exp(-((d_edge - 3.5) / 3.5) ** 2) * J * .12 * (.5 + .5 * np.sin(along / 9)))[..., None])
        for s in (1, -1):
            line3(surf([(s * .152, .945), (s * .135, .905), (s * .10, .882), (s * .062, .895), (s * .055, .985)]), J & (n[..., 2] > .2), dashcol=gold, double=1)
            line3(surf([(s * .028, .925), (s * .135, .935)], back=True), J & (n[..., 2] < -.2), dashcol=gold)  # the yoke
            line3(surf([(s * .040, .900), (s * .045, .810), (s * .085, .785), (s * .128, .815), (s * .135, .905), (s * .040, .900)], back=True),
                  J & (n[..., 2] < -.3), dashcol=gold, double=1)
        line3(surf([(.022, .99), (.022, .87), (.012, .845), (0, .835)]), J & (n[..., 2] > .2), dashcol=gold, double=1)
        # hems: turned up, frayed pale and grubby
        hem = J * smooth(.125, .105, y)
        a = a * (1 - (hem * np.clip(vnoise(p, .005, 49) * .5 + .25, 0, 1))[..., None] * .35) + np.array([.30, .28, .25]) * (hem * np.clip(vnoise(p, .005, 49) * .5 + .25, 0, 1) * .35)[..., None]
        k = np.where(J, np.exp(-((y - .112) / .002) ** 2), 0)
        h -= k * 3
        a *= 1 - (k * .3)[..., None]
        # belt: grain and an edge
        a *= 1 + (belt * (vnoise(p, .002, 50) * .18))[..., None]

    a *= np.where(hit, 1 - (1 - AO) * .6, 1)[..., None]
    nm = mix_normals(nm, normal_map(h, .55 * N / 2048 * 2))
    bleed = distance_transform_edt(~hit, return_distances=False, return_indices=True)
    a, nm = a[bleed[0], bleed[1]], nm[bleed[0], bleed[1]]
    a, button_uv = horn_patch(a, hit, N)
    rim(part)
    if buttons:
        add_buttons(part, buttons, button_uv, g)
    return np.clip(a, 0, 1), nm, len(buttons)


def horn_patch(a, hit, N):
    """A spot of the sheet no panel uses, painted as the buttons' dark horn"""
    s = max(6, N // 160)
    free = ~binary_dilation(hit, iterations=2)
    for r in range(0, N - s, s):
        for c in range(0, N - s, s):
            if free[r:r + s, c:c + s].all():
                a[r:r + s, c:c + s] = np.array([.11, .12, .15])
                return a, ((c + s / 2) / N, (r + s / 2) / N)
    raise SystemExit('no free texels for the buttons')


def rim(part, depth=.0035):
    """Thickness: every open edge of the cloth (collar, cuffs, hems, the open neck) turns in"""
    at, T = part['at'], part['idx']
    P = at['POSITION']
    _, w = np.unique(np.round(P, 4), axis=0, return_inverse=True)
    w = w.ravel()
    E = np.concatenate([T[:, [0, 1]], T[:, [1, 2]], T[:, [2, 0]]])
    key = np.sort(w[E], 1)
    _, inv, count = np.unique(key, axis=0, return_inverse=True, return_counts=True)
    open_ = E[count[inv.ravel()] == 1]
    verts = np.unique(open_)
    new = {v: len(P) + i for i, v in enumerate(verts)}
    for k, v in at.items():
        extra = v[verts].copy()
        if k == 'POSITION':
            extra = extra - at['NORMAL'][verts] * depth
        at[k] = np.concatenate([v, extra])
    quads = []
    for a, b in open_:
        quads += [(b, a, new[a]), (b, new[a], new[b])]
    part['idx'] = np.concatenate([T, np.array(quads)])


def add_buttons(part, centres, uv, g):
    at = part['at']
    P, Nr = at['POSITION'], at['NORMAL']
    tree = cKDTree(P)
    add = {k: [] for k in at}
    faces = []
    count = len(P)
    rings = [(.0058, .0008), (.0050, .0024), (.0026, .0026), (0, .0017)]
    for c in centres:
        _, i = tree.query(c)
        n = Nr[tree.query(c, 6)[1]].mean(0)
        n /= np.linalg.norm(n)
        u = np.cross([0, 1, 0], n)
        u /= np.linalg.norm(u)
        v = np.cross(n, u)
        S = 9
        verts, norms = [], []
        for r, lift in rings[:-1]:
            for j in range(S):
                t = 2 * np.pi * j / S
                out = u * np.cos(t) + v * np.sin(t)
                verts.append(c + out * r + n * lift)
                nn = n + out * (1.4 if r > .005 else .5 if r > .004 else 0)
                norms.append(nn / np.linalg.norm(nn))
        verts.append(c + n * rings[-1][1])
        norms.append(n)
        for row in range(len(rings) - 2):
            for j in range(S):
                a, b = count + row * S + j, count + row * S + (j + 1) % S
                faces += [(a, b, b + S), (a, b + S, a + S)]
        for j in range(S):
            faces.append((count + 2 * S + j, count + 2 * S + (j + 1) % S, count + 3 * S))
        m = len(verts)
        add['POSITION'].append(np.array(verts))
        add['NORMAL'].append(np.array(norms))
        add['TEXCOORD_0'].append(np.tile(uv, (m, 1)))
        for k in ('JOINTS_0', 'WEIGHTS_0'):
            add[k].append(np.tile(at[k][i], (m, 1)))
        count += m
    for k in at:
        at[k] = np.concatenate([at[k]] + [np.asarray(x, at[k].dtype) for x in add[k]])
    part['idx'] = np.concatenate([part['idx'], np.array(faces)])


def boots(g, N, rng):
    """His brown boots, worn in: creases over the toes, scuffs, road dust, a dark rubber sole. The ankle lining inside them
    is darkened and drawn in, where its pale side showed through the jeans"""
    part = g.parts['Shoes']
    at, T = part['at'], part['idx']
    U, P = at['TEXCOORD_0'], at['POSITION']
    lab = islands(T, len(P))
    for k in range(lab.max() + 1):
        v = np.unique(T[lab == k])
        if P[v, 1].max() > .15:  # the lining
            mid = P[v].mean(0)
            high = np.clip((P[v, 1] - .06) / .09, 0, 1)
            for c in (0, 2):
                P[v, c] += (mid[c] - P[v, c]) * .22 * high
    ao = occlusion(P, at['NORMAL'], T, rng)
    A, tri, hit = raster(U, T, [P, at['NORMAL'], ao], N)
    p, n, AO = A[..., :3], A[..., 3:6], A[..., 6]
    a = arr(g.images[8], size=N).copy()
    nm = arr(g.images[9], size=N).copy()
    x, y, z = p[..., 0], p[..., 1], p[..., 2]
    lining_islands = np.isin(lab[tri], np.unique(lab[P[T, 1].max(1) > .15])) & hit
    leather = hit & ~lining_islands
    a = np.where(leather[..., None], a * np.array([.74, .70, .68]) * (1 + (vnoise(p, .02, 70) * .10 + vnoise(p, .005, 71) * .08)[..., None]), a)
    grain = vnoise(p, .0014, 72)
    h = leather * grain * .00006
    flex = np.exp(-((z - .105 + vnoise(p, .015, 73) * .008) / .020) ** 2) * smooth(.2, .7, n[..., 1]) * leather
    crease = flex * np.clip(np.sin((z + vnoise(p, .012, 74) * .006) * 2 * np.pi / .011), 0, 1) ** 3
    h -= crease * .0012
    a *= 1 - (crease * .22)[..., None]
    toe = smooth(.14, .19, z) * leather
    scuff = np.clip(smooth(.05, .65, vnoise(p, .007, 75)) * (toe + .35 * smooth(.055, .03, y)) + smooth(.55, .8, vnoise(p * np.array([1, 4, .5]), .004, 76)) * .7, 0, 1) * leather
    a = a * (1 - (scuff * .30)[..., None]) + np.array([.60, .45, .31]) * (scuff * .30)[..., None]
    sole = smooth(.024, .016, y) * leather
    a = a * (1 - (sole * .7)[..., None]) + np.array([.12, .10, .09]) * (sole * .7)[..., None]
    welt = np.exp(-((y - .025) / .0018) ** 2) * leather
    h -= welt * .0010
    stitch_ = np.exp(-((y - .029) / .0010) ** 2) * (np.mod(x * 1.3 + z, .007) < .0045) * leather
    a = a * (1 - (stitch_ * .7)[..., None]) + np.array([.60, .47, .28]) * (stitch_ * .7)[..., None]
    dust = smooth(.055, .012, y) * np.clip(.4 + vnoise(p, .008, 77), 0, 1) * leather
    a = a * (1 - (dust * .35)[..., None]) + np.array([.36, .32, .27]) * (dust * .35)[..., None]
    a = np.where(lining_islands[..., None], np.array([.07, .075, .09]) * (1 + (vnoise(p, .003, 78) * .2)[..., None]), a)
    a *= 1 - (1 - AO)[..., None] * .5
    px = np.median(np.linalg.norm(np.diff(p[::4, ::4], axis=1), axis=-1)[hit[::4, ::4][:, 1:]]) / 4
    nm = mix_normals(nm, normal_map(h, 1.0 / max(px, 1e-4)))
    bleed = distance_transform_edt(~hit, return_distances=False, return_indices=True)
    return np.clip(a[bleed[0], bleed[1]], 0, 1), nm[bleed[0], bleed[1]]


def tuck_skin(g, under=.004):
    """The chest skin that lies under the shirt's neckline, held a few millimetres below the cloth, so none of it shows
    through as pale specks"""
    sk, o = g.parts['Skin']['at'], g.parts['Outfit']
    P, N = sk['POSITION'], sk['NORMAL']
    Q = o['at']['POSITION'][o['idx']]
    Q = Q[(Q[..., 1].max(1) > 1.30) & (np.abs(Q[..., 0]).min(1) < .17)]
    a, e1, e2 = Q[:, 0], Q[:, 1] - Q[:, 0], Q[:, 2] - Q[:, 0]
    moved = 0
    for i in np.nonzero((P[:, 1] < 1.50) & (P[:, 1] > 1.30) & (np.abs(P[:, 0]) < .17))[0]:
        d = N[i] / np.linalg.norm(N[i])
        h = np.cross(d, e2)
        det = (e1 * h).sum(1)
        ok = np.abs(det) > 1e-12
        f = 1 / np.where(ok, det, 1)
        s = P[i] - a
        u = f * (s * h).sum(1)
        q = np.cross(s, e1)
        v = f * (q @ d)
        t = f * (e2 * q).sum(1)
        hit = ok & (u > -.03) & (v > -.03) & (u + v < 1.03) & (t > -.012) & (t < under)  # cloth too close above, or below
        if hit.any():
            P[i] += d * (t[hit].min() - under)
            moved += 1
    return moved
