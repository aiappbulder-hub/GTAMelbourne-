# Cuts short upper-body actions (drink, give, take, handshake, talk, argue, sweep, mop, pour) out of the CMU motion capture
# (BVH conversion by B. Hahne; free for any use) into assets/mocap/acts.json, played by js/acts.js.
# The data is rig-independent: each joint's world rotation from the BVH rest (T) pose, with the performer's facing taken out,
# so one file serves the Ara cast and the Rocketbox men and women (js/acts.js fits it to each skeleton as it plays).
# Usage (from melbourne3d/):  python3 -I tools/mocap/build_acts.py <folder of SS_NN.bvh>   (needs numpy)
#   the files: https://raw.githubusercontent.com/una-dinosauria/cmu-mocap/master/data/<SSS>/<SS_NN>.bvh
import base64, json, os, sys
import numpy as np
sys.dont_write_bytecode = True
sys.path.append(os.path.dirname(os.path.abspath(__file__)))
import bvh

SRC = sys.argv[1]
OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', '..', 'assets/mocap/acts.json')
FPS = 30
# shipped bone -> (BVH joint, BVH child that gives its direction)
BONES = {'Spine1': ('Spine', None), 'Spine2': ('Spine1', None), 'Neck': ('Neck1', None), 'Head': ('Head', None)}
for S in ('Left', 'Right'):
    BONES.update({S + 'Shoulder': (S + 'Shoulder', S + 'Arm'), S + 'Arm': (S + 'Arm', S + 'ForeArm'),
                  S + 'ForeArm': (S + 'ForeArm', S + 'Hand'), S + 'Hand': (S + 'Hand', S + 'FingerBase')})
NAMES = list(BONES)

def other(n):
    return n.replace('Left', '#').replace('Right', 'Left').replace('#', 'Right')

def load(clip):
    m = bvh.load(f'{SRC}/{clip}.bvh', 1, None)  # (frame 0 is the converter's T-pose)
    world, pos = bvh.fk(m['names'], m['parent'], m['offset'], m['local'], m['root'])
    return m, world, pos

def cut(clip, t0, t1, mirror=False):
    """Frames t0..t1 (s) at FPS: {bone: world quats in the performer's frame}, and how near each hand is to the mouth (0..1)."""
    m, world, pos = load(clip); J = m['names'].index
    fps = 1 / m['dt']
    t = np.arange(t0 * fps, min(t1 * fps, len(pos) - 1), fps / FPS)
    W = bvh.sample(world, t); W /= np.linalg.norm(W, axis=-1, keepdims=True)
    P = bvh.sample(pos, t)
    across = P[:, J('LeftUpLeg')] - P[:, J('RightUpLeg')]
    yaw = np.arctan2(-across[:, 2], across[:, 0])
    yaw = np.arctan2(np.sin(yaw).mean(), np.cos(yaw).mean())
    turn = bvh.axis(1, np.full(len(t), -yaw))
    q = {b: bvh.qmul(turn, W[:, J(j)]) for b, (j, _) in BONES.items()}
    size = P[:, J('Head'), 1].mean() / 0.26  # (the recordings are not all to one scale)
    near = {S: np.clip((0.1 - np.linalg.norm(P[:, J(S + 'Hand')] - P[:, J('Head')], axis=1) / size) / 0.035, 0, 1) for S in ('Left', 'Right')}
    if mirror:
        q = {other(b): v * [1, -1, -1, 1] for b, v in q.items()}
        near = {other(S): v for S, v in near.items()}
    return q, near

def smooth(q):
    q = q.copy()
    for i in range(1, len(q)):
        if np.dot(q[i], q[i - 1]) < 0: q[i] = -q[i]
    s = bvh.smooth(q, 1.2)
    return s / np.linalg.norm(s, axis=-1, keepdims=True)

def pack(a):
    return base64.b64encode(np.round(np.asarray(a) * 32767).astype('<i2').tobytes()).decode()

