"""Reading, editing and writing the Ara character GLB for tools/ara/callum_hq.py, and the small mesh and texture helpers it uses."""
import io, json, struct
import numpy as np
from PIL import Image
from scipy.ndimage import distance_transform_edt
from scipy.spatial import cKDTree

CT = {5120: np.int8, 5121: np.uint8, 5122: np.int16, 5123: np.uint16, 5125: np.uint32, 5126: np.float32}
NC = {'SCALAR': 1, 'VEC2': 2, 'VEC3': 3, 'VEC4': 4, 'MAT4': 16}


class Glb:
    def __init__(self, path):
        d = open(path, 'rb').read()
        n = struct.unpack('<I', d[12:16])[0]
        self.j, self.b = json.loads(d[20:20 + n]), d[28 + n:]
        j = self.j
        self.parts = {}
        for m in j['meshes']:
            if not m['primitives']:
                continue
            p = m['primitives'][0]
            names = m.get('extras', {}).get('targetNames', [])
            at = {k: self.acc(i).copy() for k, i in p['attributes'].items()}
            for k in ('WEIGHTS_0', 'TEXCOORD_0'):
                a = j['accessors'][p['attributes'][k]]
                if a.get('normalized'):
                    at[k] = at[k].astype(np.float32) / np.iinfo(at[k].dtype).max
            self.parts[m['name']] = dict(at=at, idx=self.acc(p['indices']).reshape(-1, 3).astype(np.int64).copy(),
                                         morph=[self.dense(t['POSITION']) for t in p.get('targets', [])], names=names, mat=p['material'])
        self.images = [Image.open(io.BytesIO(self.view(im['bufferView']))) for im in j['images']]
        s = j['skins'][0]
        M = self.acc(s['inverseBindMatrices']).reshape(-1, 4, 4)
        self.joints = [j['nodes'][k]['name'] for k in s['joints']]
        self.bone = {n: np.linalg.inv(m.T)[:3, 3] for n, m in zip(self.joints, M)}

    def view(self, i):
        v = self.j['bufferViews'][i]
        o = v.get('byteOffset', 0)
        return self.b[o:o + v['byteLength']]

    def acc(self, i):
        a = self.j['accessors'][i]
        return np.frombuffer(self.view(a['bufferView']), CT[a['componentType']], a['count'] * NC[a['type']], a.get('byteOffset', 0)).reshape(-1, NC[a['type']])

    def dense(self, i):
        a = self.j['accessors'][i]
        out = self.acc(i).astype(np.float32).copy() if 'bufferView' in a else np.zeros((a['count'], 3), np.float32)
        if 'sparse' in a:
            s = a['sparse']
            k = np.frombuffer(self.view(s['indices']['bufferView']), CT[s['indices']['componentType']], s['count'])
            out[k.astype(np.int64)] = np.frombuffer(self.view(s['values']['bufferView']), np.float32, s['count'] * 3).reshape(-1, 3)
        return out

    def material(self, name):
        return next(m for m in self.j['materials'] if m['name'] == name)

    def write(self, path, images):
        """images: {image index: (PIL image, webp quality)}; parts no longer in self.parts are dropped"""
        j = json.loads(json.dumps(self.j))
        blob, views, accs = bytearray(), [], []

        def view(raw, **extra):
            while len(blob) % 4:
                blob.append(0)
            views.append({'buffer': 0, 'byteOffset': len(blob), 'byteLength': len(raw), **extra})
            blob.extend(raw)
            return len(views) - 1

        def add(arr, ct, typ, **extra):
            accs.append({'bufferView': view(np.ascontiguousarray(arr, CT[ct]).tobytes()), 'componentType': ct, 'count': len(arr), 'type': typ, **extra})
            return len(accs) - 1

        copied = {}

        def keep(i):  # animation and skin data, as it was
            if i not in copied:
                a = dict(self.j['accessors'][i])
                size = CT[a['componentType']]().itemsize * NC[a['type']]
                o = a.pop('byteOffset', 0)
                a['bufferView'] = view(self.view(a['bufferView'])[o:o + size * a['count']])
                accs.append(a)
                copied[i] = len(accs) - 1
            return copied[i]

        meshes, remap = [], {}
        for mi, m in enumerate(self.j['meshes']):
            name = m['name']
            if not m['primitives']:
                remap[mi] = len(meshes)
                meshes.append(m)
                continue
            if name not in self.parts:
                continue
            p = self.parts[name]
            at = p['at']
            P = at['POSITION'].astype(np.float32)
            n = at['NORMAL'].astype(np.float32)
            n /= np.maximum(np.linalg.norm(n, axis=1, keepdims=True), 1e-9)
            W = at['WEIGHTS_0'].astype(np.float32)
            W /= np.maximum(W.sum(1, keepdims=True), 1e-9)
            W8 = np.round(W * 255).astype(np.int32)
            W8[np.arange(len(W8)), W8.argmax(1)] += 255 - W8.sum(1)
            attrs = {'POSITION': add(P, 5126, 'VEC3', min=P.min(0).tolist(), max=P.max(0).tolist()), 'NORMAL': add(n, 5126, 'VEC3'),
                     'TEXCOORD_0': add(np.round(np.clip(at['TEXCOORD_0'], 0, 1) * 65535), 5123, 'VEC2', normalized=True),
                     'JOINTS_0': add(at['JOINTS_0'], 5121, 'VEC4'), 'WEIGHTS_0': add(W8, 5121, 'VEC4', normalized=True)}
            prim = {'attributes': attrs, 'indices': add(p['idx'].reshape(-1, 1), 5123 if len(P) < 65535 else 5125, 'SCALAR'), 'material': p['mat']}
            out = {'name': name, 'primitives': [prim]}
            if p['morph']:
                targets = []
                for d in p['morph']:
                    nz = np.nonzero(np.abs(d).max(1) > 1e-5)[0]
                    if not len(nz):
                        nz = np.array([0])
                    iv = view(nz.astype(np.uint16).tobytes())
                    vv = view(np.ascontiguousarray(d[nz], np.float32).tobytes())
                    accs.append({'componentType': 5126, 'count': len(P), 'type': 'VEC3', 'min': np.minimum(d.min(0), 0).tolist(), 'max': np.maximum(d.max(0), 0).tolist(),
                                 'sparse': {'count': len(nz), 'indices': {'bufferView': iv, 'componentType': 5123}, 'values': {'bufferView': vv}}})
                    targets.append({'POSITION': len(accs) - 1})
                prim['targets'] = targets
                out['weights'] = [0] * len(targets)
                out['extras'] = {'targetNames': p['names']}
            remap[mi] = len(meshes)
            meshes.append(out)
        for node in j['nodes']:
            if 'mesh' in node:
                if node['mesh'] in remap:
                    node['mesh'] = remap[node['mesh']]
                else:
                    del node['mesh']
                    node.pop('skin', None)
        j['meshes'] = meshes
        for s in j['skins']:
            s['inverseBindMatrices'] = keep(s['inverseBindMatrices'])
        for a in j.get('animations', []):
            for s in a['samplers']:
                s['input'], s['output'] = keep(s['input']), keep(s['output'])
        for i, im in enumerate(j['images']):
            pic, q = images[i]
            f = io.BytesIO()
            pic.save(f, 'WEBP', quality=q, method=6, exact=False)
            im['bufferView'], im['mimeType'] = view(f.getvalue()), 'image/webp'
        for t in j['textures']:
            src = t.pop('source', None)
            if src is not None:
                t['extensions'] = {'EXT_texture_webp': {'source': src}}
        for k in ('extensionsUsed', 'extensionsRequired'):
            j[k] = sorted(set(j.get(k, [])) | {'EXT_texture_webp'})
        j['accessors'], j['bufferViews'] = accs, views
        while len(blob) % 4:
            blob.append(0)
        j['buffers'] = [{'byteLength': len(blob)}]
        js = json.dumps(j, separators=(',', ':')).encode()
        js += b' ' * (-len(js) % 4)
        with open(path, 'wb') as f:
            f.write(struct.pack('<4sII', b'glTF', 2, 28 + len(js) + len(blob)) + struct.pack('<I4s', len(js), b'JSON') + js + struct.pack('<I4s', len(blob), b'BIN\0') + blob)
        return 28 + len(js) + len(blob)


