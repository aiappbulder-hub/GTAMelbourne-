#!/usr/bin/env python3
"""The new story's cast (docs/story/SCRIPT_2026.md, "Looks"): a MakeHuman person (MPFB, CC0 assets), dressed, made light, and
skinned onto a Rocketbox skeleton from assets/people/ so every walk, talk, sit and hold clip of js/people.js works on them.

    <python with bpy and the MPFB extension> melbourne3d/tools/people/newcast.py <name> [<mpfb dir>]

<mpfb dir> (default $MPFB_DIR) holds assets/ (the unpacked "MakeHuman system assets" pack, CC0) and addon/data/ (MPFB's targets).
Writes assets/people/New_<Name>.glb. The skeleton, its rest pose and inverse bind matrices are copied from the base GLB byte for byte;
the mesh is warped bone by bone onto it. Face bones get their weights from the base's head (jaw and eyelids then work).
"""
import io, json, math, os, random, struct, sys, tempfile
from pathlib import Path
import numpy as np
import bpy, bmesh
from mathutils import Vector
from mathutils.bvhtree import BVHTree
from mathutils.kdtree import KDTree

PEOPLE = Path(__file__).resolve().parents[2] / 'assets/people'
M = Path(sys.argv[2] if len(sys.argv) > 2 else os.environ.get('MPFB_DIR', '.'))
A = M / 'assets'

CAST = {
    'tess': dict(base='Female_Adult_04', macro=(0, .6, .5, .45, .55), skin='middleage_caucasian_female', brows='eyebrow010', hair=(.23, .065, .045), hairstyle='tied',
                 suit='female_casualsuit01', top='singlet', shoes='shoes04', apron=(.12, .095, .075), skin_tint=(.97, .93, .90),
                 targets={'head/head-invertedtriangular': .4, 'mouth/mouth-lowerlip-volume-incr': .4, 'nose/nose-point-width-decr': .4,
                          'cheek/l-cheek-bones-incr': .6, 'cheek/r-cheek-bones-incr': .6, 'eyes/l-eye-bag-incr': .35, 'eyes/r-eye-bag-incr': .35}),
}
name = sys.argv[1]
C = CAST[name]
random.seed(11)

# ---------------------------------------------------------------- the base skeleton
raw = (PEOPLE / f"{C['base']}.glb").read_bytes()
n = struct.unpack('<I', raw[12:16])[0]
J, BIN = json.loads(raw[20:20 + n]), raw[28 + n:]
def acc(i):
    a = J['accessors'][i]; v = J['bufferViews'][a['bufferView']]
    dt = {5126: np.float32, 5123: np.uint16, 5125: np.uint32, 5121: np.uint8}[a['componentType']]
    k = {'SCALAR': 1, 'VEC2': 2, 'VEC3': 3, 'VEC4': 4, 'MAT4': 16}[a['type']]
    o = v.get('byteOffset', 0) + a.get('byteOffset', 0); st = v.get('byteStride')
    if st and st != k * dt().itemsize:
        return np.array([np.frombuffer(BIN, dt, k, o + x * st) for x in range(a['count'])])
    return np.frombuffer(BIN, dt, a['count'] * k, o).reshape(a['count'], k)
SKIN = J['skins'][0]
IBM = acc(SKIN['inverseBindMatrices']).reshape(-1, 4, 4).transpose(0, 2, 1).astype(np.float64)
JNAMES = [J['nodes'][q]['name'] for q in SKIN['joints']]
JI = {nm[6:] if nm.startswith('Bip01_') else nm: i for i, nm in enumerate(JNAMES)}
# joint positions in mesh space: centimetres, z up, facing -y, the person's left at +x (the same as Blender's MPFB, in cm)
JP = {k: np.linalg.inv(IBM[i])[:3, 3] for k, i in JI.items()}

# ---------------------------------------------------------------- the MakeHuman person
bpy.ops.preferences.addon_enable(module='bl_ext.user_default.mpfb')
from bl_ext.user_default.mpfb.services.humanservice import HumanService as H
from bl_ext.user_default.mpfb.services.targetservice import TargetService as T
for o in list(bpy.data.objects):
    bpy.data.objects.remove(o)
g, age, mu, wt, ht = C['macro']
macro = T.get_default_macro_info_dict()
macro.update(gender=g, age=age, muscle=mu, weight=wt, height=ht); macro['race'] = {'asian': 0, 'caucasian': 1, 'african': 0}
body = H.create_human(macro_detail_dict=macro)
for k, v in C['targets'].items():
    T.load_target(body, str(M / f'addon/data/targets/{k}.target.gz'), weight=v)
rig = H.add_builtin_rig(body, 'game_engine')
def add(kind, path):
    return H.add_mhclo_asset(str(next((A / path).glob('*.mhclo'))), body, asset_type=kind, subdiv_levels=0, material_type='GAMEENGINE')
eyes = add('Eyes', 'eyes/low-poly')
brows = add('Eyebrows', 'eyebrows/' + C['brows'])
lashes = add('Eyelashes', 'eyelashes/eyelashes01')
suit = add('Clothes', 'clothes/' + C['suit'])
shoes = add('Clothes', 'clothes/' + C['shoes'])
H.set_character_skin(str(next((A / f"skins/{C['skin']}").glob('*.mhmat'))), body, skin_type='GAMEENGINE')

def texture_of(o):
    for s in o.material_slots:
        for nd in s.material.node_tree.nodes:
            if nd.type == 'TEX_IMAGE' and nd.image and 'normal' not in nd.image.name.lower():
                return nd.image
    return None
IMG = {o.name: texture_of(o) for o in (body, eyes, brows, lashes, suit, shoes)}

