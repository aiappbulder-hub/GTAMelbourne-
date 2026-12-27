"""Retargets chosen Mesh2Motion clips (CC0, https://github.com/Mesh2Motion/mesh2motion-app) onto the Ara rig, fingers included,
into assets/ara/m2m-clips.glb (no Blender: numpy only).

  node tools/ara/unmeshopt.mjs <meshopt_decoder.module.js> <mesh2motion>/static/assets/human/animations <plain>
  python3 -I tools/ara/retarget_m2m.py <plain> assets/ara/player.glb assets/ara/m2m-clips.glb

Every bone's world turn from the source's bind pose is laid over Ara's rest, limbs and fingers first swung onto the source's bind
directions (as tools/ara/retarget_ual.py). The collar bones take only CLAV of their motion (else the shoulders ride up). The hips
keep their own travel (scaled by leg length) and the legs are then solved so the ankles go where the source's went, so planted feet
stay planted. Turn clips lose their net yaw: the game turns the body, the feet step. 30 fps, keys a slerp can rebuild are dropped.
"""
import sys, json, struct, numpy as np

CLIPS = ('open-door knock sitting-enter sitting-exit sitting-idle sitting-talking idle-talkingphone texting-walk consume pickup-table pick-up '
         'interact idle-listening idle-talking idle-subtle idle-a confused reject angry insult greeting yes head-nod driving walk-relaxed '
         'walk-formal walk-happy walk-cautious drunk-walk walk-carry walk-female turn-left-90 turn-right-90 turn-left-180 turn-right-180 clapping shiver').split()
CLAV = 0.3

MAP = {'pelvis': 'Hips', 'spine_01': 'Spine', 'spine_02': 'Spine1', 'spine_03': 'Spine2', 'neck_01': 'Neck', 'head': 'Head'}
for s, t in (('l', 'Left'), ('r', 'Right')):
    MAP.update({f'clavicle_{s}': f'{t}Shoulder', f'upperarm_{s}': f'{t}Arm', f'lowerarm_{s}': f'{t}ForeArm', f'hand_{s}': f'{t}Hand',
                f'thigh_{s}': f'{t}UpLeg', f'calf_{s}': f'{t}Leg', f'foot_{s}': f'{t}Foot', f'ball_{s}': f'{t}ToeBase'})
    for f in ('index', 'middle', 'ring', 'pinky', 'thumb'):
        for i in (1, 2, 3): MAP[f'{f}_0{i}_{s}'] = f'{t}Hand{f.title()}{i}'
INV = {v: k for k, v in MAP.items()}
KEEP = {'Hips', 'Spine', 'Spine1', 'Spine2', 'Neck', 'Head', 'LeftShoulder', 'RightShoulder'}

def qm(a, b):
    ax, ay, az, aw = np.moveaxis(a, -1, 0); bx, by, bz, bw = np.moveaxis(b, -1, 0)
    return np.stack([aw*bx+ax*bw+ay*bz-az*by, aw*by-ax*bz+ay*bw+az*bx, aw*bz+ax*by-ay*bx+az*bw, aw*bw-ax*bx-ay*by-az*bz], -1)
def qc(a): return a * np.array([-1, -1, -1, 1.0])
def qn(a): return a / np.linalg.norm(a, axis=-1, keepdims=True)
def qv(q, v):
    u, w = q[..., :3], q[..., 3:]
    t = 2 * np.cross(u, v)
    return v + w * t + np.cross(u, t)
def between(a, b):
    a, b = a / np.linalg.norm(a), b / np.linalg.norm(b)
    return qn(np.array([*np.cross(a, b), 1 + a @ b]))
def slerp(a, b, k):
    d = np.sum(a * b, -1, keepdims=True); b = np.where(d < 0, -b, b); d = np.abs(d).clip(0, 1)
    th = np.arccos(d); s = np.sin(th)
    lin = s < 1e-4
    wa = np.where(lin, 1 - k, np.sin((1 - k) * th) / np.where(lin, 1, s)); wb = np.where(lin, k, np.sin(k * th) / np.where(lin, 1, s))
    return qn(wa * a + wb * b)

