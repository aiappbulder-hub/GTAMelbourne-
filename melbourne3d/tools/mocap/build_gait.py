# Turns a few 100STYLE recordings (Mason, Starke, Komura; CC BY 4.0) into the small files the game ships:
#   js/gait-data.js               per-style walk/run curves and a standing loop for the procedural crowd (js/pedestrians.js)
#   assets/mocap/cast-clips.json  'Walk' and 'Idle' retargeted onto the Ara skeleton for the player and story cast (js/people.js)
# Usage (from melbourne3d/):  python3 -I tools/mocap/build_gait.py <folder of .bvh + Frame_Cuts.csv>   (needs numpy)
# The raw recordings are fetched with tools/mocap/fetch_100style.py and are not committed.
import base64, csv, json, struct, sys, os
import numpy as np
sys.dont_write_bytecode = True
sys.path.append(os.path.dirname(os.path.abspath(__file__)))
import bvh
from bvh import qmul, qinv, qrot, between, smooth, sample, axis

SRC = sys.argv[1]
ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', '..')
CUTS = {r['STYLE_NAME']: r for r in csv.DictReader(open(f'{SRC}/Frame_Cuts.csv'))}
N = 64        # phases per averaged cycle
OUT_N = 32    # samples per curve shipped
STYLES = ['neutral', 'brisk', 'old', 'proud', 'phone', 'pockets', 'run']
FILES = {'neutral': ('Neutral', 'FW'), 'brisk': ('Rushed', 'FW'), 'old': ('Old', 'FW'), 'proud': ('Proud', 'FW'),
         'phone': ('OnPhoneRight', 'FW'), 'pockets': ('HandsInPockets', 'FW'), 'run': ('Neutral', 'FR')}
SIDE = {'Left': 1, 'Right': -1}

def load(style, kind):
    return bvh.load(f'{SRC}/{style}_{kind}.bvh', int(CUTS[style][kind + '_START']), int(CUTS[style][kind + '_STOP']))

def fk(m, c):
    return bvh.fk(m['names'], m['parent'], m['offset'], c['local'], c['root'])

def unit(v):
    return v / np.linalg.norm(v, axis=-1, keepdims=True)

def euler_frame(across, up_vec=None):
    yaw = np.arctan2(-across[:, 2], across[:, 0])
    roll = np.arctan2(across[:, 1], np.hypot(across[:, 0], across[:, 2]))
    return yaw, roll

def periodic(x, k=1.0):
    """Gaussian smoothing round a loop."""
    n = len(x); r = int(3 * k) + 1
    return smooth(np.concatenate([x[-r:], x, x[:r]]), k)[r:r + n]

def arm_angles(pos, J, q_chest, side):
    """Shoulder flexion (forward +), abduction, elbow bend and upper-arm twist, as js/pedestrians.js composes them."""
    s = 1 if side == 'Left' else -1
    inv = qinv(q_chest)
    u = unit(qrot(inv, pos[:, J(side + 'Elbow')] - pos[:, J(side + 'Shoulder')]))
    f = unit(qrot(inv, pos[:, J(side + 'Wrist')] - pos[:, J(side + 'Elbow')]))
    abd = np.arcsin(np.clip(u[:, 0] * s, -1, 1))
    flex = np.arctan2(u[:, 2], -u[:, 1])
    elbow = np.arccos(np.clip(np.sum(u * f, -1), -1, 1))
    # undo abduction then flexion, leaving the forearm in the upper arm's own frame
    g = qrot(qinv(axis(0, -flex)), qrot(qinv(axis(2, s * abd)), f))
    twist = np.arctan2(g[:, 0], g[:, 2]) * np.clip(np.sin(elbow) * 3, 0, 1)
    return flex, abd, elbow, np.clip(twist, -1.3, 1.3)

