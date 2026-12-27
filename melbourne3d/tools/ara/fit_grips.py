"""Fits the hands round the things they hold -> js/hand-grips.js. No Blender: numpy only.

  python3 -I tools/ara/fit_grips.py <handcraft>/library/hands.glb assets/ara/player.glb js/hand-grips.js

Each grip starts from a finger pose of Handcraft (MIT, (c) 2026 Kevin Ngo, https://github.com/kevintngo/handcraft; finger rotations
only) and is then fitted on Ara's own finger bones: the pads are brought onto the thing's surface, nothing goes through it, the thumb
stays across from the fingers, and the shape stays as near Handcraft's as that allows. All in "hand coordinates": x to the thumb's
side, y to the knuckles, z out of the palm (the same for both hands).
"""
import sys, json, struct, numpy as np

class GLB:
    def __init__(s, path):
        d = open(path, 'rb').read(); n = struct.unpack('<I', d[12:16])[0]
        s.j = json.loads(d[20:20+n]); s.bin = d[28+n:]; s.N = s.j['nodes']
        s.id = {x.get('name'): i for i, x in enumerate(s.N)}
        s.par = {c: i for i, x in enumerate(s.N) for c in x.get('children', [])}
    def acc(s, k):
        a = s.j['accessors'][k]; v = s.j['bufferViews'][a['bufferView']]
        n = {'SCALAR': 1, 'VEC3': 3, 'VEC4': 4}[a['type']]
        t = {5126: np.float32, 5122: np.int16, 5120: np.int8, 5123: np.uint16, 5121: np.uint8}[a['componentType']]
        stride = v.get('byteStride', n * t().itemsize) // t().itemsize
        x = np.frombuffer(s.bin, t, (a['count'] - 1) * stride + n, v.get('byteOffset', 0) + a.get('byteOffset', 0))
        x = x[np.arange(a['count'])[:, None] * stride + np.arange(n)].astype(float)
        return np.maximum(x / np.iinfo(t).max, -1) if a.get('normalized') else x
    def world(s, i, rot={}):
        x = s.N[i]; q = np.array(rot.get(i, x.get('rotation', [0, 0, 0, 1])), float); p = np.array(x.get('translation', [0, 0, 0]), float)
        if i not in s.par: return q, p
        pq, pp = s.world(s.par[i], rot)
        return qm(pq, q), pp + qv(pq, p)

def qm(a, b):
    ax, ay, az, aw = a; bx, by, bz, bw = b
    return np.array([aw*bx+ax*bw+ay*bz-az*by, aw*by-ax*bz+ay*bw+az*bx, aw*bz+ax*by-ay*bx+az*bw, aw*bw-ax*bx-ay*by-az*bz])
def qv(q, v):
    t = 2 * np.cross(q[:3], v); return v + q[3] * t + np.cross(q[:3], t)
def unit(v): return v / np.linalg.norm(v)

FINGERS = ('thumb', 'index', 'middle', 'ring', 'pinky')

def hand(G, name, side):
    """joint positions of each finger in hand coordinates: [knuckle, middle, tip joint, end]"""
    def pos(n, rot): return G.world(G.id[n], rot)[1]
    def get(rot):
        o = pos(name['hand'], rot); f = unit(pos(name['middle'][0], rot) - o)
        t = pos(name['index'][0], rot) - pos(name['pinky'][0], rot); t = unit(t - f * (t @ f))
        p = np.cross(t, f) if side == 'R' else np.cross(f, t)
        C = np.stack([t, f, p])
        out = {}
        for fg in FINGERS:
            pts = [C @ (pos(n, rot) - o) for n in name[fg]]
            if len(pts) < 4: pts.append(pts[2] + unit(pts[2] - pts[1]) * np.linalg.norm(pts[2] - pts[1]) * 0.85)
            out[fg] = np.array(pts)
        return out
    return get