class GLB:
    def __init__(s, path):
        d = open(path, 'rb').read(); n = struct.unpack('<I', d[12:16])[0]
        s.j = json.loads(d[20:20+n]); s.bin = d[28+n:]
        s.N = s.j['nodes']; s.name = [x.get('name') for x in s.N]; s.id = {x: i for i, x in enumerate(s.name)}
        s.par = {c: i for i, x in enumerate(s.N) for c in x.get('children', [])}
        s.order = []
        def walk(i): s.order.append(i); [walk(c) for c in s.N[i].get('children', [])]
        for i in range(len(s.N)):
            if i not in s.par: walk(i)
    def acc(s, k):
        a = s.j['accessors'][k]; v = s.j['bufferViews'][a['bufferView']]
        n = {'SCALAR': 1, 'VEC3': 3, 'VEC4': 4, 'MAT4': 16}[a['type']]
        t = {5126: np.float32, 5122: np.int16, 5120: np.int8, 5123: np.uint16, 5121: np.uint8}[a['componentType']]
        stride = v.get('byteStride', n * t().itemsize) // t().itemsize
        x = np.frombuffer(s.bin, t, (a['count'] - 1) * stride + n, v.get('byteOffset', 0) + a.get('byteOffset', 0))
        x = x[np.arange(a['count'])[:, None] * stride + np.arange(n)].astype(float)
        return np.maximum(x / np.iinfo(t).max, -1) if a.get('normalized') else x
    def clip(s, name=None):
        a = s.j['animations'][0] if name is None else [x for x in s.j['animations'] if x['name'] == name][0]
        out = {}
        for c in a['channels']:
            sm = a['samplers'][c['sampler']]
            out[(c['target']['node'], c['target']['path'])] = (s.acc(sm['input'])[:, 0], s.acc(sm['output']))
        return out
    def pose(s, anim, times):
        """world rotations (F,4) and positions (F,3) of every node, by name"""
        F = len(times); Q = {}; P = {}; L = {}
        for i in s.order:
            x = s.N[i]
            def track(path, dflt):
                if (i, path) not in anim: return np.tile(np.array(x.get(path, dflt), float), (F, 1))
                t, v = anim[(i, path)]
                k = np.clip(np.searchsorted(t, times, 'right') - 1, 0, max(len(t) - 2, 0))
                if len(t) == 1: return np.tile(v[0], (F, 1))
                u = ((times - t[k]) / np.maximum(t[k+1] - t[k], 1e-9)).clip(0, 1)[:, None]
                return slerp(v[k], v[k+1], u) if path == 'rotation' else v[k] * (1 - u) + v[k+1] * u
            q = qn(track('rotation', [0, 0, 0, 1])); p = track('translation', [0, 0, 0])
            if i in s.par:
                pq, pp = Q[s.name[s.par[i]]], P[s.name[s.par[i]]]
                p = pp + qv(pq, p); q = qm(pq, q)
            Q[s.name[i]] = q; P[s.name[i]] = p
        return Q, P

src_dir, player, out = sys.argv[1:4]
T = GLB(player)
TQ, TP = T.pose({}, np.zeros(1))
TQ = {k: v[0] for k, v in TQ.items()}; TP = {k: v[0] for k, v in TP.items()}
bones = [T.name[i] for i in T.order if T.name[i] in INV]
tlocal = {b: np.array(T.N[T.id[b]].get('rotation', [0, 0, 0, 1.0]), float) for b in bones}
CHILD = {'Arm': 'ForeArm', 'ForeArm': 'Hand', 'UpLeg': 'Leg', 'Leg': 'Foot', 'Foot': 'ToeBase'}

def game_turn(path, F):
    """the turn js/story/shots.js gives the body over a turn clip (rad): a smoothstep to 90 or 180 degrees"""
    k = np.linspace(0, 1, F)
    return (np.pi if '180' in path else np.pi / 2) * (1 if 'left' in path else -1) * k * k * (3 - 2 * k)