def apply_mods(o, skip=()):
    bpy.context.view_layer.objects.active = o
    if o.data.shape_keys:
        bpy.ops.object.shape_key_remove(all=True, apply_mix=True)
    for m in list(o.modifiers):
        if m.type == 'MASK' and m.name not in skip:
            bpy.ops.object.modifier_apply(modifier=m.name)
        else:
            o.modifiers.remove(m)
apply_mods(body, skip=('Delete.' + C['suit'],))
for o in (eyes, brows, lashes, suit, shoes):
    apply_mods(o)
bpy.context.view_layer.update()

GROUPS = {o.name: [g.name for g in o.vertex_groups] for o in bpy.data.objects if o.type == 'MESH'}
def weights(o):
    """per vertex {bone: w} (rig bones only)"""
    bones = {b.name for b in rig.data.bones}
    out = []
    for v in o.data.vertices:
        d = {GROUPS[o.name][g.group]: g.weight for g in v.groups if GROUPS[o.name][g.group] in bones and g.weight > 0}
        s = sum(d.values())
        out.append({k: x / s for k, x in d.items()} if s else {'head': 1.0})
    return out
def bone_w(w, *names):
    return sum(x for k, x in w.items() if any(k.startswith(n) for n in names))
def world(o):
    return [o.matrix_world @ v.co for v in o.data.vertices]
HEAD = {b.name: np.array(rig.matrix_world @ b.head_local) * 100 for b in rig.data.bones}
TAIL = {b.name: np.array(rig.matrix_world @ b.tail_local) * 100 for b in rig.data.bones}

def delete_faces(o, pick):
    bm = bmesh.new(); bm.from_mesh(o.data); bm.faces.ensure_lookup_table()
    bmesh.ops.delete(bm, geom=[f for f in bm.faces if pick(f)], context='FACES')
    bm.to_mesh(o.data); bm.free(); o.data.update()

# ---------------------------------------------------------------- the clothes
def components(o):
    bm = bmesh.new(); bm.from_mesh(o.data); bm.verts.ensure_lookup_table()
    seen, out = set(), []
    for v in bm.verts:
        if v.index in seen: continue
        st, comp = [v], []
        seen.add(v.index)
        while st:
            x = st.pop(); comp.append(x.index)
            for e in x.link_edges:
                y = e.other_vert(x)
                if y.index not in seen:
                    seen.add(y.index); st.append(y)
        out.append(comp)
    bm.free()
    return out
SW = weights(suit)
P = world(suit)
top_verts = set()
for comp in components(suit):
    upper = sum(bone_w(SW[i], 'spine_02', 'spine_03', 'clavicle', 'upperarm', 'lowerarm', 'neck') for i in comp) / len(comp)
    print('suit part', len(comp), 'upper', round(upper, 2), 'z', round(min(P[i].z for i in comp), 2), round(max(P[i].z for i in comp), 2))
    if upper > .3: top_verts |= set(comp)
if C['top'] == 'singlet':
    # the sleeves off along two clean planes just inside each shoulder joint, and the neck scooped
    bm = bmesh.new(); bm.from_mesh(suit.data)
    for side, sx in (('l', 1), ('r', -1)):
        s = Vector(HEAD['upperarm_' + side] / 100)
        nrm = Vector((sx, 0, .42)).normalized(); co = s + Vector((-sx * .012, 0, 0))
        bm.verts.ensure_lookup_table()
        geom = [f for f in bm.faces if all((v.co.x * sx) > .07 and v.co.z > s.z - .2 for v in f.verts)]
        es = {e for f in geom for e in f.edges}; vs = {v for f in geom for v in f.verts}
        bmesh.ops.bisect_plane(bm, geom=list(geom) + list(es) + list(vs), plane_co=co, plane_no=nrm)
        bmesh.ops.delete(bm, geom=[f for f in bm.faces if (f.calc_center_median().x * sx) > .07 and (f.calc_center_median() - co).dot(nrm) > 0 and f.calc_center_median().z > s.z - .35 and f.calc_center_median().x * sx > abs(co.x) - .03], context='FACES')
    nk = Vector(HEAD['neck_01'] / 100)
    def scoop(c):
        front = c.y < nk.y
        depth = .085 if front else .035
        r = (c.x / .085) ** 2 + ((c.z - nk.z - .03) / (depth + .03)) ** 2
        return r < 1
    bmesh.ops.delete(bm, geom=[f for f in bm.faces if scoop(f.calc_center_median())], context='FACES')
    bmesh.ops.delete(bm, geom=[v for v in bm.verts if not v.link_faces], context='VERTS')
    bm.to_mesh(suit.data); bm.free(); suit.data.update()

def inflate(o, d):
    o.data.update()
    nr = [v.normal.copy() for v in o.data.vertices]
    for v, nn in zip(o.data.vertices, nr):
        v.co += nn * d
    o.data.update()
inflate(suit, .004)

# the body under the clothes goes: a vertex is covered if clothing lies just outside it; a face goes if it and all its neighbours are
bpy.context.view_layer.update()
def bvh(o):
    return BVHTree.FromPolygons(world(o), [list(p.vertices) for p in o.data.polygons])
trees = [bvh(suit), bvh(shoes)]
BW = weights(body)
nr = [v.normal.copy() for v in body.data.vertices]
covered = []
for i, v in enumerate(body.data.vertices):
    p = body.matrix_world @ v.co
    covered.append(bone_w(BW[i], 'head', 'hand', 'thumb', 'index', 'middle', 'ring', 'pinky') < .2 and
                   any(t.ray_cast(p - nr[i] * .008, nr[i], .05)[0] is not None for t in trees))
ankle_z = HEAD['foot_l'][2] / 100
for i, v in enumerate(body.data.vertices):
    if bone_w(BW[i], 'foot', 'ball') > .5: covered[i] = True # (no toes through the boots)
safe = list(covered)
for e in body.data.edges:
    a, b = e.vertices
    if not covered[a]: safe[b] = False
    if not covered[b]: safe[a] = False
