#!/usr/bin/env python3
"""The new story's cast (docs/story/SCRIPT_2026.md, "Looks"), made from the game's own Rocketbox people (Microsoft, MIT): their
bodies, faces and skeletons stay; the textures are repainted (by where each texel is on the body) and a few light meshes added.

    python3 melbourne3d/tools/people/restyle.py brayden|tess [...]      (needs Pillow, numpy, scipy)

Reads assets/people/<base>.glb, writes assets/people/New_<Male|Female>_<Name>.glb (worn with ?newcast, js/people.js).
Mesh space of these GLBs: centimetres, z up, the person facing -y, their left at +x.
"""
import io, json, math, struct, sys
from pathlib import Path
import numpy as np
from PIL import Image, ImageDraw, ImageFont
from scipy.ndimage import gaussian_filter, binary_dilation, distance_transform_edt
from scipy.spatial import cKDTree

PEOPLE = Path(__file__).resolve().parents[2] / 'assets/people'
CT = {5126: np.float32, 5123: np.uint16, 5125: np.uint32, 5121: np.uint8}
NC = {'SCALAR': 1, 'VEC2': 2, 'VEC3': 3, 'VEC4': 4, 'MAT4': 16}
rng = np.random.default_rng(7)
smooth = lambda a, b, x: (lambda k: k * k * (3 - 2 * k))(np.clip((x - a) / (b - a), 0, 1))
unit = lambda v: v / (np.linalg.norm(v, axis=-1, keepdims=True) + 1e-9)


class Person:
    def __init__(self, name):
        raw = (PEOPLE / f'{name}.glb').read_bytes(); n = struct.unpack('<I', raw[12:16])[0]
        self.j = json.loads(raw[20:20 + n]); blob = raw[28 + n:]
        self.views = [blob[v.get('byteOffset', 0):v.get('byteOffset', 0) + v['byteLength']] for v in self.j['bufferViews']]
        prims = self.j['meshes'][0]['primitives']
        a = prims[0]['attributes']
        assert all(p['attributes']['POSITION'] == a['POSITION'] for p in prims)
        self.P = self.acc(a['POSITION']).astype(np.float64); self.N = self.acc(a['NORMAL']).astype(np.float64)
        self.P0 = self.P.copy()
        self.U = self.acc(a['TEXCOORD_0']).astype(np.float64); self.J = self.acc(a['JOINTS_0']).astype(int)
        w = self.acc(a['WEIGHTS_0']).astype(np.float64)
        self.W = w / w.sum(1, keepdims=True).clip(1e-9)
        self.mats = [m['name'] for m in self.j['materials']]
        self.tris = [(self.mats[p['material']].rsplit('_', 1)[-1], self.acc(p['indices']).reshape(-1, 3).astype(int)) for p in prims]
        skin = self.j['skins'][0]
        self.names = [self.j['nodes'][q]['name'].replace('Bip01_', '') for q in skin['joints']]
        I = self.acc(skin['inverseBindMatrices']).reshape(-1, 4, 4).transpose(0, 2, 1).astype(np.float64)
        self.JP = {nm: np.linalg.inv(M)[:3, 3] for nm, M in zip(self.names, I)}
        self.tex = {}
        for i, m in enumerate(self.j['materials']):
            t = m['pbrMetallicRoughness']['baseColorTexture']['index']
            v = self.j['images'][self.j['textures'][t]['source']]['bufferView']
            im = Image.open(io.BytesIO(self.views[v])).convert('RGBA')
            if im.width < 1024 and not m['name'].endswith('opacity'): im = im.resize((1024, 1024), Image.BICUBIC)
            self.tex[m['name'].rsplit('_', 1)[-1]] = [v, np.asarray(im, np.float32) / 255]
        self.normal = {}
        for m in self.j['materials']:
            if 'normalTexture' in m:
                v = self.j['images'][self.j['textures'][m['normalTexture']['index']]['source']]['bufferView']
                self.normal[m['name'].rsplit('_', 1)[-1]] = [v, np.asarray(Image.open(io.BytesIO(self.views[v])).convert('RGB'), np.float32) / 255]
        self.extra = [] # (name, positions, normals, uvs, joints, weights, triangles, rgb image)

    def acc(self, i):
        a = self.j['accessors'][i]; v = self.j['bufferViews'][a['bufferView']]
        dt, k = CT[a['componentType']], NC[a['type']]
        st = v.get('byteStride'); data = self.views[a['bufferView']]; o = a.get('byteOffset', 0)
        if st and st != k * dt().itemsize:
            return np.array([np.frombuffer(data, dt, k, o + x * st) for x in range(a['count'])])
        return np.frombuffer(data, dt, a['count'] * k, o).reshape(a['count'], k).copy()

    def share(self, *keys):
        """each vertex's weight on the bones whose names hold any of the keys"""
        ids = [i for i, n in enumerate(self.names) if any(k in n for k in keys)]
        return (self.W * np.isin(self.J, ids)).sum(1)

    def drop(self, mat, pick):
        """take out the triangles of a material for which pick(tri indices) is true"""
        self.tris = [(m, t[~pick(t)] if m == mat else t) for m, t in self.tris]

    def maps(self, mat, size=None, attrs=()):
        """rasterize the material's triangles into its texture: a mask and, per texel, position and any vertex attributes"""
        H, W = self.tex[mat][1].shape[:2]
        stack = np.concatenate([self.P, self.N] + [a[:, None] for a in attrs], 1)
        out = np.zeros((H, W, stack.shape[1]), np.float32); mask = np.zeros((H, W), bool)
        for m, T in self.tris:
            if m != mat: continue
            for t in T:
                p = self.U[t] * [W, H] - .5
                lo = np.maximum(np.floor(p.min(0)) - 1, 0).astype(int); hi = np.minimum(np.ceil(p.max(0)) + 2, [W, H]).astype(int)
                if (hi <= lo).any(): continue
                d = (p[1, 0] - p[0, 0]) * (p[2, 1] - p[0, 1]) - (p[1, 1] - p[0, 1]) * (p[2, 0] - p[0, 0])
                if abs(d) < 1e-9: continue
                yy, xx = np.mgrid[lo[1]:hi[1], lo[0]:hi[0]]
                u = ((xx - p[0, 0]) * (p[2, 1] - p[0, 1]) - (yy - p[0, 1]) * (p[2, 0] - p[0, 0])) / d
                v = ((p[1, 0] - p[0, 0]) * (yy - p[0, 1]) - (p[1, 1] - p[0, 1]) * (xx - p[0, 0])) / d
                e = .02
                inside = (u >= -e) & (v >= -e) & (u + v <= 1 + e)
                if not inside.any(): continue
                q = stack[t]
                val = q[0] + u[inside, None] * (q[1] - q[0]) + v[inside, None] * (q[2] - q[0])
                out[yy[inside], xx[inside]] = val; mask[yy[inside], xx[inside]] = True
        # (spread a few texels past the seams)
        dist, ind = distance_transform_edt(~mask, return_indices=True)
        grow = (dist > 0) & (dist <= 5)
        out[grow] = out[ind[0][grow], ind[1][grow]]; mask |= grow
        return mask, out[..., :3], out[..., 3:6], [out[..., 6 + i] for i in range(len(attrs))]

    def paint(self, mat, amount, colour):
        a = self.tex[mat][1]
        k = np.clip(amount, 0, 1)[..., None]
        a[..., :3] = a[..., :3] * (1 - k) + np.clip(colour, 0, 1) * k

    def flatten(self, mat, amount):
        """take the old cloth's creases and seams out of the normal map where `amount` (a texture-sized mask) says"""
        if mat not in self.normal: return
        a = self.normal[mat][1]
        k = np.asarray(Image.fromarray((np.clip(amount, 0, 1) * 255).astype(np.uint8)).resize((a.shape[1], a.shape[0]), Image.BILINEAR), np.float32)[..., None] / 255
        a[...] = a * (1 - k) + np.array([.5, .5, 1], np.float32) * k

    def normals_of(self, pos, tris):
        n = np.zeros_like(pos)
        f = np.cross(pos[tris[:, 1]] - pos[tris[:, 0]], pos[tris[:, 2]] - pos[tris[:, 0]])
        _, weld = np.unique(np.round(pos, 3), axis=0, return_inverse=True)
        for k in range(3): np.add.at(n, weld[tris[:, k]], f)
        return unit(n[weld])

    def add(self, name, pos, uv, weights, tris, image):
        """a new mesh: weights is a list of {bone: w} per vertex"""
        pos = np.array(pos); tris = np.array(tris)
        J = np.zeros((len(pos), 4), int); W = np.zeros((len(pos), 4))
        for i, w in enumerate(weights):
            top = sorted(w.items(), key=lambda x: -x[1])[:4]; s = sum(x for _, x in top)
            for k, (b, x) in enumerate(top): J[i, k] = self.names.index(b); W[i, k] = x / s
        self.extra.append((name, pos, self.normals_of(pos, tris), np.array(uv), J, W, tris, image))

    def write(self, dst, label):
        views = list(self.views); j = json.loads(json.dumps(self.j))
        def put(data):
            views.append(data); j['bufferViews'].append({'buffer': 0}); return len(views) - 1
        def accessor(a, ct, typ, minmax=False):
            d = {'bufferView': put(a.tobytes()), 'componentType': ct, 'count': len(a), 'type': typ}
            if minmax: d['min'] = a.min(0).tolist(); d['max'] = a.max(0).tolist()
            j['accessors'].append(d); return len(j['accessors']) - 1
        def replace(ai, a):
            acc = j['accessors'][ai]
            views[acc['bufferView']] = a.astype(np.float32).tobytes(); j['bufferViews'][acc['bufferView']].pop('byteStride', None); acc['byteOffset'] = 0
            if 'min' in acc: acc['min'] = a.min(0).tolist(); acc['max'] = a.max(0).tolist()
        prims = j['meshes'][0]['primitives']; at = prims[0]['attributes']
        # the artists' normals, turned only as far as the surface under them was turned
        body = np.concatenate([T for _, T in self.tris])
        _, weld = np.unique(np.round(self.P0, 3), axis=0, return_inverse=True)
        def geo(pos):
            n = np.zeros_like(pos); f = np.cross(pos[body[:, 1]] - pos[body[:, 0]], pos[body[:, 2]] - pos[body[:, 0]])
            for k in range(3): np.add.at(n, weld[body[:, k]], f)
            return unit(n[weld])
        self.N = unit(self.N + geo(self.P) - geo(self.P0))
        replace(at['POSITION'], self.P); replace(at['NORMAL'], self.N)
        for p, (_, T) in zip(prims, self.tris):
            p['indices'] = accessor(T.astype(np.uint16).ravel(), 5123, 'SCALAR')
        def encode(a, fmt):
            b = io.BytesIO(); im = Image.fromarray((np.clip(a, 0, 1) * 255 + .5).astype(np.uint8))
            if fmt == 'PNG': im.save(b, 'PNG', optimize=True)
            else: im.convert('RGB').save(b, 'JPEG', quality=87, subsampling=0)
            return b.getvalue()
        for mat, (v, a) in self.tex.items():
            png = self.views[v][:4] == b'\x89PNG'
            views[v] = encode(a, 'PNG' if png else 'JPEG')
        for v, a in self.normal.values():
            views[v] = encode(a, 'JPEG')
        for name, pos, nrm, uv, J, W, tris, image in self.extra:
            j['images'].append({'mimeType': 'image/jpeg', 'bufferView': put(encode(image, 'JPEG'))})
            j['textures'].append({'source': len(j['images']) - 1})
            j['materials'].append({'name': name, 'doubleSided': True, 'pbrMetallicRoughness': {'baseColorTexture': {'index': len(j['textures']) - 1}, 'metallicFactor': 0, 'roughnessFactor': .85}})
            prims.append({'attributes': {'POSITION': accessor(pos.astype(np.float32), 5126, 'VEC3', True), 'NORMAL': accessor(nrm.astype(np.float32), 5126, 'VEC3'),
                                         'TEXCOORD_0': accessor(uv.astype(np.float32), 5126, 'VEC2'), 'JOINTS_0': accessor(J.astype(np.uint8), 5121, 'VEC4'),
                                         'WEIGHTS_0': accessor(W.astype(np.float32), 5126, 'VEC4')},
                          'indices': accessor(tris.astype(np.uint16).ravel(), 5123, 'SCALAR'), 'material': len(j['materials']) - 1})
        out = bytearray()
        used = {a['bufferView'] for a in j['accessors']} | {i['bufferView'] for i in j['images']}
        # (accessors no primitive points at any more stay valid but empty)
        live = set()
        for p in prims: live |= set(p['attributes'].values()) | {p['indices']}
        live.add(j['skins'][0]['inverseBindMatrices'])
        keep = sorted({j['accessors'][i]['bufferView'] for i in live} | {i['bufferView'] for i in j['images']})
        order = sorted(live); am = {a: n for n, a in enumerate(order)}; vm = {v: n for n, v in enumerate(keep)}
        for p in prims:
            p['attributes'] = {k: am[v] for k, v in p['attributes'].items()}; p['indices'] = am[p['indices']]
        j['skins'][0]['inverseBindMatrices'] = am[j['skins'][0]['inverseBindMatrices']]
        j['accessors'] = [{**j['accessors'][a], 'bufferView': vm[j['accessors'][a]['bufferView']]} for a in order]
        for i in j['images']: i['bufferView'] = vm[i['bufferView']]
        bv = []
        for v in keep:
            while len(out) % 4: out.append(0)
            bv.append({**{k: x for k, x in j['bufferViews'][v].items() if k in ('target',)}, 'buffer': 0, 'byteOffset': len(out), 'byteLength': len(views[v])})
            out += views[v]
        while len(out) % 4: out.append(0)
        j['bufferViews'] = bv; j['buffers'] = [{'byteLength': len(out)}]
        for nd in j['nodes']:
            if nd.get('name') == label[0]: nd['name'] = label[1]
        js = json.dumps(j, separators=(',', ':')).encode(); js += b' ' * (-len(js) % 4)
        (PEOPLE / f'{dst}.glb').write_bytes(struct.pack('<4sII', b'glTF', 2, 28 + len(js) + len(out)) + struct.pack('<I4s', len(js), b'JSON') + js + struct.pack('<I4s', len(out), b'BIN\0') + bytes(out))
        n = sum(len(T) for _, T in self.tris) + sum(len(e[6]) for e in self.extra)
        print(dst, n, 'tris', round((28 + len(js) + len(out)) / 1e6, 2), 'MB')