def build(path):
    S = GLB(path)
    anim = S.clip()
    dur = max(t[-1] for t, _ in anim.values())
    F = int(round(dur * 30)) + 1
    times = np.linspace(0, dur, F)
    Q, P = S.pose(anim, times)
    # the bind pose, from the skin's inverse bind matrices
    bq, bp = {}, {}
    sk = S.j['skins'][0]; ibm = S.acc(sk['inverseBindMatrices'])
    for j, node in enumerate(sk['joints']):
        M = np.linalg.inv(ibm[j].reshape(4, 4).T); R = M[:3, :3] / np.linalg.norm(M[:3, :3], axis=0)
        w = np.sqrt(max(0, 1 + np.trace(R))) / 2
        if w > 0.1: q = np.array([(R[2, 1]-R[1, 2])/(4*w), (R[0, 2]-R[2, 0])/(4*w), (R[1, 0]-R[0, 1])/(4*w), w])
        else:
            K = np.array([[R[0,0]-R[1,1]-R[2,2], 0, 0, 0], [R[0,1]+R[1,0], R[1,1]-R[0,0]-R[2,2], 0, 0], [R[0,2]+R[2,0], R[1,2]+R[2,1], R[2,2]-R[0,0]-R[1,1], 0],
                          [R[2,1]-R[1,2], R[0,2]-R[2,0], R[1,0]-R[0,1], np.trace(R)]]) / 3
            q = np.linalg.eigh(K)[1][:, -1]
        bq[S.name[node]] = qn(q); bp[S.name[node]] = M[:3, 3]
    R0 = {}
    for b in bones:
        side = 'Left' if b.startswith('Left') else 'Right' if b.startswith('Right') else ''
        part = b[len(side):]
        rt = TQ[b]
        if b in KEEP: R0[b] = rt; continue
        if part == 'Hand':  # the whole palm: the way to the knuckles and across them
            def frame(p, m, i, k):
                y = p[m] - p[part_of]; y /= np.linalg.norm(y)
                x = p[i] - p[k]; x -= y * (x @ y); x /= np.linalg.norm(x)
                return np.stack([x, y, np.cross(x, y)], 1)
            s = INV[b][-1]
            part_of = b; A = frame(TP, side + 'HandMiddle1', side + 'HandIndex1', side + 'HandPinky1')
            part_of = INV[b]; B = frame(bp, f'middle_01_{s}', f'index_01_{s}', f'pinky_01_{s}')
            M = B @ A.T
            w = np.sqrt(max(0, 1 + np.trace(M))) / 2
            swing = qn(np.array([(M[2,1]-M[1,2])/(4*w), (M[0,2]-M[2,0])/(4*w), (M[1,0]-M[0,1])/(4*w), w])) if w > 0.05 else None
            assert swing is not None
            R0[b] = qm(swing, rt); continue
        if part.startswith('Hand'):
            par = T.name[T.par[T.id[b]]]
            H = qm(R0[par], qc(TQ[par]))  # what its parent was swung by
            f, i = part[4:-1], int(part[-1])
            nxt = f'{side}Hand{f}{i+1}'
            tdir = TP[nxt] - TP[b] if nxt in TP else qv(TQ[b], np.array([0, 1.0, 0]))
            s = INV[b]; sn = s.replace(f'_0{i}_', f'_0{i+1}_') if i < 3 else s.replace('_03_', '_04_leaf_')
            R0[b] = qm(between(qv(H, tdir), bp[sn] - bp[s]), qm(H, rt)); continue
        if part == 'ToeBase': R0[b] = rt; continue
        c = side + CHILD[part]
        R0[b] = qm(between(TP[c] - TP[b], bp[INV[c]] - bp[INV[b]]), rt)

    scale = TP['Hips'][1] / bp['pelvis'][1]
    turn = 'turn-' in path
    yaw = np.zeros(F)
    if turn:  # the hips' heading through the clip
        fwd = qv(qm(Q['pelvis'], qc(np.tile(bq['pelvis'], (F, 1)))), np.tile([0, 0, 1.0], (F, 1)))
        yaw = np.unwrap(np.arctan2(fwd[:, 0], fwd[:, 2])); yaw -= yaw[0]
    goals = {s: (P[f'foot_{s}'] - bp[f'foot_{s}']) * scale + TP[side + 'Foot'] for side, s in (('Left', 'l'), ('Right', 'r'))}
    if turn:
        # the game turns the body a set 90 or 180 degrees, eased over the clip: take exactly that back off, and hold each standing
        # foot where it stands in the world meanwhile
        yaw = game_turn(path, F)
        for s, g in goals.items():
            low = g[:, 1] < g[:, 1].min() + 0.03
            slow = np.r_[True, np.linalg.norm(np.diff(g[:, [0, 2]], axis=0), axis=1) * 30 < 0.3]
            planted = low & slow
            fixed, w = g.copy(), np.zeros(F)
            i = 0
            while i < F:
                if not planted[i]: i += 1; continue
                k = i
                while k < F and planted[k]: k += 1
                fixed[i:k] = g[i:k].mean(0); w[i:k] = 1; i = k
            for _ in range(2): w[1:-1] = np.maximum(w[1:-1] * (w[1:-1] == 1), (w[:-2] + w[1:-1] * 2 + w[2:]) / 4)
            for i in range(1, F):  # (in the blend at a stretch's end, lean to the nearest held spot)
                if not planted[i] and planted[i-1]: fixed[i] = fixed[i-1]
            for i in range(F - 2, -1, -1):
                if not planted[i] and planted[i+1]: fixed[i] = fixed[i+1]
            goals[s] = g + (fixed - g) * w[:, None]
    U = np.stack([np.zeros(F), np.sin(-yaw / 2), np.zeros(F), np.cos(-yaw / 2)], -1)
    W = {}; L = {}; pos = {}
    hips = TP['Hips'] + (P['pelvis'] - bp['pelvis']) * scale
    hips = qv(U, hips)
    def fk(b):
        pi = T.par[T.id[b]]; pn = T.name[pi]
        pw = W[pn] if pn in W else np.tile(TQ[pn], (F, 1))
        pp = pos[pn] if pn in pos else np.tile(TP[pn], (F, 1))
        pos[b] = hips if b == 'Hips' else pp + qv(pw, np.tile(T.N[T.id[b]].get('translation', [0, 0, 0]), (F, 1)))
        return pw
    for b in bones:
        s = INV[b]
        d = qm(Q[s], np.tile(qc(bq[s]), (F, 1)))
        w = qm(U, qm(d, np.tile(R0[b], (F, 1))))
        pw = fk(b)
        if b.endswith('Shoulder'):
            rest = qm(pw, np.tile(tlocal[b], (F, 1)))
            w = slerp(rest, w, CLAV)
        W[b] = qn(w); L[b] = qn(qm(qc(pw), W[b]))
    for b in T.name:  # ends of chains, for positions
        if b and b.endswith('_End') and T.name[T.par[T.id[b]]] in W: fk(b)

    def ik(a, b, c, goal):
        """two bones turned so the joint c lands on goal (the knee or elbow stays on its side); c keeps its world turn"""
        H, K, A = pos[a], pos[b], pos[c]
        l1 = np.linalg.norm(K - H, axis=1); l2 = np.linalg.norm(A - K, axis=1)
        d = goal - H; n = np.linalg.norm(d, axis=1)
        n2 = np.clip(n, np.abs(l1 - l2) + 1e-4, (l1 + l2) * 0.9995); u = d / n[:, None]
        goal = H + u * n2[:, None]
        pole = K - H; pole = pole - u * np.sum(pole * u, 1)[:, None]; pole /= np.maximum(np.linalg.norm(pole, axis=1), 1e-6)[:, None]
        x = (l1**2 - l2**2 + n2**2) / (2 * n2); h = np.sqrt(np.maximum(l1**2 - x**2, 0))
        knee = H + u * x[:, None] + pole * h[:, None]
        r1 = np.array([between(K[i] - H[i], knee[i] - H[i]) for i in range(F)])
        W[a] = qm(r1, W[a])
        r2 = np.array([between(qv(r1, A - K)[i], goal[i] - knee[i]) for i in range(F)])
        W[b] = qm(r2, qm(r1, W[b]))
        pw = W[T.name[T.par[T.id[a]]]]
        L[a] = qn(qm(qc(pw), W[a])); L[b] = qn(qm(qc(W[a]), W[b])); L[c] = qn(qm(qc(W[b]), W[c]))
        pos[b] = knee; pos[c] = goal

    # the legs solved for the source's ankles
    for side, s in (('Left', 'l'), ('Right', 'r')):
        ik(side + 'UpLeg', side + 'Leg', side + 'Foot', qv(U, goals[s]))
        pos[side + 'ToeBase'] = pos[side + 'Foot'] + qv(W[side + 'Foot'], np.tile(T.N[T.id[side + 'ToeBase']]['translation'], (F, 1)))

    # hands kept out of the thighs and the body (Ara is thicker there than the source's mannequin): the wrist is moved, the elbow follows
    def out_of(p, a, b, r, up):
        ab = b - a; k = (np.sum((p - a) * ab, 1) / np.sum(ab * ab, 1)).clip(0, 1)[:, None]
        d = p - (a + ab * k)
        if up:  # lifted straight up onto the leg
            h = np.sqrt(np.maximum(r * r - d[:, 0]**2 - d[:, 2]**2, 0))
            return np.stack([0 * h, np.where(np.linalg.norm(d, axis=1) < r, np.maximum(h - d[:, 1], 0), 0), 0 * h], 1)
        n = np.linalg.norm(d, axis=1)[:, None]
        return d / np.maximum(n, 1e-6) * np.maximum(r - n, 0)
    for side in ('Left', 'Right'):
        wrist, knuckle = pos[side + 'Hand'], pos[side + 'HandMiddle1']
        push = np.zeros((F, 3))
        for p in (wrist, knuckle, knuckle + (knuckle - wrist) * 0.8):
            for leg in ('Left', 'Right'):
                v = out_of(p + push, pos[leg + 'UpLeg'], pos[leg + 'Leg'], 0.1, True)
                push += v
            push += out_of(p + push, pos['Hips'], pos['Spine2'], 0.13, False)
        if np.abs(push).max() > 0.004:
            for _ in range(2): push[1:-1] = (push[:-2] + push[1:-1] * 2 + push[2:]) / 4
            before = pos[side + 'Hand']
            ik(side + 'Arm', side + 'ForeArm', side + 'Hand', before + push)
            for b in bones:
                if b.startswith(side + 'Hand') and b != side + 'Hand': pos[b] = pos[b] + (pos[side + 'Hand'] - before)
    hp = T.par[T.id['Hips']]; hipsLocal = qv(np.tile(qc(TQ[T.name[hp]]), (F, 1)), hips - TP[T.name[hp]])
    return times, L, hipsLocal, pos, W, yaw