delete_faces(body, lambda f: all(safe[v.index] or (covered[v.index] and bone_w(BW[v.index], 'foot', 'ball') > .5) for v in f.verts))
bm = bmesh.new(); bm.from_mesh(body.data)
bmesh.ops.delete(bm, geom=[v for v in bm.verts if not v.link_faces], context='VERTS')
bm.to_mesh(body.data); bm.free(); body.data.update()

# ---------------------------------------------------------------- lighter
def tris(o):
    return sum(len(p.vertices) - 2 for p in o.data.polygons)
def decimate(o, target, pick=None):
    bpy.ops.object.select_all(action='DESELECT'); o.select_set(True); bpy.context.view_layer.objects.active = o
    BWx = weights(o)
    bpy.ops.object.mode_set(mode='EDIT'); bm = bmesh.from_edit_mesh(o.data)
    for v in bm.verts: v.select_set(False)
    sel = [v for v in bm.verts if pick is None or pick(BWx[v.index], o.matrix_world @ v.co)]
    for v in sel: v.select_set(True)
    bm.select_flush(True)
    have = sum(len(f.verts) - 2 for f in bm.faces if f.select)
    bmesh.update_edit_mesh(o.data)
    if have > target:
        bpy.ops.mesh.decimate(ratio=target / have)
    bpy.ops.object.mode_set(mode='OBJECT')
    print('decimate', o.name, have, '->', target, 'now', tris(o))
print('before', {o.name: tris(o) for o in (body, eyes, brows, lashes, suit, shoes)})
is_head = lambda w, p: bone_w(w, 'head') > .5
decimate(body, C.get('head_tris', 2600), is_head)
decimate(body, C.get('limb_tris', 1800), lambda w, p: bone_w(w, 'head') <= .5)
decimate(suit, C.get('suit_tris', 1500))
decimate(shoes, 500)

# ---------------------------------------------------------------- warp onto the base skeleton
def unit(v):
    return v / (np.linalg.norm(v) or 1)
def frame(u, s):
    u = unit(u); s = unit(s - u * np.dot(s, u))
    return np.stack([u, s, np.cross(u, s)], axis=1)
allz = max((body.matrix_world @ v.co).z for v in body.data.vertices) * 100
K = JP['Neck'][2] / HEAD['neck_01'][2] # the whole body's scale
def seg_tf(src, dst, src2, dst2, sec_s, sec_d, radial, length=None):
    Fs, Fd = frame(src2 - src, sec_s), frame(dst2 - dst, sec_d)
    ln = length or np.linalg.norm(dst2 - dst) / (np.linalg.norm(src2 - src) or 1)
    Mx = Fd @ np.diag([ln, radial, radial]) @ Fs.T
    return lambda v: dst + Mx @ (v - src)
# the torso: heights mapped joint to joint, widths and depth offset blended the same way
zs = [0, HEAD['foot_l'][2], HEAD['calf_l'][2], HEAD['thigh_l'][2], HEAD['upperarm_l'][2], HEAD['neck_01'][2], HEAD['neck_01'][2] + 20]
zd = [0, JP['L_Foot'][2], JP['L_Calf'][2], JP['L_Thigh'][2], JP['L_UpperArm'][2], JP['Neck'][2], JP['Neck'][2] + 20 * K]
zc = [HEAD['thigh_l'][2], HEAD['upperarm_l'][2], HEAD['neck_01'][2]]
xk = [float(np.clip(JP['L_Thigh'][0] / HEAD['thigh_l'][0], .9, 1.1)), float(np.clip(JP['L_UpperArm'][0] / HEAD['upperarm_l'][0], .88, 1.1)), K]
dy = [JP['Pelvis'][1] - HEAD['thigh_l'][1] * K, JP['L_UpperArm'][1] - HEAD['upperarm_l'][1] * K, JP['Neck'][1] - HEAD['neck_01'][1] * K]
def torso(v):
    z = v[2]
    return np.array([v[0] * np.interp(z, zc, xk), v[1] * K + np.interp(z, zc, dy), np.interp(z, zs, zd)])
ew = world(eyes)
eyeS = np.mean([np.array(p) * 100 for p in ew], axis=0)
eyeD = (JP['LEye'] + JP['REye']) / 2
lips = [np.array(body.matrix_world @ v.co) * 100 for v in body.data.vertices
        if any(GROUPS[body.name][g.group] == 'lips' and g.weight > .5 for g in v.groups)]
mouthS = np.mean(lips, axis=0) if lips else eyeS - np.array([0, 0, 6.5])
mouthD = (JP['MUpperLip'] + JP['MBottomLip']) / 2
HS = float(np.clip((eyeD[2] - mouthD[2]) / max(1, eyeS[2] - mouthS[2]), .94, 1.05))
print('scale body', round(K, 3), 'head', round(HS, 3), 'eyes', eyeS.round(1), eyeD.round(1), 'mouth', mouthS.round(1), mouthD.round(1))
def head_tf(v):
    return eyeD + (v - eyeS) * HS
TF, BONE = {'Root': torso, 'pelvis': torso, 'spine_01': torso, 'spine_02': torso, 'spine_03': torso, 'neck_01': torso, 'head': head_tf}, \
    {'Root': 'Pelvis', 'pelvis': 'Pelvis', 'spine_01': 'Spine', 'spine_02': 'Spine1', 'spine_03': 'Spine2', 'neck_01': 'Neck', 'head': 'Head'}