# ---------------------------------------------------------------- mesh helpers
def islands(T, nv):
    """Which UV island (connected by shared vertex indices) each triangle is in"""
    par = np.arange(nv)

    def find(a):
        while par[a] != a:
            par[a] = par[par[a]]
            a = par[a]
        return a
    for a, b, c in T:
        ra, rb, rc = find(a), find(b), find(c)
        par[rb] = ra
        par[find(rc)] = ra
    lab = np.array([find(t[0]) for t in T])
    return np.unique(lab, return_inverse=True)[1]


def repack(part, gap=.006, boost=None):
    """Lay the part's UV islands out again, as large as they fit (shelves). Returns the old UVs (per new vertex)"""
    at, T = part['at'], part['idx']
    U, P = at['TEXCOORD_0'].astype(np.float64), at['POSITION']
    lab = islands(T, len(U))
    boxes = []
    for k in range(lab.max() + 1):
        v = np.unique(T[lab == k])
        lo, hi = U[v].min(0), U[v].max(0)
        boxes.append((v, lo, hi, boost(P[v]) if boost else 1.0))
    order = sorted(range(len(boxes)), key=lambda k: -(boxes[k][2][1] - boxes[k][1][1]) * boxes[k][3])
    lo_s, hi_s, best = .2, 6.0, None
    for _ in range(22):
        s = (lo_s + hi_s) / 2
        shelves, pos, ok, y = [], {}, True, gap
        for k in order:
            v, lo, hi, b = boxes[k]
            w, h = (hi - lo) * s * b
            for sh in shelves:  # [y, height, x]
                if h <= sh[1] and sh[2] + w + gap <= 1:
                    pos[k] = (sh[2], sh[0])
                    sh[2] += w + gap
                    break
            else:
                if y + h + gap > 1 or w + 2 * gap > 1:
                    ok = False
                    break
                shelves.append([y, h, gap + w + gap])
                pos[k] = (gap, y)
                y += h + gap
        if ok:
            lo_s, best = s, (s, pos)
        else:
            hi_s = s
    s, pos = best
    old = U.copy()
    for k, (v, lo, hi, b) in enumerate(boxes):
        U[v] = (U[v] - lo) * s * b + pos[k]
    at['TEXCOORD_0'] = U.astype(np.float32)
    return old.astype(np.float32)