def body_angles(m, pos, world):
    J = m['names'].index
    pyaw, proll = euler_frame(pos[:, J('LeftHip')] - pos[:, J('RightHip')])
    cyaw, croll = euler_frame(pos[:, J('LeftShoulder')] - pos[:, J('RightShoulder')])
    spine = pos[:, J('Neck')] - pos[:, J('Hips')]
    cpitch = np.arctan2(spine[:, 2], spine[:, 1])
    hf = qrot(world[:, J('Head')], np.broadcast_to([0, 0, 1.0], (len(pos), 3)))
    hpitch = -np.arcsin(np.clip(hf[:, 1], -1, 1))
    hyaw = np.arctan2(hf[:, 0], hf[:, 2])
    q_chest = qmul(qmul(axis(1, cyaw), axis(0, cpitch)), axis(2, croll))
    return pyaw, proll, cyaw, croll, cpitch, hpitch, hyaw, q_chest

def resample(x, n=OUT_N):
    t = np.arange(n) * len(x) / n
    return np.interp(t, np.arange(len(x) + 1), np.r_[x, x[:1]])

def curves(style, m, c):
    """The measured curves of one averaged cycle, phase 0 = left heel strike."""
    world, pos = fk(m, c); J = m['names'].index
    leg = np.linalg.norm(m['offset'][J('LeftKnee')]) + np.linalg.norm(m['offset'][J('LeftAnkle')])
    hips = pos[:, 0]
    pyaw, proll, cyaw, croll, cpitch, hpitch, hyaw, q_chest = body_angles(m, pos, world)
    out = {'bob': (hips[:, 1] - hips[:, 1].max()) / leg, 'sway': hips[:, 0] / leg,
           'pelvisYaw': pyaw - pyaw.mean(), 'pelvisRoll': proll - proll.mean(),
           'chestYaw': cyaw - cyaw.mean(), 'chestRoll': croll - croll.mean(),
           'chestPitch': cpitch, 'headPitch': hpitch}
    for side, tag in (('Left', 'L'), ('Right', 'R')):
        for name, v in zip(('flex', 'abd', 'elbow', 'twist'), arm_angles(pos, J, q_chest, side)):
            out[name + tag] = v
    # the left foot: sole pitch (+ heel up), stance share, and the swing's path
    ankle = pos[:, J('LeftAnkle')]; toe = pos[:, J('LeftToe')]
    rest = m['offset'][J('LeftToe')]
    d = toe - ankle
    pitch = np.arctan2(-d[:, 1], np.hypot(d[:, 0], d[:, 2])) - np.arctan2(-rest[1], rest[2])
    t = np.arange(N) / N * c['T']
    def ground_speed(p):
        z = p[:, 2]
        return np.abs((np.roll(z, -1) - np.roll(z, 1) + 0.0) / (2 * c['T'] / N) + c['speed'])
    thr = max(0.12, 0.3 * c['speed'])
    down = (np.minimum(ground_speed(ankle), ground_speed(toe)) < thr) & (toe[:, 1] < toe[:, 1].min() + 0.05)
    off = next((i for i in range(N // 5, N) if not down[i] and not down[(i + 1) % N]), int(N * 0.6))
    duty = off / N
    u = np.linspace(0, 1, OUT_N + 1)  # stance 0..1 and swing 0..1 include both ends
    stance_pitch = np.interp(u * duty, np.arange(N + 1) / N, np.r_[pitch, pitch[:1]])
    ph = duty + u * (1 - duty)
    zw = np.r_[ankle[:, 2], ankle[:, 2]] + c['speed'] * c['T'] * np.arange(2 * N) / N
    yy = np.r_[ankle[:, 1], ankle[:, 1]]
    z = np.interp(ph, np.arange(2 * N) / N, zw); y = np.interp(ph, np.arange(2 * N) / N, yy)
    w = u
    base = y[0] + (y[-1] - y[0]) * (lambda k: k * k * (3 - 2 * k))(np.clip(w / 0.75, 0, 1))
    out = {k: resample(periodic(v)) for k, v in out.items()}
    out['stancePitch'] = stance_pitch
    out['swingPitch'] = np.interp(ph, np.arange(2 * N) / N, np.r_[pitch, pitch])
    out['swingAlong'] = (z - z[0]) / (z[-1] - z[0])
    out['swingLift'] = (y - base) / leg
    return out, duty

def standing(m, seconds=12.0, fade=1.5):
    """A calm stretch of the neutral idle as a seamless loop of local rotations and root positions."""
    local = m['local']; root = m['root']; fps = 1 / m['dt']
    n, k = int(seconds * fps), int(fade * fps)
    _, pos = bvh.fk(m['names'], m['parent'], m['offset'], local, root)
    speed = np.r_[0, np.linalg.norm(np.diff(pos, axis=0), axis=2).mean(1)]
    best = min(range(k, len(local) - n, 15), key=lambda s: np.percentile(speed[s:s + n], 95) + 0.3 * np.ptp(root[s:s + n, [0, 2]], 0).max() / 100)
    loc = local[best:best + n].copy(); rt = root[best:best + n].copy()
    w = np.linspace(0, 1, k); w = w * w * (3 - 2 * w)
    a = loc[-k:]; b = local[best - k:best].copy()
    b = np.where(np.sum(a * b, -1, keepdims=True) < 0, -b, b)
    loc[-k:] = unit(a * (1 - w[:, None, None]) + b * w[:, None, None])
    rt[-k:] = rt[-k:] * (1 - w[:, None]) + root[best - k:best] * w[:, None]
    loc = unit(periodic(np.where(np.sum(loc * loc[0], -1, keepdims=True) < 0, -loc, loc), 5))
    rt = periodic(rt, 5)
    # face +Z, centred
    across = bvh.fk(m['names'], m['parent'], m['offset'], loc, rt)[1]
    a = (across[:, m['names'].index('LeftHip')] - across[:, m['names'].index('RightHip')]).mean(0)
    turn = axis(1, np.full(len(loc), -np.arctan2(-a[2], a[0])))
    centre = rt.mean(0) * [1, 0, 1]
    loc[:, 0] = qmul(turn, loc[:, 0]); rt = qrot(turn, rt - centre)
    return dict(local=loc, root=rt, T=seconds)

# ---------------------------------------------------------------- the Ara skeleton (assets/ara/player.glb)
def ara_skeleton():
    b = open(os.path.join(ROOT, 'assets/ara/player.glb'), 'rb').read()
    j = json.loads(b[20:20 + struct.unpack('<I', b[12:16])[0]])
    nodes = j['nodes']; parent = {c: i for i, n in enumerate(nodes) for c in n.get('children', [])}
    out = {}
    def world(i):
        n = nodes[i]
        q = np.array(n.get('rotation', [0, 0, 0, 1.0])); t = np.array(n.get('translation', [0, 0, 0.0]))
        if i not in parent: return q, t
        pq, pt = world(parent[i])
        return qmul(pq, q), pt + qrot(pq, t)
    for i, n in enumerate(nodes):
        q, t = world(i)
        out[n['name']] = dict(q=q / np.linalg.norm(q), p=t, parent=nodes[parent[i]]['name'] if i in parent else None,
                              local=np.array(n.get('translation', [0, 0, 0.0])))
    return out

# Ara bone -> (recorded joint, Ara child that gives the bone's direction, or None to keep the rest orientation's offset)
MAP = [('Hips', 'Hips', None), ('Spine', 'Chest', None), ('Spine1', 'Chest2', None), ('Spine2', 'Chest4', None),
       ('Neck', 'Neck', None), ('Head', 'Head', None)]
for S in ('Left', 'Right'):
    MAP += [(S + 'Shoulder', S + 'Collar', None), (S + 'Arm', S + 'Shoulder', S + 'ForeArm'),
            (S + 'ForeArm', S + 'Elbow', S + 'Hand'), (S + 'Hand', S + 'Wrist', S + 'HandMiddle1'),
            (S + 'UpLeg', S + 'Hip', S + 'Leg'), (S + 'Leg', S + 'Knee', S + 'Foot'),
            (S + 'Foot', S + 'Ankle', None), (S + 'ToeBase', S + 'Toe', None)]
SRC_CHILD = {'Collar': 'Shoulder', 'Shoulder': 'Elbow', 'Elbow': 'Wrist', 'Hip': 'Knee', 'Knee': 'Ankle'}

def retarget(m, c, ara):
    """World rotations of the Ara bones for each frame of the averaged cycle or loop c."""
    src_world, _ = fk(m, c); J = m['names'].index
    W = {}
    for bone, joint, child in MAP:
        align = np.array([0, 0, 0, 1.0])
        if child:
            side, rest_joint = ('Left', joint[4:]) if joint.startswith('Left') else ('Right', joint[5:])
            direction = (m['offset'][J(side + SRC_CHILD[rest_joint])] if rest_joint in SRC_CHILD
                         else np.array([SIDE[side] * 1.0, 0, 0]))
            align = between(ara[child]['p'] - ara[bone]['p'], direction)
        W[bone] = qmul(src_world[:, J(joint)], np.broadcast_to(qmul(align, ara[bone]['q']), src_world[:, 0].shape))
    return W

def ara_fk(ara, W, hips):
    P = {'Hips': hips}
    for bone, _, _ in MAP[1:]:
        p = ara[bone]['parent']
        P[bone] = P[p] + qrot(W[p], np.broadcast_to(ara[bone]['local'], hips.shape))
    return P

def sole(W, ara, S):
    """Which way the foot points and how far its heel is up. The heading comes from the foot's side-to-side axis, which
    stays level: the toe direction passes straight down at toe-off, where a heading read from it would flip round."""
    delta = qmul(W[S + 'Foot'], np.broadcast_to(qinv(ara[S + 'Foot']['q']), W[S + 'Foot'].shape))
    side = qrot(delta, np.broadcast_to([1.0, 0, 0], delta[:, :3].shape))
    turn = np.arctan2(-side[:, 2], side[:, 0])
    rest = ara[S + 'ToeBase']['p'] - ara[S + 'Foot']['p']
    toe = qrot(W[S + 'Foot'], np.broadcast_to(ara[S + 'ToeBase']['local'], side.shape))
    toe = qrot(axis(1, -turn), toe)
    pitch = np.arctan2(-toe[:, 1], toe[:, 2]) - np.arctan2(-rest[1], np.hypot(rest[0], rest[2]))
    return turn + np.arctan2(rest[0], rest[2]), pitch

def cast_clip(m, c, ara, stride=None, duty=None, arm_gain=1.0):
    """Retarget, then plant the feet: in stance the sole goes back exactly `stride` per cycle (a treadmill), so matched to
    the ground speed it cannot slide. Without a stride (standing) the ankles are held still. Returns local rotations."""
    n = len(c['local']); J = m['names'].index
    if arm_gain != 1.0:  # a brisker pace than the recording: the shoulders swing wider about their average
        loc = c['local'].copy()
        for name in ('LeftShoulder', 'RightShoulder'):
            q = loc[:, J(name)]; mean = bvh.qmean(q[:, None])[0]
            d = qmul(np.broadcast_to(qinv(mean), q.shape), q); d = np.where(d[:, 3:] < 0, -d, d)
            loc[:, J(name)] = unit(qmul(np.broadcast_to(mean, q.shape), d * [arm_gain, arm_gain, arm_gain, 1]))
        c = dict(c, local=loc)
    W = retarget(m, c, ara)
    # the recording's head joint sits pitched down (its sensor, not the actor's gaze): level the head, keep its motion
    head = qrot(W['Head'], np.broadcast_to(qrot(qinv(ara['Head']['q']), np.array([0, 0, 1.0])), (n, 3)))
    down = float(np.mean(-np.arcsin(np.clip(head[:, 1], -1, 1)))) - 0.03
    for bone, share in (('Neck', 0.5), ('Head', 1.0)):
        W[bone] = qmul(np.broadcast_to(axis(0, np.array(-down * share)), W[bone].shape), W[bone])
    print(f'  head levelled by {down:.2f} rad')
    src_leg = np.linalg.norm(m['offset'][J('LeftKnee')]) + np.linalg.norm(m['offset'][J('LeftAnkle')])
    thigh = np.linalg.norm(ara['LeftLeg']['local']); shin = np.linalg.norm(ara['LeftFoot']['local'])
    k = (thigh + shin) / src_leg
    hips = c['root'] * k
    hips[:, [0, 2]] += ara['Hips']['p'][[0, 2]] - hips[:, [0, 2]].mean(0)
    P = ara_fk(ara, W, hips)
    ankle_y = ara['LeftFoot']['p'][1]
    targets, pitches = {}, {}
    for S, shift in (('Left', 0), ('Right', 0.5)):
        A = P[S + 'Foot'].copy()
        rest = ara[S + 'ToeBase']['p'] - ara[S + 'Foot']['p']
        _, pitch = sole(W, ara, S)
        # heel contact and ball of the foot, from the ankle, foot flat
        heel = np.array([0, -ankle_y, -0.06]); ball = np.array([0, rest[1], rest[2]])
        def rolled(p):
            piv = heel if p < 0 else ball
            cp, sp = np.cos(p), np.sin(p)
            return np.array([0, piv[1] + ankle_y - piv[1] * cp + piv[2] * sp, piv[2] - piv[1] * sp - piv[2] * cp])
        if stride is None:
            T = np.tile(A.mean(0), (n, 1)); T[:, 1] = ankle_y; pitch = np.zeros(n)
        else:
            ph = (np.arange(n) / n + shift) % 1          # this foot's own phase: 0 = its heel strike
            order = np.argsort(ph)
            stance = ph < duty
            z0 = hips[:, 2].mean() + 0.5 * stride * duty  # the stance centred under the hips, so the knees can straighten
            x = np.median(A[stance, 0])
            T = A.copy()
            plant = lambda u, p: np.array([x, 0, z0 - stride * u]) + rolled(p)
            for i in np.where(stance)[0]:
                T[i] = plant(ph[i], pitch[i])
            # swing: the recorded path, bent to leave and meet the stance exactly
            f = lambda arr, u: np.array([np.interp(u % 1, np.r_[ph[order], 1 + ph[order][0]], np.r_[arr[order, a], arr[order[0], a]]) for a in range(3)])
            p_off = np.interp(duty, ph[order], pitch[order])
            e0 = plant(duty, p_off) - f(A, duty)
            e1 = plant(0, pitch[order[0]]) - A[order[0]]
            for i in np.where(~stance)[0]:
                w = (ph[i] - duty) / (1 - duty); s = w * w * (3 - 2 * w)
                T[i] = A[i] + e0 * (1 - s) + e1 * s
                T[i, 1] = max(T[i, 1], ankle_y)
        targets[S] = T; pitches[S] = pitch
    # lower the hips where a planted foot is out of reach (smoothly, round the loop)
    need = np.zeros(n)
    for S in ('Left', 'Right'):
        H = P[S + 'UpLeg']; T = targets[S]
        flat = np.hypot(T[:, 0] - H[:, 0], T[:, 2] - H[:, 2])
        top = T[:, 1] + np.sqrt(np.maximum((0.995 * (thigh + shin)) ** 2 - flat ** 2, 0.01))
        need = np.maximum(need, H[:, 1] - top)
    drop = need.copy()
    for _ in range(8):
        drop = np.maximum(need, periodic(drop, 2 if stride else 8))
    hips = hips - np.outer(drop, [0, 1, 0])
    P = ara_fk(ara, W, hips)
    for S in ('Left', 'Right'):
        H = P[S + 'UpLeg']; T = targets[S]
        d = T - H; L = np.linalg.norm(d, axis=1); D = np.clip(L, abs(thigh - shin) + 1e-3, (thigh + shin) * 0.9995)
        dn = d / L[:, None]
        bend = P[S + 'Leg'] - H; bend = bend - dn * np.sum(bend * dn, 1)[:, None]
        bend = unit(bend + [0, 0, 0.02])
        cos_a = np.clip((thigh ** 2 + D ** 2 - shin ** 2) / (2 * thigh * D), -1, 1)
        knee = H + dn * (thigh * cos_a)[:, None] + bend * (thigh * np.sqrt(1 - cos_a ** 2))[:, None]
        end = H + dn * D[:, None]
        W[S + 'UpLeg'] = qmul(between(P[S + 'Leg'] - H, knee - H), W[S + 'UpLeg'])
        W[S + 'Leg'] = qmul(between(qrot(W[S + 'Leg'], np.broadcast_to(ara[S + 'Foot']['local'], end.shape)), end - knee), W[S + 'Leg'])
        # the sole: flat, pitched as recorded, toed out as recorded; the toes stay on the ground when the heel lifts
        yaw, _ = sole(W, ara, S)
        yaw = np.full(n, yaw.mean()) if stride is None else yaw
        flat = np.broadcast_to(qmul(np.array([0, 0, 0, 1.0]), ara[S + 'Foot']['q']), end.shape[:1] + (4,))
        rest = ara[S + 'ToeBase']['p'] - ara[S + 'Foot']['p']
        yawed = axis(1, yaw - np.arctan2(rest[0], rest[2]))
        W[S + 'Foot'] = qmul(yawed, qmul(axis(0, pitches[S]), flat))
        W[S + 'ToeBase'] = qmul(yawed, qmul(axis(0, np.minimum(pitches[S], 0)), np.broadcast_to(ara[S + 'ToeBase']['q'], flat.shape)))
    local = {}
    for bone, _, _ in MAP:
        p = ara[bone]['parent']
        pq = W[p] if p in W else np.broadcast_to(ara[p]['q'], W[bone].shape)
        q = qmul(qinv(pq), W[bone])
        for i in range(1, n):
            if np.dot(q[i], q[i - 1]) < 0: q[i] = -q[i]
        local[bone] = q
    return local, hips

def pack(a, scale):
    return base64.b64encode(np.round(np.asarray(a) * scale).astype('<i2').tobytes()).decode()

def clip_json(local, hips, T):
    loop = lambda a: np.concatenate([a, a[:1]])
    return {'duration': round(T, 4), 'frames': len(hips) + 1,
            'hips': pack(loop(hips), 10000),
            'bones': {b: pack(loop(q), 32767) for b, q in local.items()}}

def mix(a, b, wa):
    """Blend two averaged cycles (local rotations), `wa` per joint = share of a."""
    qa, qb = a['local'], b['local']
    qb = np.where(np.sum(qa * qb, -1, keepdims=True) < 0, -qb, qb)
    return dict(local=unit(qa * wa[None, :, None] + qb * (1 - wa[None, :, None])), root=(a['root'] + b['root']) / 2)

def main():
    data, meas = {}, {}
    for style in STYLES:
        rec, kind = FILES[style]
        m = load(rec, kind)
        c = bvh.cycles(m, N, 0.4 if kind == 'FR' else 0.6)
        data[style] = (m, c)
        meas[style], duty = curves(style, m, c)
        meas[style]['duty'] = duty
        meas[style]['speed'] = c['speed']
        print(f"{style:8s} {rec}_{kind}: {c['count']} cycles averaged, {c['speed']:.2f} m/s, {c['T']:.2f} s, stance {duty:.2f}")

    idle_m = load('Neutral', 'ID')
    idle = standing(idle_m)
    world, pos = fk(idle_m, idle); J = idle_m['names'].index
    pyaw, proll, cyaw, croll, cpitch, hpitch, hyaw, q_chest = body_angles(idle_m, pos, world)
    pick = np.arange(64) * len(pos) // 64
    stand = {'sway': (pos[:, 0, 0] - pos[:, 0, 0].mean()), 'chestYaw': cyaw - cyaw.mean(), 'chestPitch': cpitch - cpitch.mean(),
             'headYaw': hyaw - hyaw.mean(), 'headPitch': hpitch - hpitch.mean()}
    arms = {name: float(np.mean([arm_angles(pos, J, q_chest, s)[i].mean() for s in ('Left', 'Right')]))
            for i, name in enumerate(('flex', 'abd', 'elbow'))}

    r = lambda a: [int(round(float(v) * 10000)) for v in a]
    lines = ['// GENERATED by tools/mocap/build_gait.py from the 100STYLE motion capture dataset (Ian Mason, Sebastian Starke, Taku Komura;',
             '// https://www.ianxmason.com/100style/, CC BY 4.0), averaged over several strides and resampled. Do not edit by hand.',
             '// All arrays are ten-thousandths (radians, or shares of leg length); index = phase (0 = left heel strike).',
             f'export const GAIT_N = {OUT_N};', 'export const GAIT_STYLES = {']
    for style in STYLES:
        lines.append(f'  {style}: {{')
        for k, v in meas[style].items():
            lines.append(f'    {k}: ' + (f'{v:.3f},' if k in ('duty', 'speed') else json.dumps(r(v), separators=(",", ":")) + ','))
        lines.append('  },')
    lines.append('};')
    lines.append(f"export const STAND_SECONDS = {idle['T']};")
    lines.append('export const STAND_LOOP = {')
    for k, v in stand.items():
        lines.append(f'  {k}: ' + json.dumps(r(v[pick]), separators=(',', ':')) + ',')
    lines.append('};')
    lines.append('export const STAND_ARMS = ' + json.dumps({k: round(v, 3) for k, v in arms.items()}) + ';')
    open(os.path.join(ROOT, 'js/gait-data.js'), 'w').write('\n'.join(lines) + '\n')

    ara = ara_skeleton()
    # the player's walk (1.7 m/s): the neutral stroll (0.83 m/s) blended with the brisk walk (2.16 m/s), the arms and trunk
    # leaning towards the calmer one
    m, neutral = data['neutral']; brisk = data['brisk'][1]
    share = np.array([0.5 if any(k in n for k in ('Hip', 'Knee', 'Ankle', 'Toe')) and n != 'Hips'
                      else 0.65 if any(k in n for k in ('Collar', 'Shoulder', 'Elbow', 'Wrist')) else 0.85 for n in m['names']])
    walk = mix(neutral, brisk, share)
    T = 1.1; stride = 1.36; duty = 0.6
    local, hips = cast_clip(m, walk, ara, stride, duty, arm_gain=1.4)
    pick = lambda a, n: sample(np.concatenate([a, a[:1]]), np.arange(n) * len(a) / n)
    clips = {'walk': dict(clip_json({b: unit(pick(q, 48)) for b, q in local.items()}, pick(hips, 48), T), stride=stride, duty=duty)}
    local, hips = cast_clip(idle_m, idle, ara)
    n = int(idle['T'] * 15); every = np.arange(n) * len(hips) // n
    clips['idle'] = clip_json({b: q[every] for b, q in local.items()}, hips[every], idle['T'])
    os.makedirs(os.path.join(ROOT, 'assets/mocap'), exist_ok=True)
    json.dump({'source': '100STYLE (Mason, Starke, Komura), CC BY 4.0, https://www.ianxmason.com/100style/; retargeted by tools/mocap/build_gait.py',
               'clips': clips}, open(os.path.join(ROOT, 'assets/mocap/cast-clips.json'), 'w'), separators=(',', ':'))

main()