FINGER = {'thumb': 0, 'index': 1, 'middle': 2, 'ring': 3, 'pinky': 4}
fwd = np.array([0, -1.0, 0])
for s, S in (('l', 'L'), ('r', 'R')):
    BONE['clavicle_' + s] = S + '_Clavicle'; TF['clavicle_' + s] = torso
    knS = HEAD['pinky_01_' + s] - HEAD['index_01_' + s]; knD = JP[S + '_Finger4'] - JP[S + '_Finger1']
    handk = float(np.clip(np.linalg.norm(JP[S + '_Finger2'] - JP[S + '_Hand']) / np.linalg.norm(HEAD['middle_01_' + s] - HEAD['hand_' + s]), .88, 1.12))
    def chain(a, b, da, db, secS, secD, radial):
        BONE[a] = da; TF[a] = seg_tf(HEAD[a], JP[da], HEAD[b], JP[db], secS, secD, radial)
    chain('upperarm_' + s, 'lowerarm_' + s, S + '_UpperArm', S + '_Forearm', fwd, fwd, K)
    chain('lowerarm_' + s, 'hand_' + s, S + '_Forearm', S + '_Hand', knS, knD, K * .97)
    BONE['hand_' + s] = S + '_Hand'; TF['hand_' + s] = seg_tf(HEAD['hand_' + s], JP[S + '_Hand'], HEAD['middle_01_' + s], JP[S + '_Finger2'], knS, knD, handk)
    for f, i in FINGER.items():
        src = [HEAD[f'{f}_0{q}_{s}'] for q in (1, 2, 3)] + [TAIL[f'{f}_03_{s}']]
        dst = [JP[f'{S}_Finger{i}'], JP[f'{S}_Finger{i}1'], JP[f'{S}_Finger{i}2']]
        dst.append(dst[2] + (dst[2] - dst[1]) * .95)
        for q in range(3):
            nm = f'{f}_0{q + 1}_{s}'
            BONE[nm] = f'{S}_Finger{i}{q if q else ""}'
            TF[nm] = seg_tf(src[q], dst[q], src[q + 1], dst[q + 1], knS, knD, handk)
    chain('thigh_' + s, 'calf_' + s, S + '_Thigh', S + '_Calf', fwd, fwd, K)
    chain('calf_' + s, 'foot_' + s, S + '_Calf', S + '_Foot', fwd, fwd, K)
    # the feet stay flat on the ground: turned about the upright only
    for nm, dn in (('foot_', '_Foot'), ('ball_', '_Toe0')):
        dS = (TAIL['ball_' + s] - HEAD['foot_' + s]) * [1, 1, 0]; dD = (JP[S + '_Toe0'] - JP[S + '_Foot']) * [1, 1, 0]
        Fs, Fd = frame(dS, np.array([0, 0, 1.0])), frame(dD, np.array([0, 0, 1.0]))
        Mx = Fd @ np.diag([K, JP[S + '_Foot'][2] / HEAD['foot_' + s][2], K]) @ Fs.T
        src, dst = HEAD['foot_' + s] * [1, 1, 0], JP[S + '_Foot'] * [1, 1, 0]
        BONE[nm + s] = S + dn; TF[nm + s] = (lambda Mx, src, dst: lambda v: dst + Mx @ (v - src))(Mx, src, dst)

def warped(o, W):
    out = []
    for v, w in zip(o.data.vertices, W):
        p = np.array(o.matrix_world @ v.co) * 100
        out.append(sum(x * TF[b](p) for b, x in w.items()))
    return np.array(out)

# ---------------------------------------------------------------- parts: positions, faces, per-corner uv, joint weights
class Part:
    def __init__(self, mat, pos, faces, uvs, w):
        self.mat, self.pos, self.faces, self.uvs, self.w = mat, np.array(pos, np.float64), faces, uvs, w
def to_joints(w):
    d = {}
    for b, x in w.items():
        j = JI[BONE[b]]; d[j] = d.get(j, 0) + x
    return d
def part_of(o, mat, W=None, pos=None):
    W = W or weights(o)
    pos = warped(o, W) if pos is None else pos
    uvl = o.data.uv_layers.active.data
    faces = [list(p.vertices) for p in o.data.polygons]
    uvs = [[tuple(uvl[l].uv) for l in p.loop_indices] for p in o.data.polygons]
    return Part(mat, pos, faces, uvs, [to_joints(w) for w in W])

body_part = part_of(body, 'skin')
suit_part, shoe_part = part_of(suit, 'outfit'), part_of(shoes, 'outfit')
brow_part, lash_part = part_of(brows, 'opacity'), part_of(lashes, 'opacity')
eye_part = part_of(eyes, 'outfit')
eye_part.pos = np.array([head_tf(np.array(eyes.matrix_world @ v.co) * 100) for v in eyes.data.vertices])
for i, p in enumerate(eye_part.pos):
    eye_part.w[i] = {JI['LEye' if p[0] > 0 else 'REye']: 1.0}

# the face's weights from the base's head (jaw, lips, lids, brows), nearest few vertices of it
face_prim = next(p for p in J['meshes'][0]['primitives'] if J['materials'][p['material']]['name'].endswith('head'))
used = np.unique(acc(face_prim['indices']).ravel())
FP, FJ, FW = acc(face_prim['attributes']['POSITION']), acc(face_prim['attributes']['JOINTS_0']), acc(face_prim['attributes']['WEIGHTS_0']).astype(np.float64)
if FW.max() > 1.5: FW = FW / (255 if FW.max() <= 255 else 65535)
kd = KDTree(len(used))
for k, i in enumerate(used):
    kd.insert(Vector(FP[i].tolist()), int(i))