def noise3(p, cell, seed=1):
    """smooth value noise over 3D positions (seamless across texture seams)"""
    g = np.random.default_rng(seed).random((32, 32, 32)).astype(np.float32)
    q = p / np.asarray(cell, np.float32); i = np.floor(q).astype(int); f = q - i; f = f * f * (3 - 2 * f)
    out = 0
    for c in range(8):
        d = np.array([(c >> k) & 1 for k in range(3)])
        w = np.prod(np.where(d, f, 1 - f), axis=-1)
        k = (i + d) % 32
        out = out + w * g[k[..., 0], k[..., 1], k[..., 2]]
    return out.astype(np.float32)


def segment(p, a, b):
    """nearest point on segment a-b to each p, and how far along (0..1)"""
    t = np.clip(((p - a) @ (b - a)) / ((b - a) @ (b - a)), 0, 1)
    return a + t[..., None] * (b - a), t


def rope_texture(colour):
    """64 x 256: a twisted, matted lock: diagonal lumps, darker in the creases"""
    y, x = np.mgrid[0:256, 0:64]
    tw = np.abs(np.sin((y + x * 1.0) * math.pi / 16)) ** .5 * .55 + .5
    fine = gaussian_filter(rng.random((256, 64)), (2.5, .5)); fine = (fine - .5) * 2.2
    lum = tw + fine + gaussian_filter(rng.normal(0, 1, (256, 64)), 6) * .9
    return np.clip(np.array(colour, np.float32) * lum[..., None], 0, 1)


class Tubes:
    """rope-like strands gathered into one mesh"""
    def __init__(self): self.pos, self.uv, self.w, self.tri = [], [], [], []

    def add(self, path, radii, weights, sides=5, flat=1.0, tip=True):
        base = len(self.pos); u0 = rng.random()
        n = len(path); prev = None
        for k, c in enumerate(path):
            t = unit(path[min(k + 1, n - 1)] - path[max(k - 1, 0)])
            a = prev if prev is not None else np.array([1.0, 0, 0])
            a = unit(a - t * np.dot(a, t)); prev = a; b = np.cross(t, a)
            for s in range(sides + 1):
                an = 2 * math.pi * s / sides
                self.pos.append(c + (a * math.cos(an) + b * math.sin(an) * flat) * radii[k])
                self.uv.append((s / sides, k / (n - 1))); self.w.append(weights[k])
        R = sides + 1
        for k in range(n - 1):
            for s in range(sides):
                q = base + k * R + s
                self.tri += [(q, q + 1, q + R + 1), (q, q + R + 1, q + R)]
        if tip:
            end = len(self.pos); self.pos.append(path[-1] + unit(path[-1] - path[-2]) * radii[-1]); self.uv.append((u0, 1)); self.w.append(weights[-1])
            for s in range(sides): self.tri.append((base + (n - 1) * R + s, base + (n - 1) * R + s + 1, end))


def slim_arms(m, b, spec_upper, spec_fore):
    """sleeves pulled in towards the arm's bones, so painted skin doesn't look like a sleeve. spec: (share at start, at end, from how far along)"""
    P, JP = m.P, m.JP
    hands = m.share('Hand', 'Finger')
    for side, sx in (('L', 1), ('R', -1)):
        sh, el, wr = JP[f'{side}_UpperArm'], JP[f'{side}_Forearm'], JP[f'{side}_Hand']
        for a0, a1, (f0, f1, t0), last in ((sh, el, spec_upper, False), (el, wr, spec_fore, True)):
            c, t = segment(P, a0, a1)
            arm = b & (P[:, 0] * sx > abs(sh[0]) + 1) & (hands < .5) & (np.linalg.norm(P - c, axis=1) < 11) & (t > t0) & (t < (1 if last else .999))
            k = f0 + (f1 - f0) * t
            if last: k = k + (1 - k) * smooth(.88, 1, t)
            P[arm] = c[arm] + (P[arm] - c[arm]) * k[arm, None]


def of_material(m, mat):
    b = np.zeros(len(m.P), bool); b[np.unique(np.concatenate([T.ravel() for mm, T in m.tris if mm == mat]))] = True
    return b


