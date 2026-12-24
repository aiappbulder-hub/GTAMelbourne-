#!/usr/bin/env python3
"""The player's close-up textures: skin, clothes and shoes again from Ara's full-size export, with pores, painted stubble that
fades out (instead of the export's flat brown stubble layer), short hairs under the hairline, a skin normal map and a roughness map.
Mesh, rig, clips and face shapes are untouched. Writes assets/ara/player.glb and player-low.glb (half size) in place.

    python3 tools/ara/detail_player.py raw.glb     (raw.glb: tools/ara/export.cjs with the player's LOOK; needs numpy, Pillow, scipy)

The masks are made in metres on the face itself: every skin texel's place on the body is found first (the mesh laid out on its UVs).
"""
import io, json, struct, sys
from pathlib import Path
import numpy as np
from PIL import Image
from scipy.ndimage import gaussian_filter as blur, distance_transform_edt
from scipy.spatial import cKDTree
ARA, N = Path(__file__).resolve().parents[2] / 'assets/ara', 2048
R = np.random.default_rng(11)
smooth = lambda a, b, x: (lambda k: k * k * (3 - 2 * k))(np.clip((x - a) / (b - a), 0, 1))
noise = lambda s: (lambda n: n / n.std())(blur(R.normal(0, 1, (N, N)).astype(np.float32), s))

def glb(path):
    r = Path(path).read_bytes(); n = struct.unpack('<I', r[12:16])[0]
    return json.loads(r[20:20 + n]), r[28 + n:]

def view(j, b, i): v = j['bufferViews'][i]; o = v.get('byteOffset', 0); return b[o:o + v['byteLength']]

def acc(j, b, i):
    a = j['accessors'][i]; d = {5126: np.float32, 5123: np.uint16, 5125: np.uint32}[a['componentType']]; c = {'SCALAR': 1, 'VEC2': 2, 'VEC3': 3}[a['type']]
    return np.frombuffer(view(j, b, a['bufferView']), d, a['count'] * c, a.get('byteOffset', 0)).reshape(-1, c)

def part(j, b, name):
    p = next(m for m in j['meshes'] if m['name'] == name)['primitives'][0]
    return acc(j, b, p['attributes']['POSITION']), acc(j, b, p['attributes']['TEXCOORD_0']), acc(j, b, p['indices']).reshape(-1, 3)

def places(P, U, T):
    """Each texel's place on the body (metres); texels off the mesh take their nearest neighbour's"""
    out, hit = np.zeros((N, N, 3), np.float32), np.zeros((N, N), bool)
    for t in T:
        u = U[t] * N - .5; lo = np.maximum(np.floor(u.min(0)).astype(int), 0); hi = np.minimum(np.ceil(u.max(0)).astype(int), N - 1)
        x, y = np.meshgrid(np.arange(lo[0], hi[0] + 1), np.arange(lo[1], hi[1] + 1))
        (ax, ay), (bx, by), (cx, cy) = u; d = (by - cy) * (ax - cx) + (cx - bx) * (ay - cy)
        if abs(d) < 1e-9: continue
        w0 = ((by - cy) * (x - cx) + (cx - bx) * (y - cy)) / d; w1 = ((cy - ay) * (x - cx) + (ax - cx) * (y - cy)) / d; w2 = 1 - w0 - w1
        k = (w0 > -.02) & (w1 > -.02) & (w2 > -.02)
        out[y[k], x[k]] = w0[k, None] * P[t[0]] + w1[k, None] * P[t[1]] + w2[k, None] * P[t[2]]; hit[y[k], x[k]] = True
    i = distance_transform_edt(~hit, return_distances=False, return_indices=True)
    return out[i[0], i[1]], hit

def cover(P, U, T, n=60000):
    """Points spread evenly over a mesh"""
    a, b, c = (P[T[:, i]] for i in range(3)); s = np.linalg.norm(np.cross(b - a, c - a), axis=1); t = R.choice(len(T), n, p=s / s.sum())
    u, v = R.random((2, n, 1)); k = u + v > 1; u, v = np.where(k, 1 - u, u), np.where(k, 1 - v, v)
    return a[t] + u * (b - a)[t] + v * (c - a)[t]