kd.balance()
head_j, neck_j = JI['Head'], JI['Neck']
face_bones = {i for k, i in JI.items() if i != head_j and JNAMES[i] in {J['nodes'][c]['name'] for c in J['nodes'][SKIN['joints'][head_j]].get('children', [])}}
for part in (body_part, brow_part, lash_part):
    for i, p in enumerate(part.pos):
        hw = part.w[i].get(head_j, 0)
        if hw < .5 or p[1] > 3.5: continue # (the front of the head only)
        acc_w, tot = {}, 0
        for co, idx, d in kd.find_n(Vector(p.tolist()), 3):
            k = 1 / (d + .15) ** 2; tot += k
            for jj, ww in zip(FJ[idx], FW[idx]):
                if ww > 0: acc_w[int(jj)] = acc_w.get(int(jj), 0) + k * ww
        face = {jj: ww / tot for jj, ww in acc_w.items() if jj in face_bones}
        s = sum(face.values())
        if s <= 0: continue
        new = {j: w for j, w in part.w[i].items() if j != head_j}
        for j, w in face.items():
            new[j] = new.get(j, 0) + w * hw
        new[head_j] = hw * max(0, 1 - s)
        part.w[i] = new

# ---------------------------------------------------------------- textures
def pixels(img, size):
    w, h = img.size
    a = np.empty(w * h * 4, np.float32); img.pixels.foreach_get(a); a = a.reshape(h, w, 4) # (bottom row first: as uv)
    while a.shape[0] >= size * 2:
        a = (a[0::2, 0::2] + a[1::2, 0::2] + a[0::2, 1::2] + a[1::2, 1::2]) / 4
    if a.shape[0] != size:
        yy = (np.arange(size) * a.shape[0] // size); xx = (np.arange(size) * a.shape[1] // size)
        a = a[yy][:, xx]
    return a.copy()
def uv_mask(size, polys):
    m = np.zeros((size, size), bool)
    for uv in polys:
        pts = np.array(uv) * size
        for k in range(1, len(pts) - 1):
            a, b, c = pts[0], pts[k], pts[k + 1]
            lo = np.maximum(np.floor(np.minimum(np.minimum(a, b), c)) - 2, 0).astype(int); hi = np.minimum(np.ceil(np.maximum(np.maximum(a, b), c)) + 2, size).astype(int)
            if (hi <= lo).any(): continue
            yy, xx = np.mgrid[lo[1]:hi[1], lo[0]:hi[0]] + .5
            d = (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0])
            if abs(d) < 1e-9: continue
            u = ((xx - a[0]) * (c[1] - a[1]) - (yy - a[1]) * (c[0] - a[0])) / d
            v = ((b[0] - a[0]) * (yy - a[1]) - (b[1] - a[1]) * (xx - a[0])) / d
            e = .06
            m[lo[1]:hi[1], lo[0]:hi[0]] |= (u >= -e) & (v >= -e) & (u + v <= 1 + e)
    return m