# ---------------------------------------------------------------------------------------------------------------- Brayden
def brayden():
    m = Person('Brayden')
    P, JP = m.P, m.JP
    eye = (JP['LEye'] + JP['REye']) / 2
    mouth = (JP['MUpperLip'] + JP['MBottomLip']) / 2
    ankle = JP['L_Foot'][2]
    neck = JP['Neck']

    # --- the cap comes off (its crown and peak have their own islands of the head's sheet)
    def cap(T):
        uv = m.U[T]; u, v = uv[..., 0], uv[..., 1]
        crown = ((v < .31) & (u > .19)).all(1)
        peak = ((v > .76) & ((u < .31) | (u > .66))).all(1)
        return crown | peak
    m.drop('head', cap)

    # --- sleepy: the upper lids hang lower
    for side in 'LR':
        lid = m.share(f'{side}EyeBlinkTop')
        P[:, 2] -= .34 * lid
    body_ids = np.unique(np.concatenate([T.ravel() for mm, T in m.tris if mm == 'body']))
    b = np.zeros(len(P), bool); b[body_ids] = True
    hands = m.share('Hand', 'Finger')
    # --- thongs: the runners pressed down into bare feet on flat soles
    feet = b & (P[:, 2] < ankle - 1) & (m.share('Foot', 'Toe') > .5)
    z = P[feet, 2]
    P[feet, 2] = np.where(z > 2.6, 2.6 + (z - 2.6) * np.interp(P[feet, 1], [-18, -8, 2, 8], [.42, .55, .9, 1.0]), z)
    for side, sx in (('L', 1), ('R', -1)):
        f = feet & (P[:, 0] * sx > 0)
        cx = JP[f'{side}_Foot'][0]
        toe = JP[f'{side}_Toe0']
        x0 = np.interp(P[f, 1], [toe[1], JP[f'{side}_Foot'][1]], [toe[0], cx])
        P[f, 0] = x0 + (P[f, 0] - x0) * .9

    # --- the clothes, painted by where each texel is
    skin_col = None
    mask, pos, nrm, (hand_w, foot_w) = m.maps('body', attrs=(hands, m.share('Foot', 'Toe')))
    tex = m.tex['body'][1]
    sk = mask & (hand_w > .9)
    skin_col = np.median(tex[sk][:, :3], axis=0)
    lum = tex[..., :3].mean(-1)
    folds = np.clip(1 + (lum - gaussian_filter(lum, 14)) * 1.1, .7, 1.3) # (the cloth's own creases, kept)
    x, y, zz = pos[..., 0], pos[..., 1], pos[..., 2]
    ax = np.abs(x)
    sh, el = JP['L_UpperArm'], JP['L_Forearm']
    q = np.stack([ax, y, zz], -1)
    _, tu = segment(q, sh, el)
    along = (q - sh) @ unit(el - sh)
    armish = (ax > sh[0] - .5) & (zz > 88)
    wrist = np.linalg.norm(JP['L_Hand'] - sh)
    waist = JP['Pelvis'][2] + 9
    cuffband = armish & (along > wrist - 8) & ((hand_w < .5) | (lum < .22))
    shirt = mask & (((zz > waist) & (hand_w < .5)) | cuffband)
    trackies = mask & (zz <= waist) & (zz > ankle - 1.5) & (hand_w < .5) & ~shirt
    shoe = mask & ~shirt & ~trackies & (hand_w < .5) & (zz <= ankle - 1.5)
    bare = shoe
    # skin on the arms and feet
    mot = 1 + (noise3(pos, 2.4, 2) - .5) * .10 + (noise3(pos, .35, 3) - .5) * .08
    skin = (skin_col * .93 + skin_col.mean() * .07) * mot[..., None]
    m.paint('body', (mask & (bare | shoe)).astype(np.float32), skin)
    m.flatten('body', (mask & shoe) * 1.0 + (mask & shirt) * .45 + (mask & trackies) * .25)
    # the hoodie: a faded purple, washed out in patches, with stains
    fade = (noise3(pos, 7, 4) - .5) * .16 + (noise3(pos, .5, 5) - .5) * .08
    cloth = np.array([.36, .29, .43]) * (folds * (1 + fade))[..., None]
    for cx_, cz_, r_, col, k in ((3.5, 118, 3.4, (.38, .24, .13), .75), (-6, 112, 2.0, (.42, .28, .14), .65), (6.5, 126, 1.3, (.33, .2, .12), .7), (-2, 107, 1.1, (.4, .25, .12), .6), (8, 109, 2.6, (.2, .17, .2), .4)):
        d = np.hypot(x - cx_, zz - cz_) / r_ + (noise3(pos, 1.3, 6) - .5) * 1.1
        s = ((1 - smooth(.6, 1.05, d)) + .5 * np.exp(-((d - 1) / .12) ** 2)) * (nrm[..., 1] < 0)
        cloth = cloth * (1 - (s * k)[..., None]) + np.array(col) * (s * k)[..., None]
    # NOT ME, across the chest
    W_, H_ = 800, 220
    im = Image.new('L', (W_, H_), 0); dr = ImageDraw.Draw(im)
    font = ImageFont.truetype('/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf', 170)
    bb = dr.textbbox((0, 0), 'NOT ME', font=font); dr.text(((W_ - (bb[2] - bb[0])) / 2 - bb[0], (H_ - (bb[3] - bb[1])) / 2 - bb[1]), 'NOT ME', 255, font=font)
    ink = np.asarray(im, np.float32) / 255
    wide, mid = 23.0, JP['L_UpperArm'][2] - 11.5
    px = ((x + wide / 2) / wide * W_).astype(int); py = ((mid + wide * H_ / W_ / 2 - zz) / (wide * H_ / W_) * H_).astype(int)
    on = (px >= 0) & (px < W_) & (py >= 0) & (py < H_) & (nrm[..., 1] < -.15) & (ax < 13)
    pr = np.where(on, ink[py.clip(0, H_ - 1), px.clip(0, W_ - 1)], 0) * (.72 + .28 * smooth(.3, .55, noise3(pos, .6, 8)))
    cloth = cloth * (1 - pr[..., None]) + np.array([.86, .83, .72]) * folds[..., None] * pr[..., None]
    # ribbed bands at the cuffs and the bottom, a kangaroo pocket
    hem = cuffband | (zz < waist + 2.2)
    cloth = cloth * np.where(hem, .76 + .1 * np.sin(x * 2 * math.pi / .8), 1.0)[..., None]
    pocket = (y < 0) & (((np.abs(zz - waist - 12) < .3) & (ax < 7)) | ((np.abs(ax - 7 - (waist + 12 - zz) * .55) < .3) & (zz < waist + 12) & (zz > waist + 3)))
    cloth = cloth * np.where(pocket, .65, 1.0)[..., None]
    m.paint('body', shirt.astype(np.float32), cloth)
    # trackies: grey marl with a cord and two pockets
    marl = np.array([.45, .46, .48]) * (folds * (1 + (noise3(pos, .3, 9) - .5) * .28 + (noise3(pos, 9, 10) - .5) * .12))[..., None]
    band = smooth(waist - 3.6, waist - 3.0, zz)
    marl = marl * (1 - .22 * band)[..., None]
    cord = (np.abs(ax - 1.4) < .35) & (y < 0) & (zz > waist - 13)
    marl = np.where(cord[..., None], np.array([.80, .80, .78]), marl)
    cuff = zz < ankle + 3.5
    marl = marl * np.where(cuff, .78, 1.0)[..., None]
    m.paint('body', trackies.astype(np.float32), marl)
    # thongs: black rubber under the foot, a strap from between the toes to each side
    sole = shoe & (zz < 2.3)
    m.paint('body', sole.astype(np.float32), np.array([.09, .10, .12]) * (1 + (noise3(pos, .5, 11) - .5) * .4)[..., None])
    strap = np.zeros(mask.shape, bool)
    for side in 'LR':
        ft, toe = JP[f'{side}_Foot'], JP[f'{side}_Toe0']
        sx = 1 if ft[0] > 0 else -1
        a = np.array([toe[0] - sx * 1.6, toe[1] - 2.0])
        for out in (-5.0, 5.5):
            bpt = np.array([ft[0] * .5 + toe[0] * .5 + sx * out, ft[1] * .65 + toe[1] * .35])
            ab = bpt - a
            t = np.clip(((pos[..., :2] - a) @ ab) / (ab @ ab), 0, 1)
            strap |= (np.linalg.norm(pos[..., :2] - a - t[..., None] * ab, axis=-1) < .75) & (x * sx > 0)
    m.paint('body', (shoe & strap & (zz >= 2.3) & (nrm[..., 2] > -.2)).astype(np.float32), np.array([.07, .08, .14]))
    toes = shoe & (zz >= 2.3) & (y < JP['L_Toe0'][1] - 2.5)
    lines = np.zeros(mask.shape, np.float32)
    for side in 'LR':
        toe = JP[f'{side}_Toe0']
        for o in (-1.9, -.1, 1.5, 3.0):
            sx = 1 if toe[0] > 0 else -1
            lines = np.maximum(lines, np.exp(-((x - (toe[0] + sx * o - sx * .4)) / .17) ** 2))
    m.paint('body', toes * lines * .45, np.array([.2, .1, .07]))

    # --- scruffy face: thick patchy stubble, moustache and chin; bags under the eyes
    mask, pos, nrm, _ = m.maps('head')
    x, y, zz = pos[..., 0], pos[..., 1], pos[..., 2]
    face = mask & (y < eye[1] + 7.0) & (zz < eye[2] - 2.0) & (zz > mouth[2] - 6.5)
    lips = np.exp(-((x / 2.7) ** 2 + ((zz - mouth[2]) / 1.05) ** 2) ** 3)
    jaw = face * smooth(-2.0, 1.2, (mouth[2] + .6 + np.minimum(np.abs(x), 7) ** 2 * .07) - zz)
    lip_top = face * np.exp(-((x / 3.4) ** 4 + ((zz - mouth[2] - 1.5) / .75) ** 4))
    area = np.clip(np.maximum(jaw, lip_top) - lips, 0, 1)
    patch = (smooth(.22, .7, noise3(pos, 1.3, 12)) * .5 + .5) * smooth(mouth[2] - 6.6, mouth[2] - 4.2, zz)
    m.paint('head', area * patch * .36, np.array([.13, .09, .07]))
    hairs = smooth(.56, .80, noise3(pos, (.13, .13, .3), 13))
    m.paint('head', area * hairs * patch * .9, np.array([.09, .055, .035]))
    for sx in (1, -1):
        e = JP['LEye' if sx > 0 else 'REye']
        bag = np.exp(-(((x - e[0]) / 1.5) ** 2 + ((zz - (e[2] - 1.35)) / .42) ** 2)) * (y < e[1] + 1)
        m.paint('head', mask * bag * .32, np.array([.22, .12, .14]))

    # --- dreadlocks: a matted scalp where the cap was, and 28 thick ropes
    Hd = JP['Head']
    head_ids = np.unique(np.concatenate([T.ravel() for mm, T in m.tris if mm == 'head']))
    hv = P[head_ids]
    near = hv[(hv[:, 2] > eye[2] - 3) & (hv[:, 2] < eye[2] + 7)]
    print('head y', near[:, 1].min().round(1), near[:, 1].max().round(1), 'x', np.abs(near[:, 0]).max().round(1), 'top', hv[:, 2].max().round(1), 'Head', JP['Head'].round(1))
    cy, rx, ry, rz = eye[1] + 9.0, 7.9, 10.0, 8.4
    c0 = np.array([0, cy, eye[2] + 3.2])
    print('skull', round(float(cy), 1), rx, ry, 'eye', eye.round(1))
    def dome(th, ph, lift=0.0): # th from the crown, ph round (0 = front)
        d = np.array([math.sin(th) * math.sin(ph), -math.sin(th) * math.cos(ph), math.cos(th)])
        k = abs(d / [rx, ry, rz]); r = 1 / np.sum(k ** 2.4) ** (1 / 2.4)
        return c0 + d * (r + lift)
    def rim(ph): # how far down the scalp goes: high over the forehead, lowest at the nape
        front = abs(math.atan2(math.sin(ph), math.cos(ph)))
        return np.interp(front, [0, .6, 1.2, 2.0, math.pi], [1.3, 1.34, 1.6, 2.45, 2.7])
    NA, NR = 28, 7
    spos, suv, sw, stri = [], [], [], []
    for i in range(NR + 1):
        for k in range(NA + 1):
            ph = 2 * math.pi * k / NA; th = rim(ph) * i / NR
            lift = (.5 + .4 * math.sin(k * 5.1 + i * 2.7)) * min(1, (NR - i) / 2) if 0 < i < NR else .05
            spos.append(dome(th, ph, lift)); suv.append((k / NA * 3, i / NR * .9)); sw.append({'Head': 1})
    for i in range(NR):
        for k in range(NA):
            q = i * (NA + 1) + k
            stri += [(q, q + NA + 1, q + NA + 2), (q, q + NA + 2, q + 1)]
    col = (.48, .34, .20)
    scalp = np.clip(np.array(col, np.float32) * .48 * (1 + (gaussian_filter(rng.random((256, 256)), 1.6) - .5) * 4.5)[..., None], 0, 1)
    m.add('new_brayden_scalp', spos, [(u % 1.0001 / 1, v) if u <= 1 else (u - int(u), v) for u, v in suv], sw, stri, scalp)

    # what the ropes must stay outside of: the head, neck, shoulders
    solid = np.concatenate([P, np.array(spos)])
    ids = np.unique(np.concatenate([T.ravel() for _, T in m.tris]))
    pts = np.concatenate([P[ids], np.array(spos)]); nrms = np.concatenate([m.N[ids], m.normals_of(np.array(spos), np.array(stri))])
    out_dir = nrms[len(ids):]
    if np.mean(np.sum(out_dir * (np.array(spos) - c0), axis=1)) < 0: nrms[len(ids):] *= -1
    tree = cKDTree(pts)
    tubes = Tubes()
    roots = []
    for ring, count, off in ((.14, 4, .4), (.48, 7, .1), (.76, 9, .45), (.99, 11, 0)):
        for k in range(count):
            ph = 2 * math.pi * (k + off) / count + rng.uniform(-.12, .12)
            roots.append((ring * rim(ph), ph))
    roots = [(th, ph) for th, ph in roots if not (abs(math.atan2(math.sin(ph), math.cos(ph))) < .25 and th > .7)]
    for th, ph in roots:
        p = dome(th, ph, .2); L = rng.uniform(17, 27); seg = 8; step = L / seg
        front = math.cos(ph); side = 1 if math.sin(ph) >= 0 else -1
        down = unit(dome(th + .12, ph) - dome(th, ph)) # (lying back over the head, not standing off it)
        d = unit(down + unit(p - c0) * .18 + np.array([side * .5 * max(0, front), .7 * max(0, front), 0]) + rng.uniform(-.12, .12, 3))
        path = [p - unit(p - c0) * .6]
        r0 = rng.uniform(.95, 1.2)
        q = p.copy()
        for k in range(seg):
            d = unit(d * .66 + np.array([rng.uniform(-.08, .08), rng.uniform(-.06, .1), -.42 - .03 * k]))
            q = q + d * step
            for _ in range(3):
                dist, i = tree.query(q, 6)
                n = unit(nrms[i].sum(0)); base = pts[i[0]]
                sd = np.dot(q - base, n)
                if sd < r0 + .25 and dist[0] < 9: q = q + n * (r0 + .25 - sd)
            if q[1] < cy - ry + 3.5 and abs(q[0]) < rx - .6 and eye[2] - 13 < q[2] < eye[2] + 5: # (never over his face)
                q[0] = side * (rx - .3)
            path.append(q.copy())
        radii = [r0 * (1.0 - .28 * k / seg) * rng.uniform(.9, 1.12) for k in range(seg + 1)]
        # the lower down, the more it stays with the neck and shoulders: a little swing against the head's turning
        ws = []
        for c in path:
            drop = smooth(Hd[2] + 2, neck[2] - 6, c[2])
            ws.append({'Head': 1 - .75 * drop, 'Neck': .4 * drop, 'Spine2': .35 * drop + 1e-6})
        tubes.add(np.array(path), radii, ws, sides=5)
    m.add('new_brayden_dreads', tubes.pos, tubes.uv, tubes.w, tubes.tri, rope_texture(col) * (.5 + .5 * smooth(0, .5, np.arange(256) / 255))[:, None, None])
    short = 0
    for th, ph, L in ((.93, .42, 8.5), (.93, -.48, 10), (.86, .78, 12), (.88, -.82, 9), (.8, .2, 5.5), (.76, -.22, 6.5)):
        p = dome(th, ph, .5); side = 1 if ph > 0 else -1
        d = unit(dome(th + .12, ph) - dome(th, ph)) + np.array([side * .5, -.15, 0]); q = p.copy(); path = [p - unit(p - c0) * .5]
        for k in range(5):
            d = unit(d * .6 + np.array([side * .12 + rng.uniform(-.05, .05), rng.uniform(-.05, .05), -.55]))
            q = q + d * (L / 5)
            dist, i = tree.query(q, 6); n = unit(nrms[i].sum(0)); depth = np.dot(q - pts[i[0]], n)
            if depth < .9 and dist[0] < 7: q = q + n * (.9 - depth)
            path.append(q.copy())
        tubes.add(np.array(path), [.75 - .045 * k for k in range(6)], [{'Head': 1}] * 6, sides=5); short += 1
    print('ropes', len(roots), '+', short, 'short')
    m.write('New_Male_Brayden', ('Male_Adult_17', 'New_Brayden'))