hands, player = GLB(sys.argv[1]), GLB(sys.argv[2])
hc_name = {'hand': 'hand_r', **{f: [f'{f}_0{i}_r' for i in (1, 2, 3)] for f in FINGERS}}
ara_name = {'hand': 'RightHand', **{f: [f'RightHand{f.title()}{i}' for i in (1, 2, 3)] for f in FINGERS}}
end = 'RightHand{}4'
for f in FINGERS:
    if end.format(f.title()) in player.id: ara_name[f].append(end.format(f.title()))
hc_get, ara = hand(hands, hc_name, 'R'), hand(player, ara_name, 'R')({})

def handcraft(clip, at=0.5):
    """segment directions of Handcraft's right hand, `at` of the way through the clip"""
    a = [x for x in hands.j['animations'] if x['name'] == clip + '_r'][0]
    rot = {}
    for c in a['channels']:
        if c['target']['path'] != 'rotation': continue
        sm = a['samplers'][c['sampler']]; t = hands.acc(sm['input'])[:, 0]; v = hands.acc(sm['output'])
        rot[c['target']['node']] = v[min(np.searchsorted(t, t[-1] * at), len(v) - 1)]
    P = hc_get(rot)
    return {f: np.array([unit(P[f][i+1] - P[f][i]) for i in range(3)]) for f in FINGERS}

def rod(a, b, k):
    """turn a about b's... (rotation of vector a about unit axis b by k rad)"""
    return a * np.cos(k) + np.cross(b, a) * np.sin(k) + b * (b @ a) * (1 - np.cos(k))
PALM = np.array([0, 0, 1.0])
def pose(dirs, x):
    """the start shape with each joint bent x more (towards the palm) and the thumb swung: joint positions"""
    out, D, k = {}, {}, 0
    for f in FINGERS:
        d = dirs[f].copy(); acc = []
        if f == 'thumb':
            sw, up = x[0], x[1]; k = 2
        bend = x[k:k+3] if f != 'thumb' else np.array([0, x[k], x[k+1]])
        k += 3 if f != 'thumb' else 2
        total = 0
        for i in range(3):
            total += bend[i]
            v = d[i]
            if f == 'thumb': v = rod(rod(v, np.array([0, 1.0, 0]), sw), np.array([1.0, 0, 0]), up)
            axis = np.cross(v, PALM if f != 'thumb' else unit(np.array([-0.8, 0.2, 0.3])))
            if np.linalg.norm(axis) > 1e-3: v = rod(v, unit(axis), total)
            acc.append(v)
        D[f] = np.array(acc)
        pts = [ara[f][0]]
        for i in range(3): pts.append(pts[-1] + D[f][i] * np.linalg.norm(ara[f][i+1] - ara[f][i]))
        out[f] = np.array(pts)
    return out, D
NX = 2 + 2 + 3 * 4

def sdf(shape, p):
    """signed distance of points p (n,3; the thing's own coordinates)"""
    if shape[0] == 'box':
        c, h = np.array(shape[1]), np.array(shape[2])
        q = np.abs(p - c) - h
        return np.linalg.norm(np.maximum(q, 0), axis=1) + np.minimum(q.max(1), 0)
    c, r, hh = np.array(shape[1]), shape[2], shape[3]  # a cylinder along its own y
    q = p - c
    d = np.stack([np.hypot(q[:, 0], q[:, 2]) - r, np.abs(q[:, 1]) - hh], 1)
    return np.linalg.norm(np.maximum(d, 0), axis=1) + np.minimum(d.max(1), 0)

AX = {'x': np.array([1.0, 0, 0]), 'y': np.array([0, 1.0, 0]), 'z': np.array([0, 0, 1.0])}
def vec(s): return -AX[s[1]] if s[0] == '-' else AX[s[-1]]

