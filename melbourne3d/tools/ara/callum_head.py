"""Callum's head for tools/ara/callum_hq.py: skin (colour, normal, roughness), hair (a painted under-layer and strand cards),
eyes and brows. Every mask and wrinkle is placed in metres on the head itself, so it follows the face, not the texture sheet.
Coordinates: y up, +z the way he faces; eyes at (+-0.029, 1.632, 0.128), mouth y 1.5575."""
import numpy as np
from PIL import Image, ImageDraw
from scipy.spatial import cKDTree
from callum_glb import (arr, dist_to, image, mix_normals, normal_map, polyline, raster, repack, sample, smooth, surface, thin, vnoise)

HAIR = np.array([.108, .080, .060])
C = np.array([0., 1.645, .045])  # the middle of the skull


def hairline(x, z):
    """The height of the hairline at each spot round the head: by bearing across the forehead and round the nape, and by how
    far forward along the sides (temple, sideburn, over the ear, down behind it)"""
    th = np.degrees(np.arctan2(np.abs(x), z - C[2]))
    round_ = np.interp(th, [0, 18, 34, 46, 60, 110, 130, 150, 180], [1.6845, 1.6870, 1.6955, 1.6920, 1.6790, 1.6200, 1.5930, 1.5820, 1.5760])
    side = np.interp(z, [-.040, -.012, .006, .018, .030, .050, .060, .067, .076, .083, .090, .098, .110],
                     [1.586, 1.596, 1.616, 1.634, 1.638, 1.638, 1.630, 1.612, 1.614, 1.634, 1.660, 1.678, 1.690])
    k = smooth(.048, .062, np.abs(x)) * smooth(-.040, -.020, z) * (1 - smooth(.095, .105, z))
    return round_ * (1 - k) + side * k


def above_hair(P):
    """Metres above the hairline (negative below it); the ears are never hair"""
    d = P[..., 1] - hairline(P[..., 0], P[..., 2])
    ear = (np.abs(P[..., 0]) > .0745) & (P[..., 1] < 1.645) & (P[..., 2] > .010) & (P[..., 2] < .064)
    return np.where(ear, -.02, d)


def sown(P, depth=.011):
    """How far inside the hairline each spot starts to grow (metres, 0..depth): in streaks, so the edge thins out into
    separate short hairs instead of ending on a line"""
    n = vnoise(P * np.array([1, .3, 1]), .0011, 40) * .7 + vnoise(P, .0022, 41) * .5
    return depth * smooth(-.42, .42, n)


def ragged(P):
    """The hairline as it grows: uneven at two sizes"""
    return above_hair(P) + vnoise(P, .0065, 15) * .0022 + vnoise(P, .0021, 16) * .0016