def hairs(mask, count, length, wide=.5):
    """Short hairs a few px long, lying down the face (+x on this sheet), as an ink layer 0..1"""
    ys, xs = np.nonzero(mask > .02); k = R.integers(0, len(ys), count); k = k[R.random(count) < mask[ys[k], xs[k]]]
    ink = np.zeros((N, N), np.float32); a = R.normal(0, .55, len(k)); L = R.uniform(*length, len(k)); w = R.uniform(.35, 1, len(k))
    for t in np.linspace(0, 1, 7):
        y = np.clip(ys[k] + np.sin(a) * L * t, 0, N - 1).astype(int); x = np.clip(xs[k] + np.cos(a) * L * t, 0, N - 1).astype(int)
        np.maximum.at(ink, (y, x), w * (1 - .6 * t))
    return blur(ink, wide)

def normals(h, k):
    gx, gy = np.gradient(h, axis=1) * k, np.gradient(h, axis=0) * k
    n = np.stack([-gx, gy, np.ones_like(h)], -1); n /= np.linalg.norm(n, axis=-1, keepdims=True); return n * .5 + .5

def crisp(a, k): return a + (a - blur(a, (1.4, 1.4, 0))) * k

def jpg(a, size, q):
    im = a if isinstance(a, Image.Image) else Image.fromarray((np.clip(a, 0, 1) * 255 + .5).astype(np.uint8))
    b = io.BytesIO(); im.resize((size, size), Image.LANCZOS).save(b, 'JPEG', quality=q, subsampling=0 if q > 88 else 2); return b.getvalue()

def skin(raw, j, b):
    P, hit = places(*part(j, b, 'Skin')); x, y, z = np.abs(P[..., 0]), P[..., 1], P[..., 2]
    face = smooth(1.47, 1.50, y)
    # beard: below a line from the sideburns to the mouth's corners, onto the top of the neck, clear of the lips; and the moustache
    wob = noise(14) * .0022
    line = 1.566 + .050 * smooth(.125, .045, z)
    beard = (1 - .55 * smooth(1.53, 1.505, y)) * smooth(.012, -.020, y - line + wob) * smooth(1.478, 1.512, y + wob) * smooth(.012, .040, z)
    tache = smooth(.038, .020, x) * smooth(1.590, 1.574, y) * smooth(1.560, 1.566, y) * smooth(.118, .128, z)
    lips = smooth(1.25, .85, np.hypot(x / .027, (y - 1.5575) / .0095)) * smooth(.12, .13, z)
    m = np.clip(np.maximum(beard, tache * .9) - lips * 1.3, 0, 1) * hit
    # under the hairline: short hairs thinning out over a centimetre, so the hair's edge has no hard line
    near = (y > 1.58) & hit; d = np.full((N, N), 1., np.float32); d[near] = cKDTree(cover(*part(j, b, 'Hair'))).query(P[near], workers=2)[0]
    ear = np.maximum(smooth(.066, .069, x), smooth(.050, .040, z) * smooth(1.55, 1.56, y)) * near
    root = smooth(.0085, .0, d + noise(3) * .0006) * (1 - ear)
    a = raw.copy()
    lum = a.mean(-1)
    mott = noise(9) * .5 + noise(28) * .6
    flush = np.clip(np.exp(-((x - .038) ** 2 / .0003 + (y - 1.592) ** 2 / .0004)) + np.exp(-(x ** 2 / .00012 + (y - 1.594) ** 2 / .0002)) + smooth(.069, .075, x) * near, 0, 1) * smooth(.02, .05, z) # cheeks, nose, ears
    a *= 1 + face[..., None] * (mott * .013)[..., None] * np.array([.6, 1.2, 1.2])
    a *= 1 - (flush * face)[..., None] * np.array([.02, .10, .10])
    pores = noise(.9); a *= 1 + face[..., None] * pores[..., None] * .016
    shade = (m * .27 * (1 + noise(6) * .12))[..., None]; a = a * (1 - shade) + np.array([.30, .27, .26]) * shade
    ink = np.clip(hairs(m ** 1.5, 85000, (.4, 2.4), .42), 0, .5)[..., None]; a = a * (1 - ink) + np.array([.13, .095, .075]) * ink
    a = a * (1 - root[..., None] * .42) + np.array([.10, .08, .07]) * root[..., None] * .42
    ink = np.clip(hairs(root ** 1.5, 14000, (2, 7), .45), 0, .6)[..., None]; a = a * (1 - ink) + np.array([.06, .05, .045]) * ink
    h = (lum - blur(lum, 7)) * 9 * (1 - np.clip(m + root, 0, 1) * .7) + (pores * .16 + noise(2.2) * .13) * (.35 + .65 * face)
    shine = np.exp(-(x ** 2 / .0006 + (y - 1.655) ** 2 / .0009)) * .8 + np.exp(-(x ** 2 / .0001 + (y - 1.605) ** 2 / .0008))
    r = .60 - np.clip(shine, 0, 1) * smooth(.1, .13, z) * .14 - lips * .20 + m * .12 + pores * .02
    ro = np.zeros_like(a); ro[..., 0] = 1; ro[..., 1] = np.clip(r, .2, 1)
    return crisp(a, .35), normals(h, .55), ro