rng = np.random.default_rng(3)
def noise(h, w, cell):
    a = rng.random((h // cell[0] + 2, w // cell[1] + 2)).astype(np.float32)
    y, x = np.arange(h) / cell[0], np.arange(w) / cell[1]
    y0, x0 = y.astype(int), x.astype(int); fy, fx = (y - y0)[:, None], (x - x0)[None, :]
    return (a[y0][:, x0] * (1 - fy) * (1 - fx) + a[y0 + 1][:, x0] * fy * (1 - fx) + a[y0][:, x0 + 1] * (1 - fy) * fx + a[y0 + 1][:, x0 + 1] * fy * fx)

skin_tex = pixels(IMG[body.name], 1024)[..., :3] * np.array(C['skin_tint'], np.float32)
atlas = np.zeros((1024, 1024, 3), np.float32)
# quadrants (in uv: origin bottom-left): suit (0,0), shoes (1,0), hair and apron (0,1), eyes (1,1)
QUAD = {'suit': (0, 0), 'shoes': (1, 0), 'cloth': (0, 1), 'eyes': (1, 1)}
def put(q, a):
    qx, qy = QUAD[q]; atlas[qy * 512:(qy + 1) * 512, qx * 512:(qx + 1) * 512] = a
def into(part, q):
    qx, qy = QUAD[q]
    part.uvs = [[((min(.998, max(.002, u)) + qx) / 2, (min(.998, max(.002, v)) + qy) / 2) for u, v in f] for f in part.uvs]

st = pixels(IMG[suit.name], 512)[..., :3]
uvl = suit.data.uv_layers.active.data
suit_w = weights(suit)
top_polys = [[tuple(uvl[l].uv) for l in p.loop_indices] for p in suit.data.polygons
             if sum(bone_w(suit_w[i], 'spine_01', 'spine_02', 'spine_03', 'clavicle', 'upperarm', 'neck') for i in p.vertices) / len(p.vertices) > .5
             and min((suit.matrix_world @ suit.data.vertices[i].co).z for i in p.vertices) * 100 > HEAD['thigh_l'][2] + 6]
if C['top'] == 'singlet':
    mk = uv_mask(512, top_polys)
    lum = st.mean(-1)
    black = np.clip(.035 + lum * .17 + (noise(512, 512, (3, 1)) - .5) * .02, 0, 1)
    st[mk] = (black[..., None] * np.array([1, .99, 1.02], np.float32))[mk]
put('suit', st); into(suit_part, 'suit')

sh = pixels(IMG[shoes.name], 512)[..., :3]
uvs_ = shoes.data.uv_layers.active.data
sock = [[tuple(uvs_[l].uv) for l in p.loop_indices] for p in shoes.data.polygons
        if min((shoes.matrix_world @ shoes.data.vertices[i].co).z for i in p.vertices) > ankle_z + .005]
mk = uv_mask(512, sock)
sh[mk] = (np.clip(.06 + (noise(512, 512, (5, 5)) - .5) * .05 + (noise(512, 512, (40, 3)) - .5) * .03, 0, 1)[..., None] * np.array([1.05, 1, .95], np.float32))[mk]
put('shoes', sh); into(shoe_part, 'shoes')

et = pixels(IMG[eyes.name], 512)
put('eyes', et[..., :3]); into(eye_part, 'eyes')

# hair (left half of the cloth quadrant: strands run up and down) and the apron's canvas (right half)
cloth = np.zeros((512, 512, 3), np.float32)
strands = noise(512, 256, (90, 2)) * .65 + noise(512, 256, (24, 3)) * .35
cloth[:, :256] = np.array(C['hair'], np.float32) * (.35 + 1.45 * strands ** 1.6)[..., None]
ac = np.array(C.get('apron', (.1, .1, .1)), np.float32)
canvas = 1 + (noise(512, 256, (2, 2)) - .5) * .3 + (noise(512, 256, (60, 40)) - .5) * .45
cloth[:, 256:] = ac * canvas[..., None]
for y in (8, 500): cloth[y:y + 3, 256:] *= 1.5 # hems
for y in (250,): cloth[y:y + 4, 256 + 40:512 - 40] *= 1.6 # the pocket's mouth
cloth[60:250, 254 + 40:258 + 40] *= 1.5; cloth[60:250, 468:472] *= 1.5; cloth[60:250, 382:385] *= 1.5
put('cloth', np.clip(cloth, 0, 1))

opa = np.zeros((256, 512, 4), np.float32)
for k, (o, part) in enumerate(((brows, brow_part), (lashes, lash_part))):
    a = pixels(IMG[o.name], 256)
    if o is brows:
        a[..., :3] = np.array(C['hair'], np.float32) * .55
    else:
        a[..., :3] *= .5
    opa[:, k * 256:(k + 1) * 256] = a
    part.uvs = [[((min(.998, max(.002, u)) + k) / 2, v) for u, v in f] for f in part.uvs]

# ---------------------------------------------------------------- made things: hair and apron
def mesh_part(pos, faces, uvs, w):
    return Part('outfit', pos, faces, uvs, w)
def cloth_uv(u, v, apron=False):
    # (within the cloth quadrant: hair in its left half, apron canvas in its right)
    return ((0 + (.5 if apron else 0) + min(.99, max(.01, u)) * .5) / 2, (1 + min(.99, max(.01, v))) / 2)

def vnormals(part):
    nn = np.zeros_like(part.pos)
    for f in part.faces:
        for k in range(1, len(f) - 1):
            a, b, c = part.pos[f[0]], part.pos[f[k]], part.pos[f[k + 1]]
            x = np.cross(b - a, c - a)
            for i in (f[0], f[k], f[k + 1]): nn[i] += x
    return nn / (np.linalg.norm(nn, axis=1, keepdims=True) + 1e-12)

def hair_tied():
    out = []
    eye_z = eyeD[2]
    def line(p): # the lowest the hair goes at this point of the head
        front, side = eye_z + 6.0, eye_z + 2.6
        y, x = p[1], abs(p[0])
        if y < 1.0:
            return np.interp(x, [0, 4.0, 5.8, 7], [front, front - .4, side + .8, side])
        return np.interp(y, [1.0, 3.5, 5.5, 9], [side, side + .2, eye_z - 4.5, eye_z - 7.0])
    bn = vnormals(body_part)
    tie = np.array([0, 0, eye_z + .5])
    tie[1] = max(p[1] for p in body_part.pos if abs(p[2] - tie[2]) < 2 and abs(p[0]) < 3) + 1.0
    pos, faces, uvs, W, idx = [], [], [], [], {}
    def cap_v(i):
        if i not in idx:
            p = body_part.pos[i]
            lift = .45 + .55 * rng.random() + 1.0 * max(0, min(1, (p[2] - eye_z - 7) / 4))
            if p[2] - line(p) < 1.0: lift = .15
            idx[i] = len(pos); pos.append(p + bn[i] * lift); W.append({head_j: 1.0})
        return idx[i]
    cy, cz = 3.0, eye_z + 1
    for fi, f in enumerate(body_part.faces):
        c = body_part.pos[f].mean(0)
        if c[2] < eye_z - 8 or body_part.w[f[0]].get(head_j, 0) + body_part.w[f[0]].get(neck_j, 0) < .5: continue
        if c[2] < line(c) - .3: continue
        faces.append([cap_v(i) for i in f])
        # strands run from the hairline back to the tie
        uv = []
        for i in f:
            d = body_part.pos[i] - tie
            ang = math.atan2(d[0], d[2]) / (2 * math.pi) + .5
            uv.append(cloth_uv(ang * 1.0, min(1, np.linalg.norm(d) / 30)))
        us = [u for u, v in uv]
        if max(us) - min(us) > .12: uv = [(u if u > min(us) + .12 else max(us), v) for u, v in uv]
        uvs.append(uv)
    out.append(mesh_part(pos, faces, uvs, W))
    def tube(path, radii, sides=4, w=None, flat=1.0):
        pos, faces, uvs, W = [], [], [], []
        u0 = rng.random() * .6
        for k, c in enumerate(path):
            t = unit(path[min(k + 1, len(path) - 1)] - path[max(k - 1, 0)])
            a = unit(np.cross(t, c - np.array([0, cy, c[2]]) + [0, 0, .01])); b = np.cross(t, a)
            for j in range(sides):
                an = 2 * math.pi * j / sides
                pos.append(c + (a * math.cos(an) + b * math.sin(an) * flat) * radii[k])
                W.append((w or (lambda p: {head_j: 1.0}))(c))
        for k in range(len(path) - 1):
            for j in range(sides):
                q = [k * sides + j, k * sides + (j + 1) % sides, (k + 1) * sides + (j + 1) % sides, (k + 1) * sides + j]
                faces.append(q[::-1])
                uvs.append([cloth_uv(u0 + jj * .06, kk / len(path)) for jj, kk in ((j, k), (j + 1, k), (j + 1, k + 1), (j, k + 1))][::-1])
        end = len(path) - 1
        if radii[end] > .05:
            faces.append([end * sides + j for j in range(sides)]); uvs.append([cloth_uv(u0, .9)] * sides)
        return mesh_part(pos, faces, uvs, W)
    hang = lambda p: {head_j: 1.0} if p[2] > eye_z - 6 else {head_j: .5, neck_j: .5}
    # a lumpy bun where it is tied
    L = 7
    path = [tie + np.array([0, -1.2 + 5.2 * k / (L - 1), .8 * math.sin(k / (L - 1) * 3)]) for k in range(L)]
    out.append(tube(path, [1.6, 3.2, 3.7, 3.4, 2.7, 1.8, .2], sides=8))
    # the short tail hanging from it, strands going their own ways
    for s in range(11):
        sx = random.uniform(-1, 1); ln = random.uniform(9, 17)
        p0 = tie + np.array([sx * 2.0, 3.0 + random.uniform(-.8, .8), random.uniform(-1.5, 1.2)])
        path = []
        for k in range(6):
            q = k / 5
            path.append(p0 + np.array([sx * 2.6 * q + random.uniform(-.5, .5), 2.2 * math.sin(q * 2.2) - .8 * q, -ln * q ** 1.25]))
        out.append(tube(path, [1.15, 1.35, 1.2, .95, .6, .04], sides=4, w=hang, flat=.55))
    # loose bits come down by the face and over the ears
    for sx, y, ln, out_x in ((1, -5.2, 9.5, 7.3), (-1, -5.6, 12.5, 7.4), (1, -1.5, 6, 8.3), (-1, .5, 7, 8.2), (-1, -6.5, 4.5, 6.2)):
        z0 = eye_z + 6.3
        path = [np.array([sx * (out_x - 3.0), y - 1.0, z0 + .6]), np.array([sx * (out_x - .9), y - 1.0, z0 - ln * .2]),
                np.array([sx * out_x, y - .3, z0 - ln * .48]), np.array([sx * (out_x - .5), y + .2, z0 - ln * .75]), np.array([sx * (out_x + .1), y - .3, z0 - ln])]
        out.append(tube(path, [.5, .55, .42, .3, .03], sides=3, flat=.4))
    return out

def apron():
    cloths = [suit_part, body_part, shoe_part]
    V, F = [], []
    for pt in cloths[:2]:
        base = len(V); V += [Vector(p.tolist()) for p in pt.pos]
        F += [[base + i for i in f] for f in pt.faces if all(abs(pt.pos[i][0]) < 27 for i in f)] # (not the arms)
    tree = BVHTree.FromPolygons(V, F)
    kd2 = KDTree(sum(len(p.pos) for p in cloths[:2]))
    ws, k = [], 0
    for pt in cloths[:2]:
        for i, p in enumerate(pt.pos):
            kd2.insert(Vector(p.tolist()), k); ws.append(pt.w[i]); k += 1
    kd2.balance()
    z1 = JP['Pelvis'][2] + 9.5; z0 = z1 - 33
    cy = JP['Pelvis'][1]
    def radius(a, z):
        d = Vector((math.sin(a), -math.cos(a), 0))
        hit = tree.ray_cast(Vector((0, cy, z)) + d * 45, -d, 45)
        return 45 - hit[3] if hit[0] is not None else 0
    NA, NZ = 15, 7
    angs = [(-1 + 2 * i / (NA - 1)) * math.radians(98) for i in range(NA)]
    zs_ = [z1 - (z1 - z0) * k / (NZ - 1) for k in range(NZ)]
    R = np.array([[radius(a, z) for a in angs] for z in zs_])
    for k in range(NZ): # hangs straight across the gap between the legs
        R[k] = np.maximum(R[k], np.convolve(np.pad(R[k], 2, mode='edge'), np.ones(5) / 5, 'valid'))
        if k: R[k] = np.maximum(R[k], R[k - 1] - 1.0)
    def wt(p):
        acc_w, tot = {}, 0
        for co, i, d in kd2.find_n(Vector(p.tolist()), 6):
            q = 1 / (d + 1); tot += q
            for j, w in ws[i].items(): acc_w[j] = acc_w.get(j, 0) + w * q
        out = {j: w / tot * .65 for j, w in acc_w.items()}
        pj = JI['Pelvis']; out[pj] = out.get(pj, 0) + .35
        return out
    pos, faces, uvs, W = [], [], [], []
    for k, z in enumerate(zs_):
        for i, a in enumerate(angs):
            r = R[k][i] + 1.3 + .25 * math.sin(i * 2.3) * k / NZ
            pos.append(np.array([math.sin(a) * r, cy - math.cos(a) * r, z])); W.append(wt(pos[-1]))
    for k in range(NZ - 1):
        for i in range(NA - 1):
            q = [k * NA + i, (k + 1) * NA + i, (k + 1) * NA + i + 1, k * NA + i + 1]
            faces.append(q)
            uvs.append([cloth_uv(ii / (NA - 1), 1 - kk / (NZ - 1), True) for ii, kk in ((i, k), (i, k + 1), (i + 1, k + 1), (i + 1, k))])
    front = mesh_part(pos, faces, uvs, W)
    # the tie round the waist
    NT = 24
    pos, faces, uvs, W = [], [], [], []
    for k, z in enumerate((z1 + 1.6, z1 - 1.4)):
        for i in range(NT):
            a = 2 * math.pi * i / NT
            r = radius(a, z) + 1.6
            pos.append(np.array([math.sin(a) * r, cy - math.cos(a) * r, z])); W.append(wt(pos[-1]))
    for i in range(NT):
        q = [i, NT + i, NT + (i + 1) % NT, (i + 1) % NT]
        faces.append(q); uvs.append([cloth_uv(.02, .96, True), cloth_uv(.02, .9, True), cloth_uv(.1, .9, True), cloth_uv(.1, .96, True)])
    return [front, mesh_part(pos, faces, uvs, W)]

parts = [body_part, suit_part, shoe_part, eye_part, brow_part, lash_part]
if C.get('hairstyle') == 'tied': parts += hair_tied()
if C.get('apron'): parts += apron()

# ---------------------------------------------------------------- write the GLB
def save_image(a, fmt, quality=85):
    h, w = a.shape[:2]
    img = bpy.data.images.new('out', w, h, alpha=a.shape[2] == 4)
    rgba = np.ones((h, w, 4), np.float32); rgba[..., :a.shape[2]] = np.clip(a, 0, 1)
    img.pixels.foreach_set(rgba.ravel())
    path = os.path.join(tempfile.gettempdir(), f'newcast_{os.getpid()}.' + ('png' if fmt == 'PNG' else 'jpg'))
    img.filepath_raw = path; img.file_format = fmt
    img.save(filepath=path, quality=quality)
    data = Path(path).read_bytes(); os.remove(path); bpy.data.images.remove(img)
    return data

views, accs, blob = [], [], bytearray()
def view(data, target=None):
    while len(blob) % 4: blob.append(0)
    v = {'buffer': 0, 'byteOffset': len(blob), 'byteLength': len(data)}
    if target: v['target'] = target
    blob.extend(data); views.append(v)
    return len(views) - 1
def accessor(a, ct, typ, target=None, minmax=False):
    d = {'bufferView': view(a.tobytes(), target), 'componentType': ct, 'count': len(a), 'type': typ}
    if minmax: d['min'] = a.min(0).tolist(); d['max'] = a.max(0).tolist()
    accs.append(d)
    return len(accs) - 1

MATS = ['skin', 'outfit', 'opacity']
prims, total_tris, total_verts = [], 0, 0
for mi, mat in enumerate(MATS):
    P_, N_, U_, J_, W_, I_ = [], [], [], [], [], []
    for part in parts:
        if part.mat != mat: continue
        nn = vnormals(part)
        seen = {}
        for f, uv in zip(part.faces, part.uvs):
            ids = []
            for i, (u, v) in zip(f, uv):
                key = (i, round(u, 5), round(v, 5))
                if key not in seen:
                    seen[key] = len(P_); P_.append(part.pos[i]); N_.append(nn[i]); U_.append((u, 1 - v))
                    top = sorted(part.w[i].items(), key=lambda x: -x[1])[:4]
                    s = sum(w for _, w in top) or 1
                    J_.append([j for j, _ in top] + [0] * (4 - len(top))); W_.append([w / s for _, w in top] + [0] * (4 - len(top)))
                ids.append(seen[key])
            for k in range(1, len(ids) - 1):
                I_ += [ids[0], ids[k], ids[k + 1]]
    total_tris += len(I_) // 3; total_verts += len(P_)
    prims.append({'attributes': {'POSITION': accessor(np.array(P_, np.float32), 5126, 'VEC3', 34962, True), 'NORMAL': accessor(np.array(N_, np.float32), 5126, 'VEC3', 34962),
                                 'TEXCOORD_0': accessor(np.array(U_, np.float32), 5126, 'VEC2', 34962), 'JOINTS_0': accessor(np.array(J_, np.uint8), 5121, 'VEC4', 34962),
                                 'WEIGHTS_0': accessor(np.array(W_, np.float32), 5126, 'VEC4', 34962)},
                  'indices': accessor(np.array(I_, np.uint16), 5123, 'SCALAR', 34963), 'material': mi})
ibm = accessor(IBM.transpose(0, 2, 1).reshape(-1, 16).astype(np.float32), 5126, 'MAT4')
# (flip: images are stored top row first)
imgs = [(save_image(skin_tex, 'JPEG', 86), 'image/jpeg'), (save_image(atlas, 'JPEG', 86), 'image/jpeg'), (save_image(opa, 'PNG'), 'image/png')]
images = [{'mimeType': m, 'bufferView': view(d)} for d, m in imgs]
materials = [{'name': f'new_{name}_{m}', 'pbrMetallicRoughness': {'baseColorTexture': {'index': i}, 'metallicFactor': 0, 'roughnessFactor': {'skin': .62, 'outfit': .82, 'opacity': .9}[m]}} for i, m in enumerate(MATS)]
materials[1]['doubleSided'] = True # (the apron, the hems and the hair's edges)
materials[2].update(alphaMode='MASK', alphaCutoff=.45, doubleSided=True)
nodes = json.loads(json.dumps(J['nodes']))
for nd in nodes:
    if nd.get('mesh') is not None: nd.update(name=f'new_{name}', mesh=0, skin=0); nd.pop('extras', None)
    if nd.get('name') == C['base']: nd['name'] = 'New_' + name.title(); nd.pop('extras', None)
out = {'asset': {'version': '2.0', 'generator': 'melbourne3d/tools/people/newcast.py (MPFB/MakeHuman, CC0)'}, 'scene': 0, 'scenes': J['scenes'], 'nodes': nodes,
       'meshes': [{'name': f'new_{name}', 'primitives': prims}], 'skins': [{**SKIN, 'inverseBindMatrices': ibm}], 'materials': materials,
       'textures': [{'source': i, 'sampler': 0} for i in range(3)], 'samplers': [{'magFilter': 9729, 'minFilter': 9987}], 'images': images,
       'accessors': accs, 'bufferViews': views, 'buffers': [{'byteLength': len(blob) + (-len(blob) % 4)}]}
while len(blob) % 4: blob.append(0)
js = json.dumps(out, separators=(',', ':')).encode(); js += b' ' * (-len(js) % 4)
dst = PEOPLE / f"New_{'Female' if C['macro'][0] < .5 else 'Male'}_{name.title()}.glb"
dst.write_bytes(struct.pack('<4sII', b'glTF', 2, 28 + len(js) + len(blob)) + struct.pack('<I4s', len(js), b'JSON') + js + struct.pack('<I4s', len(blob), b'BIN\0') + bytes(blob))
print('WROTE', dst.name, total_tris, 'tris', total_verts, 'verts', round(dst.stat().st_size / 1e6, 2), 'MB')
