# Minimal BVH reader and cycle tools for tools/mocap/build_gait.py
import numpy as np

def qmul(a, b):
    ax, ay, az, aw = np.moveaxis(a, -1, 0); bx, by, bz, bw = np.moveaxis(b, -1, 0)
    return np.stack([aw*bx + ax*bw + ay*bz - az*by, aw*by - ax*bz + ay*bw + az*bx,
                     aw*bz + ax*by - ay*bx + az*bw, aw*bw - ax*bx - ay*by - az*bz], -1)
def qinv(q): return q * np.array([-1, -1, -1, 1.0])
def qrot(q, v):
    q, v = np.broadcast_arrays(q, np.concatenate([v, np.zeros(v.shape[:-1] + (1,))], -1))
    return qmul(qmul(q, v), qinv(q))[..., :3]
def axis(a, ang):
    q = np.zeros(ang.shape + (4,)); q[..., a] = np.sin(ang / 2); q[..., 3] = np.cos(ang / 2); return q
def between(a, b):
    """Shortest rotation taking direction a to direction b."""
    a = a / np.linalg.norm(a, axis=-1, keepdims=True); b = b / np.linalg.norm(b, axis=-1, keepdims=True)
    q = np.concatenate([np.cross(a, b), 1 + np.sum(a * b, -1, keepdims=True)], -1)
    return q / np.linalg.norm(q, axis=-1, keepdims=True)

def load(path, start, stop):
    lines = open(path).read().split('\n')
    names, parent, offset, chans, stack, last = [], [], [], [], [], None
    i = 0
    while lines[i].strip() != 'MOTION':
        t = lines[i].split()
        if t[0] in ('ROOT', 'JOINT'):
            names.append(t[1]); parent.append(stack[-1] if stack else -1); offset.append(None); chans.append([]); last = len(names) - 1
        elif t[0] == 'End':
            i += 3; last = None
        elif t[0] == '{': stack.append(last)
        elif t[0] == '}': stack.pop()
        elif t[0] == 'OFFSET': offset[stack[-1]] = [float(v) for v in t[1:4]]
        elif t[0] == 'CHANNELS': chans[stack[-1]] = t[2:]
        i += 1
    dt = float(lines[i + 2].split()[-1])
    data = np.array([l.split() for l in lines[i + 3:] if l.strip()], float)[start:stop]
    n = len(data); local = np.zeros((n, len(names), 4)); local[..., 3] = 1; root = None; c = 0
    for j, ch in enumerate(chans):
        for name in ch:
            v = data[:, c]; c += 1
            if name.endswith('rotation'):
                local[:, j] = qmul(local[:, j], axis('XYZ'.index(name[0]), np.radians(v)))
            elif j == 0:
                if root is None: root = np.zeros((n, 3))
                root[:, 'XYZ'.index(name[0])] = v / 100
    return dict(names=names, parent=parent, offset=np.array(offset) / 100, local=local, root=root, dt=dt)

def fk(names, parent, offset, local, root):
    world = np.zeros_like(local); pos = np.zeros(local.shape[:-1] + (3,))
    for j, p in enumerate(parent):
        if p < 0: world[:, j] = local[:, j]; pos[:, j] = root
        else:
            world[:, j] = qmul(world[:, p], local[:, j]); pos[:, j] = pos[:, p] + qrot(world[:, p], np.broadcast_to(offset[j], (len(local), 3)))
    return world, pos

def smooth(x, k):
    """Gaussian smoothing along time."""
    r = int(3 * k); w = np.exp(-0.5 * (np.arange(-r, r + 1) / k) ** 2); w /= w.sum()
    pad = np.pad(x, [(r, r)] + [(0, 0)] * (x.ndim - 1), mode='edge')
    return np.apply_along_axis(lambda s: np.convolve(s, w, 'valid'), 0, pad)