def apron(m, name, colour, waist, length, check=False):
    """a half apron and its tie, lying over whatever is under it and moving with the hips and thighs"""
    P, JP = m.P, m.JP
    ids = np.flatnonzero(of_material(m, 'body') & (np.abs(P[:, 0]) < 24) & (P[:, 2] > 60) & (P[:, 2] < waist + 8))
    tris = np.concatenate([T for mm, T in m.tris if mm == 'body'])
    tris = tris[np.isin(tris, ids).all(1)]
    bary = np.array([(a, b_, 1 - a - b_) for a in np.linspace(0, 1, 7) for b_ in np.linspace(0, 1 - a, 7)])
    cloud = np.einsum('kc,tcd->tkd', bary, P[tris]).reshape(-1, 3)
    body_tree = cKDTree(P[ids])
    cy = JP['Pelvis'][1] + 1.5
    ang = np.arctan2(cloud[:, 0], -(cloud[:, 1] - cy)); rad = np.hypot(cloud[:, 0], cloud[:, 1] - cy)
    def radius(a, z):
        near = (np.abs(np.arctan2(np.sin(ang - a), np.cos(ang - a))) < .13) & (np.abs(cloud[:, 2] - z) < 2.2)
        return rad[near].max() if near.any() else 0
    def weights_at(p):
        d, i = body_tree.query(p, 6)
        acc = {}
        for dd, ii in zip(d, ids[i]):
            for j, w in zip(m.J[ii], m.W[ii]):
                if w > 0: acc[m.names[j]] = acc.get(m.names[j], 0) + w / (dd + 1)
        total = sum(acc.values())
        out = {k: v / total * .7 for k, v in acc.items()}
        out['Pelvis'] = out.get('Pelvis', 0) + .3
        return out
    z1, z0 = waist + .5, waist + .5 - length
    NA, NZ = 17, 8
    angs = np.linspace(-1.25, 1.25, NA); zs = np.linspace(z1, z0, NZ)
    R = np.array([[radius(a, z) for a in angs] for z in zs])
    for k in range(NZ): # hangs straight across the gap between the legs, and doesn't tuck back in
        R[k] = np.maximum(R[k], np.convolve(np.pad(R[k], 2, mode='edge'), np.ones(5) / 5, 'valid'))
        if k: R[k] = np.maximum(R[k], R[k - 1] - .7)
    pos_, uv, ws, tr = [], [], [], []
    for k, z in enumerate(zs):
        for i, a in enumerate(angs):
            r = R[k, i] + 1.1 + .22 * math.sin(i * 1.9) * k / NZ
            p = np.array([math.sin(a) * r, cy - math.cos(a) * r, z])
            pos_.append(p); uv.append((.04 + .92 * i / (NA - 1), .03 + .84 * k / (NZ - 1))); ws.append(weights_at(p))
    for k in range(NZ - 1):
        for i in range(NA - 1):
            q = k * NA + i
            tr += [(q, q + NA, q + NA + 1), (q, q + NA + 1, q + 1)]
    NT = 28; base = len(pos_)
    for k, z in enumerate((z1 + 1.8, z1 - 1.2)):
        for i in range(NT + 1):
            a = 2 * math.pi * i / NT - math.pi
            r = radius(a, z) + 1.35
            p = np.array([math.sin(a) * r, cy - math.cos(a) * r, z])
            pos_.append(p); uv.append((i / NT, .91 + .07 * k)); ws.append(weights_at(p))
    for i in range(NT):
        q = base + i
        tr += [(q, q + NT + 1, q + NT + 2), (q, q + NT + 2, q + 1)]
    W_, H_ = 512, 256
    canvas = np.array(colour, np.float32) * (1 + (rng.random((H_, W_)) - .5) * .18 + (gaussian_filter(rng.random((H_, W_)), 9) - .5) * 3.2)[..., None]
    canvas[int(H_ * .84):int(H_ * .875), :] *= .7 # (the bottom hem)
    canvas[int(H_ * .36):int(H_ * .385), int(W_ * .16):int(W_ * .84)] *= .55 # (the pocket's mouth)
    for cx_ in (.16, .5, .835): canvas[int(H_ * .37):int(H_ * .7), int(W_ * cx_):int(W_ * cx_) + 4] *= .68
    canvas[int(H_ * .7):int(H_ * .715), int(W_ * .16):int(W_ * .84)] *= .68
    canvas[int(H_ * .9):, :] *= .72 # (the tie round the waist)
    if check:
        yy_, xx_ = np.mgrid[0:H_, 0:W_]
        canvas = canvas * (1 - .22 * (((xx_ // 14) % 2) + ((yy_ // 14) % 2)))[..., None] + .08
    m.add(name, pos_, uv, ws, tr, np.clip(canvas, 0, 1))


def recolour(m, where, colour, keep=1.0, smooth_px=2.0, mat='body'):
    """cloth in a new colour, its own creases and shading kept"""
    lum = m.tex[mat][1][..., :3].mean(-1)
    folds = np.clip(1 + (gaussian_filter(lum, smooth_px) / (gaussian_filter(lum, 24) + .02) - 1) * keep, .6, 1.45)
    m.paint(mat, where * 1.0, np.array(colour, np.float32) * folds[..., None] if np.ndim(colour) == 1 else colour * folds[..., None])


def rehair(a, amount, colour, contrast=1.1):
    """hair (or anything) in a new colour, strand by strand"""
    l = a[..., :3].mean(-1)
    base = max(.05, float((l * amount).sum() / max(1, amount.sum())))
    new = np.clip(np.array(colour, np.float32) * ((l / base) ** contrast)[..., None], 0, 1)
    k = amount[..., None]
    a[..., :3] = a[..., :3] * (1 - k) + new * k


class Head:
    """the head's texels by where they are: hair, brows, face"""
    def __init__(self, m):
        JP = m.JP
        self.eye = (JP['LEye'] + JP['REye']) / 2
        self.mouth = (JP['MUpperLip'] + JP['MBottomLip']) / 2
        self.mask, self.pos, self.nrm, _ = m.maps('head')
        self.tex = m.tex['head'][1]
        x, y, z = self.pos[..., 0], self.pos[..., 1], self.pos[..., 2]
        self.x, self.y, self.z = x, y, z
        e = self.eye
        cheek = self.mask & (np.abs(z - e[2] + 3) < 1) & (np.abs(np.abs(x) - 4) < 1.2) & (y < e[1] + 3)
        self.skin = np.median(self.tex[cheek][:, :3], axis=0)

    def hair(self, front=6.4):
        """how hairy each texel is: above and behind the hairline, and unlike the skin"""
        e = self.eye; x, y, z = np.abs(self.x), self.y - e[1], self.z - e[2]
        line = np.where(y < 8, np.interp(x, [0, 4, 6, 8], [front, front - .6, 2.5, -1]), np.interp(y, [8, 11, 14, 30], [-1, -2, -7, -9]))
        unlike = smooth(.05, .16, np.linalg.norm(self.tex[..., :3] - self.skin, axis=-1))
        return self.mask * np.clip(smooth(1.0, 2.6, z - line) + unlike * smooth(-4, -.5, z - line) * ((x > 5) | (z > front - 1.5)), 0, 1)

    def brows(self):
        e = self.eye
        dark = smooth(.02, .14, float(self.skin.mean()) - self.tex[..., :3].mean(-1))
        return self.mask * np.exp(-(((np.abs(self.x) - 3.2) / 2.3) ** 4 + ((self.z - e[2] - 1.9) / .75) ** 4)) * (self.y < e[1] + 2) * dark

    def face(self):
        e = self.eye
        return self.mask * (self.z > e[2] - 9) * (self.z < e[2] + 7) * (self.y < e[1] + 7)


def stubble(m, h, strength, colour, seed=13):
    e, mouth = h.eye, h.mouth
    x, y, z = h.x, h.y, h.z
    face = h.mask & (y < e[1] + 7.0) & (z < e[2] - 2.0) & (z > mouth[2] - 6.5)
    lips = np.exp(-((x / 2.7) ** 2 + ((z - mouth[2]) / 1.05) ** 2) ** 3)
    jaw = face * smooth(-2.0, 1.2, (mouth[2] + .6 + np.minimum(np.abs(x), 7) ** 2 * .07) - z)
    lip_top = face * np.exp(-((x / 3.4) ** 4 + ((z - mouth[2] - 1.5) / .75) ** 4))
    area = np.clip(np.maximum(jaw, lip_top) - lips, 0, 1) * (smooth(.2, .7, noise3(h.pos, 1.3, seed - 1)) * .5 + .5) * smooth(mouth[2] - 6.6, mouth[2] - 4.2, z)
    c = np.array(colour, np.float32)
    m.paint('head', area * .26 * strength, c * 1.3)
    m.paint('head', area * smooth(.56, .80, noise3(h.pos, (.13, .13, .3), seed)) * .9 * strength, c)


def age(m, h, amount):
    """lines: forehead, between the brows, beside the eyes and mouth; bags; a little mottling"""
    e, mouth = h.eye, h.mouth
    x, y, z = h.x, h.y, h.z
    f = h.face() * (y < e[1] + 4)
    wob = (noise3(h.pos, 1.1, 21) - .5) * .5
    dark = h.skin * np.array([.66, .55, .52])
    def line(d, w=.11): return np.exp(-(d / w) ** 2)
    lines = 0
    for dz, wide in ((3.6, 3.6), (4.5, 3.9), (5.3, 3.0)):
        lines = lines + line(z - e[2] - dz - wob - x * x * -.02) * smooth(wide + .6, wide - .6, np.abs(x)) * .8
    for sx in (1, -1):
        for dz, slope in ((.15, .35), (-.5, -.1), (.7, .7)):
            lines = lines + line(z - e[2] - dz - (x * sx - 4.9) * slope, .09) * smooth(4.5, 4.9, x * sx) * smooth(6.4, 5.8, x * sx)
        nx = 1.9 + (mouth[2] + 2.6 - z) * .34 # (nose to mouth corner and on down)
        lines = lines + line(x * sx - nx - wob * .3, .17) * smooth(mouth[2] - 1.8, mouth[2], z) * smooth(e[2] - 2.4, e[2] - 3.4, z)
        lines = lines + line(np.hypot((x * sx - abs(e[0])) / 1.5, (z - e[2] + .35) / 1.15) - 1.0, .09) * (z < e[2] - .9) * .9
        lines = lines + line(x * sx - .55 - (z - e[2] - 1.5) * .12, .09) * smooth(.8, 1.4, z - e[2]) * smooth(3.0, 2.2, z - e[2]) * .7
    m.paint('head', f * np.clip(lines, 0, 1) * .5 * amount, dark)
    m.paint('head', f * smooth(.6, .85, noise3(h.pos, .45, 22)) * .16 * amount, dark)


def curl(tubes, root, n, length, r, turns, coil, sway=None):
    """one corkscrew lock out of the scalp"""
    a = unit(np.cross(n, [0, 0, 1.0] if abs(n[2]) < .9 else [1.0, 0, 0])); b = np.cross(n, a)
    ph = rng.random() * 6.28
    path = []
    for k in range(7):
        f = k / 6; an = ph + f * turns * 6.28
        path.append(root + n * (length * f * .55) + np.array([0, 0, -length * .55 * f * f]) + (a * math.cos(an) + b * math.sin(an)) * coil * min(1, f * 3))
    tubes.add(np.array(path), [r * (1 - .5 * k / 6) for k in range(7)], [{'Head': 1}] * 7, sides=3, tip=False)


def scalp_points(m, h, count, front=5.8, spread=0.0):
    """points (and normals) well spread over the hairy part of the head"""
    ids = np.flatnonzero(of_material(m, 'head'))
    e = h.eye; q = m.P[ids] - e
    line = np.where(q[:, 1] < 8, np.interp(np.abs(q[:, 0]), [0, 4, 6, 8], [front, front - .5, 2.8, 1]), np.interp(q[:, 1], [8, 11, 14, 30], [1, -.5, -5, -6]))
    ids = ids[(q[:, 2] > line + .3) & (q[:, 1] > 0)]
    chosen = [ids[rng.integers(len(ids))]]
    d = np.linalg.norm(m.P[ids] - m.P[chosen[0]], axis=1)
    while len(chosen) < count:
        i = int(np.argmax(d * (1 + rng.random(len(ids)) * .3)))
        chosen.append(ids[i]); d = np.minimum(d, np.linalg.norm(m.P[ids] - m.P[ids[i]], axis=1))
    centre = np.array([0, e[1] + 9, e[2] + 1])
    out = []
    for i in chosen:
        n = unit(m.N[i]); n = n if np.dot(n, m.P[i] - centre) > 0 else -n
        out.append((m.P[i].copy(), n))
    return out


def glasses(m, name, colour):
    e = (m.JP['LEye'] + m.JP['REye']) / 2
    ids = np.flatnonzero(of_material(m, 'head'))
    near = m.P[ids][(np.abs(np.abs(m.P[ids, 0]) - 3.2) < 2.6) & (np.abs(m.P[ids, 2] - e[2]) < 2.4)]
    yf = np.percentile(near[:, 1], 2) - .45
    side_x = np.abs(m.P[ids][(np.abs(m.P[ids, 2] - e[2]) < 1.2) & (np.abs(m.P[ids, 1] - e[1] - 7) < 2.5), 0]).max()
    t = Tubes(); hw = {'Head': 1}
    def wire(path, r=.17): t.add(np.array(path), [r] * len(path), [hw] * len(path), sides=4, tip=False)
    cz = e[2] - .45
    for sx in (1, -1):
        cx = sx * 3.15
        ring = []
        for k in range(17):
            a = 2 * math.pi * k / 16; c, sn = math.cos(a), math.sin(a)
            ring.append(np.array([cx + math.copysign(abs(c) ** .7, c) * 2.25, yf + abs(c) * abs(c) * .45 * (c * sx > 0), cz + math.copysign(abs(sn) ** .7, sn) * 1.45]))
        wire(ring)
        wire([np.array([sx * 5.4, yf + .45, cz + .6]), np.array([sx * (side_x + .25), e[1] + 2.5, cz + .7]), np.array([sx * (side_x + .35), e[1] + 8, cz + .6]), np.array([sx * (side_x - .2), e[1] + 10.2, cz - 1.6])], .14)
    wire([np.array([-.9, yf, cz + .5]), np.array([0, yf - .25, cz + .85]), np.array([.9, yf, cz + .5])], .14)
    m.add(name, t.pos, t.uv, t.w, t.tri, np.ones((8, 8, 3)) * np.array(colour))


def body_maps(m):
    mask, pos, nrm, (hand_w,) = m.maps('body', attrs=(m.share('Hand', 'Finger'),))
    return mask & (hand_w < .5), pos, nrm, mask & (hand_w >= .5)


# ---------------------------------------------------------------------------------------------------------------- Nan
def nan():
    m = Person('Female_Adult_09')
    P, JP = m.P, m.JP
    e = (JP['LEye'] + JP['REye']) / 2
    grey = (.68, .67, .66)
    # her pinned-back locks and side strands off: short curls instead
    def tail(T):
        uv = m.U[T]; u, v = uv[..., 0], uv[..., 1]
        return ((u > .66) & (v < .3)).all(1) & (P[T][..., 1].mean(1) > e[1] + 13) & (P[T][..., 2].mean(1) < e[2] + 3)
    m.drop('head', tail)
    m.drop('opacity', lambda T: (P[T][..., 1].mean(1) > e[1] + 2.5) | ((np.abs(P[T][..., 0]).mean(1) > 4.6)))
    h = Head(m)
    hair = h.hair(5.8)
    brows = h.brows()
    rehair(h.tex, hair, grey, .8)
    m.paint('head', brows * .8, np.array([.52, .5, .48]))
    age(m, h, 1.25)
    op = m.tex['opacity'][1]
    om, opos, _, _ = m.maps('opacity')
    rehair(op, (om & (op[..., 3] > .02) & ~((opos[..., 1] < e[1] + 1.5) & (np.abs(opos[..., 2] - e[2]) < 1.3))) * 1.0, grey, .8)
    m.paint('head', h.face() * (1 - hair) * .12, h.tex[..., :3].mean(-1, keepdims=True) * np.array([1.06, .99, .95])) # (paler)
    t = Tubes()
    for p, n in scalp_points(m, h, 85):
        curl(t, p - n * .3, n, rng.uniform(1.8, 3.0), rng.uniform(.45, .62), rng.uniform(.9, 1.3), rng.uniform(.5, .75))
    y, x = np.mgrid[0:128, 0:64]
    tex = np.clip(np.array(grey) * (.78 + .5 * gaussian_filter(rng.random((128, 64)), (4, .6)) ** 2 + .12 * np.sin(y / 5))[..., None], 0, 1)
    m.add('new_nan_curls', t.pos, t.uv, t.w, t.tri, tex)
    glasses(m, 'new_nan_glasses', (.24, .08, .07))
    # the cardigan in a soft knitted blue, buttoned; a floral-check apron to the knee
    on, pos, nrm, hands = body_maps(m)
    x, y, z = pos[..., 0], pos[..., 1], pos[..., 2]
    waist = JP['Pelvis'][2] + 9
    tex = m.tex['body'][1]
    cardi = on & (z > waist - 22) & (np.abs(x) > 2.0) & ~((tex[..., 0] > .6) & (tex[..., 2] > .55))
    cardi &= (tex[..., :3].mean(-1) < .66)
    knit = 1 + .09 * np.sin((x + np.abs(((z / 1.3) % 2) - 1) * .5) * 2 * math.pi / .8) + (noise3(pos, .35, 31) - .5) * .22
    recolour(m, cardi, np.array([.36, .46, .60], np.float32) * knit[..., None], .8, 3)
    skirt = on & (z <= waist - 3) & (z > 12) & (np.abs(x) < 24) & ~cardi
    recolour(m, skirt, (.24, .20, .22), .8)
    m.flatten('body', cardi * .3)
    apron(m, 'new_nan_apron', (.72, .66, .55), JP['Pelvis'][2] + 11, 46, check=True)
    m.write('New_Female_Nan', ('Female_Adult_09', 'New_Nan'))


# ---------------------------------------------------------------------------------------------------------------- Davo
def davo():
    m = Person('Male_Adult_07')
    P, JP = m.P, m.JP
    e = (JP['LEye'] + JP['REye']) / 2
    # the quiff pressed flat
    crown = e[2] + 8.2
    for mat in ('head', 'opacity'):
        ids = np.flatnonzero(of_material(m, mat) & (P[:, 2] > crown))
        P[ids, 2] = crown + (P[ids, 2] - crown) * .34
    m.drop('opacity', lambda T: P[T][..., 2].mean(1) > e[2] + 5)
    h = Head(m)
    hair = h.hair(6.0)
    brows = h.brows()
    brown = (.27, .20, .14)
    rehair(h.tex, hair, brown, 1.0)
    # thinning: the scalp shows through on top and at the temples
    thin = np.exp(-(((h.x / 5.2) ** 2) + ((h.y - e[1] - 6) / 6.5) ** 2) ** 2) * (h.z > e[2] + 4) + .45 * np.exp(-(((np.abs(h.x) - 4.2) / 1.4) ** 2 + ((h.z - e[2] - 6.8) / 1.3) ** 2)) * (h.y < e[1] + 6)
    wisps = smooth(.45, .75, noise3(h.pos, (.16, 1.1, .5), 41))
    brow_skin = np.median(h.tex[h.mask & (np.abs(h.z - e[2] - 4) < .8) & (np.abs(h.x) < 2.5) & (h.y < e[1] + 3)][:, :3], axis=0)
    m.paint('head', hair * np.clip(thin, 0, 1) * (.85 - .6 * wisps), brow_skin * np.array([.95, .92, .9]) * (1 + (noise3(h.pos, .7, 42) - .5) * .12)[..., None])
    stubble(m, h, .85, (.17, .13, .11))
    age(m, h, .7)
    t = Tubes()
    for p, n in scalp_points(m, h, 60, front=7.6):
        if p[1] < e[1] + 6.5: continue
        side = 1 if p[0] > 0 else -1
        d = unit(np.array([side * rng.uniform(0, 1), rng.uniform(-.8, .6), rng.uniform(-.3, .3)]))
        d = unit(d - n * np.dot(d, n))
        L = rng.uniform(1.4, 2.8)
        path = [p - n * .2 + d * (L * k / 4) + n * (math.sin(k / 4 * 2.6) * rng.uniform(.3, .6)) for k in range(5)]
        t.add(np.array(path), [.12, .11, .09, .06, .015], [{'Head': 1}] * 5, sides=3, flat=.5, tip=False)
    m.add('new_davo_hair', t.pos, t.uv, t.w, t.tri, np.clip(np.array(brown) * (.55 + 1.5 * gaussian_filter(rng.random((128, 32)), (5, .5)) ** 2)[..., None], 0, 1))
    # a worn canvas work jacket over a washed-out grey tee, old jeans
    on, pos, nrm, hands = body_maps(m)
    x, y, z = pos[..., 0], pos[..., 1], pos[..., 2]
    tex = m.tex['body'][1]
    r, g, b = tex[..., 0], tex[..., 1], tex[..., 2]
    waist = JP['Pelvis'][2] + 2
    upper = on & (z > waist)
    shirt = upper & (r > g * 1.22) & (np.abs(x) < 12)
    jacket = upper & ~shirt & (b - r < .08) & ~((r > g * 1.22) & (np.abs(x) > 30))
    worn = smooth(.35, .85, noise3(pos, 8, 51)) * .3 + (noise3(pos, .3, 52) - .5) * .55
    edge = np.maximum(smooth(3.0, 0, np.abs(z - JP['L_UpperArm'][2] - 2)), smooth(3, 0, np.abs(z - waist - 1)))
    olive = np.array([.30, .27, .18]) + np.array([.17, .15, .11]) * np.clip(worn + edge * .5, 0, 1)[..., None]
    olive = olive * (1 - .3 * (1 - smooth(.6, 1.15, np.hypot((x - 7) / 3.0, (z - 118) / 4.0) + (noise3(pos, 1.2, 53) - .5) * .8)) * (y < 0))[..., None]
    recolour(m, jacket, olive, .9, 1.5)
    recolour(m, shirt, np.array([.47, .47, .46]) * (1 + (noise3(pos, .25, 54) - .5) * .2)[..., None], .7)
    legs = on & (z <= waist) & (z > 11) & (np.abs(x) < 26)
    wear = np.exp(-(((np.abs(x) - 10) / 5) ** 2 + ((z - 54) / 10) ** 2)) * (y < 0)
    tex[..., :3] = np.where((legs & (wear > .05))[..., None], np.clip(tex[..., :3] * (1 + .8 * wear[..., None]), 0, 1), tex[..., :3])
    m.write('New_Male_Davo', ('Male_Adult_07', 'New_Davo'))


# ---------------------------------------------------------------------------------------------------------------- Vince
def vince():
    m = Person('Male_Adult_03')
    P, JP = m.P, m.JP
    e = (JP['LEye'] + JP['REye']) / 2
    h = Head(m)
    hair = h.hair(6.2)
    brows = h.brows()
    silver = (.56, .56, .59)
    rehair(h.tex, hair, silver, .9)
    comb = noise3(h.pos, (.22, 2.6, .5), 61)
    m.paint('head', hair * smooth(.55, .8, comb) * .35, np.array([.76, .76, .79]))
    m.paint('head', hair * smooth(.45, .2, comb) * .35, np.array([.42, .42, .45]))
    m.paint('head', brows * .6, np.array([.5, .5, .52]))
    age(m, h, .55)
    # a warm tan, clean shaven
    m.paint('head', h.face() * (1 - hair) * .2, h.tex[..., :3] * np.array([.96, .83, .72]))
    op = m.tex['opacity'][1]
    rehair(op, (op[..., 3] > .02).astype(np.float32), silver, .9)
    op[..., :3] = np.maximum(op[..., :3], np.array([.54, .54, .57]))  # (no dark tips: they read as marks on his head)
    on, pos, nrm, hands = body_maps(m)
    x, y, z = pos[..., 0], pos[..., 1], pos[..., 2]
    ax = np.abs(x)
    tex = m.tex['body'][1]
    r, g, b = tex[..., 0].copy(), tex[..., 1].copy(), tex[..., 2].copy()
    lum = (r + g + b) / 3
    sr, sg, sb = (gaussian_filter(c, 2.5) for c in (r, g, b))
    red = (sr > sg * 1.3) & (sr > sb * 1.15)
    shirt = on & red & (z > 90) & (ax < 30)
    cuff = on & red & (ax > 30)
    shoes = on & (z < 10)
    suit = on & ~shirt & ~cuff & ~shoes
    weave = 1 + (noise3(pos, .2, 62) - .5) * .16
    navy = np.array([.085, .095, .135]) * weave[..., None]
    recolour(m, suit, navy, .6, 6)
    recolour(m, shirt | cuff, (.86, .87, .88), .5, 1.5)
    top = JP['Neck'][2] - 4
    tie = shirt & (y < 0) & (ax < np.interp(z, [110, top - 3, top], [2.3, 1.1, 1.5]) ) & (z < top)
    recolour(m, tie, np.array([.33, .04, .07]) * (1 + .25 * (((x + z) / 1.2) % 1 < .25))[..., None], .5, 1.5)
    square = suit & (y < 0) & (x > 7.5) & (x < 11.5) & (z > 130) & (z < 131.6 + .6 * np.sin(x * 2.2))
    m.paint('body', square * 1.0, np.array([.9, .9, .88]))
    recolour(m, shoes, (.05, .045, .045), 1.0)
    m.flatten('body', suit * .25)
    m.write('New_Male_Vince', ('Male_Adult_03', 'New_Vince'))


# ---------------------------------------------------------------------------------------------------------------- Snake
def snake():
    m = Person('Male_Adult_14')
    P, JP = m.P, m.JP
    e = (JP['LEye'] + JP['REye']) / 2
    h = Head(m)
    hair = h.hair(5.0)
    brows = h.brows()
    # shaved to the skin: a blue-grey shadow where the hair was
    skin = h.skin * np.array([1.0, .96, .93]) * (1 + (noise3(h.pos, 1.6, 71) - .5) * .14)[..., None]
    m.paint('head', hair, skin)
    m.paint('head', hair * .36, np.array([.27, .26, .28]))
    m.paint('head', hair * smooth(.68, .9, noise3(h.pos, .16, 72)) * .35, np.array([.13, .11, .10]))
    stubble(m, h, .7, (.14, .11, .10))
    age(m, h, .45)
    for sx in (1, -1): # hollow cheeks, deep-set eyes
        cheek = np.exp(-(((h.x * sx - 4.6) / 1.5) ** 2 + ((h.z - e[2] + 4.6 - (h.x * sx - 4.6) * .5) / 1.2) ** 2))
        m.paint('head', h.face() * cheek * .28, h.skin * .55)
        sock = np.exp(-(((h.x * sx - 3.1) / 1.9) ** 4 + ((h.z - e[2] - .2) / 1.5) ** 4)) * (h.y < e[1] + 1.5)
        m.paint('head', h.face() * sock * .14, np.array([.22, .14, .16]))
    m.paint('head', brows * .5, np.array([.09, .07, .06]))
    # thin
    body = of_material(m, 'body')
    arms = m.share('UpperArm', 'Forearm', 'Hand', 'Finger')
    k = np.interp(P[:, 2], [0, 12, 40, 90, 105, 125, 145, 155], [1, 1, .93, .92, .88, .91, .95, 1])
    cy = JP['Pelvis'][1]
    for sx in (1, -1):
        leg = body & (P[:, 0] * sx > 0) & (P[:, 2] < 80) & (arms < .3)
        cx = np.interp(P[leg, 2], [JP['L_Foot'][2], JP['L_Calf'][2], JP['L_Thigh'][2]], [abs(JP['L_Foot'][0]), abs(JP['L_Calf'][0]), abs(JP['L_Thigh'][0])]) * sx
        P[leg, 0] = cx + (P[leg, 0] - cx) * k[leg]
    trunk = body & (P[:, 2] >= 80) & (arms < .3) & (np.abs(P[:, 0]) < abs(JP['L_UpperArm'][0]))
    P[trunk, 0] *= k[trunk]
    P[body & (arms < .3), 1] = cy + (P[body & (arms < .3), 1] - cy) * k[body & (arms < .3)]
    slim_arms(m, body, (.95, .88, .25), (.9, .92, 0))
    on, pos, nrm, hands = body_maps(m)
    x, y, z = pos[..., 0], pos[..., 1], pos[..., 2]
    waist = JP['Pelvis'][2] + 9
    weave = (1 + (noise3(pos, .25, 73) - .5) * .25)[..., None]
    recolour(m, on & (z > waist), np.array([.075, .072, .078]) * weave, .9, 1.5)
    recolour(m, on & (z <= waist) & (z > 9), np.array([.05, .048, .05]) * weave, .9, 1.5)
    recolour(m, on & (z <= 9), (.035, .033, .033), 1.0)
    cuffs = (np.abs(x) > 40) & (z > 80) & (m.tex['body'][1][..., :3].mean(-1) > .12) & (np.abs(x) < abs(JP['L_Hand'][0]) + .5)
    recolour(m, cuffs, (.075, .072, .078), .5)
    recolour(m, on & (np.abs(z - waist + 1) < 1.8) & (np.abs(x) < 20), (.10, .08, .07), .6)
    m.paint('body', (on & (np.abs(x) < 2.2) & (np.abs(z - waist + 1) < 1.5) & (y < 0)) * 1.0, np.array([.55, .53, .48]))
    m.write('New_Male_Snake', ('Male_Adult_14', 'New_Snake'))


# ---------------------------------------------------------------------------------------------------------------- Tess
def tess():
    m = Person('Female_Adult_04')
    P, JP = m.P, m.JP
    eye = (JP['LEye'] + JP['REye']) / 2
    mouth = (JP['MUpperLip'] + JP['MBottomLip']) / 2
    waist = JP['Pelvis'][2] + 9.5
    sh, el = JP['L_UpperArm'], JP['L_Forearm']
    b = of_material(m, 'body')
    hands = m.share('Hand', 'Finger')

    # --- the jacket becomes a singlet: hood flat, sleeves in close to the arms
    hood = b & (P[:, 1] > 8) & (np.abs(P[:, 0]) < 18) & (P[:, 2] > 122)
    back_y = 8.5 + 1.6 * smooth(122, 138, P[:, 2]) - .6 * smooth(140, 148, P[:, 2])
    P[hood, 1] = np.minimum(P[hood, 1], back_y[hood] + (P[hood, 1] - back_y[hood]) * .06)
    # boots without heels: the arch and heel filled down to a flat sole
    boot = b & (P[:, 2] < 9) & (m.share('Foot', 'Toe') > .5)
    under = boot & (m.N[:, 2] < -.35)
    P[under, 2] = np.minimum(P[under, 2], .15)

    # --- the black top where the shirt stands open (painted on her chest)
    def black_cloth(pos, folds=1.0):
        rib = 1 + .10 * np.sin(pos[..., 0] * 2 * math.pi / .9) + (noise3(pos, .3, 5) - .5) * .16
        return np.array([.075, .073, .08]) * (folds * rib)[..., None]
    mk, pos, nrm, _ = m.maps('head')
    ht = m.tex['head'][1]
    neck_line = sh[2] - 5.5 + (np.abs(pos[..., 0]) / 6.5) ** 2 * 7
    under = mk & (pos[..., 2] < neck_line) & (pos[..., 2] > sh[2] - 30) & (pos[..., 1] < 6) & (np.abs(pos[..., 0]) < 14)
    skin_col = np.median(ht[mk & (pos[..., 2] > 134) & (pos[..., 2] < 143) & (np.abs(pos[..., 0]) < 7) & (pos[..., 1] < 3)][:, :3], axis=0)
    m.paint('head', under * 1.0, black_cloth(pos))
    m.flatten('head', under * 1.0)

    mask, pos, nrm, (hand_w, arm_w) = m.maps('body', attrs=(hands, m.share('UpperArm', 'Forearm')))
    tex = m.tex['body'][1]
    lum = tex[..., :3].mean(-1)
    folds = np.clip(1 + (lum - gaussian_filter(lum, 9)) * 1.3, .75, 1.25)
    x, y, zz = pos[..., 0], pos[..., 1], pos[..., 2]
    ax = np.abs(x)
    boot_top = 35.0
    along = (np.stack([ax, y, zz], -1) - sh) @ unit(JP['L_Hand'] - sh)
    cuff = mask & (ax > 30) & (along > np.linalg.norm(JP['L_Hand'] - sh) - 8) & ((hand_w < .5) | (lum < .25))
    shirt = (mask & (hand_w < .5) & (zz > waist - 1)) | (mask & (hand_w < .5) & (ax > 28) & (zz > 80)) | cuff
    # a dark check: broad bands one way and the other, thin red lines between
    cu = np.where(ax > 17, along, x); cv = np.where(ax > 17, np.arctan2(y - 6, zz - sh[2] + (ax - 17) * .9) * 4, zz)
    band = lambda t, p, w: ((t / p) % 1 < w).astype(np.float32)
    check = (band(cu, 7.0, .45) + band(cv, 7.0, .45)) * .5
    thin = np.maximum(band(cu + 2.0, 7.0, .07), band(cv + 2.0, 7.0, .07))
    brush = 1 + (noise3(pos, .28, 6) - .5) * .3
    flannel = (np.array([.205, .19, .195]) - np.array([.115, .11, .11]) * check[..., None]) * (folds * brush)[..., None]
    flannel = flannel * (1 - thin[..., None] * .6) + np.array([.30, .07, .07]) * (thin * folds)[..., None] * .6
    flannel = flannel * np.where(cuff, .7, 1.0)[..., None]
    m.paint('body', shirt * 1.0, flannel)
    # open down the front: the black top shows between the edges, a placket and buttons on one side
    gap = np.interp(zz, [waist - 1, waist + 12, sh[2] - 14, sh[2] - 6], [6.8, 4.6, 4.6, 6.0])
    front = shirt & (y < 3) & (zz < sh[2] - 1) & (ax < 16)
    m.paint('body', (front & (ax < gap)) * 1.0, black_cloth(pos, folds * .5 + .5))
    m.paint('body', (front & (ax >= gap) & (ax < gap + 1.5)) * 1.0, np.array([.23, .2, .2]) * folds[..., None])
    m.paint('body', (front & (ax >= gap - .1) & (ax < gap + .25)) * 1.0, np.array([.02, .02, .02]))
    button = front & (np.hypot(x - gap - .75, (zz - waist) % 9 - 4.5) < .5)
    m.paint('body', button * 1.0, np.array([.55, .52, .47]))
    # jeans
    legs = mask & (hand_w < .5) & (zz <= waist - 1) & (zz > boot_top) & (ax < 27)
    wear = smooth(.45, .8, noise3(pos, (7, 7, 13), 7)) * .5 + np.exp(-(((ax - 8.5) / 4.5) ** 2 + ((zz - 68) / 13) ** 2)) * (y < 2) * .8 + np.exp(-(((ax - 7) / 5) ** 2 + ((zz - 90) / 5) ** 2)) * (y > 6) * .6
    weave = 1 + (noise3(pos, (.22, .22, .9), 8) - .5) * .42 + (noise3(pos, (.5, .5, .2), 9) - .5) * .18
    denim = (np.array([.16, .24, .38]) + np.array([.17, .18, .18]) * wear[..., None]) * (weave * np.clip(1 + (folds - 1) * 1.2, .7, 1.3))[..., None]
    seam = ((np.abs(y - 3.5) < .28) & (ax > 12)) | ((zz > waist - 5) & (zz < waist - 4.5)) | ((ax < .3) & (y < 0) & (zz > 84)) | ((np.abs(np.hypot(ax - 9, zz - 93) - 6) < .25) & (y < 1) & (zz < 93))
    denim = np.where(seam[..., None], np.array([.55, .43, .25]), denim)
    m.paint('body', legs * 1.0, denim)
    belt = mask & (hand_w < .5) & (zz <= waist - 1) & (zz > waist - 4) & (ax < 22)
    m.paint('body', belt * 1.0, np.array([.12, .085, .06]) * folds[..., None])
    m.flatten('body', shirt * .6 + (front & (ax < gap)) * .4 + legs * .6)

    # --- hair dark reddish; a few years and a bit of sun on the face
    hair_col = np.array([.30, .095, .06], np.float32)
    def redden(a, amount):
        l = a[..., :3].mean(-1)
        base = max(.05, float((l * amount).sum() / max(1, amount.sum())))
        new = np.clip(hair_col * ((l / base) ** 1.25)[..., None], 0, 1)
        k = amount[..., None]
        a[..., :3] = a[..., :3] * (1 - k) + new * k
    mask, pos, nrm, _ = m.maps('head')
    x, y, zz = pos[..., 0], pos[..., 1], pos[..., 2]
    ax = np.abs(x)
    r, g, bl = ht[..., 0], ht[..., 1], ht[..., 2]
    yellow = smooth(.08, .2, (g - bl) - (r - g) * .55) # (blond hair is yellower than skin)
    front = eye[2] + 5.6
    line = np.where(y < 2, np.interp(ax, [0, 4, 6, 8], [front, front - .6, eye[2] + 2.5, eye[2] - 1]), np.interp(y, [2, 5, 8, 20], [eye[2] - 1, eye[2] - 2, eye[2] - 7, eye[2] - 9]))
    sure = smooth(.9, 2.2, zz - line)
    hair = np.clip(np.maximum(sure, yellow * smooth(-6, -1.5, zz - line) * ((ax > 5) | (zz > front - 2))), 0, 1)
    u = np.arange(ht.shape[1]) / ht.shape[1]; v = np.arange(ht.shape[0]) / ht.shape[0]
    bun = (u[None, :] > .66) & (v[:, None] < .37) & (zz > eye[2] - 6) # (the knot has its own island)
    hair = np.where(bun, 1.0, hair * mask)
    brows = mask * np.exp(-(((ax - 3.2) / 2.3) ** 4 + ((zz - eye[2] - 1.9) / .7) ** 4)) * (y < eye[1] + 2) * smooth(0, .12, float(skin_col.mean()) - ht[..., :3].mean(-1))
    redden(ht, hair.astype(np.float32))
    m.paint('head', brows * .55, np.array([.2, .08, .05]))
    face = mask * (1 - hair) * (zz > eye[2] - 8) * (y < eye[1] + 9)
    m.paint('head', face * .10, ht[..., :3] * np.array([.93, .80, .70]))
    m.paint('head', face * smooth(.62, .82, noise3(pos, .32, 11)) * np.exp(-((zz - eye[2] + 2.2) / 2.2) ** 2) * .15, np.array([.45, .24, .16]))
    for sx in (1, -1):
        e = JP['LEye' if sx > 0 else 'REye']
        bag = np.exp(-(((x - e[0]) / 1.5) ** 2 + ((zz - (e[2] - 1.25)) / .38) ** 2)) * (y < e[1] + 1)
        m.paint('head', face * bag * .22, np.array([.33, .17, .17]))
        for dz, slope in ((.1, .35), (-.55, -.15)): # (crow's feet)
            line_ = np.exp(-((zz - (e[2] + dz + (x * sx - 4.9) * slope)) / .09) ** 2) * smooth(4.5, 4.9, x * sx) * (1 - smooth(5.8, 6.3, x * sx)) * (y < e[1] + 3)
            m.paint('head', face * line_ * .28, np.array([.36, .2, .16]))
    op = m.tex['opacity'][1]
    redden(op, (op[..., 3] > .02).astype(np.float32))

    # --- loose strands out of the tied-back hair
    hair_ids = np.flatnonzero(of_material(m, 'head'))
    tree = cKDTree(P[hair_ids])
    def keep_off(q, gap):
        for _ in range(3):
            d, i = tree.query(q, 4)
            n = unit(m.N[hair_ids[i]].sum(0)); base = P[hair_ids[i[0]]]
            s = np.dot(q - base, n)
            if s < gap and d[0] < 5: q = q + n * (gap - s)
        return q
    tubes = Tubes()
    hw = {'Head': 1}
    for sx, x0, y0, L, curl in ((1, 6.0, -2.4, 11, .9), (-1, 5.6, -3.0, 14, .7), (1, 6.8, 2.5, 7, .6), (-1, 7.0, 3.5, 9, -.6), (1, 2.5, 12.5, 9, .8), (-1, 2.0, 13.5, 11, -.8), (1, .8, 14.5, 7, .5)):
        start = np.array([sx * x0 * (.55 if y0 < 0 else 1), y0, eye[2] + (6.6 if y0 < 0 else 4.0 if y0 < 8 else 1.0)])
        path = [keep_off(start, .2)]
        for k in range(1, 8):
            f = k / 7
            q = start + np.array([sx * (min(f * 3, 1) * (x0 * .65 if y0 < 0 else .8) + math.sin(f * 6) * curl * .5), math.sin(f * 4.2) * curl * .7, -L * f ** 1.15])
            path.append(keep_off(q, .45))
        ws = [hw if c[2] > eye[2] - 9 else {'Head': .6, 'Neck': .4} for c in path]
        tubes.add(np.array(path), [.13, .15, .14, .12, .09, .06, .04, .015], ws, sides=3, flat=.45, tip=False)
    strands = np.clip(hair_col * (.5 + 1.6 * gaussian_filter(rng.random((256, 64)), (6, .5)) ** 2)[..., None], 0, 1)
    m.add('new_tess_strands', tubes.pos, tubes.uv, tubes.w, tubes.tri, strands)

    apron(m, 'new_tess_apron', (.40, .29, .19), JP['Pelvis'][2] + 10, 27.5)
    m.write('New_Female_Tess', ('Female_Adult_04', 'New_Tess'))


if __name__ == '__main__':
    for who in sys.argv[1:] or ['brayden']:
        {'brayden': brayden, 'tess': tess, 'nan': nan, 'davo': davo, 'vince': vince, 'snake': snake}[who]()