def skin(g, N, rng, low=False):
    part = g.parts['Skin']
    old = repack(part)
    at, T = part['at'], part['idx']
    P, U = at['POSITION'], at['TEXCOORD_0']
    A, _, hit = raster(U, T, [P, at['NORMAL'], old], N)
    p, n, ouv = A[..., :3], A[..., 3:6], A[..., 6:8]
    n = n / np.maximum(np.linalg.norm(n, axis=-1, keepdims=True), 1e-9)
    x, y, z = p[..., 0], p[..., 1], p[..., 2]
    ax = np.abs(x)
    head = smooth(1.40, 1.47, y)
    hand = (y < 1.2).astype(np.float32)
    px = np.median(np.linalg.norm(np.diff(p[::4, ::4], axis=1), axis=-1)[hit[::4, ::4][:, 1:]]) / 4  # metres a texel covers

    # ---- the base: MakeHuman's middle-aged skin (CC0), brought to the tone the game's Callum had
    base = sample(g.mid_skin, ouv)
    was = sample(arr(g.images[0]), ouv)
    ref = hit & (np.abs(y - 1.672) < .012) & (ax < .035) & (z > .11)
    tone = (np.median(was[ref], 0) / np.median(base[ref], 0)) ** .7
    a = base * tone * np.array([.985, .955, .93])  # a bit of sun
    lum = base.mean(-1)

    # ---- colour zones: blood in the nose, cheeks, ears, knuckles; yellow forehead; shadow round the eyes
    g2 = lambda cx, cy, sx, sy: np.exp(-(((ax - cx) / sx) ** 2 + ((y - cy) / sy) ** 2))
    front = smooth(.04, .09, z)
    flush = np.clip(g2(.042, 1.594, .020, .018) * front * .8 + g2(0, 1.592, .014, .014) * smooth(.14, .165, z) + smooth(.070, .078, ax) * (np.abs(y - 1.625) < .045), 0, 1)
    a *= 1 - flush[..., None] * np.array([.015, .12, .11])
    a *= 1 + (g2(0, 1.680, .05, .022) * front * .5)[..., None] * np.array([.0, .005, -.06])
    under = g2(.031, 1.6195, .016, .0055) * front
    a *= 1 - under[..., None] * np.array([.10, .14, .08])
    blotch = vnoise(p, .009, 1) * .6 + vnoise(p, .0035, 2) * .4
    red = vnoise(p, .0045, 3)
    a *= 1 + (blotch * .045)[..., None] * np.array([.7, 1.0, 1.0])
    a *= 1 - (smooth(.25, .8, red) * .07 * (.4 + flush + hand * .5))[..., None] * np.array([.1, 1, .8])
    spots = smooth(.62, .80, vnoise(p, .0016, 4)) * smooth(.1, .6, vnoise(p, .015, 5))
    a *= 1 - (spots * .20)[..., None] * np.array([.6, 1, 1.2])

    # ---- pores (3D, so no seams) and creases, as colour and as height in metres
    pore = smooth(.25, .75, vnoise(p, .00085, 6))
    grain = vnoise(p, .0019, 7)
    nose = g2(0, 1.595, .022, .022) * smooth(.12, .15, z)
    h = -pore * (.000055 + .00006 * nose) * (.5 + .5 * head) + grain * .00004 + vnoise(p, .005, 8) * .00008
    a *= 1 - (pore * (.03 + .05 * nose))[..., None] * np.array([.7, 1, 1])
    h += (lum - sample(arr(image(np.repeat(sample(g.mid_skin, ouv).mean(-1)[..., None], 3, -1)).resize((N // 8, N // 8), Image.BOX).resize((N, N), Image.BICUBIC)), np.stack(np.meshgrid((np.arange(N) + .5) / N, (np.arange(N) + .5) / N), -1)).mean(-1)) * .0004 * hit
    wob = np.stack([vnoise(p, .012, 9), vnoise(p, .012, 10), vnoise(p, .012, 11)], -1) * .0016
    q = p + wob
    crease = np.zeros_like(y)

    def line(pts, width, depth, both=True, fade=True):
        nonlocal crease
        for side in ((1, -1) if both else (1,)):
            l = polyline(np.array(pts) * np.array([side, 1, 1]))
            d = dist_to(q, l, width * 4)
            k = np.exp(-(d / width) ** 2)
            if fade:  # thin out at the ends
                k *= smooth(0, .006, np.minimum(np.linalg.norm(q - l[0], axis=-1), np.linalg.norm(q - l[-1], axis=-1)))
            crease = np.maximum(crease, k * depth)

    def on_face(pts):  # put a guide line's points on the skin (its z from the nearest front vertex)
        fv = P[(P[:, 2] > .05) & (P[:, 1] > 1.48)]
        out = []
        for cx, cy in pts:
            d = (fv[:, 0] - cx) ** 2 + (fv[:, 1] - cy) ** 2
            out.append((cx, cy, fv[d < d.min() + 2e-5][:, 2].max()))
        return out
    for yy, k, w in ((1.6665, .55, .045), (1.6780, .8, .050), (1.6890, .5, .038)):  # forehead
        line(on_face([(s, yy + .002 * (s / .04) ** 2 - .0022) for s in np.linspace(-w, w, 9)]), .0007, k, both=False)
    line(on_face([(.006, 1.648), (.0075, 1.658), (.0085, 1.667)]), .0008, .65)  # between the brows
    for dy, ang in ((.004, .35), (-.0005, -.05), (-.005, -.45)):  # crow's feet
        line(on_face([(.049, 1.631 + dy), (.056, 1.631 + dy + .004 * ang), (.063, 1.631 + dy + .010 * ang)]), .0006, .65)
    line(on_face([(.0195, 1.590), (.027, 1.578), (.032, 1.566), (.0325, 1.553)]), .0014, .85)  # nose to mouth
    line(on_face([(.016, 1.6225), (.028, 1.6185), (.043, 1.622)]), .0009, .55)  # under the eyes
    line(on_face([(.029, 1.552), (.031, 1.545), (.031, 1.537)]), .0012, .45)  # the mouth's corners
    h -= crease * .00045
    a *= 1 - (crease * .13)[..., None] * np.array([.6, 1, 1])

    # ---- lips
    lips = smooth(1.15, .80, np.hypot(x / .0262, (y - 1.5575) / .0092)) * smooth(.12, .13, z)
    fold = vnoise(p * np.array([1, .12, .3]), .0011, 12)
    a = a * (1 - lips[..., None] * .45) + np.array([.62, .36, .32]) * lips[..., None] * .45
    a *= 1 + (lips * fold * .10)[..., None]
    h += lips * fold * .00012
    part_line = np.exp(-((y - 1.5575) / .0010) ** 2) * smooth(.028, .020, ax) * smooth(.125, .133, z)
    a *= 1 - (part_line * .30)[..., None]

    # ---- four days of stubble: the blue-grey under the skin, then every hair
    jit = vnoise(p, .006, 13) * .0035
    line_y = 1.564 + .048 * smooth(.040, .074, ax)  # from the sideburns down to the mouth's corners
    beard = smooth(.010, -.012, y - line_y + jit) * smooth(1.486, 1.515, y + jit) * smooth(.012, .040, z)
    tache = smooth(.034, .022, ax) * smooth(1.5845, 1.5750, y + jit * .3) * smooth(1.562, 1.567, y) * smooth(.12, .13, z) * (1 - .5 * smooth(.004, .0015, ax))
    sole = smooth(.014, .006, ax) * smooth(1.548, 1.543, y) * smooth(1.534, 1.540, y) * smooth(.12, .13, z)
    mask = np.clip(np.maximum(np.maximum(beard, tache), sole) - lips * 2, 0, 1) * hit * head
    shadow, weight = (np.array([.44, .31, .24]), .20) if low else (np.array([.34, .30, .29]), .40)
    a = a * (1 - (mask * weight)[..., None]) + shadow * (mask * weight)[..., None]
    fv = T[(P[T, 1].max(1) > 1.47) & (P[T, 1].min(1) < 1.63) & (P[T, 2].max(1) > .01)]
    roots, tris, B = surface(P, fv, 150000, rng)
    keep = thin(roots, .0008, rng)
    roots = roots[keep]
    nr = (at['NORMAL'][fv[tris]] * B[..., None]).sum(1)[keep]
    ry, rax = roots[:, 1], np.abs(roots[:, 0])
    rjit = vnoise(roots, .006, 13) * .0035
    rl = 1.564 + .048 * smooth(.040, .074, rax)
    dens = np.maximum(smooth(.008, -.010, ry - rl + rjit) * smooth(1.488, 1.515, ry + rjit) * smooth(.012, .040, roots[:, 2]),
                      smooth(.033, .022, rax) * smooth(1.5845, 1.575, ry) * smooth(1.562, 1.567, ry) * smooth(.12, .13, roots[:, 2]))
    dens = np.maximum(dens, smooth(.014, .006, rax) * smooth(1.548, 1.543, ry) * smooth(1.534, 1.540, ry) * smooth(.12, .13, roots[:, 2]))
    lipk = smooth(1.3, .95, np.hypot(roots[:, 0] / .0262, (ry - 1.5575) / .0092)) * (roots[:, 2] > .12)
    keep = rng.random(len(roots)) < dens * (1 - lipk)
    roots, nr = roots[keep], nr[keep]
    down = np.array([0, -1., .1]) + rng.normal(0, .35, (len(roots), 3))
    down -= nr * (down * nr).sum(1, keepdims=True)
    down /= np.linalg.norm(down, axis=1, keepdims=True)
    length = rng.uniform(.0004, .0016, len(roots))
    grey = rng.random(len(roots)) < .06
    for colour, sel, k in ((np.array([.27, .17, .11]) if low else np.array([.14, .10, .08]), ~grey, .34 if low else .50), (np.array([.50, .46, .43]), grey, .20 if low else .45)):
        pts = np.concatenate([roots[sel] + down[sel] * (length[sel] * t)[:, None] for t in (0, .25, .5, .75, 1)])
        d = dist_to(p, pts, .0012)
        ink = smooth(.00036, .00006, d) * k * (.6 + .4 * smooth(0, .4, mask))
        a = a * (1 - ink[..., None]) + colour * ink[..., None]
        h += ink * .00007

    # ---- brows painted under the brow cards, the lash line, inside the nostrils and ears
    for side in (1, -1):
        brow = polyline(np.array(on_face([(.010, 1.6395), (.022, 1.6432), (.037, 1.6445), (.052, 1.6405)])) * np.array([side, 1, 1]))
        d = dist_to(p, brow, .012)
        k = np.exp(-(d / .0040) ** 2) * (.22 + .25 * smooth(-.3, .6, vnoise(p * np.array([1, 3, 1]), .0016, 14)))
        a = a * (1 - k[..., None]) + HAIR * 1.2 * k[..., None]
        lid = np.exp(-(((x - side * .030) / .0165) ** 2 + ((y - 1.6325) / .0085) ** 2) ** 2) * front
        a *= 1 - (lid * .10)[..., None] * np.array([.7, 1, 1])
        lidline = polyline(np.array(on_face([(.016, 1.6385), (.029, 1.6425), (.043, 1.6385)])) * np.array([side, 1, 1]))
        k = np.exp(-(dist_to(p, lidline, .008) / .0009) ** 2)
        a *= 1 - (k * .22)[..., None] * np.array([.8, 1, 1])
        h -= k * .00025

    # ---- under the hair: dark roots, thinning out into short hairs below the hairline
    d = ragged(p)
    root = smooth(-.004, .013, d) * head * (y > 1.56)
    a = a * (1 - (root * .82)[..., None]) + BROWN * .8 * (root * .82)[..., None]
    # short hairs fading out below it, lying the way they grow (longest and thickest at the sideburns and nape)
    strands = smooth(.05, .55, vnoise(p * np.array([1, .28, 1]), .0010, 17))
    burn = np.exp(-((z - .0735) / .010) ** 2) * smooth(1.592, 1.618, y) * smooth(1.66, 1.64, y) * smooth(.05, .065, ax)
    fine = np.maximum(strands * smooth(-.014, .004, d) * (z < .10) * (y > 1.565), burn * (.35 + .65 * strands)) * (1 - root) * head * (above_hair(p) > -.019)
    a = a * (1 - (fine * .60)[..., None]) + BROWN * .75 * (fine * .60)[..., None]
    frontfine = strands * smooth(-.008, .004, d) * (z >= .10) * (1 - root) * head
    a = a * (1 - (frontfine * .35)[..., None]) + BROWN * (frontfine * .35)[..., None]

    nail = hands(g, p, n, a, h, hand)

    # ---- soft shade where the skin faces into itself (nostrils, eyes, ears, under the jaw)
    ao = occlusion(P, at['NORMAL'], T, rng)
    AO = raster(U, T, [ao], N)[0][..., 0]
    a *= (1 - (1 - AO) * .55)[..., None] ** np.array([.6, 1, 1.05])

    nor = normal_map(h, 1.0 / px) * .5 + .5
    t_zone = np.clip(g2(0, 1.675, .035, .022) * front + g2(0, 1.597, .013, .02) * smooth(.13, .15, z) + g2(.04, 1.60, .018, .012) * front * .5, 0, 1)
    r = .56 - t_zone * .13 - lips * .20 + mask * .12 + pore * .06 + vnoise(p, .004, 18) * .05 + root * .25 + crease * .1 - nail * .22
    ro = np.zeros_like(a)
    ro[..., 0] = 1
    ro[..., 1] = np.clip(r, .2, 1)
    return a, nor, ro


def hands(g, p, n, a, h, hand):
    """Nails, knuckle and finger creases and the backs of the hands, placed from the finger bones. Returns where the nails are"""
    nail = np.zeros(hand.shape, np.float32)
    mine = hand > 0
    q, m, col, hh = p[mine], n[mine], a[mine], h[mine]
    nl = np.zeros(len(q), np.float32)
    for side, sx in (('Left', 1), ('Right', -1)):
        b = lambda k: g.bone[f'{side}Hand{k}']
        wrist = g.bone[f'{side}Hand']
        back = np.cross(b('Middle1') - wrist, b('Index1') - b('Pinky1'))
        back /= np.linalg.norm(back)
        if (b('Thumb3') - b('Index1')) @ back > 0:  # the thumb sits on the palm's side
            back = -back
        k = q[:, 0] * sx > 0
        for finger in ('Thumb', 'Index', 'Middle', 'Ring', 'Pinky'):
            b3, b4 = b(f'{finger}3'), b(f'{finger}4')
            axis = (b4 - b3) / np.linalg.norm(b4 - b3)
            up = back.copy()
            if finger == 'Thumb':  # its nail faces out and away from the fingers
                out = b3 - b('Index1')
                up = back * .5 + out / np.linalg.norm(out)
            up = up - axis * (up @ axis)
            up /= np.linalg.norm(up)
            lat = np.cross(axis, up)
            big = 1.18 if finger == 'Thumb' else .86 if finger == 'Pinky' else 1.0
            rel = q - (b3 + (b4 - b3) * .68)
            s, t = rel @ axis, rel @ lat
            near = k & (np.linalg.norm(rel, axis=1) < .019)
            facing = smooth(.15, .55, m @ up)
            r = np.hypot(s / (.0080 * big), t / (.0054 * big))
            plate = smooth(1.12, .92, r) * facing * near
            rim = np.exp(-((r - 1.12) / .14) ** 2) * facing * near
            tip = plate * smooth(.0042, .0062, s / big)
            col[:] = col * (1 - (plate * .55)[:, None]) + np.array([.80, .53, .48]) * (plate * .55)[:, None]
            col[:] = col * (1 - (tip * .65)[:, None]) + np.array([.86, .77, .68]) * (tip * .65)[:, None]
            col *= 1 - (rim * .26)[:, None] * np.array([.7, 1, 1])
            hh += plate * .0004 * (1 - r.clip(0, 1) ** 2 * .5) - rim * .00025
            np.maximum(nl, plate.astype(np.float32), out=nl)
            # creases across each joint: folds on the back, a line underneath
            for joint, a0, a1, wide in ((f'{finger}2', b(f'{finger}1'), b(f'{finger}3'), 1.0), (f'{finger}3', b(f'{finger}2'), b4, .7)):
                ax_ = (a1 - a0) / np.linalg.norm(a1 - a0)
                rel = q - b(joint)
                s = rel @ ax_ + vnoise(q, .004, 60) * .0008
                near = k & (np.linalg.norm(rel, axis=1) < .0135)
                top_ = smooth(0, .5, m @ back) * near
                under = smooth(.1, .6, -(m @ back)) * near
                fold = sum(np.exp(-((s - o) / .00055) ** 2) for o in (-.0024, 0, .0022)) * top_ * np.exp(-(s / .004) ** 2)
                line = np.exp(-(s / .0007) ** 2) * under
                col *= 1 - ((fold * .12 + line * .2) * wide)[:, None] * np.array([.6, 1, 1])
                hh -= (fold * .00030 + line * .00035) * wide
                col *= 1 - (np.exp(-(np.linalg.norm(rel, axis=1) / .009) ** 2) * top_ * .14 * wide)[:, None] * np.array([0, .8, .8])
            d = np.linalg.norm(q - (b(f'{finger}1') + back * .010), axis=1)  # the knuckles
            if finger != 'Thumb':
                col *= 1 - (np.exp(-(d / .010) ** 2) * k * .16)[:, None] * np.array([0, .8, .7])
                tendon = dist_to(q, polyline([wrist + back * .017, b(f'{finger}1') + back * .012]), .012)
                hh += np.exp(-(tendon / .0030) ** 2) * k * smooth(.2, .7, m @ back) * .00040
        # veins and the odd hair on the back of the hand
        backness = smooth(.3, .8, m @ back) * k
        vein = np.exp(-(vnoise(q, .016, 61) / .10) ** 2) * backness * np.exp(-(np.linalg.norm(q - (wrist + b('Middle1')) / 2, axis=1) / .040) ** 2)
        col *= 1 - (vein * .10)[:, None] * np.array([1, .5, .2])
        hh += vein * .00020
        col *= 1 - (backness * .045)[:, None]  # browner than the palm
    a[mine], h[mine], nail[mine] = col, hh, nl
    return nail


def occlusion(P, Nr, T, rng):
    pts, t, B = surface(P, T, 60000, rng)
    pn = (Nr[T[t]] * B[..., None]).sum(1)
    tree = cKDTree(pts)
    out = np.ones(len(P))
    area = np.cross(P[T[:, 1]] - P[T[:, 0]], P[T[:, 2]] - P[T[:, 0]])
    da = np.linalg.norm(area, axis=1).sum() / 2 / len(pts)
    for i, (p, n) in enumerate(zip(P, Nr)):
        k = tree.query_ball_point(p, .022)
        v = pts[k] - p
        d = np.linalg.norm(v, axis=1)
        m = d > .0025
        v, d, k = v[m], d[m], np.array(k)[m]
        if not len(d):
            continue
        cr = np.clip(v @ n / d - .12, 0, 1)  # in front of this spot
        cf = np.clip(-(pn[k] * v).sum(1) / d, 0, 1)  # and facing back at it
        out[i] = 1 - min(.75, (da * cr * cf / (np.pi * d * d + da)).sum() * 1.6)
    return out


# ---------------------------------------------------------------- hair
BROWN = np.array([.150, .100, .066])  # dark brown; the highlights go up from here


def hair_texture(P, U, T, rng, W=1024, H=1024):
    """Above: the solid under-layer, strands combed over the skull (seen from the crown). Below: eight locks for the cards.
    Every texel, clear ones too, is hair coloured, so no pale fringe can bleed in at the edges or in the smaller mip levels"""
    SS = 2
    img = Image.new('RGBA', (W * SS, H * SS), tuple((BROWN * 255).astype(int)) + (0,))
    top = 768
    A, _, hit = raster(U, T, [P], W)
    q = A[:top, :, :3]
    cover = ragged(q)
    base = np.zeros((top, W, 4), np.float32)
    sides = 1 - smooth(1.668, 1.722, q[..., 1] + vnoise(q, .012, 42) * .012)
    comb = vnoise(q * np.array([1, .2, .7]), .0015, 43) * .34 + vnoise(q * np.array([1, .3, .8]), .0034, 44) * .18
    base[..., :3] = BROWN * ((.85 + .42 * sides) * (1 + comb) + .10 * vnoise(q, .006, 21))[..., None]
    base[..., 3] = smooth(-.0015, .0015, cover - sown(q))
    img.paste(Image.fromarray((np.clip(base, 0, 1) * 255).astype(np.uint8), 'RGBA').resize((W * SS, top * SS), Image.BICUBIC), (0, 0))
    d = ImageDraw.Draw(img)
    ys, xs = np.nonzero(hit[:top] & (cover > -.002))
    for k in rng.choice(len(ys), 17000):
        i, j = ys[k], xs[k]
        a0 = np.array([j, i], float) + rng.uniform(-.5, .5, 2)
        longish = smooth(1.690, 1.722, A[i, j, 1])
        pts = [a0]
        ci, cj = i, j
        for _ in range(1 + int(round(3 * longish))):  # follow the comb in short steps
            p = A[ci, cj, :3]
            f = flow(p[None])[0]
            r = 6
            y0_, x0_ = max(ci - r, 0), max(cj - r, 0)
            nb = A[y0_:ci + r + 1, x0_:cj + r + 1, :3] - p
            dist = np.linalg.norm(nb, axis=-1)
            score = (nb @ f) / np.maximum(dist, 1e-6) - (dist > .014) * 9
            m = np.unravel_index(np.argmax(score), score.shape)
            v = np.array([x0_ + m[1] - cj, y0_ + m[0] - ci], float)
            v /= max(np.linalg.norm(v), 1e-6)
            pts.append(pts[-1] + v * rng.uniform(6, 10))
            cj, ci = np.clip(np.round(pts[-1]).astype(int), 0, [W - 1, top - 1])
        sheen = np.exp(-((A[i, j, 1] - 1.728 + .012 * vnoise(A[i, j, :3][None], .02, 23)[0]) / .013) ** 2)
        shade = rng.choice([.62, .85, 1.05, 1.3, 1.75], p=[.16, .26, .28, .2, .10]) * (1 + .35 * sheen) * (1 + .22 * (1 - smooth(1.668, 1.722, A[i, j, 1])))
        alpha = int(255 * smooth(.002, .009, cover[i, j]))
        d.line([tuple(v_ * SS) for v_ in pts], fill=tuple((np.clip(BROWN * shade, 0, 1) * 255).astype(int)) + (alpha,), width=2)
    # the locks: roots at the bottom (full width), drawing together toward soft tips at the top
    cw = W // 8
    for c in range(8):
        x0 = c * cw
        lean = rng.normal(0, .09)
        for s in range(85):
            t0 = rng.uniform(.10, .90)
            bx = x0 + cw * t0
            tipx = x0 + cw * np.clip(.5 + (t0 - .5) * .55 + lean + rng.normal(0, .06), .06, .94)
            y1, y0 = H - rng.uniform(0, 34), top + 6 + rng.uniform(0, 1) ** 1.6 * 130
            mid = (bx + tipx) / 2 + lean * cw * .7 + rng.normal(0, 3)
            shade = rng.choice([.65, .9, 1.1, 1.4, 1.85], p=[.18, .30, .28, .17, .07])
            prev = None
            for t in np.linspace(0, 1, 16):
                px_ = (1 - t) ** 2 * bx + 2 * t * (1 - t) * mid + t * t * tipx
                py_ = y1 + (y0 - y1) * t
                if prev:
                    d.line([(prev[0] * SS, prev[1] * SS), (px_ * SS, py_ * SS)], width=max(1, int(round((3.6 - 2.6 * t) * SS))),
                           fill=tuple((np.clip(BROWN * shade * (.85 + .3 * np.sin(t * 2.4)), 0, 1) * 255).astype(int)) + (255,))
                prev = (px_, py_)
    return img.resize((W, H), Image.LANCZOS)


def flow(p):
    """The comb: on top up off the forehead and across to his right, short sides falling down and back"""
    y, z = p[:, 1], p[:, 2]
    k = smooth(1.688, 1.716, y) * smooth(-.040, .010, z)
    front = smooth(.075, .120, z)
    n = len(p)
    swept = np.stack([-np.ones(n), .10 + .75 * front, -.55 + .30 * front], 1)
    down = np.stack([p[:, 0] * .5, -np.ones(n) * .8, -.75 * np.ones(n)], 1)
    f = swept * k[:, None] + down * (1 - k)[:, None]
    return f / np.linalg.norm(f, axis=1, keepdims=True)


def hair(g, N, rng, cards=900):
    sk = g.parts['Skin']['at']
    P, Nr, T = sk['POSITION'].astype(np.float64), sk['NORMAL'].astype(np.float64), g.parts['Skin']['idx']
    d = above_hair(P)
    sel = T[(d[T].max(1) > -.006) & (P[T, 1].min(1) > 1.555)]
    used, F = np.unique(sel, return_inverse=True)
    F = F.reshape(-1, 3)
    bp, bn = P[used], Nr[used]

    def thick(p):  # thin and close at the sides, a full mass on top, highest just behind the front hairline
        up = smooth(1.680, 1.735, p[:, 1]) * smooth(-.030, .040, p[:, 2])
        quiff = np.exp(-((p[:, 2] - .118) / .032) ** 2) * smooth(1.698, 1.722, p[:, 1])
        lumps = vnoise(p * np.array([1, 1, .45]), .016, 24) * .0022 * up
        return .0005 + smooth(0, .018, above_hair(p)) * (.0016 + .0075 * up + .0055 * quiff + lumps)
    cap = bp + bn * thick(bp)[:, None]
    cap[:, 0] -= .0035 * smooth(1.70, 1.735, bp[:, 1])  # leaning with the comb
    # the sheet the under-layer is painted on: the head seen from the crown (angle from straight up, bearing)
    v = bp - C
    phi = np.arccos(np.clip(v[:, 1] / np.linalg.norm(v, axis=1), -1, 1))
    th = np.arctan2(v[:, 0], v[:, 2])
    k = .49 / max(phi.max(), 2.0)
    uv = np.stack([.5 + phi * np.sin(th) * k, (.5 + phi * np.cos(th) * k) * .745], 1)
    tex = hair_texture(cap.astype(np.float32), uv, F, rng)
    V, Nn, UV, I = [cap], [bn], [uv], [F]
    count = len(cap)

    roots, tris, B = surface(cap, F, 60000, rng)
    nr = (bn[F[tris]] * B[..., None]).sum(1)
    base = (bp[F[tris]] * B[..., None]).sum(1)
    ok = (above_hair(base) > .009) & (rng.random(len(base)) < smooth(1.645, 1.718, base[:, 1]) ** 1.3)  # long on top, thinning down the sides
    roots, nr, base = roots[ok], nr[ok], base[ok]
    lo, hi = .002, .03
    for _ in range(14):  # spread them as far apart as `cards` of them allows
        r = (lo + hi) / 2
        keep = thin(roots, r, np.random.default_rng(5))
        lo, hi = (r, hi) if len(keep) > cards else (lo, r)
    roots, nr, base = roots[keep], nr[keep], base[keep]
    nr /= np.linalg.norm(nr, axis=1, keepdims=True)
    f = flow(base) + rng.normal(0, .09, (len(roots), 3))
    f -= nr * (f * nr).sum(1, keepdims=True)
    f /= np.linalg.norm(f, axis=1, keepdims=True)
    top = smooth(1.695, 1.722, base[:, 1])
    front = smooth(.080, .120, base[:, 2])
    L = (.020 + .014 * top + .008 * front) * rng.uniform(.85, 1.15, len(roots))
    short = smooth(1.665, 1.720, base[:, 1])
    L *= (.38 + .62 * short) * (.55 + .45 * smooth(.009, .022, above_hair(base)))
    wid = (.010 + .003 * (cards < 500)) * rng.uniform(.85, 1.2, len(roots))
    lift = (.0012 + .0030 * top + .0075 * front) * rng.uniform(.7, 1.3, len(roots)) * (.25 + .75 * short) * (.45 + .55 * smooth(.009, .022, above_hair(base)))
    side = np.cross(f, nr)
    cols = rng.integers(0, 8, len(roots))
    rows_q = (0, .33, .67, 1)
    for i in range(len(roots)):
        rows = []
        for t in rows_q:
            along = L[i] * (t - .2)
            c = roots[i] + f[i] * along + nr[i] * (-.0012 + lift[i] * np.sin(t * 2.3) - along ** 2 / .19)
            for s_ in (-.5, .5):
                rows.append(c + side[i] * wid[i] * s_ * (1 - .2 * t) - nr[i] * .0008)
        V.append(np.array(rows))
        Nn.append(np.tile(nr[i], (8, 1)))  # lit like the skull under them: no glints off the flat cards
        u0, u1 = cols[i] / 8 + .006, (cols[i] + 1) / 8 - .006
        UV.append(np.array([[u, v_] for v_ in (.996, .916, .836, .756) for u in (u0, u1)]))
        quad = np.array([[0, 1, 2], [1, 3, 2], [2, 3, 4], [3, 5, 4], [4, 5, 6], [5, 7, 6]])
        a_, b_, c_ = (V[-1][quad[0][j]] for j in range(3))
        if np.cross(b_ - a_, c_ - a_) @ nr[i] < 0:
            quad = quad[:, ::-1]
        I.append(quad + count)
        count += 8
    V, Nn, UV, I = (np.concatenate(v_) for v_ in (V, Nn, UV, I))
    near = cKDTree(P).query(V)[1]
    g.parts['Hair'] = dict(at={'POSITION': V.astype(np.float32), 'NORMAL': Nn.astype(np.float32), 'TEXCOORD_0': UV.astype(np.float32),
                               'JOINTS_0': sk['JOINTS_0'][near], 'WEIGHTS_0': sk['WEIGHTS_0'][near]},
                           idx=I.astype(np.int64), morph=[], names=[], mat=g.parts['Hair']['mat'])
    if N < 1024:
        tex = tex.resize((N, N), Image.LANCZOS)
    return tex


# ---------------------------------------------------------------- eyes and brows
def eyes(g, N, rng):
    part = g.parts['Eyes']
    at, T = part['at'], part['idx']
    A, _, _ = raster(at['TEXCOORD_0'], T, [at['POSITION']], N)
    p = A[..., :3]
    a = sample(arr(g.images[3]), np.stack(np.meshgrid((np.arange(N) + .5) / N, (np.arange(N) + .5) / N), -1)).astype(np.float32)
    for side in (1, -1):
        v = at['POSITION'][at['POSITION'][:, 0] * side > 0]
        front = v[:, 2].max()
        ctr = v[v[:, 2] > front - .0012].mean(0)  # the middle of the iris
        k = p[..., 0] * side > 0
        dx, dy = p[..., 0] - ctr[0], p[..., 1] - ctr[1]
        r = np.hypot(dx, dy)
        iris = smooth(.0066, .0056, r)
        a *= np.where(k & (r < .0066), 1, 1)[..., None]
        a = np.where(k[..., None], a * (1 - (iris * .22)[..., None] * np.array([.8, 1, 1.15])), a)
        sclera = 1 - smooth(.0055, .0068, r)
        sclera = 1 - sclera
        corner = smooth(.006, .012, np.abs(dx))
        a = np.where(k[..., None], a * (1 - (sclera * (.10 + .12 * corner))[..., None] * np.array([.5, 1.0, 1.0])), a)
        lid = smooth(.0005, .0055, dy)  # the upper lid's shadow
        a = np.where(k[..., None], a * (1 - (lid * .45)[..., None]), a)
        ring = np.exp(-((r - .0062) / .0007) ** 2)
        a = np.where(k[..., None], a * (1 - (ring * .35)[..., None]), a)
        for cx, cy, rad, s in ((.0024, .0022, .00115, .95), (-.0022, -.0020, .0006, .35)):  # the wet glint
            spot = smooth(rad, rad * .35, np.hypot(dx - cx, dy - cy)) * s * (p[..., 2] > front - .006)
            a = np.where(k[..., None], a + (1 - a) * spot[..., None], a)
    return a


def brows(g, N, rng):
    """Thicker, hairier eyebrows: the card's own shape, filled with strokes"""
    SS = 3
    old = arr(g.images[4], 'RGBA', N)
    al = old[..., 3]
    img = Image.new('RGBA', (N * SS, N * SS), tuple((HAIR * 255).astype(int)) + (0,))
    d = ImageDraw.Draw(img)
    ys, xs = np.nonzero(al > .12)
    for k in rng.choice(len(ys), int(620 * (N / 512) ** .5)):
        y, x = ys[k], xs[k]
        # strokes run out toward the brow's tail, rising at the inner end
        t = x / N
        ang = np.radians(-28 + 40 * t) + rng.normal(0, .22)
        L = rng.uniform(.02, .055) * N
        shade = rng.choice([.5, .8, 1.1, 1.7], p=[.3, .35, .25, .1])
        d.line([(x * SS, y * SS), ((x + np.cos(ang) * L) * SS, (y + np.sin(ang) * L) * SS)], fill=tuple((np.clip(HAIR * shade * 1.15, 0, 1) * 255).astype(int)) + (215,),
               width=max(2, int(N / 512 * SS * 1.2)))
    a = arr(img.resize((N, N), Image.LANCZOS), 'RGBA')
    under = np.clip(al * .30, 0, 1)
    a[..., :3] = a[..., :3] * a[..., 3:] + HAIR * (1 - a[..., 3:])
    a[..., 3] = 1 - (1 - a[..., 3]) * (1 - under)
    return a
