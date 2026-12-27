# Cuts calm talking and listening loops out of Talking With Hands 16.2M (GENEA Challenge 2023 validation set, CC BY-NC 4.0)
# into assets/mocap/talk-twh.json, which js/stands.js lays over the CMU talking clips. The licence differs from the rest of the
# game's data, so it is its own file (see assets/mocap/LICENSE-talk-twh.txt). Motion only: never the audio or the transcripts.
# Stretches are picked by measurement: hands off the head, body and each other, feet and facing steady, gestures calm.
# Usage (from melbourne3d/):  python3 -I tools/mocap/build_talk_twh.py <folder of NNN_m.bvh / NNN_i.bvh>
import glob, json, os, sys
sys.dont_write_bytecode = True
sys.path.append(os.path.dirname(os.path.abspath(__file__)))
import bvh
import build_acts as B

np = B.np
OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', '..', 'assets/mocap/talk-twh.json')
FPS = 30
# shipped bone -> (BVH joint, BVH child that gives its direction)
BONES = {'Spine1': ('b_spine2', None), 'Spine2': ('b_spine3', None), 'Neck': ('b_neck0', None), 'Head': ('b_head', None)}
for S, s in (('Left', 'l'), ('Right', 'r')):
    BONES.update({S + 'Shoulder': (f'b_{s}_shoulder', f'b_{s}_arm'), S + 'Arm': (f'b_{s}_arm', f'b_{s}_forearm'),
                  S + 'ForeArm': (f'b_{s}_forearm', f'b_{s}_wrist'), S + 'Hand': (f'b_{s}_wrist', f'b_{s}_middle1')})

def seg(p, a, b):
    ab = b - a; t = np.clip(np.sum((p - a) * ab, -1) / np.sum(ab * ab, -1), 0, 1)
    return np.linalg.norm(p - a - ab * t[:, None], axis=1)

def load(path):
    m = bvh.load(path, 1, None)
    W, P = bvh.fk(m['names'], m['parent'], m['offset'], m['local'], m['root'])
    step = int(round(1 / m['dt'] / FPS))
    return m, W[::step], P[::step]

def windows(path, secs):
    """Every clean window of a file: (t0, hand speed, hand height above the hips)."""
    m, W, P = load(path); J = m['names'].index
    hips = P[:, J('b_root')]
    P = P * (0.6 / np.median(np.linalg.norm(P[:, J('b_head')] - hips, axis=1))); hips = P[:, J('b_root')]
    elbow = {s: P[:, J(f'b_{s}_forearm')] for s in 'lr'}
    hand = {s: P[:, J(f'b_{s}_wrist')] + (P[:, J(f'b_{s}_wrist')] - elbow[s]) * 0.3 for s in 'lr'}
    ok = np.ones(len(P), bool)
    for s, o in (('l', 'r'), ('r', 'l')):
        h = hand[s]
        ok &= np.linalg.norm(h - P[:, J('b_head')] - [0, .08, 0], axis=1) > 0.3
        ok &= seg(h, hips, P[:, J('b_neck0')]) > 0.23
        ok &= seg(h, elbow[o], hand[o]) > 0.14
        ok &= seg(h, P[:, J(f'b_{o}_arm')], elbow[o]) > 0.14
    across = P[:, J('b_l_upleg')] - P[:, J('b_r_upleg')]; yaw = np.unwrap(np.arctan2(-across[:, 2], across[:, 0]))
    speed = sum(np.r_[0, np.linalg.norm(np.diff(hand[s] - hips, axis=0), axis=1)] for s in 'lr') * FPS / 2
    walk = np.r_[0, np.linalg.norm(np.diff(hips[:, [0, 2]], axis=0), axis=1)] * FPS
    ok &= bvh.smooth(walk, 8) < 0.2
    high = np.maximum(hand['l'][:, 1], hand['r'][:, 1]) - hips[:, 1]
    n = int(secs * FPS)
    for i in range(0, len(P) - n, FPS // 2):
        s = slice(i, i + n)
        if ok[s].all() and np.ptp(yaw[s]) < 0.6 and speed[s].max() < 2.0:
            yield i / FPS, float(speed[s].mean()), float(high[s].mean())

def cut(path, t0, secs):
    m, W, P = load(path); J = m['names'].index
    s = slice(int(t0 * FPS), int((t0 + secs) * FPS))
    W, P = W[s] / np.linalg.norm(W[s], axis=-1, keepdims=True), P[s]
    across = P[:, J('b_l_upleg')] - P[:, J('b_r_upleg')]
    yaw = np.arctan2(-across[:, 2], across[:, 0]); yaw = np.arctan2(np.sin(yaw).mean(), np.cos(yaw).mean())
    turn = bvh.axis(1, np.full(len(W), -yaw))
    return {b: bvh.qmul(turn, W[:, J(j)]) for b, (j, _) in BONES.items()}

def main():
    files = sorted(glob.glob(os.path.join(sys.argv[1], '*.bvh')))
    found = [(f, *w) for f in files for w in windows(f, 6.5)]
    print(len(found), 'clean windows in', len({f[0] for f in found}), 'of', len(files), 'files')
    # name -> (hand speed wanted m/s, hand height wanted m above the hips)
    want = {'talk1': (0.28, 0.12), 'talk2': (0.4, 0.2), 'talk3': (0.2, 0.05), 'talk4': (0.5, 0.15), 'listen1': (0.05, -0.1), 'listen2': (0.08, -0.05)}
    A, used = {}, []
    for name, (v, h) in want.items():
        best = min((c for c in found if c[0] not in used), key=lambda c: abs(c[2] - v) + abs(c[3] - h))
        used.append(best[0])
        q = cut(best[0], best[1], 6.5)
        A[name] = B.act(q, {}, 'LR', loop=True)
        print(name, os.path.basename(best[0]), 't0 %.1f speed %.2f height %.2f' % best[1:])
    m = load(files[0])[0]; J = m['names'].index
    # (from the rest positions: there are twist joints between a bone and the next, so one offset isn't the direction)
    q0 = np.zeros((1, len(m['names']), 4)); q0[..., 3] = 1
    rest = bvh.fk(m['names'], m['parent'], m['offset'], q0, np.zeros((1, 3)))[1][0]
    dirs = {}
    for b, (j, c) in BONES.items():
        if c:
            d = rest[J(c)] - rest[J(j)]; dirs[b] = [round(float(x), 4) for x in d / np.linalg.norm(d)]
    print(dirs)
    json.dump({'source': 'Talking With Hands 16.2M (Lee et al., ICCV 2019), GENEA Challenge 2023 data (zenodo.org/records/8199133), CC BY-NC 4.0: see LICENSE-talk-twh.txt; cut by tools/mocap/build_talk_twh.py',
               'fps': FPS, 'bones': list(BONES), 'dirs': dirs, 'acts': A}, open(OUT, 'w'), separators=(',', ':'))
    print(os.path.getsize(OUT))

B.NAMES[:] = list(BONES)
main()