# name: Handcraft clip, the thing's shapes in its own coordinates (as js/story/props.js builds it), which hand directions its +y and
# +z take, a first guess of where it sits, and which fingers' pads must touch it
G = {
    'phone':    ('Case', [('box', [0, 0, 0], [0.036, 0.0725, 0.005])], 'x', '-z', [-0.005, 0.07, 0.03], 'thumb index middle ring'),
    'vape':     ('Stylus', [('box', [0, 0.005, 0], [0.011, 0.055, 0.007])], 'x', 'z', [0.02, 0.085, 0.035], 'thumb index middle'),
    'tumbler':  ('Cup', [('cyl', [0, 0, 0], 0.036, 0.043)], 'x', 'z', [0, 0.075, 0.05], 'thumb index middle ring'),
    'mug':      ('Cup', [('cyl', [0, 0, 0], 0.037, 0.043)], 'x', 'z', [0, 0.075, 0.05], 'thumb index middle ring'),
    'bottle':   ('Cup', [('cyl', [0, -0.04, 0], 0.035, 0.1)], 'x', 'z', [0, 0.075, 0.05], 'thumb index middle ring'),
    'teapot':   ('Handle', [('box', [0, 0, -0.137], [0.009, 0.038, 0.009])], 'x', 'y', [0, 0.208, 0.03], 'thumb index middle ring pinky'),
    'envelope': ('Card', [('box', [0, 0, 0], [0.11, 0.006, 0.0575])], 'z', 'x', [0.035, 0.19, 0.03], 'thumb index middle'),
    'pistol':   ('Handle', [('box', [0, 0, 0], [0.015, 0.05, 0.0225])], 'x', 'y', [0, 0.07, 0.03], 'thumb middle ring pinky'),
    'notebook': ('Case', [('box', [0, 0, 0], [0.05, 0.075, 0.0125])], 'x', 'z', [-0.005, 0.07, 0.04], 'thumb index middle ring'),
    'wheel':    ('Rail', [('cyl', [0, 0, 0], 0.016, 0.2)], 'x', 'z', [0, 0.085, 0.028], 'thumb index middle ring pinky'),
}
R = {'thumb': 0.011, 'index': 0.009, 'middle': 0.009, 'ring': 0.0085, 'pinky': 0.008}
PALMPTS = np.array([[x, y, 0.012] for x in (-0.025, 0, 0.025) for y in (0.025, 0.05, 0.08)])

def place(spec, at):
    y, z = vec(spec[2]), vec(spec[3]); M = np.stack([np.cross(y, z), y, z], 1)  # the thing's axes in hand coordinates
    return M, at

def cost(name, x, at, dirs, report=False):
    spec = G[name]; P, D = pose(dirs, x); M, o = place(spec, at)
    local = lambda p: (p - o) @ M
    d = lambda p: np.min([sdf(sh, local(p)) for sh in spec[1]], 0)
    E = 0; touch = {}; pen = 0; pads = {}
    for f in FINGERS:
        pts = P[f]
        samples = np.concatenate([pts[i] + (pts[i+1] - pts[i]) * np.linspace(0.15, 1, 5)[:, None] for i in range(3)])
        v = R[f] - d(samples)
        worst = max(0, v.max() - 0.001); pen = max(pen, worst); E += np.sum(np.maximum(v - 0.001, 0)**2) * 4e4
        pad = pts[2] + (pts[3] - pts[2]) * 0.6; pads[f] = pad
        gap = d(pad[None])[0] - R[f]; touch[f] = gap
        if f in spec[5].split(): E += gap**2 * 2e4
    v = 0.004 - d(PALMPTS); E += np.sum(np.maximum(v, 0)**2) * 2e4; pen = max(pen, v.max() - 0.004)
    # the thumb across from the fingers: the thing's middle lies between the thumb's pad and theirs
    mid = o + M @ np.array(spec[1][0][1])
    a, b = pads['thumb'] - mid, (pads['index'] + pads['middle']) / 2 - mid
    y = M[:, 1] if spec[1][0][0] == 'cyl' or name == 'teapot' else M[:, 1] * 0
    a, b = a - y * (a @ y), b - y * (b @ y)
    opp = unit(a) @ unit(b); E += max(0, opp + 0.4)**2 * 0.6
    # fingers apart from each other and from the thumb
    for f, g in (('index', 'middle'), ('middle', 'ring'), ('ring', 'pinky'), ('thumb', 'index'), ('thumb', 'middle')):
        gap = np.linalg.norm(P[f][2:] - P[g][2:], axis=1).min(); E += max(0, (R[f] + R[g]) * 0.85 - gap)**2 * 2e4
    # natural: near Handcraft's shape, joints that only bend one way and not past what a hand can
    E += 0.012 * np.sum(x**2) + 0.05 * np.sum((x[4::3] - x[5::3])**2)
    for f in FINGERS[1:]:
        for i in range(3):
            flex = np.arctan2(D[f][i][2], D[f][i][1])
            E += max(0, -flex - 0.1)**2 * 2 + max(0, flex - (1.5, 2.9, 3.6)[i])**2 * 2
    E += np.sum(np.maximum(np.abs(x[:2]) - 0.9, 0)**2) * 5 + np.sum((at - np.array(spec[4]))**2) * 300
    if report: return pen, touch, opp, P, D
    return E