def raster(U, T, attrs, N):
    """Each texel's interpolated attributes (N x N x k), which triangle it came from, and whether it is on the mesh. Texels off it
    take their nearest neighbour's (the bleed round each island)"""
    A = np.concatenate([a if a.ndim == 2 else a[:, None] for a in attrs], 1).astype(np.float32)
    out = np.zeros((N, N, A.shape[1]), np.float32)
    tri = np.full((N, N), -1, np.int32)
    for ti, t in enumerate(T):
        u = U[t] * N - .5
        lo = np.maximum(np.floor(u.min(0)).astype(int), 0)
        hi = np.minimum(np.ceil(u.max(0)).astype(int), N - 1)
        if hi[0] < lo[0] or hi[1] < lo[1]:
            continue
        x, y = np.meshgrid(np.arange(lo[0], hi[0] + 1), np.arange(lo[1], hi[1] + 1))
        (ax, ay), (bx, by), (cx, cy) = u
        d = (by - cy) * (ax - cx) + (cx - bx) * (ay - cy)
        if abs(d) < 1e-9:
            continue
        w0 = ((by - cy) * (x - cx) + (cx - bx) * (y - cy)) / d
        w1 = ((cy - ay) * (x - cx) + (ax - cx) * (y - cy)) / d
        w2 = 1 - w0 - w1
        k = (w0 > -.01) & (w1 > -.01) & (w2 > -.01)
        out[y[k], x[k]] = w0[k, None] * A[t[0]] + w1[k, None] * A[t[1]] + w2[k, None] * A[t[2]]
        tri[y[k], x[k]] = ti
    hit = tri >= 0
    i = distance_transform_edt(~hit, return_distances=False, return_indices=True)
    return out[i[0], i[1]], tri[i[0], i[1]], hit