def act(q, near, arms, loop=False, sip=False, **more):
    q = {b: smooth(v) for b, v in q.items()}
    if loop:  # the last half second runs into the first
        k = FPS // 2; w = np.linspace(0, 1, k); w = (w * w * (3 - 2 * w))[:, None]
        for b, v in q.items():
            head, tail = v[:k], v[-k:]
            head = np.where(np.sum(head * tail, -1, keepdims=True) < 0, -head, head)
            mix = tail * (1 - w) + head * w
            q[b] = np.concatenate([v[k:-k], mix / np.linalg.norm(mix, axis=-1, keepdims=True)])
        near = {S: v[k:] for S, v in near.items()}
    n = len(q[NAMES[0]])
    out = dict(n=n, arms=arms, loop=loop, q=pack(np.stack([q[b] for b in NAMES], 1)), **more)
    for S, v in near.items():
        if sip and v[:n].max() > 0.05 and S[0] in arms:  # (only drinking brings a hand to the lips)
            out['near' + S[0]] = [round(float(x), 2) for x in v[:n]]
    return out

def pour():
    """No clip of pouring exists: the reach of the soda pass (22_13, mirrored to the right hand), held at full stretch while the
    wrist rolls over and back on a smooth curve."""
    q, near = cut('22_13', 0.9, 3.6, mirror=True)
    reach = int((2.2 - 0.9) * FPS)
    ease = lambda x: x * x * (3 - 2 * x)
    # source frame for each output frame: in (1 s), hold (2 s), out (0.9 s)
    src = np.r_[reach * ease(np.linspace(0, 1, 30)), np.full(60, reach), reach + (len(near['Right']) - 1 - reach) * ease(np.linspace(0, 1, 28))]
    q = {b: bvh.sample(v, src) for b, v in q.items()}
    near = {S: v[src.astype(int)] * 0 for S, v in near.items()}
    u = np.arange(len(src)) / FPS
    roll = 1.3 * ease(np.clip((u - 0.9) / 0.6, 0, 1)) * ease(np.clip((3.0 - u) / 0.5, 0, 1))
    fore = bvh.qrot(q['RightForeArm'], np.broadcast_to([-1.0, 0, 0], (len(u), 3)))  # (the forearm's own axis)
    half = roll[:, None] / 2
    r = np.concatenate([fore * np.sin(half), np.cos(half)], 1)
    q['RightHand'] = bvh.qmul(r, q['RightHand'])
    return act(q, near, 'R')

def main():
    A = {}
    A['drink'] = act(*cut('79_38', 0.3, 4.4), 'R', sip=True)
    # the soda pass, both halves on one clock (they were recorded together): the hands meet `contact` s in
    A['give'] = act(*cut('22_13', 1.7, 4.0, mirror=True), 'R', contact=0.55)  # (from where the can is down at the waist)
    A['take'] = act(*cut('23_13', 1.7, 2.8), 'R', contact=0.55)  # (ends once it is in the hand: the recording goes on to drink)
    A['shakeA'] = act(*cut('18_01', 0.0, 2.5), 'R', contact=1.0)
    A['shakeB'] = act(*cut('19_01', 0.0, 2.5), 'R', contact=1.0)
    A['talk1'] = act(*cut('18_08', 3.0, 8.0), 'LR', loop=True)
    A['talk2'] = act(*cut('19_08', 8.0, 13.0), 'LR', loop=True)
    A['argue'] = act(*cut('18_10', 9.5, 14.5), 'LR', loop=True)
    A['sweep'] = act(*cut('13_23', 6.0, 11.0), 'LR', loop=True)
    A['mop'] = act(*cut('14_12', 6.0, 11.0), 'LR', loop=True)
    A['pour'] = pour()
    m = load('79_38')[0]; J = m['names'].index
    dirs = {}
    for b, (j, child) in BONES.items():
        if child:
            d = np.array([1.0 if b.startswith('Left') else -1.0, 0, 0]) if b.endswith('Hand') else m['offset'][J(child)]; dirs[b] = [round(float(x), 4) for x in d / np.linalg.norm(d)]
    json.dump({'source': 'CMU Graphics Lab Motion Capture Database (mocap.cs.cmu.edu), BVH conversion by B. Hahne; cut by tools/mocap/build_acts.py',
               'fps': FPS, 'bones': NAMES, 'dirs': dirs, 'acts': A}, open(OUT, 'w'), separators=(',', ':'))
    print(os.path.getsize(OUT), {k: round(v['n'] / FPS, 1) for k, v in A.items()})

if __name__ == '__main__':
    main()