def sample(x, t):
    """Linear interpolation of per-frame data at fractional frame numbers t (quaternion sign safe)."""
    i = np.clip(np.floor(t).astype(int), 0, len(x) - 2); f = (t - i).reshape((-1,) + (1,) * (x.ndim - 1))
    a, b = x[i], x[i + 1]
    if x.shape[-1] == 4: b = np.where(np.sum(a * b, -1, keepdims=True) < 0, -b, b)
    return a * (1 - f) + b * f

def qmean(qs):
    ref = qs[0]
    q = np.where(np.sum(qs * ref, -1, keepdims=True) < 0, -qs, qs).sum(0)
    return q / np.linalg.norm(q, axis=-1, keepdims=True)

def cycles(m, N, lo=0.6, hi=1.9):
    """The average gait cycle of the straight-line stretches, phase 0 = left heel strike (left ankle furthest ahead)."""
    names = m['names']; J = names.index
    _, pos = fk(names, m['parent'], m['offset'], m['local'], m['root'])
    hips = pos[:, 0]; vel = smooth(np.gradient(hips, axis=0) / m['dt'], 20)
    head = np.arctan2(vel[:, 0], vel[:, 2])
    fwd = np.stack([np.sin(head), np.zeros_like(head), np.cos(head)], -1)
    across = pos[:, J('LeftHip')] - pos[:, J('RightHip')]
    facing = np.arctan2(-across[:, 2], across[:, 0])
    z = smooth(np.sum((pos[:, J('LeftAnkle')] - hips) * fwd, -1), 3)
    peaks = []
    for i in range(1, len(z) - 1):
        if z[i] >= z[i - 1] and z[i] > z[i + 1] and z[i] == z[max(0, i - 20):i + 21].max() and z[i] > 0.1: peaks.append(i)
    found = []
    for a, b in zip(peaks, peaks[1:]):
        T = (b - a) * m['dt']
        if not lo < T < hi: continue
        d = hips[b] - hips[a]; d[1] = 0; dist = np.linalg.norm(d)
        path = np.linalg.norm(np.diff(smooth(hips[a:b + 1], 8)[:, [0, 2]], axis=0), axis=1).sum()
        turn = np.angle(np.exp(1j * (head[b] - head[a])))
        h = np.arctan2(d[0], d[2]); off = np.angle(np.exp(1j * (facing[a:b] - h))).mean()
        if dist < 0.25 or dist / path < 0.93 or abs(turn) > 0.17 or abs(off) > 0.6: continue
        found.append((a, b, dist / T, h))
    if len(found) < 3: raise SystemExit('too few straight cycles: %d' % len(found))
    med = np.median([f[2] for f in found])
    found = sorted(found, key=lambda f: abs(f[2] - med))[:max(3, min(16, len(found) // 2))]
    locs, roots, Ts = [], [], []
    for a, b, v, h in found:
        t = a + (b - a) * np.arange(N + 1) / N
        loc = sample(m['local'], t); loc /= np.linalg.norm(loc, axis=-1, keepdims=True)
        # close the loop: a stride never ends exactly as it began, so the difference is spread over the whole cycle
        k = np.arange(N) / N - 0.5
        end = np.where(np.sum(loc[N] * loc[0], -1, keepdims=True) < 0, -loc[N], loc[N])
        loc = loc[:N] - (end - loc[0]) * k[:, None, None]; loc /= np.linalg.norm(loc, axis=-1, keepdims=True)
        turn = axis(1, np.full(N + 1, -h))
        loc[:, 0] = qmul(turn[:N], loc[:, 0])
        r = sample(hips, t); line = hips[a] + (hips[b] - hips[a]) * (np.arange(N + 1) / N)[:, None]
        rel = qrot(turn, r - line)[:N]; rel[:, 1] = r[:N, 1] - (r[N, 1] - r[0, 1]) * k
        locs.append(loc); roots.append(rel); Ts.append((b - a) * m['dt'])
    loc = qmean(np.stack(locs)); root = np.mean(roots, 0)
    root[:, [0, 2]] -= root[:, [0, 2]].mean(0)
    return dict(local=loc, root=root, T=float(np.mean(Ts)), speed=float(np.mean([f[2] for f in found])), count=len(found))