def keys(v, quat, tol):
    """indices of the keys a straight line (slerp) between can't rebuild"""
    keep = [0]; a = 0; n = len(v)
    for b in range(2, n):
        k = ((np.arange(a + 1, b) - a) / (b - a))[:, None]
        x = slerp(np.tile(v[a], (len(k), 1)), np.tile(v[b], (len(k), 1)), k) if quat else v[a] * (1 - k) + v[b] * k
        err = np.max(2 * np.arccos(np.abs(np.sum(x * v[a+1:b], 1)).clip(0, 1))) if quat else np.max(np.abs(x - v[a+1:b]))
        if err > tol: a = b - 1; keep.append(a)
    keep.append(n - 1)
    return np.array(keep)

if __name__ == '__main__':
    nodes = [dict(x) for x in T.N]
    for x in nodes: x.pop('mesh', None); x.pop('skin', None)
    blob = bytearray(); views = []; accs = []; cache = {}; anims = []
    def acc(data, typ, comp):
        data = np.asarray(data)
        raw = (np.round(data * 32767).astype(np.int16) if comp == 5122 else data.astype(np.float32)).tobytes()
        key = (raw, typ, comp)
        if key in cache: return cache[key]
        while len(blob) % 4: blob.append(0)
        views.append({'buffer': 0, 'byteOffset': len(blob), 'byteLength': len(raw)}); blob.extend(raw)
        a = {'bufferView': len(views) - 1, 'componentType': comp, 'type': typ, 'count': len(data)}
        if comp == 5122: a['normalized'] = True
        if typ == 'SCALAR': a['min'] = [float(data.min())]; a['max'] = [float(data.max())]
        accs.append(a); cache[key] = len(accs) - 1
        return len(accs) - 1
    for name in CLIPS:
        times, L, hips, pos, W, yaw = build(f'{src_dir}/{name}.glb')
        chans, samps = [], []
        def add(node, path, v, typ, comp):
            quat = path == 'rotation'
            k = keys(v, quat, np.radians(0.7 if 'Hand' in T.name[node] and T.name[node][-1].isdigit() else 0.3) if quat else 0.002)
            if len(k) == 2 and np.allclose(v[k[0]], v[k[1]], atol=2e-3): k = np.array([0, len(v) - 1])
            samps.append({'input': acc(times[k], 'SCALAR', 5126), 'output': acc(v[k], typ, comp), 'interpolation': 'LINEAR'})
            chans.append({'sampler': len(samps) - 1, 'target': {'node': node, 'path': path}})
        for b, q in L.items():
            q = q.copy()
            for i in range(1, len(q)):
                if q[i] @ q[i-1] < 0: q[i] = -q[i]
            if np.all(np.abs(q @ tlocal[b]) > np.cos(np.radians(0.4))): continue  # never leaves the rest pose
            add(T.id[b], 'rotation', q, 'VEC4', 5122)
        add(T.id['Hips'], 'translation', hips, 'VEC3', 5126)
        if 'turn' in name:  # the planted feet's slide with the game turning the body
            yw = game_turn(name, len(times))
            R = np.stack([np.zeros_like(yw), np.sin(yw / 2), np.zeros_like(yw), np.cos(yw / 2)], -1)
            sl = []
            for sd in ('Left', 'Right'):
                p = qv(R, pos[sd + 'ToeBase']); low = p[:, 1] < p[:, 1].min() + 0.02
                v = np.linalg.norm(np.diff(p[:, [0, 2]], axis=0), axis=1) / np.diff(times)
                sl += list(v[low[1:] & low[:-1]])
            print(f'  {name}: planted toes slide {np.mean(sl):.3f} m/s (median {np.median(sl):.3f})')
        anims.append({'name': name, 'channels': chans, 'samplers': samps})
        # what the game needs to know of it
        fy = pos['LeftFoot']
        low = fy[:, 1] < fy[:, 1].min() + 0.025
        v = np.diff(fy[:, 2]) / np.diff(times); back = v[low[1:] & low[:-1] & (v < -0.05)]
        print(f'{name:20s} {times[-1]:5.2f}s hips y {hips[0] @ [0,0,0] + pos["Hips"][0,1]:.2f}->{pos["Hips"][-1,1]:.2f} z {pos["Hips"][0,2]:+.2f}->{pos["Hips"][-1,2]:+.2f}'
              + (f' walk {-np.median(back):.2f} m/s' if 'walk' in name and len(back) else '') + (f' yaw {np.degrees(yaw[-1]):.0f}' if 'turn' in name else ''))
    j = {'asset': {'version': '2.0', 'generator': 'retarget_m2m.py', 'copyright': 'Animations: Mesh2Motion (CC0)'}, 'scene': 0, 'scenes': T.j['scenes'],
         'nodes': nodes, 'animations': anims, 'accessors': accs, 'bufferViews': views, 'buffers': [{'byteLength': len(blob)}]}
    s = json.dumps(j, separators=(',', ':')).encode(); s += b' ' * (-len(s) % 4)
    blob += b'\0' * (-len(blob) % 4)
    open(out, 'wb').write(struct.pack('<III', 0x46546C67, 2, 28 + len(s) + len(blob)) + struct.pack('<II', len(s), 0x4E4F534A) + s + struct.pack('<II', len(blob), 0x004E4942) + bytes(blob))
    print('wrote', out, 28 + len(s) + len(blob), 'bytes')