def sample(img, uv):
    """Bilinear look-up of an (h, w, c) array at uv (..., 2)"""
    h, w = img.shape[:2]
    x, y = np.clip(uv[..., 0] * w - .5, 0, w - 1), np.clip(uv[..., 1] * h - .5, 0, h - 1)
    x0, y0 = x.astype(int), y.astype(int)
    x1, y1 = np.minimum(x0 + 1, w - 1), np.minimum(y0 + 1, h - 1)
    fx, fy = (x - x0)[..., None], (y - y0)[..., None]
    return (img[y0, x0] * (1 - fx) + img[y0, x1] * fx) * (1 - fy) + (img[y1, x0] * (1 - fx) + img[y1, x1] * fx) * fy


def vnoise(P, size, seed=0):
    """Smooth noise in 3D (no seams across UV islands), about -1..1, features `size` metres across"""
    Q = P / size
    I = np.floor(Q).astype(np.int64)
    F = (Q - I).astype(np.float32)
    F = F * F * (3 - 2 * F)
    out = 0
    for dx in (0, 1):
        for dy in (0, 1):
            for dz in (0, 1):
                h = (I[..., 0] + dx) * 374761393 + (I[..., 1] + dy) * 668265263 + (I[..., 2] + dz) * 1274126177 + seed * 982451653
                h = (h ^ (h >> 13)) * 1103515245
                v = ((h >> 8) & 0xffff).astype(np.float32) / 32768 - 1
                out = out + v * (F[..., 0] if dx else 1 - F[..., 0]) * (F[..., 1] if dy else 1 - F[..., 1]) * (F[..., 2] if dz else 1 - F[..., 2])
    return out


def smooth(a, b, x):
    k = np.clip((x - a) / (b - a), 0, 1)
    return k * k * (3 - 2 * k)


def surface(P, T, n, rng):
    """n random points on a mesh, with the triangle and barycentrics of each"""
    a, b, c = (P[T[:, i]] for i in range(3))
    s = np.linalg.norm(np.cross(b - a, c - a), axis=1)
    t = rng.choice(len(T), n, p=s / s.sum())
    u, v = rng.random((2, n))
    k = u + v > 1
    u, v = np.where(k, 1 - u, u), np.where(k, 1 - v, v)
    B = np.stack([1 - u - v, u, v], 1)
    return (P[T[t]] * B[..., None]).sum(1), t, B


def thin(pts, r, rng):
    """Poisson-disc thinning: keep points at least r apart"""
    tree = cKDTree(pts)
    dead = np.zeros(len(pts), bool)
    keep = []
    for i in rng.permutation(len(pts)):
        if not dead[i]:
            keep.append(i)
            dead[tree.query_ball_point(pts[i], r)] = True
    return np.array(keep)


def polyline(points, step=.0004):
    pts = np.asarray(points, np.float64)
    out = []
    for a, b in zip(pts, pts[1:]):
        n = max(2, int(np.linalg.norm(b - a) / step))
        out.append(a + (b - a) * np.linspace(0, 1, n)[:, None])
    return np.concatenate(out)