def fit(name):
    spec = G[name]; dirs = handcraft(spec[0]); n = NX + 3
    best = None
    rng = np.random.default_rng(7)
    for start in range(4):
        v = np.concatenate([rng.normal(0, 0.25 * (start > 0), NX), np.array(spec[4])])
        scale = np.concatenate([np.ones(NX), np.full(3, 0.03)])
        m = np.zeros(n); s = np.zeros(n); u = v / scale
        f = lambda u: cost(name, (u * scale)[:NX], (u * scale)[NX:], dirs)
        for it in range(1, 351):
            g = np.array([(f(u + e) - f(u - e)) / 2e-3 for e in np.eye(n) * 1e-3])
            m = 0.8 * m + 0.2 * g; s = 0.98 * s + 0.02 * g * g
            u -= (0.06 * (1 - it / 400)) * m / (np.sqrt(s / (1 - 0.98**it)) + 1e-8)
        E = f(u)
        if best is None or E < best[0]: best = (E, u * scale)
    return dirs, best[1]

ONLY = sys.argv[4:]  # only these (the others kept as they are in the file)
out = json.loads(open(sys.argv[3]).read().split('GRIPS = ')[1].rstrip().rstrip(';')) if ONLY else {}
for name in ONLY or G:
    dirs, v = fit(name)
    pen, touch, opp, P, D = cost(name, v[:NX], v[NX:], dirs, True)
    M, o = place(G[name], v[NX:])
    w = np.sqrt(max(1e-9, 1 + np.trace(M))) / 2
    if w > 1e-3: q = [(M[2,1]-M[1,2])/(4*w), (M[0,2]-M[2,0])/(4*w), (M[1,0]-M[0,1])/(4*w), w]
    else:
        ax = np.sqrt(np.maximum((np.diag(M) + 1) / 2, 0)); k = ax.argmax(); ax = M[:, k] + np.eye(3)[k]; q = [*unit(ax), 0]
    r = lambda a: [round(float(x), 4) for x in a]
    out[name] = {'at': r(o), 'q': r(q), **{f: [r(d) for d in D[f]] for f in FINGERS}}
    must = G[name][5].split()
    print(f'{name:9s} through {pen*1000:4.1f} mm  pads off (mm) ' + ' '.join(f'{f[0]}{touch[f]*1000:+.0f}' for f in must) + f'  thumb/fingers {np.degrees(np.arccos(np.clip(opp,-1,1))):.0f} deg')
open(sys.argv[3], 'w').write("""// Written by tools/ara/fit_grips.py: how the fingers close round each thing held. The finger shapes start from Handcraft's
// (MIT, Copyright (c) 2026 Kevin Ngo, https://github.com/kevintngo/handcraft). `at` and `q`: the thing in hand coordinates (x to the
// thumb's side, y to the knuckles, z out of the palm); each finger: the way each of its three bones points
export const GRIPS = """ + json.dumps(out, separators=(',', ':')) + ';\n')