def main():
    rj, rb = glb(sys.argv[1])
    raw = {i['name'].split('.')[0]: Image.open(io.BytesIO(view(rj, rb, i['bufferView']))).convert('RGB') for i in rj['images']}
    get = lambda k: next(v for n, v in raw.items() if n.startswith(k)); arr = lambda im: np.asarray(im, np.float32) / 255
    j0, b0 = glb(ARA / 'player.glb')
    col, nor, ro = skin(arr(get('skin_young')), j0, b0)
    cloth = arr(raw['outfit_male_casualsuit01']); grain = noise(.7) * .5 + noise((.5, 3)) * .35 + noise((3, .5)) * .35
    cloth = crisp(cloth, .6) * (1 + grain[..., None] * .045)
    cn = arr(raw['outfit_male_casualsuit01_normal']); fine = normals(grain, .10) - .5; fine[..., 2] = 0; cn = cn + fine
    for name, s in (('player', 1), ('player-low', .5)):
        j, b = glb(ARA / f'{name}.glb'); views = [view(j, b, i) for i in range(len(j['bufferViews']))]
        mats = {m['name']: m for m in j['materials']}
        def put(ti, data): im = j['images'][j['textures'][ti]['source']]; views[im['bufferView']] = data; im['mimeType'] = 'image/jpeg'
        px = lambda n: int(n * s)
        sk = mats['Skin']; pbr = sk['pbrMetallicRoughness']
        put(pbr['baseColorTexture']['index'], jpg(col, px(2048), 86)); put(pbr['metallicRoughnessTexture']['index'], jpg(ro, 512, 84))
        if 'normalTexture' not in sk:
            views.append(b''); j['bufferViews'].append({'buffer': 0}); j['images'].append({'name': 'skin_normal', 'mimeType': 'image/jpeg', 'bufferView': len(views) - 1})
            j['textures'].append({**j['textures'][pbr['baseColorTexture']['index']], 'source': len(j['images']) - 1}); sk['normalTexture'] = {'index': len(j['textures']) - 1}
        put(sk['normalTexture']['index'], jpg(nor, 1024 if s < 1 else 2048, 80))
        o = mats['Outfit']; put(o['pbrMetallicRoughness']['baseColorTexture']['index'], jpg(cloth, px(2048), 84)); put(o['normalTexture']['index'], jpg(cn, px(2048), 84))
        o = mats['Shoes']; put(o['pbrMetallicRoughness']['baseColorTexture']['index'], jpg(raw['outfit_shoes01'], px(1024), 86)); put(o['normalTexture']['index'], jpg(raw['outfit_shoes01_normal'], px(1024), 86))
        out = b''
        for v, d in zip(j['bufferViews'], views): v['byteOffset'], v['byteLength'] = len(out), len(d); out += d + b'\0' * (-len(d) % 4)
        j['buffers'] = [{'byteLength': len(out)}]; js = json.dumps(j, separators=(',', ':')).encode(); js += b' ' * (-len(js) % 4)
        (ARA / f'{name}.glb').write_bytes(struct.pack('<4sII', b'glTF', 2, 28 + len(js) + len(out)) + struct.pack('<I4s', len(js), b'JSON') + js + struct.pack('<I4s', len(out), b'BIN\0') + out)
        print(name, round((28 + len(js) + len(out)) / 1e6, 2), 'MB')

main()