def dist_to(P, pts, reach=.05):
    """Distance from each texel position to a set of points, only computed near them"""
    lo, hi = pts.min(0) - reach, pts.max(0) + reach
    k = np.all((P >= lo) & (P <= hi), -1)
    d = np.full(P.shape[:-1], 1., np.float32)
    if k.any():
        d[k] = cKDTree(pts).query(P[k], workers=2, distance_upper_bound=reach)[0]
    return np.minimum(d, 1)


def normal_map(h, k):
    gy, gx = np.gradient(h)
    n = np.stack([-gx * k, gy * k, np.ones_like(h)], -1)
    return n / np.linalg.norm(n, axis=-1, keepdims=True)


def mix_normals(base, detail):
    n = base * 2 - 1
    n[..., 0] += detail[..., 0]
    n[..., 1] += detail[..., 1]
    n /= np.maximum(np.linalg.norm(n, axis=-1, keepdims=True), 1e-9)
    return n * .5 + .5


def image(a):
    return Image.fromarray((np.clip(a, 0, 1) * 255 + .5).astype(np.uint8))


def arr(im, mode='RGB', size=None):
    im = im.convert(mode)
    if size:
        im = im.resize((size, size), Image.LANCZOS)
    return np.asarray(im, np.float32) / 255


def decimate(part, target):
    """Fewer triangles by collapsing one vertex onto a neighbour (least error first). Vertices on an open edge or a UV seam stay,
    and every vertex left is one of the old ones, so weights and face shapes carry over"""
    import heapq
    at, T = part['at'], part['idx'].copy()
    P = at['POSITION'].astype(np.float64)
    nv = len(P)
    E = np.sort(np.concatenate([T[:, [0, 1]], T[:, [1, 2]], T[:, [2, 0]]]), 1)
    u, c = np.unique(E, axis=0, return_counts=True)
    locked = np.zeros(nv, bool)
    locked[u[c != 2].ravel()] = True
    fn = lambda t: np.cross(P[t[1]] - P[t[0]], P[t[2]] - P[t[0]])
    Q = np.zeros((nv, 4, 4))
    faces = [set() for _ in range(nv)]
    for i, t in enumerate(T):
        n = fn(t)
        a = np.linalg.norm(n)
        for v in t:
            faces[v].add(i)
        if a > 1e-14:
            n = n / a
            p = np.append(n, -n @ P[t[0]])
            for v in t:
                Q[v] += np.outer(p, p) * a
    alive = np.ones(len(T), bool)
    ver = np.zeros(nv, int)
    heap = []

    def push(a):
        if locked[a]:
            return
        for b in {int(v) for f in faces[a] for v in T[f] if v != a}:
            h = np.append(P[b], 1)
            heapq.heappush(heap, (float(h @ (Q[a] + Q[b]) @ h) + 1e-9 * np.sum((P[a] - P[b]) ** 2), a, b, ver[a], ver[b]))
    for a in range(nv):
        push(a)
    left = len(T)
    while heap and left > target:
        _, a, b, va, vb = heapq.heappop(heap)
        if ver[a] != va or ver[b] != vb or not faces[a]:
            continue
        ok = True
        for f in faces[a]:
            t = T[f]
            if b in t:
                continue
            new = np.where(t == a, b, t)
            n0, n1 = fn(t), fn(new)
            if n0 @ n1 < .5 * np.linalg.norm(n0) * np.linalg.norm(n1):
                ok = False
                break
        if not ok:
            continue
        for f in list(faces[a]):
            if b in T[f]:
                alive[f] = False
                left -= 1
                for v in T[f]:
                    faces[v].discard(f)
            else:
                T[f][T[f] == a] = b
                faces[b].add(f)
        faces[a] = set()
        Q[b] += Q[a]
        ver[a] += 1
        ver[b] += 1
        for v in {int(v) for f in faces[b] for v in T[f]}:
            push(v)
    T = T[alive]
    used, T = np.unique(T, return_inverse=True)
    part['idx'] = T.reshape(-1, 3)
    part['at'] = {k: v[used] for k, v in at.items()}
    part['morph'] = [d[used] for d in part['morph']]
    return used
