// GTA Melbourne's people: realistic rigged characters from the Microsoft Rocketbox Avatar Library (MIT licence),
// converted by tools/people/ into assets/people/ (one GLB per person, and one set of motion-captured clips for men and
// one for women: idle, walk, run, sprint, talk, phone, crouch).
//
//  - The player is played by their own character.
//  - The street crowd is the procedural people of js/pedestrians.js (their walking is generated, with feet planted, and
//    never loops; they cost little). The code to draw the nearest of them as these people is kept (CROWD), switched off.
//  - Story characters: Vince and Kaz wait at their jobs (on the phone) and talk through the cut scene.
// Until the files load (or if they fail) everything stays as it was.
import * as THREE from 'three/webgpu';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { texture as mapTexture, vec3 } from 'three/tsl';
import * as SkeletonUtils from 'three/addons/utils/SkeletonUtils.js';
import { poseBikeRider, releaseBikeRider } from './bicycle-rider.js';
import { Q } from './quality.js';
import { WEAPON_BY_ID, buildWeaponModel } from './weapons.js';
import { dressRanger } from './ranger.js';
import { terrainHeight } from './terrain.js';
import { holdGun, relaxHands, handRig, orientHand, wristFor, poseFingers } from './arms.js';
import { addCurls } from './curls.js';
import { actFace, faceState, EXPRESSION } from './face-acting.js';
import { setHand, applyHands, reachWith, placeProps, pinchOf } from './hand-poses.js';
import { applyMocap, MOCAP_URL } from './mocap-clips.js';
import { stepAct, poseAct } from './acts.js';
import { standClips, unpackStands, STANDS_URL, TALK_TWH_URL } from './stands.js';
import { makeProp } from './story/props.js';

const BASE = new URL('../assets/people/', import.meta.url);

// Who plays whom
export const PLAYER_MODEL = 'Male_Adult_09';
// The cast are Ara 3D Gen characters (tools/ara/, assets/ara/: realistic MakeHuman people, CC0, with motion-captured
// clips and facial blend shapes in their own files). ?classic brings back the Rocketbox ones
const ARA_BASE = new URL('../assets/ara/', import.meta.url);
const CLASSIC = typeof location !== 'undefined' && new URLSearchParams(location.search).has('classic');
const PLAYER = CLASSIC ? PLAYER_MODEL : 'ara:player';
// alphaToCoverage only where the canvas is multisampled (as js/main.js makes it): without MSAA the half-covered alpha is written
// to the canvas and the page shows through every hair edge as white speckles
const MSAA = Q.antialias && !(typeof navigator !== 'undefined' && /firefox/i.test(navigator.userAgent));
// Ara's clip names for the game's. Several of the game's moods share one capture (all the talking to Talk, all the
// sitting to the chair idle); anything not here (on the phone, listening, nods) plays the idle
const ARA_CLIPS = { idle: 'Idle', walk: 'Walk', run: 'Run', sprint: 'Run', back: 'Walk backwards', strafe_left: 'Strafe left',
  strafe_right: 'Strafe right', turn_left: 'Turn left 90°', turn_right: 'Turn right 90°',
  talk: 'Talk', talk_cool: 'Talk', talk_assured: 'Talk', talk_angry: 'Talk', talk_excited: 'Talk', talk_nervous: 'Talk',
  wave: 'Wave', cheer: 'Cheer', laugh: 'Laugh',
  sit: 'Sit idle (chair)', sit_listen: 'Sit idle (chair)', sit_look: 'Sit idle (chair)', sit_talk: 'Sit idle (chair)', sit_think: 'Sit idle (chair)',
  ready: 'Pistol idle (low ready)', aim: 'Pistol aim', fire: 'Pistol fire', hit: 'Hit from front', die: 'Death (fall backward)', getup: 'Get up (from back)' };
// The motion capture's ground speeds (m/s), measured from the stance feet of the clips (tools/melbourne/test-anim.cjs checks
// them): a walk cycle of 1.07 s covers 1.5 m, a run cycle of 0.73 s covers 2.2 m. ARA_PHASE: the fraction of each loop at which the
// left foot is furthest forward, so a walk and a run can be played together in step and blended by speed
const ARA_GAIT = { walk: 1.42, run: 3.12, sprint: 3.12 };
const ARA_PHASE = { walk: 0.517, run: 0.633, jog: 0.9545, sprint_ual: 0.875 };
// Quaternius' Universal Animation Library (CC0), retargeted onto the Ara rig by tools/ara/retarget_ual.py into assets/ara/ual-clips.glb:
// a jog (5.75 m/s on Ara's legs, 0.917 s a cycle) and a sprint (7.2 m/s, 0.667 s) for the speeds the CMU run clip can't do, jump start/air/land, two
// punches and two hit reactions. UAL_KEYS: the clip's name in that file -> the game's name for it
const UAL_URL = new URL('ual-clips.glb', ARA_BASE);
const UAL_KEYS = { Sprint: 'sprint_ual', Jog: 'jog', 'Jump start': 'jump_start', 'Jump air': 'jump_air', 'Jump land': 'jump_land', Roll: 'roll',
  'Punch jab': 'punch_jab', 'Punch cross': 'punch_cross', 'Hit chest': 'hit_chest', 'Hit head': 'hit_head' };
// the punches and the hit play on the upper body only (over whatever the legs are doing): the clips cut down to these bones
const UAL_UPPER = ['punch_jab', 'punch_cross', 'hit_chest'];
const UPPER_BONES = /^(Spine|Spine1|Spine2|Neck|Head|(Left|Right)(Shoulder|Arm|ForeArm|Hand))\.quaternion$/;
// Body language for the story scenes, also Quaternius' (UAL 1 and 2, CC0), retargeted by the same script into assets/ara/talk-clips.glb: the clip's name
// there -> the game's names for it (the Ara player's CMU 'Talk' and the idles stay for anything else). The seated talk keeps the chair idle's legs and
// pelvis (a still pose of it) and takes only the upper body from the clip, so nobody floats off the seat
const TALK_URL = new URL('talk-clips.glb', ARA_BASE);
const TALK_KEYS = { 'UAL talk': ['talk', 'talk_cool', 'talk_assured', 'talk_angry', 'talk_excited', 'talk_nervous'], 'UAL fold arms': ['listen', 'listen_angry'],
  'UAL yes': ['nod'], 'UAL no': ['deny', 'no'], 'UAL phone': ['phone'], 'UAL sit talk': ['sit_talk'], 'UAL rail call': ['call'] };
// Mesh2Motion's clips (CC0), retargeted with their fingers by tools/ara/retarget_m2m.py: 'walk-formal' there is 'm_walk_formal' here
const M2M_URL = new URL('m2m-clips.glb', ARA_BASE);
// the ground speed (m/s) each of their walks steps at (the planted foot's, printed by the retargeter)
const M2M_WALK = { formal: 0.8, relaxed: 0.88, happy: 1.21, drunk: 0.69, female: 0.91 };
const JOG_STRIDE = 5.75 * 0.866, SPRINT_STRIDE = 7.2 * 0.6667; // metres a left-foot cycle covers (the planted foot's speed on Ara's legs, tools/ara/run-sheet.html)
// Recoil per weapon: how far the muzzle flips up (rad), the gun is pulled back (m) and the torso rocks back (rad) at a shot
const RECOIL = { pistol: { rise: 0.17, back: 0.05, torso: 0.07 }, uzi: { rise: 0.05, back: 0.03, torso: 0.02 }, shotgun: { rise: 0.3, back: 0.13, torso: 0.17 },
  m4: { rise: 0.07, back: 0.045, torso: 0.03 }, sniper: { rise: 0.26, back: 0.12, torso: 0.13 }, rocket: { rise: 0.36, back: 0.17, torso: 0.22 } };
// (Act I's people are Rocketbox bodies for now; each loads when their job first wants them)
const ACT1_CAST = { Gus: 'Male_Adult_07', Ruby: 'Business_Female_01', Nico: 'Male_Adult_04', Marsh: 'Business_Female_02', Terry: 'Business_Male_02',
  Sully: 'Male_Adult_12', Bianca: 'Female_Adult_06', Shooter: 'Male_Adult_18', Bouncer: 'Male_Adult_17',
  // Act II's side jobs: Arbory Afloat, Penguin Parade, Boundary Line
  Jules: 'Female_Adult_09', Dazza: 'Male_Adult_10', Inspector: 'Male_Adult_14', Collector: 'Male_Adult_05', Shane: 'Male_Adult_03',
  // the CityLink rave: Kez (the promoter), Spud (the DJ), Rhys (the roadie with the USB)
  Kez: 'Female_Adult_06', Spud: 'Male_Adult_18', Rhys: 'Male_Adult_12',
  // the side story: Little G (black curly hair) and his old housemate
  'Little G': 'Little_G#curls', Brayden: 'Brayden', // (their own files, made to be filmed close: tools/people/detail.py)
  // Little G's buyers (S3); Tess (the player's girlfriend, js/girlfriend.js) and her mum and dad
  Deb: 'Female_Adult_06', Hamish: 'Business_Male_02', Tess: 'Female_Adult_04', Bev: 'Business_Female_02', Frank: 'Male_Adult_05',
  // the zoo's kangaroo keeper (js/zoo-escape.js)
  Kirra: 'Female_Adult_04#ranger' };
// The new story's looks (tools/people/restyle.py: these people's own bodies, repainted), worn with ?newcast (js/missions.js)
export const NEW_CAST = { Brayden: 'New_Male_Brayden', Tess: 'New_Female_Tess', Nan: 'New_Female_Nan', Davo: 'New_Male_Davo',
  Vince: 'New_Male_Vince', Snake: 'New_Male_Snake' };
// Resolves when js/main.js hides the loading screen (at once outside the game, e.g. tools)
function loaderDone() {
  if (typeof window === 'undefined' || !document.getElementById('loading-overlay') || document.getElementById('loading-overlay').classList.contains('hidden')) return Promise.resolve();
  return window.__loaderDone ||= new Promise((r) => { window.__loaderDoneResolve = r; });
}
const EAGER_CAST = ['Vince', 'Kaz', 'Mick'];
export const STORY_CAST = CLASSIC ? { Vince: 'Male_Adult_03', Kaz: 'Female_Adult_04', Mick: 'Male_Adult_05', Davo: 'Male_Adult_10', ...ACT1_CAST }
  : { Vince: 'ara:vince', Kaz: 'ara:kaz', Mick: 'ara:mick', Davo: 'ara:davo', ...ACT1_CAST };
const POOLS = {
  police: CLASSIC ? ['Police_Male_01', 'Police_Male_03'] : ['ara:sgt', 'ara:cons'], // Kestrel's own: a sergeant and a constable
  gang: ['Male_Adult_04', 'Male_Adult_10'],
  male: ['Male_Adult_03', 'Male_Adult_05', 'Male_Adult_09', 'Male_Adult_14'],
  female: ['Female_Adult_04', 'Female_Adult_09']
};
// How many people can be drawn this way at once, and how many different ones (each brings its own textures)
const LEVEL = Q.peds >= 300 ? { actors: 24, kinds: 16, normals: true, shadows: true, range: 80 }
  : Q.peds >= 200 ? { actors: 14, kinds: 10, normals: true, shadows: false, range: 65 }
    : { actors: 7, kinds: 6, normals: false, shadows: false, range: 50 };
// The pools trimmed to that many kinds: a police officer and a gang member always, then men and women alternately
const ACTIVE = (() => {
  const want = Math.max(4, LEVEL.kinds);
  const out = { police: POOLS.police.slice(0, want >= 9 ? 2 : 1), gang: POOLS.gang.slice(0, want >= 9 ? 2 : 1), male: [], female: [] };
  let left = want - out.police.length - out.gang.length, i = 0;
  while (left > 0 && (i < POOLS.male.length || i < POOLS.female.length)) {
    if (i < POOLS.male.length && left > 0) { out.male.push(POOLS.male[i]); left--; }
    if (i < POOLS.female.length && left > 0) { out.female.push(POOLS.female[i]); left--; }
    i++;
  }
  return out;
})();

// Rocketbox people in the street crowd too (the nearest few)? Off: the procedural crowd moves better and costs less
const CROWD = false;

// Ground speeds (m/s) the clips' feet are matched to at their normal rate (the Rocketbox clips' own are measured as they load:
// stripRoot)
const GAIT = { walk: 1.4, run: 3.3, sprint: 5.0 };
const RB_GAIT = { m: null, f: null };
// The Rocketbox walk, run and sprint were captured moving forward: the root (Bip01) travels 1.2 m, 2.1 m and 3.5 m over a loop. Played
// in place on a person whose position the game moves, the body ran ahead of its feet' ground and jumped back each loop (the feet
// slid at 2-4 m/s). The steady travel comes off the root (its bob and sway stay); its rate is the clip's ground speed, so the
// playback can be matched to the real speed. Returns that speed (m/s; the clips are in centimetres) or 0
function stripRoot(clip) {
  const t = clip.tracks.find((k) => k.name === 'Bip01.position');
  if (!t || t.times.length < 2) return 0;
  const v = t.values, n = t.times.length, last = (n - 1) * 3, T = t.times[n - 1] - t.times[0];
  const dx = v[last] - v[0], dz = v[last + 2] - v[2];
  if (Math.hypot(dx, dz) < 5 || T <= 0) return 0;
  for (let i = 0; i < n; i++) { const k = (t.times[i] - t.times[0]) / T; v[i * 3] -= dx * k; v[i * 3 + 2] -= dz * k; }
  return Math.hypot(dx, dz) / T / 100;
}

const hash = (i, k) => { const s = Math.sin(i * 127.1 + k * 311.7) * 43758.5453; return s - Math.floor(s); };
/** The person who plays pedestrian i (stable), from its sex and role ('police', 'gang' or a civilian) */
export function characterFor(i, female, role) {
  const pool = role === 'police' || role === 'gang' ? ACTIVE[role] : female ? ACTIVE.female : ACTIVE.male;
  return pool[Math.floor(hash(i, 3) * pool.length) % pool.length];
}
export const isFemale = (id) => /Female/.test(id) || id === 'ara:kaz' || id === 'ara:cons';

// The captured "Sit idle (chair)" is a 1.6 s loop with the hips and legs swaying about +-8 degrees, so anyone seated rocks in
// their chair. Hold the pelvis, legs and spine still at the clip's average pose; the neck, head and arms keep a gentle
// share of their motion (the talk and listen gestures)
const SEAT_STILL = /^(Hips|Spine\d?|.*UpLeg|.*Leg|.*Foot|.*ToeBase|.*Shoulder)\./;
function calmSeat(clip) {
  for (const t of clip.tracks) {
    const size = t.getValueSize(), n = t.times.length;
    if (!/\.(quaternion|position)$/.test(t.name) || n < 2) continue;
    const k = SEAT_STILL.test(t.name) ? 0 : /^(Neck|Head)\./.test(t.name) ? 0.6 : 0.4;
    const mean = new Array(size).fill(0);
    for (let i = 0; i < n; i++) for (let c = 0; c < size; c++) mean[c] += t.values[i * size + c] / n;
    if (size === 4) { const l = Math.hypot(...mean) || 1; for (let c = 0; c < 4; c++) mean[c] /= l; }
    for (let i = 0; i < n; i++) {
      const v = new Array(size);
      for (let c = 0; c < size; c++) v[c] = mean[c] + (t.values[i * size + c] - mean[c]) * k;
      if (size === 4) { const l = Math.hypot(...v) || 1; for (let c = 0; c < 4; c++) v[c] /= l; }
      for (let c = 0; c < size; c++) t.values[i * size + c] = v[c];
    }
  }
}

// The captured 90 degree turns turn the hips themselves, on top of the game turning the person (twice as far round, then
// a jump back as the clip loops). Keep the stepping and the hips' tilt; take their turning out, so the game alone turns them
function stepOnSpot(clip) {
  const q = new THREE.Quaternion(), twist = new THREE.Quaternion();
  for (const t of clip.tracks) {
    if (t.name === 'Hips.quaternion') {
      let first = null;
      for (let i = 0; i < t.times.length; i++) {
        q.fromArray(t.values, i * 4);
        twist.set(0, q.y, 0, q.w).normalize(); // (the turn about the upright)
        first ||= twist.clone();
        q.premultiply(twist.invert()).premultiply(first).toArray(t.values, i * 4);
      }
    } else if (t.name === 'Hips.position') {
      for (let i = 1; i < t.times.length; i++) { t.values[i * 3] = t.values[0]; t.values[i * 3 + 2] = t.values[2]; }
    }
  }
}

// The captured landing drops the hips half a metre in a few frames, even off a small hop: hard to watch from behind.
// Each bone goes 55% of the way from standing (the clip's last frame) into the crouch
function softLanding(set, clip) {
  const c = clip.clone(), q = new THREE.Quaternion(), end = new THREE.Quaternion();
  for (const t of c.tracks) {
    const size = t.getValueSize(), last = (t.times.length - 1) * size;
    for (let i = 0; i < t.times.length; i++) {
      if (size === 4) end.fromArray(t.values, last).slerp(q.fromArray(t.values, i * 4), 0.55).toArray(t.values, i * 4);
      else for (let k = 0; k < size; k++) t.values[i * size + k] = t.values[last + k] + (t.values[i * size + k] - t.values[last + k]) * 0.55;
    }
  }
  set.jump_land = c;
}

// The captured take-off and air loop throw the arms and knees wide, a star jump from behind. Each bone comes most of the way back
// towards standing (the landing's last frame); the body layer then tucks the knees straight ahead (bodyLayer airK)
function calmJump(set, ual) {
  const stand = new Map(ual.jump_land.tracks.map((t) => [t.name, t.values.slice(-t.getValueSize())]));
  const q = new THREE.Quaternion(), to = new THREE.Quaternion();
  for (const name of ['jump_start', 'jump_air']) {
    if (!ual[name]) continue;
    const c = ual[name].clone();
    for (const t of c.tracks) {
      const s = stand.get(t.name);
      if (!s || t.getValueSize() !== 4) continue;
      for (let i = 0; i < t.times.length; i++) to.fromArray(s).slerp(q.fromArray(t.values, i * 4), 0.3).toArray(t.values, i * 4);
    }
    set[name] = c;
  }
}

// The city's own glow on a person at night: a little of their own colour, so nobody away from a lamp is a black cut-out
const NIGHT_FILL = 0.09;
export function createCast({ scene, controllerManager, night = null }) {
  const loader = new GLTFLoader();
  const templates = new Map(); // id → glTF scene
  const ownClips = new Map(); // id → its own clips by the game's names (Ara characters)
  const clips = { m: null, f: null }; // name → AnimationClip
  let ualLoad = null;
  /** The UAL clips by the game's names (and the upper-body cuts of the punches and the hit), or null if the file isn't there */
  const loadUal = () => ualLoad || (ualLoad = loader.loadAsync(UAL_URL.href).then((g) => {
    const out = {};
    for (const c of g.animations) {
      const key = UAL_KEYS[c.name];
      if (!key) continue;
      c.tracks = c.tracks.filter((t) => t.name.endsWith('.quaternion') || t.name === 'Hips.position');
      out[key] = c;
      if (UAL_UPPER.includes(key)) {
        const up = c.clone();
        up.tracks = up.tracks.filter((t) => UPPER_BONES.test(t.name));
        out[`${key}_up`] = up;
      }
    }
    return out;
  }).catch((e) => { console.warn('[people] no UAL clips', e); return null; }));
  let talkLoad = null;
  /** The talk clips by the game's names (a name may share a clip), or null if the file isn't there. `sit`: the chair idle, for the seated one's legs */
  const loadTalk = () => talkLoad || (talkLoad = loader.loadAsync(TALK_URL.href).then((g) => {
    const out = {};
    for (const c of g.animations) {
      c.tracks = c.tracks.filter((t) => t.name.endsWith('.quaternion') || t.name === 'Hips.position');
      out[c.name] = c;
    }
    return out;
  }).catch((e) => { console.warn('[people] no talk clips', e); return null; }));
  let m2mLoad = null;
  const loadM2M = () => m2mLoad || (m2mLoad = loader.loadAsync(M2M_URL.href).then((g) => Object.fromEntries(g.animations.map((c) => [`m_${c.name.replace(/-/g, '_')}`, c])))
    .catch((e) => { console.warn('[people] no Mesh2Motion clips', e); return null; }));
  /** The seated talk: the clip's upper body over the chair idle's pose at its first frame (legs, pelvis) held still */
  function seatedTalk(talk, sit) {
    const c = talk.clone();
    const held = sit.tracks.filter((t) => !UPPER_BONES.test(t.name) && /\.(quaternion|position)$/.test(t.name)).map((t) => {
      const n = t.getValueSize(), h = t.clone();
      h.times = new Float32Array([0, talk.duration]);
      h.values = new Float32Array([...t.values.slice(0, n), ...t.values.slice(0, n)]);
      return h;
    });
    c.tracks = c.tracks.filter((t) => UPPER_BONES.test(t.name)).concat(held);
    c.resetDuration();
    return c;
  }
  // the recorded walk and standing idle (js/mocap-clips.js), or null if the file isn't there
  let mocapLoad = null;
  const loadMocap = () => mocapLoad || (mocapLoad = fetch(MOCAP_URL).then((r) => r.json()).catch((e) => { console.warn('[people] no recorded walk', e); return null; }));
  const loading = new Map();
  function loadPerson(id) {
    if (!loading.has(id)) {
      const ara = id.startsWith('ara:');
      const url = ara ? new URL(`${id.slice(4)}${Q.peds < 200 ? '-low' : ''}.glb`, ARA_BASE) : new URL(`${id.split('#')[0]}.glb`, BASE); // (#curls: the same body, with a head of black curly hair: Little G)
      loading.set(id, loader.loadAsync(url.href).then(async (g) => {
        if (id === 'ara:player') g.scene.traverse((o) => { // (tools/ara/detail_player.py)
          if (!o.material) return;
          if (o.material.name === 'Skin details') o.visible = false; // the export's flat stubble: it is painted into the skin now
          if (o.material.name === 'Hair') o.material.alphaTest = 0.3; // (soft ends come from alphaToCoverage, below)
        });
        if (ara && g.animations.length) {
          const byName = Object.fromEntries(g.animations.map((c) => [c.name, c]));
          if (byName['Sit idle (chair)']) calmSeat(byName['Sit idle (chair)']);
          for (const n of ['Turn left 90°', 'Turn right 90°']) if (byName[n]) stepOnSpot(byName[n]);
          ownClips.set(id, Object.fromEntries(Object.entries(ARA_CLIPS).filter(([, n]) => byName[n]).map(([k, n]) => [k, byName[n]])));
          const walk = applyMocap(ownClips.get(id), await loadMocap()); // (the walk and idle the whole Ara cast shares)
          if (walk) { ARA_GAIT.walk = walk.stride / walk.duration; ARA_PHASE.walk = 0; WALK_STRIDE = walk.stride; }
          const ual = await loadUal(); // (the others borrow the player's, so the player's set has them all before they're copied)
          if (ual) { Object.assign(ownClips.get(id), ual); if (ual.jump_land) { calmJump(ownClips.get(id), ual); softLanding(ownClips.get(id), ual.jump_land); } }
          Object.assign(ownClips.get(id), await loadM2M());
          const talk = await loadTalk();
          if (talk) {
            const mine = ownClips.get(id);
            for (const [from, names] of Object.entries(TALK_KEYS)) {
              const c = from === 'UAL sit talk' && mine.sit ? seatedTalk(talk[from], mine.sit) : talk[from];
              if (c) for (const n of names) mine[n] = c;
            }
          }
        } else if (ara) {
          // no clips of their own: the player's (the same rig), the hips' travel scaled to this body's leg length
          await loadPerson('ara:player');
          const hipY = (root) => root?.getObjectByName('Hips')?.position.y || 0;
          const base = templates.get('ara:player'), mine = hipY(g.scene), theirs = hipY(base);
          const r = mine > 0 && theirs > 0 ? mine / theirs : 1;
          // the face's track names the player's meshes: these are this body's (the same parts, in the same order)
          const morphs = (root) => { const out = new Map(); root.traverse((o) => { if (o.morphTargetDictionary && o.material) out.set(o.material.name, o.name); }); return out; };
          const theirsM = morphs(base), mineM = morphs(g.scene);
          const rename = new Map([...theirsM].filter(([m]) => mineM.has(m)).map(([m, n]) => [n, mineM.get(m)]));
          const scaled = new Map();
          ownClips.set(id, Object.fromEntries(Object.entries(ownClips.get('ara:player') || {}).map(([k, c]) => {
            if (!scaled.has(c)) {
              const copy = c.clone();
              for (const t of copy.tracks) {
                if (t.name.endsWith('.position')) t.values = t.values.map((v) => v * r);
                const dot = t.name.indexOf('.morphTargetInfluences');
                if (dot > 0) t.name = (rename.get(t.name.slice(0, dot)) || '__none') + t.name.slice(dot); // (a part this body hasn't got: unbound)
              }
              copy.tracks = copy.tracks.filter((t) => !t.name.startsWith('__none'));
              scaled.set(c, copy);
            }
            return [k, scaled.get(c)];
          })));
        }
        if (id.endsWith('#curls')) addCurls(g.scene, { n: Q.peds < 200 ? 900 : 1500 });
        if (id.endsWith('#ranger')) dressRanger(g.scene);
        g.scene.traverse((o) => {
          if (!o.isMesh) return;
          for (const m of [].concat(o.material)) {
            if (!LEVEL.normals && m.normalMap && id !== PLAYER) { m.normalMap.dispose(); m.normalMap = null; m.needsUpdate = true; }
            if (night && m.map && !m.emissiveMap) m.emissiveNode = mapTexture(m.map).rgb.mul(vec3(0.85, 0.92, 1.1)).mul(night.mul(NIGHT_FILL));
            if (/opacity/.test(m.name)) { m.alphaTest = 0.45; m.side = THREE.DoubleSide; } // hair and lashes
            if (ara && m.name === 'Outfit' && /kaz|cons/.test(id)) m.side = THREE.DoubleSide; // a skirt is open underneath: its inside shows, not a hole
            if (m.name === 'new_nan_curls') { m.color.setHex(0xaaa49e); m.roughness = 1; } // Nan's set: soft grey, no shine
            if (id === 'New_Female_Nan' && /^f009_(head|opacity)$/.test(m.name)) m.roughness = 0.95;
            if (ara && m.alphaTest > 0) m.alphaToCoverage = MSAA; // Ara's hair cards: soft strand edges with MSAA, not a hard cut
          }
        });
        templates.set(id, g.scene);
        return true;
      }).catch((e) => { console.warn('[people] could not load', id, e); return false; }));
    }
    return loading.get(id);
  }
  const loadClips = (sex) => fetch(new URL(`clips-${sex}.json`, BASE)).then((r) => r.json()).then((j) => {
    clips[sex] = Object.fromEntries(j.clips.map((c) => {
      const a = THREE.AnimationClip.parse(c);
      a.tracks = a.tracks.filter((t) => !t.name.startsWith('MotionExtractionHelper')); // a helper of the motion capture's export
      const v = stripRoot(a);
      if (v && GAIT[a.name]) (RB_GAIT[sex] || (RB_GAIT[sex] = { ...GAIT }))[a.name] = v;
      return [a.name, a];
    }));
  }).catch((e) => console.warn('[people] no clips', sex, e));
  // The story set: moods for talking and listening, gestures and idles (added to each sex's clips once loaded)
  const loadStory = (sex, set = 'story') => fetch(new URL(`${set}-${sex}.json`, BASE)).then((r) => r.json()).then((j) => {
    for (const c of j.clips) {
      const a = THREE.AnimationClip.parse(c);
      a.tracks = a.tracks.filter((t) => !t.name.startsWith('MotionExtractionHelper'));
      stripRoot(a); // (a story walk would carry its travel too)
      clips[sex][a.name] = a;
    }
  }).catch((e) => console.warn('[people] no story clips', sex, e));
  // standing, talking and listening from recorded motion (js/stands.js), made once for each body and laid over its set
  let standData = null;
  const standSets = new Map();
  const getJson = (url) => fetch(url).then((r) => (r.ok ? r.json() : null)).catch(() => null);
  const standsReady = Promise.all([getJson(STANDS_URL), getJson(TALK_TWH_URL)]).then(([j, t]) => { if (j) standData = unpackStands(j, t); else console.warn('[people] no standing motion'); });
  function standSet(id, tpl, base) {
    if (!standData) return base;
    let set = standSets.get(id);
    if (!set) {
      const made = standClips(standData, tpl, base);
      if (!made) return base;
      standSets.set(id, set = Object.assign(Object.create(base), made)); // (clips that load later are still found on base)
    }
    return set;
  }
  // the player and the story first, then the crowd one at a time
  (async () => {
    await Promise.all([loadClips('m'), loadClips('f'), loadPerson(PLAYER), standsReady]);
    // The story cast and their clips (~20 MB) wait until the loading screen is gone, so they don't compete with the
    // city's own downloads on a phone's connection (a scene that wants someone sooner loads them itself, in setActor)
    await loaderDone();
    // (Davo is one job's: he loads when it wants him)
    await Promise.all([...EAGER_CAST.map((n) => loadPerson(STORY_CAST[n])), loadStory('m'), loadStory('f'), loadStory('m', 'sit'), loadStory('f', 'sit')]);
    storyLoaded = true;
    // (the street crowd is the procedural people of js/pedestrians.js: their walking is generated, feet planted, never
    // looping, and they cost little; Rocketbox people are for the story's cast, where faces matter. Extras for a scene
    // load when the scene first wants them, in setActor)
  })();
  // gestures that play once and then hand back to whatever the person was doing
  const ONCE = new Set(['wave', 'nod', 'deny', 'no', 'shrug', 'laugh', 'cheer', 'die']);
  // clips that play once from their start (the jump's take-off and landing) without the gesture rules of ONCE
  const ONESHOT = new Set(['jump_start', 'jump_land', 'roll', ...['sitting_enter', 'sitting_exit', 'knock', 'open_door', 'pickup_table', 'pick_up', 'reject', 'confused',
    'angry', 'insult', 'greeting', 'head_nod', 'yes', 'turn_left_90', 'turn_right_90', 'turn_left_180', 'turn_right_180'].map((n) => `m_${n}`)]);
  const oneShot = (n) => ONCE.has(n) || ONESHOT.has(n) || n.endsWith('_up');
  // Clips that would visibly come round again (idles, talking, listening, sitting: motion capture cut to a length, not
  // made to loop): just before one ends, the person drifts into another from its group instead
  const VARIANTS = {
    idle: ['idle', 'wait', 'look'], wait: ['wait', 'idle', 'look'], look: ['look', 'idle', 'wait'], text: ['text', 'idle', 'look'],
    phone: ['phone', 'text'], angry_idle: ['angry_idle', 'look', 'idle'], nervous_idle: ['nervous_idle', 'idle', 'look'],
    talk: ['talk', 'talk_cool', 'talk_assured'], talk_cool: ['talk_cool', 'talk', 'talk_assured'], talk_assured: ['talk_assured', 'talk', 'talk_cool'],
    talk_angry: ['talk_angry', 'talk_assured'], talk_excited: ['talk_excited', 'talk_cool', 'talk'], talk_nervous: ['talk_nervous', 'talk'],
    listen: ['listen', 'idle'], listen_angry: ['listen_angry', 'listen'],
    sit: ['sit', 'sit_listen', 'sit_look'], sit_listen: ['sit_listen', 'sit', 'sit_look'], sit_look: ['sit_look', 'sit_listen', 'sit'],
    sit_talk: ['sit_talk', 'sit_think'], sit_think: ['sit_think', 'sit_talk']
  };
  let clock = 0;

  // An actor: a clone of a person (sharing their meshes and textures) with its own skeleton and animation mixer
  function makeActor(id, shadow = LEVEL.shadows) {
    const tpl = templates.get(id), base = ownClips.get(id) || clips[isFemale(id) ? 'f' : 'm'];
    if (!tpl || !base) return null;
    const set = standSet(id, tpl, base);
    const root = SkeletonUtils.clone(tpl);
    root.traverse((o) => {
      if (!o.isMesh) return;
      o.frustumCulled = false; // skinned: the pose moves it off its bind-pose bounds (we cull by the person instead)
      o.castShadow = shadow;
      o.receiveShadow = false;
    });
    const mixer = new THREE.AnimationMixer(root);
    const acts = {};
    for (const [name, clip] of Object.entries({ ...base, ...set })) {
      acts[name] = mixer.clipAction(clip);
      if (oneShot(name)) { acts[name].setLoop(THREE.LoopOnce, 1); acts[name].clampWhenFinished = true; } // a gesture plays once
    }
    // the face's blend shapes (Ara characters): for blinking
    const faces = [];
    root.traverse((o) => { if (o.morphTargetDictionary && o.morphTargetDictionary.eyeBlinkLeft !== undefined) faces.push(o); });
    const group = new THREE.Group();
    group.name = `Person:${id}`;
    group.rotation.order = 'YXZ';
    group.add(root);
    group.visible = false;
    scene.add(group);
    const ara = ownClips.has(id);
    return { id, group, root, tpl, mixer, acts, set, tempo: 0.9 + Math.random() * 0.2, cur: null, heading: 0, fall: 0, owner: null, onceUntil: 0, still: 0,
      ara, faces, gaitSpeed: ara ? ARA_GAIT : RB_GAIT[isFemale(id) ? 'f' : 'm'] || GAIT, blinkAt: 1 + Math.random() * 3, blinkT: -1, lastHeading: null, turnT: 0 };
  }
  function action(a, name) {
    if (!a.acts[name] && a.set[name]) {
      a.acts[name] = a.mixer.clipAction(a.set[name]); // a story clip that arrived after this person was made
      if (oneShot(name)) { a.acts[name].setLoop(THREE.LoopOnce, 1); a.acts[name].clampWhenFinished = true; }
    }
    return a.acts[name];
  }
  // a name with no clip for this body plays the idle (never a frozen pose); each is named once in the console. Ara's bodies
  // have no phone, listening or fidget clips by design (ARA_CLIPS), so those are not reported for them
  let storyLoaded = false;
  const missing = new Map(); // body id → names asked for with no clip
  const ARA_OK = new Set(['phone', 'text', 'look', 'wait', 'listen', 'listen_angry', 'angry_idle', 'nervous_idle', 'thoughtful', 'nod', 'deny', 'shrug', 'crouch']);
  function noteMissing(a, name) {
    if (!storyLoaded || a.ara && ARA_OK.has(name)) return;
    let set = missing.get(a.id);
    if (!set) missing.set(a.id, set = new Set());
    if (set.has(name)) return;
    set.add(name);
    console.warn(`[people] ${a.id} has no "${name}" clip: playing the idle instead. Missing for it so far: ${[...set].join(', ')}`);
  }
  function play(a, name, timeScale = 1, fade = 0.3) {
    // a gesture playing once finishes before anything but a new gesture (or death) takes over; walking cuts it short
    const moving = name === 'walk' || name === 'run' || name === 'sprint';
    if (moving) a.onceUntil = 0;
    else if (!ONCE.has(name) && !ONESHOT.has(name)) timeScale *= a.tempo || 1; // (no two people in step)
    if (clock < a.onceUntil && !ONCE.has(name)) return;
    if (ONCE.has(name) && !has(a, name)) return; // a gesture this person hasn't got (Ara's: no nod or shrug)
    let act;
    const group = VARIANTS[name];
    if (group && a.logical === name && a.cur && group.some((n) => a.acts[n] === a.cur)) {
      // still doing the same thing: keep the clip going, and near its end slip into another of its kind
      act = a.cur;
      // (and stays with it a while: with a clip hardly longer than a second always "near its end", the two swapped back and forth every
      // frame, and the arms with them)
      if (act.time > act.getClip().duration - Math.min(1, act.getClip().duration * 0.3) && clock - (a.variedAt ?? -9) > 3 && !(a.blend?.size > 1)) {
        a.variedAt = clock;
        const opts = group.filter((n) => has(a, n) && action(a, n) !== act);
        if (opts.length) { act = action(a, opts[Math.floor(Math.random() * opts.length)]); fade = 0.9; }
      }
    } else { act = action(a, name); if (!act) { noteMissing(a, name); act = a.acts.idle; } }
    const again = a.logical === name; // (a gesture still being asked for after it ended stays at its last frame, no restart)
    a.logical = name;
    if (!act) return;
    const replay = ONCE.has(name) && clock >= a.onceUntil && !again;
    if (a.cur !== act || replay) {
      // the change is a blend by weights (stepBlend): whatever still shows keeps playing from where it is and fades from the
      // share it has now. (Resetting it, or fading "from full" one that was only half in, made the body jump)
      const b = a.blend || (a.blend = new Map());
      if (!b.has(act) || replay || oneShot(name)) {
        act.reset();
        // idles and talk start somewhere in their first half, so a crowd doesn't move in step (and there's time before
        // the next change)
        if (!oneShot(name) && !['walk', 'run', 'sprint', 'jump_air'].includes(name)) act.time = Math.random() * act.getClip().duration * 0.5;
        act.enabled = true;
        act.play();
        if (!b.has(act)) b.set(act, b.size ? 0 : 1);
        act.weight = b.size > 1 ? 0 : 1;
      }
      a.fadeRate = 1 / Math.max(fade, 0.14);
      a.cur = act;
      if (ONCE.has(name)) a.onceUntil = clock + act.getClip().duration / timeScale - fade;
    }
    // the playback rate eases towards the wanted one (a sudden change makes the feet skip)
    act.timeScale = a.cur === act && act.timeScale > 0 ? act.timeScale + (timeScale - act.timeScale) * 0.12 : timeScale;
  }
  /** Moves every clip's share towards the current one's (all of them together still make one whole pose) */
  function stepBlend(a, dt) {
    const b = a.blend;
    if (!b) return;
    let sum = 0;
    for (const [act, was] of b) {
      const w = act === a.cur ? Math.min(1, was + dt * a.fadeRate) : was - dt * a.fadeRate;
      if (w <= 0 && act !== a.cur) { act.stop(); b.delete(act); continue; }
      b.set(act, w);
      sum += smoothK(w);
    }
    for (const [act, w] of b) { act.enabled = true; act.weight = sum > 1e-4 ? smoothK(w) / sum : 1; }
  }
  /** Is this gesture or clip there (the story set loads after the basics)? */
  const has = (a, name) => !!(a.acts[name] || a.set[name]);
  /** Walk, jog, sprint or stand, at the speed v (m/s), with a margin between gaits so nobody flickers */
  function gait(a, v, idle = 'idle') {
    const s = Math.abs(v);
    if (a.ara && a.acts.walk && a.acts.run) return locoGait(a, s, idle);
    const was = a.cur === a.acts.sprint ? 3 : a.cur === a.acts.run ? 2 : a.cur === a.acts.walk ? 1 : 0;
    const G = a.gaitSpeed || GAIT;
    // a gait changes about where the two clips' cadences meet (hysteresis either side so nobody flickers); the rate is the speed over
    // the clip's own, so the planted foot stays put
    const toSprint = (G.run + G.sprint) * 0.5;
    const g = s > toSprint * (was === 3 ? 0.92 : 1.05) ? 3 : s > (was >= 2 ? 1.8 : 2.1) ? 2 : s > (was >= 1 ? 0.12 : 0.25) ? 1 : 0;
    if (g === 3) play(a, 'sprint', THREE.MathUtils.clamp(s / G.sprint, 0.6, 1.6));
    else if (g === 2) play(a, 'run', THREE.MathUtils.clamp(s / G.run, 0.6, 1.6));
    else if (g === 1) play(a, 'walk', THREE.MathUtils.clamp(s / G.walk, 0.45, 2.1));
    else play(a, has(a, idle) ? idle : 'idle');
  }
  // Locomotion for the Ara bodies: the walk and the run clips play together, in step (same foot forward at the same moment), blended by
  // the real ground speed s, and the cycle rate is the speed over the blended stride length, so the planted foot stays put on the
  // ground (no skating) from a stroll up to a sprint. Standing still, the idle takes over through the usual crossfade
  let WALK_STRIDE = ARA_GAIT.walk * 1.0667; // (the recorded walk brings its own, above)
  const RUN_STRIDE = ARA_GAIT.run * 0.7333;
  // The gaits the speed is spread over (phase-locked, one cycle clock): walk, the CMU run, the UAL jog, the UAL sprint. Each has a
  // share of the blend by speed; the cycle rate is the speed over the blended stride length
  const EXTRA = ['run', 'jog', 'sprint_ual'];
  function locoGait(a, s, idle) {
    const L = a.loco || (a.loco = { run: 0, jog: 0, sprint_ual: 0, f: 1, t: 0, want: 0, s: 0, w: { run: 0, jog: 0, sprint_ual: 0 } });
    L.s = s;
    if (s <= (a.cur === a.acts.walk ? 0.12 : 0.25)) { play(a, has(a, idle) ? idle : 'idle'); return; }
    L.want = 1;
    const t1 = smoothK((s - 1.9) / 1.2), t2 = a.acts.jog ? smoothK((s - 3.4) / 3.7) : 0, t3 = a.acts.sprint_ual ? smoothK((s - 6.0) / 2.0) : 0;
    // (the jog clip is a bounding one, 5 m a cycle: at the player's usual 5.4 m/s about half of it, over the shorter run, steps at a
    // runner's pace, near 170 a minute, not in long floating leaps)
    L.t = t1; // 0 = all walk, 1 = all run
    L.w.run = (1 - t3) * (1 - t2) * t1; L.w.jog = (1 - t3) * t2; L.w.sprint_ual = t3;
    const sRun = WALK_STRIDE + (RUN_STRIDE - WALK_STRIDE) * t1;
    const stride = ((1 - t3) * ((1 - t2) * sRun + t2 * JOG_STRIDE) + t3 * SPRINT_STRIDE) * (1 + 0.16 * t2 * (1 - t2)); // (two poses blended reach a little further than their strides' mean)
    L.f = THREE.MathUtils.clamp(s / stride, 0.3, 3.2); // cycles per second
    play(a, 'walk', 1);
  }
  function stepLoco(a, dt) {
    const L = a.loco;
    if (!L) return;
    const walk = a.acts.walk;
    const on = L.want && a.cur === walk;
    // the gait's share of the whole pose: it fades out (and in) with the walk, so stopping or jumping from a run doesn't cut
    const share = a.blend?.has(walk) ? walk.weight : 0;
    let sum = 0;
    if (on) walk.timeScale = L.f * walk.getClip().duration;
    const wph = walk.time / walk.getClip().duration;
    for (const k of EXTRA) {
      const act = a.acts[k];
      if (!act) continue;
      if (!share) { L[k] = 0; if (act.isRunning()) act.stop(); continue; }
      if (on) L[k] += (L.w[k] - L[k]) * Math.min(1, dt * 9);
      if (L[k] > 0.004) {
        const dur = act.getClip().duration;
        if (!act.isRunning()) { act.reset(); act.enabled = true; act.play(); }
        act.time = ((wph - ARA_PHASE.walk + ARA_PHASE[k] + 1) % 1) * dur; // (in step with the walk: the same foot forward at the same moment)
        act.timeScale = L.f * dur;
        act.enabled = true;
        act.weight = L[k] * share;
        sum += L[k];
      } else if (act.isRunning()) act.stop();
    }
    if (share) walk.weight = share * Math.max(0.001, 1 - sum * 0.999);
    L.want = 0;
  }
  // (the mixer leaves a bone alone while its clip holds still, so an arm solved last frame is put back to the clip's own pose first: solved
  // again on top of itself, the forearm's roll jumped back and forth)
  const unsolve = (a) => { if (a.solved) for (const [b, r] of a.solved) if (r.on) { r.on = false; if (b.quaternion.equals(r.post)) b.quaternion.copy(r.pre); } };
  // Calm hands: while a cut scene's talk is on, the arms, hands and fingers people are shown with follow the ones worked out for them
  // through two short lags (about 0.15 s in all), so nothing that poses them (clips fading, gestures on a beat, a reach starting) can
  // make a hand jump or tremble. Undone before the next frame is worked out, as the solved arms are
  const CALM = 0.075;
  const CALM_BONES = /(Clavicle|UpperArm|Forearm|Shoulder|Arm|ForeArm|Hand|Finger\w*|Hand(Thumb|Index|Middle|Ring|Pinky)\d)$/;
  const uncalm = (a) => { if (a.calm?.on) { a.calm.on = false; for (const r of a.calm.list) if (r.b.quaternion.equals(r.shown)) r.b.quaternion.copy(r.raw); } };
  function calmHands(a, dt, want) {
    const c = a.calm;
    if (!want && !(c && c.w > 0.05)) { if (c) c.w = 0; return; }
    const k = c || (a.calm = { w: 0, on: false, last: -1, list: [] });
    if (!k.list.length) a.root.traverse((b) => { if (b.isBone && CALM_BONES.test(b.name)) k.list.push({ b, raw: new THREE.Quaternion(), mid: new THREE.Quaternion(), shown: new THREE.Quaternion() }); });
    const fresh = k.w === 0 || clock - k.last > 0.25; // (just appeared: from where they are)
    k.last = clock;
    k.w = want ? 1 : k.w * Math.exp(-dt * 5);
    const f = 1 - Math.exp(-dt / (CALM * k.w));
    for (const r of k.list) {
      r.raw.copy(r.b.quaternion);
      if (fresh) { r.mid.copy(r.raw); r.shown.copy(r.raw); } else { r.mid.slerp(r.raw, f); r.shown.slerp(r.mid, f); }
      r.b.quaternion.copy(r.shown);
    }
    k.on = true;
    a.group.updateMatrixWorld(true);
  }
  // The mixer doesn't write a bone whose clip pose hasn't changed since its last write, so whatever was laid over that bone last frame
  // (a lean, a look, a nod, a solved arm) would still be on it and be laid on again: the body twitched to and fro, and the hands with
  // it. So every body bone goes back to what the mixer last gave it before the mixer runs
  const BODY_BONE = /^(?!.*(Finger|Thumb|Index|Middle|Ring|Pinky|Eye|Jaw|Lip|Brow|Cheek|Lid|Mouth|Tongue|Nose)).*(Hips|Pelvis|Spine\d?|Neck\d?|Head|Clavicle|Shoulder|Arm|Forearm|Hand|UpLeg|Leg|Thigh|Calf|Foot)$/;
  function cleanPose(a) {
    if (!a.clean) { a.clean = []; a.root.traverse((b) => { if (b.isBone && BODY_BONE.test(b.name)) a.clean.push({ b, q: b.quaternion.clone(), p: b.position.clone() }); }); return; }
    for (const r of a.clean) { r.b.quaternion.copy(r.q); r.b.position.copy(r.p); }
  }
  const keepPose = (a) => { for (const r of a.clean) { r.q.copy(r.b.quaternion); r.p.copy(r.b.position); } };
  const tickActor = (a, dt) => { uncalm(a); unsolve(a); cleanPose(a); stepBlend(a, dt); stepLoco(a, dt); a.mixer.update(dt * gestureRate(a, dt)); keepPose(a); };
  const wrapPi = (d) => Math.atan2(Math.sin(d), Math.cos(d));
  const TURN_RATE = 7; // rad/s, as the crowd's walkers (js/pedestrians.js GAIT.walkTurnRate)
  function place(a, x, y, z, heading, dt, ease = true) {
    let d = heading - a.heading;
    d = Math.atan2(Math.sin(d), Math.cos(d));
    // ease round rather than snap, and no faster than a person turns (a 180 takes about half a second: it used to be 30 degrees a
    // frame at first)
    const maxTurn = TURN_RATE * dt;
    a.heading = ease ? a.heading + THREE.MathUtils.clamp(d * Math.min(1, dt * 10), -maxTurn, maxTurn) : heading;
    a.group.position.set(x, y, z);
    // the dead go down backwards over 0.55 s (there's no death clip: the body tips over and lies still)
    // (a body tipped over as one piece lies with its hips about 0.2 m up; a death clip lies by itself, and the body then follows the
    // slope: the terrain has hills)
    let tilt = 0;
    if (a.dead) {
      const hx = Math.sin(a.heading), hz = Math.cos(a.heading);
      tilt = -Math.atan2(terrainHeight(x + hx * 0.9, z + hz * 0.9) - terrainHeight(x - hx * 0.9, z - hz * 0.9), 1.8) * smoothK((a.cur?.time ?? 0) / 0.9);
    }
    a.group.rotation.set(-a.fall * Math.PI * 0.5 + tilt, a.heading, 0);
    a.group.position.y = y + Math.sin(a.fall * Math.PI) * 0.15 + a.fall * 0.2 + (a.dead ? 0.06 : 0);
    a.group.visible = true;
  }

  // ---------------------------------------------------------------------------------------------------------------
  // Pedestrians: the nearest visible ones get actors
  const free = new Map(); // id → [actors]
  let live = 0;
  const holders = new Set();
  function release(p) {
    const a = p.actor;
    if (!a) return;
    a.group.visible = false;
    a.owner = null;
    if (!free.has(a.id)) free.set(a.id, []);
    free.get(a.id).push(a);
    p.actor = null;
    holders.delete(p);
  }
  function loadedFor(p) {
    if (templates.has(p.castId)) return p.castId;
    const pool = p.role === 'police' || p.role === 'gang' ? ACTIVE[p.role] : isFemale(p.castId) ? ACTIVE.female : ACTIVE.male;
    return pool.find((id) => templates.has(id)) || null;
  }
  function acquire(p) {
    const id = loadedFor(p);
    if (!id) return false;
    let a = free.get(id)?.pop();
    if (!a) {
      if (live >= LEVEL.actors + 3) return false;
      a = makeActor(id);
      if (!a) return false;
      live++;
    }
    a.owner = p;
    a.heading = p.castHeading ?? 0;
    a.fall = p.dead ? 1 : 0;
    a.fresh = true; // the first pose snaps to the person's heading (no spin round from wherever the actor last faced)
    a.cur = null; a.blend = null; a.loco = null;
    a.mixer.stopAllAction();
    p.actor = a;
    holders.add(p);
    return true;
  }
  /** Each frame: the placed, visible people with their squared distance from the focus. The nearest hold actors */
  function assign(candidates) {
    if (!CROWD) return; // the crowd stays procedural
    if (!templates.size || !clips.m) return;
    candidates.sort((a, b) => a.d2 - b.d2);
    const near = candidates.filter((c) => c.d2 < LEVEL.range * LEVEL.range);
    const keep = new Set();
    // those who have one keep it while they're among the nearest few more than fit (no swapping at the cut-off)
    near.slice(0, LEVEL.actors + 3).forEach((c) => { if (c.p.actor && keep.size < LEVEL.actors) keep.add(c.p); });
    for (const c of near) { if (keep.size >= LEVEL.actors) break; keep.add(c.p); }
    for (const p of [...holders]) if (!keep.has(p)) release(p);
    for (const p of keep) if (!p.actor) acquire(p);
  }
  function posePed(p, y, heading, dt, { dead = false, talking = false, scared = false } = {}) {
    const a = p.actor;
    if (!a) return;
    if (dead) {
      a.fall = Math.min(1, a.fall + dt / 0.55);
      if (a.cur) a.cur.timeScale = Math.max(0, 1 - a.fall * 2); // the motion stops as they go down
    } else {
      a.fall = 0;
      if (talking) {
        // two people talking take turns, every few seconds: one speaks with their hands, the other listens and nods
        const turn = Math.floor((clock + (p.index % 7)) / 4.5) % 2 === (p.index % 2);
        if (turn) play(a, pick(p.index, ['talk', 'talk_cool', 'talk_excited', 'talk']).find((n) => has(a, n)) || 'talk');
        else if (clock >= a.onceUntil && Math.random() < dt * 0.25 && has(a, 'nod')) play(a, 'nod');
        else play(a, has(a, 'listen') ? 'listen' : 'idle');
      } else {
        // standing about, each in their own way: police and gangs look about or glare, others wait, text or look round
        const idles = p.role === 'police' ? ['look', 'idle'] : p.role === 'gang' ? ['angry_idle', 'text', 'idle']
          : ['idle', 'wait', 'text', 'look', 'phone', 'idle'];
        gait(a, scared ? Math.max(p.v || 0, 3.5) : p.v || 0, idles[p.index % idles.length]);
      }
    }
    p.castHeading = heading;
    place(a, p.x, y, p.z, dead ? a.heading : heading, dt, !a.fresh);
    a.fresh = false;
    tickActor(a, dt);
  }
  function drop(p) { release(p); }
  // a stable pick for person i from a list, rotated so neighbours differ (returned as a list to try in order)
  const pick = (i, list) => [...list.slice(i % list.length), ...list.slice(0, i % list.length)];

  // ---------------------------------------------------------------------------------------------------------------
  // Guns in hands (the player's and armed hostiles'): the models of js/weapons.js (pointing down +z, the origin in the right
  // palm), drawn each frame in the hand (or at the shoulder for the long guns), the arms solved to hold them
  const newGunState = () => ({ id: 'pistol', armed: false, aiming: false, yaw: 0, pitch: 0, raise: 0, drawK: 1, shownId: null, models: {},
    muzzle: new THREE.Vector3(), muzzleValid: false, punch: 0, punchLeft: false, kick: 0, reload: 0, run: 0, rl: 0, t: 0 });
  const weapon = Object.assign(newGunState(), { player: true }); // the player's
  const gunModel = (gs, id) => {
    let g = gs.models[id];
    if (!g) { g = buildWeaponModel(id); g.visible = false; scene.add(g); gs.models[id] = g; }
    return g;
  };
  const hideGuns = (gs) => { for (const g of Object.values(gs.models)) g.visible = false; gs.muzzleValid = false; };
  const _a = new THREE.Vector3(), _b = new THREE.Vector3(), _c = new THREE.Vector3(), _d = new THREE.Vector3(), _v0 = new THREE.Vector3(), _v1 = new THREE.Vector3();
  const _q = new THREE.Quaternion(), _qp = new THREE.Quaternion(), _qw = new THREE.Quaternion();
  // turn bone so the direction to child points along dir (world), by w (0..1)
  function pointBone(bone, child, dir, w) {
    bone.updateWorldMatrix(true, false);
    child.updateWorldMatrix(false, false);
    bone.getWorldPosition(_a);
    child.getWorldPosition(_b);
    _c.subVectors(_b, _a).normalize();
    _q.setFromUnitVectors(_c, dir);
    if (w < 1) _q.slerp(_qw.identity(), 1 - w);
    bone.getWorldQuaternion(_qw);
    _qw.premultiply(_q);
    bone.parent.getWorldQuaternion(_qp);
    bone.quaternion.copy(_qp.invert().multiply(_qw));
    bone.updateWorldMatrix(false, true);
  }
  const MIXAMO = { R_UpperArm: 'RightArm', R_Forearm: 'RightForeArm', R_Hand: 'RightHand', L_UpperArm: 'LeftArm', L_Forearm: 'LeftForeArm', L_Hand: 'LeftHand' };
  const bonesOf = (a) => a.bones || (a.bones = Object.fromEntries(['R_UpperArm', 'R_Forearm', 'R_Hand', 'L_UpperArm', 'L_Forearm', 'L_Hand']
    .map((n) => [n, a.root.getObjectByName(`Bip01_${n}`) || a.root.getObjectByName(MIXAMO[n])])));
  // ---------------------------------------------------------------------------------------------------------------
  // The body layer: bone rotations about world axes, applied over the clip's pose each frame (after the mixer, before the arms are
  // solved to the gun). Used for the lean of a run, the aim's pitch through the spine, the recoil, a flinch, the jump's tucked
  // legs and the landing crouch. All angles in radians; "forward" bends the torso towards where the person faces
  const SK = ['Hips', 'Spine', 'Spine1', 'Spine2', 'Neck', 'Head', 'LeftUpLeg', 'LeftLeg', 'RightUpLeg', 'RightLeg', 'LeftArm', 'RightArm', 'LeftShoulder', 'RightShoulder', 'LeftForeArm', 'RightForeArm'];
  const skelOf = (a) => a.sk || (a.sk = Object.fromEntries(SK.map((n) => [n, a.root.getObjectByName(n) || a.root.getObjectByName(`Bip01_${n}`)
    || a.root.getObjectByName(n.replace('Hips', 'Pelvis').replace('Left', 'L_').replace('Right', 'R_'))])));
  const AX = { up: new THREE.Vector3(0, 1, 0), left: new THREE.Vector3(), fw: new THREE.Vector3() };
  const _sw = new THREE.Quaternion(), _sp = new THREE.Quaternion(), _spi = new THREE.Quaternion();
  // (Some clips don't key every bone: the aim clip leaves the spine alone. A bone the mixer didn't write this frame still holds
  // last frame's layered rotation, so each bone's pre-layer rotation is kept and put back first, and the layer is never cumulative)
  function unlayer(a) {
    a.layerFrame = (a.layerFrame || 0) + 1;
    if (!a.layered) return;
    for (const [bone, rec] of a.layered) {
      if (rec.post && bone.quaternion.equals(rec.post)) bone.quaternion.copy(rec.pre); // (not rewritten by the mixer: undo our own)
      if (rec.posPost && bone.position.equals(rec.posPost)) bone.position.copy(rec.posPre);
      rec.post = rec.posPost = null;
    }
  }
  function layerRec(a, bone) {
    const m = a.layered || (a.layered = new Map());
    let rec = m.get(bone);
    if (!rec) m.set(bone, rec = { pre: new THREE.Quaternion(), post: null, posPre: new THREE.Vector3(), posPost: null });
    if (!rec.post) rec.pre.copy(bone.quaternion);
    return rec;
  }
  function swing(a, bone, axis, ang) {
    if (!bone || !ang) return;
    const rec = layerRec(a, bone);
    bone.parent.updateWorldMatrix(true, false);
    bone.parent.getWorldQuaternion(_sp);
    _sw.setFromAxisAngle(axis, ang);
    _sw.premultiply(_spi.copy(_sp).invert()).multiply(_sp); // parent^-1 * delta * parent (no allocation: this runs ~20 times a frame)
    bone.quaternion.premultiply(_sw);
    rec.post = (rec.post || new THREE.Quaternion()).copy(bone.quaternion);
    bone.updateWorldMatrix(false, true);
  }
  /** k: { fwd (torso bend forward, over Spine..Spine2), head (neck+head extra bend), twist (torso turn left about the up axis), legs:
   *  { airK, vy, land }, crouch (hips lowered, m), armsOut, protract (the shoulders brought forward, rad) } */
  function bodyLayer(a, k) {
    const S = skelOf(a);
    if (!S.Spine) return;
    const h = k.yaw ?? a.heading; // (bends are about the aim's own axes when a gun is up and the legs go another way)
    AX.fw.set(Math.sin(h), 0, Math.cos(h));
    AX.left.set(Math.cos(h), 0, -Math.sin(h));
    unlayer(a);
    a.group.updateMatrixWorld(true);
    if (k.crouch && S.Hips) {
      const rec = layerRec(a, S.Hips);
      if (!rec.posPost) rec.posPre.copy(S.Hips.position);
      S.Hips.position.y -= k.crouch;
      rec.posPost = (rec.posPost || new THREE.Vector3()).copy(S.Hips.position);
      S.Hips.updateWorldMatrix(false, true);
    }
    const L = AX.left;
    if (k.airK > 0.01 || k.land > 0.01) {
      // legs: a jump tucks the knees (the leading leg higher), the fall reaches for the ground, a landing bends both knees
      const air = k.airK || 0, up = Math.max(0, Math.min(1, (k.vy ?? 0) / 4)), fall = 1 - up;
      const lead = a.legSide || 1;
      const tuckL = air * (0.25 + 0.85 * up) * (lead > 0 ? 1 : 0.45) + air * 0.3 * fall, tuckR = air * (0.25 + 0.85 * up) * (lead > 0 ? 0.45 : 1) + air * 0.3 * fall;
      const land = k.land || 0;
      swing(a, S.LeftUpLeg, L, -(tuckL + land * 0.55)); swing(a, S.LeftLeg, L, tuckL * 1.5 + land * 1.0 - air * fall * 0.25);
      swing(a, S.RightUpLeg, L, -(tuckR + land * 0.55)); swing(a, S.RightLeg, L, tuckR * 1.5 + land * 1.0 - air * fall * 0.25);
      // arms: thrown up and out for the jump, out for balance on the way down
      const out = air * (0.35 + 0.65 * fall) * 0.9;
      swing(a, S.LeftArm, AX.fw, out); swing(a, S.RightArm, AX.fw, -out);
      if (up > 0) { swing(a, S.LeftArm, L, -air * up * 0.5); swing(a, S.RightArm, L, -air * up * 0.5); }
    }
    if (k.mantle) {
      // a vault or a climb (js/parkour.js, p.move): procedural, over the idle. k.mantle = { kind, t (0..1), over }
      const m = k.mantle, t = m.t, ss = (e0, e1, x) => { const u = Math.max(0, Math.min(1, (x - e0) / (e1 - e0))); return u * u * (3 - 2 * u); };
      const lead = a.legSide || 1;
      const leadL = lead > 0 ? 1 : 0.55, leadR = lead > 0 ? 0.55 : 1;
      if (m.kind === 'vault') {
        const w = Math.sin(Math.PI * Math.min(1, t * 1.05));
        const plant = ss(0.05, 0.3, t) * (1 - ss(0.5, 0.75, t)); // (hands on the obstacle)
        swing(a, S.LeftArm, L, -(0.5 + 0.9 * plant)); swing(a, S.RightArm, L, -(0.5 + 0.9 * plant));
        swing(a, S.LeftArm, AX.fw, 0.25); swing(a, S.RightArm, AX.fw, -0.25);
        swing(a, S.LeftUpLeg, L, -1.25 * w * leadL); swing(a, S.LeftLeg, L, 1.7 * w * leadL);
        swing(a, S.RightUpLeg, L, -1.25 * w * leadR + 0.15 * w); swing(a, S.RightLeg, L, 1.7 * w * leadR);
        k.fwd = (k.fwd || 0) + 0.6 * w;
        k.crouch = (k.crouch || 0) + 0.12 * w;
      } else {
        const reach = ss(0, 0.15, t) * (1 - (m.ledge ? ss(0.24, 0.53, t) : ss(0.55, 0.8, t)));
        const pull = ss(0.2, 0.55, t);
        const knee = ss(0.45, 0.65, t) * (1 - ss(0.82, 1, t));
        swing(a, S.LeftArm, L, -(2.6 * reach - 0.6 * pull * reach)); swing(a, S.RightArm, L, -(2.6 * reach - 0.6 * pull * reach));
        swing(a, S.LeftForeArm, L, -1.5 * pull * reach); swing(a, S.RightForeArm, L, -1.5 * pull * reach);
        swing(a, S.LeftUpLeg, L, -1.7 * knee * leadL - 0.25 * reach); swing(a, S.LeftLeg, L, 1.9 * knee * leadL + 0.3 * reach);
        swing(a, S.RightUpLeg, L, -1.7 * knee * leadR - 0.25 * reach); swing(a, S.RightLeg, L, 1.9 * knee * leadR + 0.3 * reach);
        k.fwd = (k.fwd || 0) + 0.15 * reach + 0.5 * knee * (1 - ss(0.82, 1, t));
        k.crouch = (k.crouch || 0) + 0.1 * knee;
      }
    }
    if (k.protract) { swing(a, S.LeftShoulder, AX.up, -k.protract); swing(a, S.RightShoulder, AX.up, k.protract); } // the shoulders forward (about the up axis)
    if (k.bank) { swing(a, S.Spine, AX.fw, -k.bank * 0.3); swing(a, S.Spine1, AX.fw, -k.bank * 0.4); swing(a, S.Spine2, AX.fw, -k.bank * 0.3); }
    const fwd = k.fwd || 0;
    if (fwd) { swing(a, S.Spine, L, fwd * 0.3); swing(a, S.Spine1, L, fwd * 0.4); swing(a, S.Spine2, L, fwd * 0.3); }
    if (k.twist) { swing(a, S.Spine, AX.up, k.twist * 0.3); swing(a, S.Spine1, AX.up, k.twist * 0.4); swing(a, S.Spine2, AX.up, k.twist * 0.3); }
    // the head stays on the horizon (or follows the aim) while the torso bends
    const hd = (k.head || 0) - fwd * 0.55;
    if (hd) { swing(a, S.Neck, L, hd * 0.4); swing(a, S.Head, L, hd * 0.6); }
    if (k.headTwist) { swing(a, S.Neck, AX.up, k.headTwist * 0.45); swing(a, S.Head, AX.up, k.headTwist * 0.55); } // (the head turned back to the aim over a bladed torso)
  }

  // Faces: the mouth says the words of the line being spoken, with the expression, brows, blinks and nods that go with it
  // (js/face-acting.js, js/lipsync.js). `utter` is that line (js/voice-manager.js `utterance`), handed over by main.js each frame
  let utter = null, eyeAt = null; // (eyeAt: where the camera is: a face too far off to see only blinks)
  const _fp = new THREE.Vector3();
  function faceLife(a, dt, speaks = true) {
    const u = utter && !utter.done ? utter : null, near = a.near = !eyeAt || a.group.getWorldPosition(_fp).distanceToSquared(eyeAt) < 1600;
    const talks = /^(sit_)?talk/.test(a.logical || '');
    // whose line is it: a scene that marks its speaker (forceTalk) knows best; else the name the voice came with
    const mine = !!u && (a.forceTalk ? (u.who === 'You') === (a.cname === 'You') : u.who ? u.who === a.cname : speaks && talks);
    if (a.fx) a.fx.want = a.wantFace || null;
    actFace(a, dt, { u, speaks: mine, hears: !!u && !mine && !!convo && !!a.cname && convoActors.has(a.cname), mood: convo && convo.speaker === a.cname ? convo.mood : null, near });
  }
  // Hands (js/hand-poses.js), last of all: the fingers' poses, the arms that reach for something, and what the fingers hold
  const _talk = [0, 0];
  function hands(a, dt, reach = null) {
    const act = stepAct(a, a.actReq, dt); // (a motion-captured action over the body: js/acts.js)
    const call = reach ? [].concat(reach).find((r) => r.phone && r.w > 0.5) : null;
    const tilt = a.tilt || (call ? { roll: call.phone === 'left' ? -0.14 : 0.14, phone: call.phone } : null);
    if (a.near === false && !reach && !act && !tilt && !a.handPose?.R.prop && !a.handPose?.L.prop) { earPhone(a, null); return; } // (nobody sees fingers from there)
    const talks = /^(sit_)?talk/.test(a.logical || '');
    a.handTalk = (a.handTalk || 0) + ((talks ? (utter ? a.fx?.gest || 0 : 0.6) : 0) - (a.handTalk || 0)) * Math.min(1, dt * 2.5);
    _talk[0] = _talk[1] = Math.min(1, a.handTalk);
    if ((a.phoneW || 0) > 0.3 && !a.handPose?.R.pose) { setHand(a, 'right', a.ara && a.logical !== 'text' ? 'relaxed' : 'phone'); a.phoneHand = true; } else if (a.phoneHand && (a.phoneW || 0) <= 0.3) { a.phoneHand = false; setHand(a, 'right', null); }
    for (const r of reach ? [].concat(reach) : []) if (r.hand && r.w > 0.3) setHand(a, r.left ? 'left' : 'right', r.hand); // (open fingers on raised hands)
    applyHands(a, dt, { talk: _talk });
    // (in a filmed scene, or just after a line: elbows that bend, breathe and talk; and a moment's grace between lines)
    if ((convo || a.inScene) && a.cname) a.sceneT = clock;
    a.inScene = false; // (js/story/shots.js sets it every frame)
    a.flexW = (a.flexW || 0) + ((a.sceneT !== undefined && clock - a.sceneT < 2 && !(a.vs > 0.3) ? 1 : 0) - (a.flexW || 0)) * (1 - Math.exp(-dt * 3));
    if (a.flexW > 0.5) reach = letDown(a, dt, reach);
    if (reach || act || a.flexW > 0.01) {
      const B = bonesOf(a), S = skelOf(a), m = a.solved || (a.solved = new Map([...Object.values(B), S.Spine1, S.Neck, S.LeftUpLeg, S.LeftLeg, S.LeftFoot, S.RightUpLeg, S.RightLeg, S.RightFoot].filter(Boolean).map((b) => [b, { pre: new THREE.Quaternion(), post: new THREE.Quaternion(), on: false }])));
      unsolve(a);
      for (const [b, q] of m) q.pre.copy(b.quaternion);
      a.group.updateMatrixWorld(true);
      if (a.flexW > 0.01 && a.cname) stance(a, dt, [...(reach ? [].concat(reach) : []), ...(act ? [...act.arms].map((s) => ({ left: s === 'L', w: act.w })) : [])]);
      if (act) { poseAct(a, act); toMouth(a, act); }
      for (const r of reach ? [].concat(reach) : []) if (r.w > 0.01) reachWith(a, r, Math.min(1, r.w), (t, w) => reachArm(a, t, w));
      for (const [b, q] of m) { q.post.copy(b.quaternion); q.on = true; }
    }
    calmHands(a, dt, !!a.cname && !act && (!!convo || a.flexW > 0.5)); // (and through the gaps between lines: a reach let go of doesn't drop)
    tiltHead(a, tilt);
    placeProps(a);
    if (act) tipCup(a, act);
  }
  const _lip = new THREE.Vector3();
  function mouthOf(a, out) {
    const u = a.root.getObjectByName('Bip01_MUpperLip'), l = a.root.getObjectByName('Bip01_MBottomLip');
    if (u && l) { u.getWorldPosition(out); return out.lerp(l.getWorldPosition(_lip), 0.5); }
    const h = a.root.getObjectByName('Head');
    return h ? h.localToWorld(out.set(0, -0.012, 0.105)) : null;
  }
  // Drinking: where the performer's hand was at their mouth, the cup's rim goes to this person's own lips, tipped towards
  // them, and the arm is solved so the fingers stay on it. (tipCup after placeProps: the cup itself)
  const _hp = new THREE.Vector3(), _up = new THREE.Vector3(), _at = new THREE.Vector3(), _tipQ = new THREE.Quaternion(), _pin = {};
  const TILT = 0.75, RIM = 0.038; // rad, m
  function cupAtLips(a, prop, out) {
    if (!mouthOf(a, out)) return null;
    const h = a.heading, top = prop.userData.top ?? 0.065, sn = Math.sin(TILT), cs = Math.cos(TILT), bx = -Math.sin(h), bz = -Math.cos(h);
    _up.set(bx * sn, cs, bz * sn);
    out.addScaledVector(_up, -top);
    out.x -= bx * cs * RIM; out.y += sn * RIM; out.z -= bz * cs * RIM;
    return out;
  }
  function toMouth(a, act) {
    for (const s of act.arms) {
      const k = act.near[s], held = a.handPose?.[s], H = s === 'L' ? bonesOf(a).L_Hand : bonesOf(a).R_Hand;
      if (!(k > 0.05) || !H || !held?.prop || !cupAtLips(a, held.prop, _at)) continue;
      _at.addScaledVector(_up, held.grip || 0); // (where the fingers close on it)
      for (let n = 0; n < 2; n++) { // (the fingers turn with the arm: a second go closes on it)
        const g = pinchOf(a, s, _pin);
        if (!g) break;
        H.getWorldPosition(_hp);
        const to = _at.clone().sub(g.at).add(_hp);
        reachArm(a, { x: to.x, y: to.y, z: to.z, left: s === 'L', out: true }, k);
      }
    }
  }
  const _level = new THREE.Quaternion();
  function tipCup(a, act) {
    if (!(act.act.nearR || act.act.nearL)) return; // (only a drinking action has a cup to keep level)
    for (const s of act.arms) {
      const k = act.near[s], prop = a.handPose?.[s]?.prop;
      if (!prop || !cupAtLips(a, prop, _at)) continue;
      const grip = a.handPose[s].grip || 0; // (tipped about where the fingers hold it, so it never leaves them)
      _hp.set(0, 1, 0).applyQuaternion(prop.quaternion);
      prop.position.addScaledVector(_hp, grip);
      // (upright on the way up and down, so nothing spills; tipped to the lips at the sip)
      prop.quaternion.slerp(_level.identity().slerp(_tipQ.setFromUnitVectors(_hp.set(0, 1, 0), _up), k), act.w);
      prop.position.addScaledVector(_hp.set(0, 1, 0).applyQuaternion(prop.quaternion), -grip);
    }
  }
  // A scene may take a reach away all at once (they stop vaping and walk off): the hand comes down over a third of a second
  function letDown(a, dt, reach) {
    const list = reach ? [].concat(reach) : [], held = a.heldReach || (a.heldReach = [null, null]), at = a.group.position;
    for (let side = 0; side < 2; side++) {
      const r = list.find((q) => !!q.left === !!side), h = held[side], fall = h ? h.w - dt / 0.35 : 0;
      if (r && r.w >= fall) { held[side] = r.grip ? null : { x: r.x - at.x, y: r.y - at.y, z: r.z - at.z, w: Math.min(1, r.w), out: r.out }; continue; }
      if (fall <= 0.01) { held[side] = null; continue; }
      h.w = fall;
      if (r) list.splice(list.indexOf(r), 1);
      list.push({ x: at.x + h.x, y: at.y + h.y, z: at.z + h.z, w: fall, left: !!side, out: h.out });
    }
    return list.length ? list : null;
  }
  // The clips hold the elbows nearly locked and everyone the same way. In a filmed scene each person has their own way of standing:
  // arms hanging with a bend (and breathing), a hand in a pocket, a thumb in the belt, arms folded, the weight moved from leg to leg
  // now and then; whoever is talking gestures from the forearm instead. An arm that reaches for or holds something is left to that
  const _eS = new THREE.Vector3(), _eE = new THREE.Vector3(), _eH = new THREE.Vector3(), _eF = new THREE.Vector3(), _hip = new THREE.Vector3();
  const _to = new THREE.Vector3(), _pole = new THREE.Vector3(), _fw = new THREE.Vector3(), _lf = new THREE.Vector3(), _tq = new THREE.Quaternion(), _tp = new THREE.Quaternion(), _ti = new THREE.Quaternion();
  const STANCES = {
    You: ['hang', 'pocket', 'hang'], Davo: ['hang', 'pocket', 'hang'], Brayden: ['pocket', 'hang'],
    Vince: ['hang'], Tess: ['hang', 'pocket', 'hang']
  };
  const OTHERS = [['hang'], ['pocket', 'hang'], ['hang', 'pocket']];
  // (a turn about a world axis, of a bone that is put back before the next frame)
  function turnBone(bone, axis, ang) {
    bone.parent.updateWorldMatrix(true, false);
    bone.parent.getWorldQuaternion(_tp);
    bone.quaternion.premultiply(_tq.setFromAxisAngle(axis, ang).premultiply(_ti.copy(_tp).invert()).multiply(_tp));
    bone.updateWorldMatrix(false, true);
  }
  function stance(a, dt, reaches) {
    const B = bonesOf(a), S = skelOf(a), seed = hash1(a.cname), h = a.heading, t = clock + seed * 40;
    const talks = !!convo && convo.speaker === a.cname;
    a.gesture = (a.gesture || 0) + ((talks ? 1 : 0) - (a.gesture || 0)) * (1 - Math.exp(-dt * 3));
    const list = STANCES[a.cname] || OTHERS[Math.floor(seed * 997) % OTHERS.length];
    const st = a.st || (a.st = { i: 0, t: 4 + seed * 3, arm: [{ k: 'hang', w: 0 }, { k: 'hang', w: 0 }], lean: 0, side: seed > 0.5 ? 1 : -1 });
    st.t -= dt;
    if (st.t <= 0 && !talks) { st.i = (st.i + 1) % list.length; st.t = 4 + ((seed * 31 + st.i * 0.37) % 1) * 4; st.side = -st.side; }
    const still = !(a.vs > 0.3) && !((a.loco?.s || 0) > 0.3) && !/^(sit|phone|crouch|die)/.test(a.logical || '');
    st.lean += ((still ? st.side : 0) - st.lean) * (1 - Math.exp(-dt * 1.6));
    // the weight on one leg: the other knee eases, the chest leans a touch over the standing one
    _fw.set(Math.sin(h), 0, Math.cos(h));
    _lf.set(Math.cos(h), 0, -Math.sin(h));
    const sh = st.lean * a.flexW, easy = sh > 0 ? 'Right' : 'Left', k = Math.abs(sh), up = S[`${easy}UpLeg`], leg = S[`${easy}Leg`], foot = S[`${easy}Foot`];
    if (still && k > 0.01 && up && leg && foot) { turnBone(up, _lf, -0.07 * k); turnBone(leg, _lf, 0.15 * k); turnBone(foot, _lf, -0.08 * k); }
    if (still && S.Spine1 && S.Neck) { turnBone(S.Spine1, _fw, sh * 0.035); turnBone(S.Neck, _fw, -sh * 0.02); }
    const want = list[st.i], oneSide = (seed > 0.5) === (st.i % 4 < 2);
    for (const left of [false, true]) {
      const U = left ? B.L_UpperArm : B.R_UpperArm, F = left ? B.L_Forearm : B.R_Forearm, H = left ? B.L_Hand : B.R_Hand;
      if (!U || !F || !H || (!left && (a.phoneW || 0) > 0.3)) continue;
      const free = 1 - Math.min(1, reaches.reduce((w, r) => (!!r.left === left ? Math.max(w, r.w) : w), 0));
      const holds = !!a.handPose?.[left ? 'L' : 'R']?.prop || free < 0.99;
      const arm = st.arm[left ? 1 : 0];
      let kind = want === 'pocket' && left === oneSide ? want : 'hang';
      if (!still || holds || talks) kind = 'hang';
      arm.holds = holds;
      // one way of standing eases out before the next eases in
      if (arm.k !== kind) { arm.w = Math.max(0, arm.w - dt / 0.8); if (arm.w <= 0) arm.k = kind; } else arm.w = Math.min(1, arm.w + dt / 0.9);
      U.getWorldPosition(_eS); F.getWorldPosition(_eE); H.getWorldPosition(_eH);
      _eS.sub(_eE); _eH.sub(_eE);
      const bent = Math.PI - _eS.angleTo(_eH); // (0: straight)
      const rest = 0.45 + 0.17 * ((seed * 7 + (left ? 0.45 : 0)) % 1), breath = 0.03 * Math.sin(t * 1.5 + (left ? 0.7 : 0));
      const add = (Math.max(0, rest - bent) + breath) * a.flexW * free; // (the talking itself is in the recorded clip)
      if (add > 0.005) {
        const out = left ? 0.2 : -0.2; // (+x of the body is its left)
        _eF.set(Math.sin(h) + Math.cos(h) * out, 0.35, Math.cos(h) - Math.sin(h) * out).normalize();
        _eF.crossVectors(_eH.normalize(), _eF).normalize();
        swing(a, F, _eF, add);
        F.updateWorldMatrix(false, true);
      }
      const w = smoothK(arm.w) * a.flexW * free * (holds ? 0 : 1);
      if (arm.k === 'hang' || w < 0.01 || !S.Hips) continue;
      const sg = left ? 1 : -1;
      S.Hips.getWorldPosition(_hip);
      U.getWorldPosition(_eS);
      _to.copy(_hip).addScaledVector(_lf, sg * 0.21).addScaledVector(_fw, 0.05); _to.y -= 0.01; _pole.copy(_lf).multiplyScalar(sg).addScaledVector(_fw, -0.7);
      reachArm(a, { x: _to.x, y: _to.y, z: _to.z, left, pole: _pole }, w);
    }
  }
  // How fast the talking clip runs: the hands start on a stressed word and settle after it, so the capture never goes round and round
  function gestureRate(a, dt) {
    if (!/^(sit_)?talk/.test(a.logical || '')) { a.gestK = 1; return 1; }
    const want = !utter ? 0.85 : a.ara ? 0.35 + 0.5 * (a.fx?.gest || 0) : 0.45 + 0.45 * (a.fx?.gest || 0); // (never a freeze and a rush: the hands keep an easy pace)
    a.gestK = (a.gestK ?? 1) + (want - (a.gestK ?? 1)) * (1 - Math.exp(-dt * (utter ? 2.5 : 1)));
    return a.gestK;
  }
  // ---------------------------------------------------------------------------------------------------------------
  // Conversations (a cut scene's lines, set each frame by js/missions.js through setConversation): everyone in the scene looks at
  // whoever is speaking (the speaker at whoever they address), eyes first, then the head and neck a beat behind; the listener nods at
  // the end of a line (a question tilts the head); the one talking plays the shared Talk clip in their mood (faster and sharper in
  // anger, smaller and quicker with glances away when nervous, slower and smaller when cool). Applied over the playing clip, after
  // the mixer (the Ara faces have no eye-look blend shapes: the eyeballs are bones).
  // convo: { k (line number), speaker, addressee, mood, question, lineT (s into the line), left (s until it ends) } or null
  let convo = null, missionConvo = null, streetConvo = null;
  const convoActors = new Map(); // a story name ('You', 'Vince', 'Nico') -> the actor playing them
  const TALK_STYLE = { // amp: the gestures' size about the clip's average pose; lean: torso bend forward (rad)
    talk: { rate: 1, amp: 1, lean: 0 }, talk_assured: { rate: 1, amp: 1.05, lean: 0.02 }, talk_cool: { rate: 0.8, amp: 0.6, lean: 0 },
    talk_angry: { rate: 1.15, amp: 1.05, lean: 0.08 }, talk_excited: { rate: 1.1, amp: 1.05, lean: 0.03 }, talk_nervous: { rate: 0.85, amp: 0.65, lean: -0.02 }
  };
  const talkRate = (name) => TALK_STYLE[name]?.rate ?? 1;
  const TALK_BONES = ['Spine1', 'Spine2', 'LeftShoulder', 'RightShoulder', 'LeftArm', 'RightArm', 'LeftForeArm', 'RightForeArm', 'LeftHand', 'RightHand'];
  const hash1 = (s) => { let h = 7; for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) % 9973; return h / 9973; };
  // the Talk clip's average rotation of each upper-body bone (what its gestures swing about)
  function talkMean(a, clip = a.ara && a.cur && a.cur.getClip()) {
    if (!clip) return null;
    const all = a.tms || (a.tms = new Map());
    if (all.has(clip)) return all.get(clip);
    all.set(clip, null);
    const m = new Map();
    for (const t of clip.tracks) {
      const mm = /^(.+)\.quaternion$/.exec(t.name);
      if (!mm || !TALK_BONES.includes(mm[1]) || t.times.length < 2) continue;
      const bone = a.root.getObjectByName(mm[1]);
      if (!bone) continue;
      const s = new THREE.Quaternion(), r = t.values;
      let x = 0, y = 0, z = 0, w = 0;
      for (let i = 0; i < t.times.length; i++) {
        s.set(r[i * 4], r[i * 4 + 1], r[i * 4 + 2], r[i * 4 + 3]);
        if (i && s.x * x + s.y * y + s.z * z + s.w * w < 0) s.set(-s.x, -s.y, -s.z, -s.w);
        x += s.x; y += s.y; z += s.z; w += s.w;
      }
      m.set(bone, new THREE.Quaternion(x, y, z, w).normalize());
    }
    if (m.size) all.set(clip, m);
    return all.get(clip);
  }
  const _cm2 = new THREE.Vector3(), _cm = new THREE.Quaternion(), _cq = new THREE.Quaternion(), _cv = new THREE.Vector3(), _cL = new THREE.Vector3(), _cF = new THREE.Vector3();
  /** Run after the actor's mixer update. `own`: nothing else layers this actor's bones this frame (the story people, the extras) */
  function convoLayer(a, dt, own) {
    if (!a.cname || dt <= 0) return;
    const S = skelOf(a), head = S.Head;
    if (!head) return;
    const g = a.gz || (a.gz = { w: 0, hy: 0, hp: 0, ey: 0, ep: 0, sx: 0, sy: 0, sT: 0, gl: 0, glS: 1, glT: 2, nod: -1, nodN: 1, nodK: -1, amp: 1, lean: 0, shrug: 0, roll: 0, seed: hash1(a.cname) });
    const live = !!convo && a.group.visible;
    if (live) convoActors.set(a.cname, a);
    const staged = a.ara && a.sceneT !== undefined && clock - a.sceneT < 0.3;
    if (!staged && Math.abs(g.lv || 0) < 0.01 && !live && g.w < 0.01 && !(g.down > 0.01) && Math.abs(g.amp - 1) < 0.015 && Math.abs(g.lean) < 0.004 && g.nod < 0 && Math.abs(g.roll) < 0.002 && g.shrug < 0.01) { g.w = 0; return; }
    if (own) unlayer(a);
    const speaker = live && convo.speaker === a.cname;
    const style = speaker && /^(sit_)?talk/.test(a.logical || '') ? TALK_STYLE[convo.mood] || TALK_STYLE[a.logical] : null;
    // body: the talk clip's gestures scaled about their average (the arms and spine), and the lean
    const fx = a.fx, busy = (fx && utter ? 0.55 + 0.35 * fx.gest : 0.9) * (/^sit/.test(a.logical || '') ? 0.75 : 1); // (between the beats of a line the hands settle: js/face-acting.js)
    g.amp += ((style ? style.amp * busy : 1) - g.amp) * Math.min(1, dt * 2.2);
    g.lean += ((style ? style.lean : 0) - g.lean) * Math.min(1, dt * 4);
    // (it eases out after they stop talking: dropped at once, the hands jumped to the lap)
    const talking = /^(sit_)?talk/.test(a.logical || '');
    const tmNow = talking ? talkMean(a) : null;
    if (tmNow) { // (another talking clip has another average pose: over to it gently, not in one frame)
      const own1 = g.tm || (g.tm = new Map()), k = 1 - Math.exp(-dt * 3);
      for (const [bone, q] of tmNow) { const h1 = own1.get(bone); if (h1) h1.slerp(q, k); else own1.set(bone, q.clone()); }
    }
    const tm = Math.abs(g.amp - 1) > 0.015 || g.down > 0.01 ? g.tm : null;
    // and between the beats they sink most of the way to where they are when listening (lap, sides), to rise again on the next one
    const down = tm && speaker && fx && utter ? 0.55 * (1 - fx.gest) : 0;
    g.down = (g.down || 0) + (down - (g.down || 0)) * (1 - Math.exp(-dt * (down > (g.down || 0) ? 1.2 : 2)));
    const low = tm && g.down > 0.01 ? talkMean(a, /^sit/.test(a.logical) ? a.set.sit_listen || a.set.sit : a.set.idle) : null;
    if (tm) {
      for (const [bone, mean0] of tm) {
        const lo = low && /Arm/.test(bone.name) ? low.get(bone) : null, mean = lo ? _cm.copy(mean0).slerp(lo, g.down) : mean0;
        const rec = layerRec(a, bone);
        _cq.copy(bone.quaternion);
        bone.quaternion.copy(mean).slerp(_cq, g.amp);
        rec.post = (rec.post || new THREE.Quaternion()).copy(bone.quaternion);
      }
    }
    a.group.updateMatrixWorld(true);
    // in a filmed scene the head is held level (the captured idles have it hanging, eyes on the floor): how far off it is now
    let level = 0;
    if (staged) { head.localToWorld(_cv.set(0, 0, 1)).sub(head.getWorldPosition(_cm2)).normalize(); level = -Math.asin(THREE.MathUtils.clamp(_cv.y, -1, 1)); }
    g.lv = (g.lv || 0) + (THREE.MathUtils.clamp(level, -0.55, 0.55) - (g.lv || 0)) * (1 - Math.exp(-dt * 5));
    const h = a.heading;
    _cF.set(Math.sin(h), 0, Math.cos(h));
    _cL.set(Math.cos(h), 0, -Math.sin(h));
    if (Math.abs(g.lean) > 0.004) {
      swing(a, S.Spine, _cL, g.lean * 0.3); swing(a, S.Spine1, _cL, g.lean * 0.4); swing(a, S.Spine2, _cL, g.lean * 0.3);
      swing(a, S.Neck, _cL, -g.lean * 0.3); swing(a, S.Head, _cL, -g.lean * 0.4); // (the head stays level while the torso bends)
    }
    // who they look at: the speaker at who they address, everyone else at the speaker
    let tgt = null;
    if (live) {
      let t = convoActors.get(speaker ? convo.addressee : convo.speaker);
      // whoever is talking looks to the others now and then, and back
      if (speaker && convo.lineT % 3.4 > 2.2) {
        const others = [...convoActors.values()].filter((o) => o !== a && o !== t && o.group.visible && o.headAt);
        if (others.length) t = others[(convo.k || 0) % others.length];
      }
      if (t && t !== a && t.group.visible && t.headAt) tgt = t.headAt;
    }
    g.w += ((tgt ? 1 : 0) - g.w) * Math.min(1, dt * 5);
    let dy = 0, dp = 0;
    if (tgt) {
      const hp = head.getWorldPosition(_cv);
      const dx = tgt.x - hp.x, dz = tgt.z - hp.z, d = Math.hypot(dx, dz) || 1, to = Math.atan2(dx, dz);
      dy = Math.atan2(Math.sin(to - h), Math.cos(to - h));
      dp = Math.atan2(tgt.y - hp.y, d); // (up positive)
    }
    // nervous speakers glance away now and then; small saccades of the eyes about the target
    g.glT -= dt;
    if (g.glT <= 0) {
      const was = g.gl > 0;
      g.gl = !was && speaker && convo.mood === 'talk_nervous' ? 1 : 0;
      g.glT = g.gl > 0 ? 0.5 + Math.random() * 0.4 : 1.2 + Math.random() * 2;
      g.glS = Math.random() < 0.5 ? -1 : 1;
    }
    g.sT -= dt;
    if (g.sT <= 0) { g.sT = 0.35 + Math.random() * 1.4; g.sx = (Math.random() - 0.5) * 0.1; g.sy = (Math.random() - 0.5) * 0.06; }
    // (a speaker's eyes drift off while they find the next words, and come back as they say them)
    g.away = (g.away || 0) + ((speaker && fx ? fx.look : 0) - (g.away || 0)) * (1 - Math.exp(-dt * 14));
    const tyaw = dy + g.gl * g.glS * 0.55 + g.away * (g.seed > 0.5 ? 0.3 : -0.3), tpit = dp - g.gl * 0.2 - g.away * 0.13;
    const headYaw = THREE.MathUtils.clamp(tyaw * 0.7, -0.85, 0.85), headPit = THREE.MathUtils.clamp(tpit * 0.6, -0.3, 0.3);
    g.hy += (headYaw - g.hy) * (1 - Math.exp(-dt * 9)); // the head settles in ~0.25 s; the eyes lead it
    g.hp += (headPit - g.hp) * (1 - Math.exp(-dt * 9));
    const eyeYaw = THREE.MathUtils.clamp(tyaw - g.hy, -0.5, 0.5), eyePit = THREE.MathUtils.clamp(tpit - g.hp, -0.3, 0.3);
    g.ey += (eyeYaw - g.ey) * (1 - Math.exp(-dt * 35));
    g.ep += (eyePit - g.ep) * (1 - Math.exp(-dt * 35));
    // the listener's nod as the line ends (each person differs: when, how big, one dip or two), a tilt of the head on a question
    let nod = 0, roll = 0;
    if (live && !speaker) {
      if (g.nodK !== convo.k && convo.left <= 0.5 - g.seed * 0.5 && convo.lineT > 0.8) { g.nodK = convo.k; g.nod = Math.random() < 0.8 ? 0 : -1; g.nodN = g.seed > 0.5 ? 2 : 1; }
      if (g.nod >= 0) {
        const D = 0.4 * g.nodN + g.seed * 0.12;
        g.nod += dt;
        if (g.nod < D) nod = (0.1 + g.seed * 0.07) * Math.sin(Math.PI * g.nodN * g.nod / D) ** 2;
        else g.nod = -1;
      }
      if (convo.question) roll = (0.07 + g.seed * 0.05) * (g.seed > 0.5 ? 1 : -1) * Math.min(1, convo.lineT / 1.2);
    } else if (!live) g.nod = -1;
    if (fx) nod += fx.nod - (fx.lift || 0); // (a dip on the stressed words)
    g.roll += (roll + (fx ? fx.roll : 0) - g.roll) * Math.min(1, dt * 4);
    // a shrug where there is no clip for it: the shoulders up, the head tilted, a beat after the line begins
    const shT = speaker && convo.mood === 'shrug' && !a.set.shrug ? Math.sin(Math.PI * THREE.MathUtils.clamp((convo.lineT - 0.25) / 0.9, 0, 1)) : 0;
    g.shrug += (shT - g.shrug) * Math.min(1, dt * 12);
    const w = g.w;
    swing(a, S.Neck, _cF, g.roll * 0.4 + g.shrug * 0.03); swing(a, S.Head, _cF, g.roll * 0.6 + g.shrug * 0.05);
    const ft = fx ? fx.turn : 0;
    swing(a, S.Neck, AX.up, g.hy * w * 0.4 + ft * 0.4); swing(a, S.Head, AX.up, g.hy * w * 0.6 + ft * 0.6);
    swing(a, S.Spine1, AX.up, g.hy * w * 0.08); swing(a, S.Spine2, AX.up, g.hy * w * 0.14); // (and a little of the chest goes with it)
    swing(a, S.Neck, _cL, -g.hp * w * 0.4 + nod * 0.4 + g.shrug * 0.05 - g.lv * 0.4); swing(a, S.Head, _cL, -g.hp * w * 0.6 + nod * 0.6 + g.shrug * 0.08 - g.lv * 0.6);
    if (fx && fx.breath > 0.01 && own) { // (the chest and shoulders fill before a phrase)
      swing(a, S.Spine2, _cL, -0.02 * fx.breath); swing(a, S.Neck, _cL, 0.015 * fx.breath);
      swing(a, S.LeftShoulder, _cF, -0.03 * fx.breath); swing(a, S.RightShoulder, _cF, 0.03 * fx.breath);
    }
    if (g.shrug > 0.01) {
      swing(a, S.LeftShoulder, _cF, -g.shrug * 0.22); swing(a, S.RightShoulder, _cF, g.shrug * 0.22);
      swing(a, S.LeftArm, _cF, g.shrug * 0.06); swing(a, S.RightArm, _cF, -g.shrug * 0.06);
    }
    if (a.eyes === undefined) a.eyes = ['LeftEye', 'RightEye'].map((n) => a.root.getObjectByName(n) || a.root.getObjectByName(n === 'LeftEye' ? 'Bip01_LEye' : 'Bip01_REye')).filter(Boolean);
    for (const e of a.eyes) { swing(a, e, AX.up, g.ey * w + g.sx); swing(a, e, _cL, -g.ep * w - g.sy); }
    // where this head is now (the others look at it next frame)
    a.group.updateMatrixWorld(true);
    head.getWorldPosition(a.headAt || (a.headAt = new THREE.Vector3()));
    a.headAt.y += 0.06;
  }
  // A mobile phone: on a call (the hand at the ear) or texting (held in front of the chest, screen up). Ara people have no
  // phone capture, so the right arm is solved to it over whatever the clip does (two bones: shoulder to elbow to hand)
  const phoneBody = new THREE.MeshStandardNodeMaterial({ color: 0x15161a, roughness: 0.3, metalness: 0.6 });
  const phoneGlass = new THREE.MeshStandardNodeMaterial({ color: 0x0b1424, roughness: 0.08, metalness: 0.1, emissive: 0x1d3150, emissiveIntensity: 0.6 });
  function makePhone() {
    const g = new THREE.Group();
    const b = new THREE.Mesh(new THREE.BoxGeometry(0.072, 0.15, 0.009), phoneBody);
    const sc = new THREE.Mesh(new THREE.PlaneGeometry(0.064, 0.138), phoneGlass);
    sc.position.z = 0.0047;
    g.add(b, sc);
    g.name = 'Phone';
    g.visible = false;
    scene.add(g);
    return g;
  }
  const _e = new THREE.Vector3(), _f = new THREE.Vector3(), _r = new THREE.Vector3(), _u = new THREE.Vector3(0, 1, 0);
  const _px = new THREE.Vector3(), _py = new THREE.Vector3(), _pz = new THREE.Vector3(), _pm = new THREE.Matrix4(), _pq = new THREE.Quaternion();
  // turn the hand about the forearm so the thumb side faces back: the palm then faces the head
  function twistHand(a, B, w, back) {
    const i = a.indexRoot || (a.indexRoot = a.root.getObjectByName('RightHandIndex1') || a.root.getObjectByName('Bip01_R_Finger1'));
    const k = a.pinkyRoot || (a.pinkyRoot = a.root.getObjectByName('RightHandPinky1') || a.root.getObjectByName('Bip01_R_Finger4'));
    if (!i || !k) return;
    B.R_Hand.updateWorldMatrix(true, true);
    const axis = B.R_Hand.getWorldPosition(new THREE.Vector3()).sub(B.R_Forearm.getWorldPosition(new THREE.Vector3())).normalize();
    const now = i.getWorldPosition(new THREE.Vector3()).sub(k.getWorldPosition(new THREE.Vector3()));
    const want = back.clone().addScaledVector(axis, -back.dot(axis)).normalize();
    now.addScaledVector(axis, -now.dot(axis)).normalize();
    const angle = Math.atan2(new THREE.Vector3().crossVectors(now, want).dot(axis), now.dot(want)) * w;
    for (const bone of [B.R_Forearm, B.R_Hand]) {
      bone.getWorldQuaternion(_qw);
      _qw.premultiply(_pq.setFromAxisAngle(axis, angle * 0.5));
      bone.parent.getWorldQuaternion(_qp);
      bone.quaternion.copy(_qp.invert().multiply(_qw));
      bone.updateWorldMatrix(false, true);
    }
  }
  // An arm part of the way (w 0 to 1) to a target: the hand travels there in front of the body and the elbow comes round with
  // it, both solved whole. (Turning each bone part of the way instead sent a forearm, hanging down and wanted up, round the
  // back: down to up is half a turn, and the shortest way is whichever side it happens to lean to.)
  function onTheWay(S, E0, H0, T, pole, fwd, w) {
    if (w >= 0.999) return;
    const far = H0.distanceTo(T), chord = new THREE.Vector3().subVectors(H0, S).normalize();
    const bent = new THREE.Vector3().subVectors(E0, S);
    bent.addScaledVector(chord, -bent.dot(chord));
    if (bent.lengthSq() > 1e-6) pole.normalize().lerp(bent.normalize(), 1 - w);
    T.lerpVectors(H0, T, w).addScaledVector(fwd, Math.sin(Math.PI * w) * Math.min(0.16, far * 0.3));
  }
  // A call on an Ara head: the phone lies along the right cheek, earpiece at the ear, and the hand is behind it, thumb on the back
  // edge (by the ear). Points in the head as modelled (from the Head bone, facing +z, his right -x), carried by the head's pose.
  function earHold(a, head) {
    const tpl = templates.get(a.id), ref = tpl?.getObjectByName(head.name);
    if (!ref) return null;
    tpl.updateMatrixWorld(true);
    const rest = tpl.matrixWorld.clone().invert().multiply(ref.matrixWorld), o = new THREE.Vector3().setFromMatrixPosition(rest);
    const m = head.matrixWorld.clone().multiply(rest.invert());
    const at = (x, y, z) => new THREE.Vector3(o.x + x, o.y + y, o.z + z).applyMatrix4(m);
    const dir = (x, y, z) => new THREE.Vector3(x, y, z).transformDirection(m);
    const ear = at(-0.092, 0.035, 0.002), y = ear.clone().sub(at(-0.066, -0.047, 0.098)).normalize();
    const lie = dir(0, 0.82, -0.57), thumb = dir(0, -0.57, -0.82), face = dir(1, 0, 0);
    face.addScaledVector(y, -face.dot(y)).normalize();
    return { phone: ear.addScaledVector(y, -0.057), y, face, lie, thumb, wrist: at(-0.108, -0.028, 0.048).addScaledVector(lie, -0.09) };
  }
  // the hand turned so its fingers run along `lie` and its thumb side faces `thumb`
  function faceHand(a, B, hold, w) {
    const mid = a.midFinger, i = a.indexRoot, k = a.pinkyRoot;
    if (!mid || !i || !k) return;
    B.R_Hand.updateWorldMatrix(true, true);
    const at = (o) => o.getWorldPosition(new THREE.Vector3());
    const basis = (f, t) => {
      const y = f.clone().normalize(), x = t.clone().addScaledVector(y, -t.dot(y)).normalize();
      return new THREE.Quaternion().setFromRotationMatrix(_pm.makeBasis(x, y, new THREE.Vector3().crossVectors(x, y)));
    };
    const turn = basis(hold.lie, hold.thumb).multiply(basis(at(mid).sub(at(B.R_Hand)), at(i).sub(at(k))).invert());
    if (w < 1) turn.slerp(_qw.identity(), 1 - w);
    B.R_Hand.getWorldQuaternion(_qw);
    _qw.premultiply(turn);
    B.R_Hand.parent.getWorldQuaternion(_qp);
    B.R_Hand.quaternion.copy(_qp.invert().multiply(_qw));
    B.R_Hand.updateWorldMatrix(false, true);
  }
  // Callum's own phone follows his palm, not a point floating by his head. Aim the wrist at the cheek, then place the
  // handset from the *solved* hand so the fingers can never leave it behind as he turns or raises it.
  const CALL_GRIP = { thumb: [0.12, 0.24, 0.16], opp: 0.55, index: [0.22, 0.35, 0.24], middle: [0.28, 0.43, 0.26],
    ring: [0.34, 0.5, 0.3], pinky: [0.41, 0.55, 0.34], spread: 0.025 };
  function playerCallGrip(a, hold, w) {
    const h = handRig(a)?.R;
    if (!h) return false;
    const y = hold.y, face = hold.face, front = new THREE.Vector3().crossVectors(face, y);
    const at = hold.phone.clone().addScaledVector(y, -0.024).addScaledVector(face, -0.025);
    const wrist = wristFor(a, 'R', at.addScaledVector(front, 0.008), y, face, new THREE.Vector3(), 0.58, 0.026);
    const right = new THREE.Vector3(-Math.cos(a.heading), 0, Math.sin(a.heading));
    const fwd = new THREE.Vector3(Math.sin(a.heading), 0, Math.cos(a.heading));
    const pole = new THREE.Vector3(0, -1, 0).addScaledVector(right, 0.28).addScaledVector(fwd, 0.3);
    reachArm(a, { x: wrist.x, y: wrist.y, z: wrist.z, pole }, w);
    orientHand(a, 'R', y, face, w, 0.55);
    poseFingers(a, 'R', CALL_GRIP, w);
    if (w < 0.16) return true;
    const ph = a.phone || (a.phone = makePhone()), q = h.hand.getWorldQuaternion(new THREE.Quaternion());
    const fy = h.f.clone().applyQuaternion(q), fp = h.p.clone().applyQuaternion(q);
    h.hand.getWorldPosition(ph.position).addScaledVector(fy, h.len * 0.58).addScaledVector(fp, 0.026).addScaledVector(new THREE.Vector3().crossVectors(fp, fy), 0.012);
    ph.quaternion.setFromRotationMatrix(_pm.makeBasis(_px.crossVectors(fy, fp), fy, fp));
    ph.visible = a.group.visible;
    ph.updateMatrixWorld(true);
    return true;
  }
  // `on`: the player on a call. Story characters follow their own anim
  function posePhone(a, dt, on = false) {
    const texting = !on && a.logical === 'text';
    const want = on || (a !== playerActor && (a.logical === 'phone' || a.logical === 'text')) ? 1 : 0;
    a.phoneW = (a.phoneW || 0) + (want - (a.phoneW || 0)) * Math.min(1, dt * 6);
    if (a.phone) a.phone.visible = false;
    if (a.phoneW < 0.02) return;
    const B = bonesOf(a);
    const head = a.head || (a.head = a.root.getObjectByName('Head'));
    if (!B.R_UpperArm || !B.R_Forearm || !B.R_Hand || !head) return;
    a.group.updateMatrixWorld(true);
    const h = a.heading, fwd = _f.set(Math.sin(h), 0, Math.cos(h)), right = _r.set(-Math.cos(h), 0, Math.sin(h));
    const S = B.R_UpperArm.getWorldPosition(new THREE.Vector3()), E0 = B.R_Forearm.getWorldPosition(new THREE.Vector3()), H0 = B.R_Hand.getWorldPosition(new THREE.Vector3());
    const L1 = S.distanceTo(E0), L2 = E0.distanceTo(H0);
    const H = head.getWorldPosition(new THREE.Vector3());
    const hold = a.ara && !texting ? earHold(a, head) : null;
    if (a === playerActor && hold && playerCallGrip(a, hold, a.phoneW)) return;
    // the wrist: below and just in front of the ear (the hand lies up the cheek), or texting, a forearm's length in front of the chest
    const T = texting ? H.clone().addScaledVector(fwd, 0.3).addScaledVector(right, 0.04).add(_e.set(0, -0.3, 0))
      : H.clone().addScaledVector(right, 0.125).addScaledVector(fwd, 0.035).add(_e.set(0, -0.145, 0)); // (at the jaw: any higher lifts the elbow to the shoulder and puts the hand over the forehead)
    if (hold) T.copy(hold.wrist);
    const pole = new THREE.Vector3(0, -1, 0).addScaledVector(right, texting ? 0.35 : hold ? 0.3 : 0.5).addScaledVector(fwd, texting ? -0.3 : hold ? 0.45 : 0.15);
    onTheWay(S, E0, H0, T, pole, fwd, a.phoneW);
    // the elbow: low by the ribs, a little forward and out, on the circle the two lengths allow
    const d = Math.min(S.distanceTo(T), L1 + L2 - 1e-3), dir = new THREE.Vector3().subVectors(T, S).normalize();
    const along = (L1 * L1 - L2 * L2 + d * d) / (2 * d), up = Math.sqrt(Math.max(0, L1 * L1 - along * along));
    pole.addScaledVector(dir, -pole.dot(dir)).normalize();
    const elbow = S.clone().addScaledVector(dir, along).addScaledVector(pole, up);
    pointBone(B.R_UpperArm, B.R_Forearm, elbow.sub(S).normalize(), 1);
    const E = B.R_Forearm.getWorldPosition(new THREE.Vector3());
    pointBone(B.R_Forearm, B.R_Hand, T.clone().sub(E).normalize(), 1);
    const mid = a.midFinger || (a.midFinger = a.root.getObjectByName('RightHandMiddle1') || a.root.getObjectByName('Bip01_R_Finger2'));
    const lie = texting ? fwd.clone().add(_e.set(0, 0.35, 0)).normalize() : _u.clone().addScaledVector(fwd, -0.3).addScaledVector(right, -0.12).normalize();
    if (mid) pointBone(B.R_Hand, mid, hold ? hold.lie : lie, a.phoneW);
    if (hold) { twistHand(a, B, a.phoneW, hold.thumb); faceHand(a, B, hold, a.phoneW); }
    else if (!texting) twistHand(a, B, a.phoneW, fwd.clone().negate());
    B.R_Hand.updateWorldMatrix(true, false);
    if (a.phoneW < 0.6) return;
    // the phone in the palm, screen to the face, top at the ear
    const ph = a.phone || (a.phone = makePhone());
    const hand = B.R_Hand.getWorldPosition(new THREE.Vector3());
    const handDir = mid ? mid.getWorldPosition(new THREE.Vector3()).sub(hand).normalize() : lie;
    ph.position.copy(hand).addScaledVector(handDir, 0.075);
    if (texting) ph.position.y += 0.025; else ph.position.addScaledVector(right, -0.028);
    if (texting) _pz.copy(_u); else _pz.copy(right).negate(); // the screen's side
    _py.copy(handDir).addScaledVector(_pz, -handDir.dot(_pz)).normalize();
    _px.crossVectors(_py, _pz);
    ph.quaternion.setFromRotationMatrix(_pm.makeBasis(_px, _py, _pz));
    if (hold) {
      ph.position.copy(hold.phone);
      _px.crossVectors(hold.y, hold.face);
      ph.quaternion.setFromRotationMatrix(_pm.makeBasis(_px, hold.y, hold.face));
    }
    ph.visible = a.group.visible;
    ph.updateMatrixWorld(true);
  }
  const smoothK = (k) => { k = Math.min(1, Math.max(0, k)); return k * k * (3 - 2 * k); };
  // how far the torso turns right for a weapon's stance (rad): the long guns bladed, the Uzi a little, the pistol square on
  const STANCE = { shotgun: 0.32, m4: 0.34, sniper: 0.34, rocket: 0.3, uzi: 0.12 };
  // (and while aiming, the upper body turns towards the aim over legs that go another way: up to 65 degrees, positive left)
  const stanceTwist = (gs, spec, a) => (STANCE[gs.shownId || gs.id] || 0) * (spec.twoHanded && gs.shownId !== 'uzi' ? 0.45 + 0.55 * gs.raise : gs.raise)
    - THREE.MathUtils.clamp(wrapPi((gs.ay ?? gs.yaw) - a.heading), -1.15, 1.15) * gs.raise;
  // Holding the weapon gs describes (the player's, or a hostile's): the model in the hand (a short draw when the weapon
  // changes: it rises from the hip and the arms come up), the arms solved to hold it, the muzzle for the flash and tracers.
  //  - the pistol: the right arm straight along the aim, the left hand coming under it when aimed; lowered, it hangs
  //    along the forearm
  //  - the long guns: held at the shoulder (stock in, muzzle along the aim) when aimed, across the chest muzzle down when
  //    not; both hands are solved to it (the right to the grip, the left to the fore-end)
  //  - fists: a punch is the arm solved out in front over the swing; aimed, both fists up
  const armBones = (a) => a.armBones || (a.armBones = ['Left', 'Right'].flatMap((S) => ['Shoulder', 'Arm', 'ForeArm', 'Hand'].map((n) => a.root.getObjectByName(S + n))).filter(Boolean));
  /** After the arm work of a frame (a gun hold, a reach, a scratch): while there is some, remember where the arms are; when
   * it stops all at once (the gun put away, a scratch cut short by moving off), they come from there over a quarter of a second */
  function easeArms(a, busy, dt) {
    const held = a.armHeld || (a.armHeld = new Map());
    if (busy) {
      for (const b of armBones(a)) (held.get(b) || held.set(b, b.quaternion.clone()).get(b)).copy(b.quaternion);
      a.armLetGo = 1;
      return;
    }
    if (!(a.armLetGo > 0)) return;
    a.armLetGo -= dt / 0.25;
    const k = smoothK(Math.max(0, a.armLetGo));
    for (const b of armBones(a)) {
      const q = held.get(b);
      if (!q) continue;
      const rec = layerRec(a, b);
      b.quaternion.slerp(q, k);
      rec.post = (rec.post || new THREE.Quaternion()).copy(b.quaternion);
    }
  }

  function poseGun(a, gs, dt) {
    hideGuns(gs);
    gs.t = (gs.t || 0) + dt;
    const fired = gs.kick >= 1; // (a shot this frame: setPlayerWeapon / setGunman set kick to 1)
    gs.kick = Math.max(0, gs.kick - dt * 7);
    gs.rl = 0;
    // how fast they go, eased: a lowered gun is carried higher on the run, free hands close to loose fists
    const ek = 1 - Math.exp(-dt * 6), sp = a.vs ?? a.loco?.s ?? 0;
    gs.runK = (gs.runK || 0) + (smoothK((sp - 2.2) / 2.5) - (gs.runK || 0)) * ek;
    a.fistK = gs.runK;
    if (!gs.armed || !WEAPON_BY_ID[gs.id]) { gs.raise = gs.raiseLin = 0; gs.shownId = null; gs.drawK = 0; relaxHands(a, a.fistK || 0); return; }
    // changing weapon: the gun in hand lowers (0.18 s), then the new one comes up (0.34 s): drawK is how far up the gun in hand is
    if (gs.shownId === null || !WEAPON_BY_ID[gs.shownId]) { gs.shownId = gs.id; gs.drawK = 0; }
    if (gs.shownId !== gs.id) { gs.drawK -= dt / 0.18; if (gs.drawK <= 0) { gs.drawK = 0; gs.shownId = gs.id; } }
    else gs.drawK = Math.min(1, gs.drawK + dt / 0.34);
    const spec = WEAPON_BY_ID[gs.shownId];
    const draw = smoothK(gs.drawK);
    // the raise: eased up over ~0.2 s (a little slower on the run) and down over ~0.3 s
    gs.raiseLin = THREE.MathUtils.clamp((gs.raiseLin || 0) + (gs.aiming ? dt / (gs.run > 0.5 ? 0.16 : 0.12) : -dt / 0.3), 0, 1);
    gs.raise = smoothK(gs.raiseLin);
    const B = bonesOf(a);
    if (!B.R_Hand || !B.R_Forearm || !B.R_UpperArm) return;
    // a reload: progress 0..1 (js/gameplay.js); e is how far the gun is in towards the chest, plateaued through the middle
    const rl = gs.reload > 0 ? gs.reload : 0, rlE = rl > 0 ? smoothK(Math.min(1, rl * 6, (1 - rl) * 6)) : 0;
    gs.rl = rlE;
    const fw = new THREE.Vector3(Math.sin(gs.yaw), 0, Math.cos(gs.yaw)), right = new THREE.Vector3(-Math.cos(gs.yaw), 0, Math.sin(gs.yaw));
    if (spec.melee) {
      const head = a.head || (a.head = a.root.getObjectByName('Head'));
      if (!head) return;
      const H = head.getWorldPosition(new THREE.Vector3());
      const guard = gs.raise > 0.3 || gs.punch > 0;
      // a jab (the lead, left hand: short, quick) and a cross (the rear, right hand: all the way out, the shoulders and hips turning into it)
      if (guard && !a.layerAct) for (const left of [false, true]) {
        const punching = gs.punch > 0 && left === gs.punchLeft, w = punching ? Math.sin(Math.PI * Math.min(1, gs.punch)) : 0;
        const reach = left ? 0.5 : 0.62;
        const T = H.clone().addScaledVector(fw, 0.26 + reach * w * 0.95).addScaledVector(right, (left ? 1 : -1) * (punching ? 0.03 : 0.15)).add(new THREE.Vector3(0, -0.3 - (punching ? 0.02 : 0.1), 0));
        reachArm(a, { x: T.x, y: T.y, z: T.z, left }, Math.max(0.75 * Math.max(gs.raise, 0.5), w));
      }
      relaxHands(a, guard ? 1 : 0.5); // (fists, loosely closed when not up)
      return;
    }
    const g = gunModel(gs, gs.shownId);
    holdGun(a, gs, spec, g, dt, { draw, rl, rlE, fired, rec: RECOIL[gs.shownId] || { rise: 0.1, back: 0.04 }, moving: smoothK(((a.vs ?? a.loco?.s) || 0) / 1.2), run: gs.runK || 0 });
  }

  // One arm reaching for a point in the world (a car's door handle, a driver's collar): the rig has no reaching clip, so
  // the arm is solved over whatever the clip does, two bones as for the phone, the elbow down and out to that side.
  // target: { x, y, z, left }
  function reachArm(a, target, w) {
    const B = bonesOf(a);
    const U = target.left ? B.L_UpperArm : B.R_UpperArm, F = target.left ? B.L_Forearm : B.R_Forearm, H = target.left ? B.L_Hand : B.R_Hand;
    if (!U || !F || !H) return;
    const h = a.heading, fwd = _f.set(Math.sin(h), 0, Math.cos(h)), side = _r.set(-Math.cos(h), 0, Math.sin(h));
    if (target.left) side.negate();
    const S = U.getWorldPosition(new THREE.Vector3()), E0 = F.getWorldPosition(new THREE.Vector3()), H0 = H.getWorldPosition(new THREE.Vector3());
    const L1 = S.distanceTo(E0), L2 = E0.distanceTo(H0);
    const T = new THREE.Vector3(target.x, target.y, target.z);
    const lift = target.out ? w : 0; // (a hand going to the mouth: the elbow comes up and out as it does)
    const pole = target.pole ? new THREE.Vector3().copy(target.pole) : new THREE.Vector3(0, -1 + 0.4 * lift, 0).addScaledVector(side, 0.6 + 0.4 * lift).addScaledVector(fwd, -0.2);
    onTheWay(S, E0, H0, T, pole, fwd, w);
    const d = Math.max(1e-3, Math.min(S.distanceTo(T), L1 + L2 - 1e-3)), dir = new THREE.Vector3().subVectors(T, S).normalize();
    const along = (L1 * L1 - L2 * L2 + d * d) / (2 * d), up = Math.sqrt(Math.max(0, L1 * L1 - along * along));
    pole.addScaledVector(dir, -pole.dot(dir)).normalize();
    const elbow = S.clone().addScaledVector(dir, along).addScaledVector(pole, up);
    pointBone(U, F, elbow.sub(S).normalize(), 1);
    const E = F.getWorldPosition(new THREE.Vector3());
    pointBone(F, H, T.sub(E).normalize(), 1);
  }

  // A short, infrequent idle fidget, layered on the current pose: scratch the side of the neck, then lower the hand.
  // Only uninterrupted free-roam standing counts towards the next scratch; any input or scene immediately cancels it.
  const SCRATCH_HAND = { thumb: [0.1, 0.25, 0.2], opp: 0.35, index: [0.25, 0.36, 0.25], middle: [0.34, 0.44, 0.3],
    ring: [0.55, 0.62, 0.35], pinky: [0.65, 0.72, 0.45] };
  function resetScratch(a) { if (a) { a.scratchT = 0; a.scratchWait = undefined; } }
  function idleScratch(a, dt, allowed) {
    if (!allowed) { resetScratch(a); return false; }
    a.scratchWait ??= 5 + Math.random() * 6;
    if (!a.scratchT) {
      a.scratchWait -= dt;
      if (a.scratchWait > 0) return false;
      a.scratchT = dt;
    } else a.scratchT += dt;
    const t = a.scratchT;
    if (t >= 1.95) { a.scratchT = 0; a.scratchWait = 18 + Math.random() * 16; return false; }
    const w = smoothK(Math.min(t / 0.5, (1.95 - t) / 0.55, 1));
    const head = skelOf(a).Head;
    if (!head || !handRig(a)?.R) return false;
    const fwd = new THREE.Vector3(Math.sin(a.heading), 0, Math.cos(a.heading));
    const right = new THREE.Vector3(-Math.cos(a.heading), 0, Math.sin(a.heading));
    const rub = (t > 0.46 && t < 1.42) ? 0.016 * Math.sin((t - 0.46) * Math.PI * 6) : 0;
    const at = head.getWorldPosition(new THREE.Vector3()).addScaledVector(right, 0.122)
      .addScaledVector(fwd, -0.065 + rub * 0.4).add(new THREE.Vector3(0, -0.065 + rub, 0));
    const fingers = new THREE.Vector3(0, 1, 0).addScaledVector(fwd, -0.25).normalize();
    const palm = right.clone().negate();
    const wrist = wristFor(a, 'R', at, fingers, palm, new THREE.Vector3(), 1.0, 0.023);
    const pole = new THREE.Vector3(0, -0.65, 0).addScaledVector(right, 0.8).addScaledVector(fwd, 0.1);
    reachArm(a, { x: wrist.x, y: wrist.y, z: wrist.z, pole }, w);
    orientHand(a, 'R', fingers, palm, w, 0.55);
    poseFingers(a, 'R', SCRATCH_HAND, w);
    return w > 0.01;
  }

  // Cosmetic contact for a real climb: reach towards the actual collider's top rather than waving above it.
  // Never changes controller movement; the ledge plant releases as the body rises beyond arm's reach.
  function climbHands(a, m) {
    if (!m || m.kind !== 'climb' || !Number.isFinite(m.front) || m.t > 0.58) return false;
    const rig = handRig(a);
    if (!rig) return false;
    const fwd = new THREE.Vector3(m.dx, 0, m.dz).normalize(), right = new THREE.Vector3(-m.dz, 0, m.dx).normalize();
    const palm = new THREE.Vector3(0, -1, 0);
    const base = new THREE.Vector3(m.x0 + m.dx * (m.front + 0.045), m.top + 0.026, m.z0 + m.dz * (m.front + 0.045));
    const phase = smoothK((m.t - 0.04) / 0.11) * (1 - smoothK((m.t - 0.31) / 0.24));
    let active = false;
    for (const [side, sign] of [['R', 1], ['L', -1]]) {
      const h = rig[side], target = base.clone().addScaledVector(right, sign * 0.23);
      const wrist = wristFor(a, side, target, fwd, palm, new THREE.Vector3(), 0.85, 0.015);
      const shoulder = h.upper.getWorldPosition(new THREE.Vector3()), elbow = h.fore.getWorldPosition(new THREE.Vector3());
      const palmAt = h.hand.getWorldPosition(new THREE.Vector3()), reach = shoulder.distanceTo(elbow) + elbow.distanceTo(palmAt);
      const w = phase * (1 - smoothK((shoulder.distanceTo(wrist) - reach + 0.015) / 0.17));
      if (w <= 0.01) continue;
      const pole = new THREE.Vector3(0, -0.6, 0).addScaledVector(right, sign * 0.6);
      reachArm(a, { x: wrist.x, y: wrist.y, z: wrist.z, left: side === 'L', pole }, w);
      orientHand(a, side, fwd, palm, w, 0.5);
      poseFingers(a, side, 'flat', w);
      active = true;
    }
    return active;
  }

  // ---------------------------------------------------------------------------------------------------------------
  // The player
  let playerActor = null, playerAction = null, playerHidden = false;
  // hands reaching for points while the player stands as usual (a street hand-over, js/street-talk.js): [{ x, y, z, w, left }] or null
  let playerReach = null;
  // getting into or out of a car: { x, y, z, heading, anim, timeScale, reach: { x, y, z, w, left } } or null
  let playerPose = null;
  let playerPhone = false; // on a call on foot (js/phone.js)
  let playerCargo = false, carriedDuffel = null;
  const cargoGrip = {};
  // A stage-owned cosmetic duffel. No pickup, inventory, reward or other game mechanics here.
  function carryDuffel(a) {
    const h = a.heading, fwd = new THREE.Vector3(Math.sin(h), 0, Math.cos(h));
    const left = new THREE.Vector3(Math.cos(h), 0, -Math.sin(h));
    const t = a.group.position.clone().addScaledVector(left, 0.36).addScaledVector(fwd, 0.04);
    t.y += 0.91 + 0.012 * Math.sin(clock * 3);
    reachArm(a, { x: t.x, y: t.y, z: t.z, left: true }, 0.92);
    orientHand(a, 'L', new THREE.Vector3(0, -1, 0), left.clone().negate(), 0.85);
    poseFingers(a, 'L', 'fist', 1);
    const grip = pinchOf(a, 'L', cargoGrip);
    if (!grip) return false;
    if (!carriedDuffel) { carriedDuffel = makeProp('duffel'); carriedDuffel.name = 'R4:CarriedDuffel'; }
    if (!carriedDuffel.parent) scene.add(carriedDuffel);
    carriedDuffel.position.copy(grip.at);
    carriedDuffel.rotation.set(0, a.heading + Math.PI / 2, 0.04 * Math.sin(clock * 3));
    carriedDuffel.visible = a.group.visible;
    return true;
  }
  /** What the player does while standing (a cut scene's listen, talk or nod; a cheer): null hands back to the gait */
  function setPlayerAction(name) {
    playerAction = name;
    if (name && ONCE.has(name) && playerActor) play(playerActor, name);
  }
  // An upper-body layer (a punch, a hit reaction): the clip's arm, shoulder, spine and head tracks played over the legs' locomotion. The
  // mixer averages by weight, so a layer weighted w/(1-w) takes the bones over by w (the locomotion's share is 1)
  function startLayer(a, key, seconds) {
    const act = action(a, `${key}_up`);
    if (!act) return false;
    if (a.layerAct && a.layerAct !== act) a.layerAct.stop();
    act.reset();
    act.enabled = true;
    act.timeScale = act.getClip().duration / seconds;
    act.setEffectiveWeight(0);
    act.play();
    a.layerAct = act;
    a.layerT = 0;
    a.layerDur = seconds;
    a.layerHit = key.startsWith('hit');
    return true;
  }
  function stepLayer(a, dt) {
    const act = a.layerAct;
    if (!act) return;
    a.layerT += dt;
    if (a.layerT >= a.layerDur) { act.stop(); a.layerAct = null; a.layerHit = false; return; }
    const k = THREE.MathUtils.clamp(Math.min(a.layerT / 0.07, (a.layerDur - a.layerT) / 0.16), 0, 0.97);
    act.enabled = true;
    act.weight = k / (1 - k);
  }
  // A leg solved on to a point, knee forward (the foot IK below)
  function legTo(a, left, T, fwd) {
    const U = a.root.getObjectByName(left ? 'LeftUpLeg' : 'RightUpLeg'), K = a.root.getObjectByName(left ? 'LeftLeg' : 'RightLeg'), F = a.root.getObjectByName(left ? 'LeftFoot' : 'RightFoot');
    if (!U || !K || !F) return;
    const S = U.getWorldPosition(new THREE.Vector3()), K0 = K.getWorldPosition(new THREE.Vector3()), F0 = F.getWorldPosition(new THREE.Vector3());
    const L1 = S.distanceTo(K0), L2 = K0.distanceTo(F0);
    const d = Math.max(1e-3, Math.min(S.distanceTo(T), L1 + L2 - 1e-3)), dir = new THREE.Vector3().subVectors(T, S).normalize();
    const along = (L1 * L1 - L2 * L2 + d * d) / (2 * d), up = Math.sqrt(Math.max(0, L1 * L1 - along * along));
    const pole = fwd.clone().addScaledVector(dir, -fwd.dot(dir)).normalize(); // knees forward over the bars
    const knee = S.clone().addScaledVector(dir, along).addScaledVector(pole, up);
    pointBone(U, K, knee.sub(S).normalize(), 1);
    const Kn = K.getWorldPosition(new THREE.Vector3());
    pointBone(K, F, T.clone().sub(Kn).normalize(), 1);
  }
  // Feet on the ground each one stands on (a kerb, a slope, a step), as the walking of the open-world browser games does:
  // the ground under each foot is read, the hips drop so the lower foot reaches its ground, and the other leg is solved
  // (two bones, knee forward) to lift its foot onto its own; the foot keeps the clip's angle. The steps are eased, so
  // stepping up a kerb is a blend over a tenth of a second, not a pop. w: 0..1 (0 in the air). ?nofootik turns it off
  const FOOT_IK = typeof location === 'undefined' || !/[?&]nofootik/.test(location.search);
  const _gf = new THREE.Vector3(), _gt = new THREE.Vector3(), _gq = new THREE.Quaternion(), _gp = new THREE.Quaternion();
  function groundFeet(a, dt, w = 1) {
    if (!FOOT_IK || !controllerManager || a.dead || a.fall > 0) return;
    const L = a.footL === undefined ? (a.footL = a.root.getObjectByName('LeftFoot') || null) : a.footL;
    const R = a.footR === undefined ? (a.footR = a.root.getObjectByName('RightFoot') || null) : a.footR;
    if (!L || !R) return;
    a.group.updateMatrixWorld(true);
    // (measured from the ground under the body's own centre, so a body placed a little off the ground stays as placed)
    const y0 = a.group.position.y, P = a.group.position;
    const ref = controllerManager.getGroundHeight(P.x, P.z, 'person', y0 + 0.4);
    if (!Number.isFinite(ref)) return;
    const d = [L, R].map((F) => {
      F.getWorldPosition(_gf);
      const g = controllerManager.getGroundHeight(_gf.x, _gf.z, 'person', ref + 0.4);
      return Number.isFinite(g) ? THREE.MathUtils.clamp(g - ref, -0.35, 0.35) * w : 0;
    });
    const k = dt > 0 ? Math.min(1, dt * 14) : 1;
    a.fdL = a.fdL === undefined ? d[0] : a.fdL + (d[0] - a.fdL) * k;
    a.fdR = a.fdR === undefined ? d[1] : a.fdR + (d[1] - a.fdR) * k;
    const drop = Math.min(0, a.fdL, a.fdR);
    if (drop < 0) { a.group.position.y += drop; a.group.updateMatrixWorld(true); }
    const fwd = _gt.set(Math.sin(a.heading), 0, Math.cos(a.heading)).clone();
    [[L, a.fdL, true], [R, a.fdR, false]].forEach(([F, dy, left]) => {
      const up = dy - drop;
      if (up < 0.004) return;
      F.getWorldPosition(_gf);
      F.getWorldQuaternion(_gq);
      // (recorded in the body layer's undo list: a bone the clip doesn't key would otherwise keep this frame's solve)
      const U = a.root.getObjectByName(left ? 'LeftUpLeg' : 'RightUpLeg'), K = a.root.getObjectByName(left ? 'LeftLeg' : 'RightLeg');
      if (!U || !K) return;
      const recs = [U, K, F].map((b) => [b, layerRec(a, b)]);
      legTo(a, left, _gf.clone().setY(_gf.y + up), fwd);
      F.parent.getWorldQuaternion(_gp);
      F.quaternion.copy(_gp.invert().multiply(_gq)); // (the foot keeps its world angle from the clip)
      F.updateWorldMatrix(false, true);
      for (const [b, rec] of recs) rec.post = (rec.post || new THREE.Quaternion()).copy(b.quaternion);
    });
  }
  // The player on their bike (cyclist mode): their own character, posed by js/bicycle-rider.js
  function rideBike(a, bike, dt) {
    play(a, has(a, 'idle') ? 'idle' : 'sit', 1, 0);
    tickActor(a, a.onBike ? dt : 1); // (the first frame: any fade finished, so the base pose is the standing one)
    a.onBike = true;
    a.heading = a.vh = bike.heading;
    poseBikeRider(a, bike, { pov: window.__city?.cameraSystem?.activePresetId === 'pov' });
    // the fingers closed round the grips (js/hand-poses.js; posePlayer lets go of them once off)
    if (!a.handPose?.R.pose) { setHand(a, 'right', 'wheel'); setHand(a, 'left', 'wheel'); a.barHands = true; }
    applyHands(a, dt);
    faceLife(a, dt, false);
    bike.castModel = true;
  }
  function posePlayer(dt) {
    if (carriedDuffel) carriedDuffel.visible = false;
    if (playerActor?.phone) playerActor.phone.visible = false; // (posePhone shows it again; a sequence, a seat or a car mid-call mustn't leave it hanging in the air)
    const p = controllerManager?.entities?.person;
    if (!p) return;
    if (playerActor?.phone) playerActor.phone.visible = false;
    if (!playerActor) {
      playerActor = makeActor(PLAYER, true);
      if (!playerActor) return;
      playerActor.cname = 'You';
    }
    if (playerSeat || playerPose || controllerManager.activeMode !== 'person') resetScratch(playerActor);
    if (playerSeat) {
      const a = playerActor, s = playerSeat;
      p.castModel = controllerManager.activeMode === 'person';
      play(a, has(a, playerSeatAnim) ? playerSeatAnim : has(a, 'sit') ? 'sit' : 'idle');
      place(a, s.x, s.y, s.z, s.heading, dt, false);
      tickActor(a, dt);
      convoLayer(a, dt, true);
      faceLife(a, dt);
      hands(a, dt);
      return;
    }
    if (playerPose && controllerManager.activeMode === 'person') {
      // getting into or out of a car (js/gameplay.js): drawn where the sequence says, not where the controller stands
      const a = playerActor, o = playerPose;
      p.castModel = true;
      a.still = 0;
      a.turnT = 0;
      a.lastHeading = p.heading; // (no turn clip kicks in from the jump back to the controller's heading afterwards)
      a.onceUntil = 0; // a wave or a cheer doesn't hold the sequence up
      a.fall = o.fall || 0; // (shot dead: down on their back)
      a.dead = o.anim === 'die' && has(a, 'die'); // (a death clip: they fall in it, along the ground, not tipped over as one piece)
      if (a.dead) a.fall = 0;
      if (o.speed != null) gait(a, o.speed, 'idle'); // (walked by a sequence: the gait at that speed, feet planted)
      else play(a, has(a, o.anim) ? o.anim : 'idle', o.timeScale || 1, o.fade ?? 0.3);
      // (the sequence may turn them at once; the body comes round over a few frames)
      a.poseH ??= a.heading;
      a.poseH += THREE.MathUtils.clamp(wrapPi(o.heading - a.poseH) * Math.min(1, dt * 20), -9 * dt, 9 * dt);
      a.vh = a.poseH;
      place(a, o.x, o.y, o.z, a.poseH, dt, false);
      // (o.hips: seated in a scene, the pose is where the hips go, as in setActor)
      if (o.hips) { a.group.position.add(a.hipOff ||= new THREE.Vector3()); a.hipsAt = (a.hipsAt || new THREE.Vector3()).set(o.x, o.y, o.z); } else { a.hipOff = null; a.hipsAt = null; }
      tickActor(a, dt);
      if (o.hips) seatHips(a);
      if (!o.mantle && !a.poseMantle) convoLayer(a, dt, true); // (in a filmed scene: they look at whoever speaks)
      if (o.mantle || a.poseMantle) bodyLayer(a, { mantle: o.mantle || null }); // (sliding over a bonnet; once more after it, to put the bones back)
      a.poseMantle = !!o.mantle;
      faceLife(a, dt);
      a.group.updateMatrixWorld(true);
      a.actReq = o.act || null;
      a.tilt = o.tilt || null;
      hands(a, dt, o.reach || null); // (one hand, or both)
      easeArms(a, [].concat(o.reach || []).some((r) => r.w > 0.5), dt);
      hideGuns(weapon); // (the gun is away while both hands are busy)
      return;
    }
    if (playerActor.hipsAt) { playerActor.hipsAt = null; playerActor.hipOff = null; }
    if (playerActor.barHands && controllerManager.activeMode !== 'cyclist') { playerActor.barHands = false; setHand(playerActor, 'right', null); setHand(playerActor, 'left', null); }
    playerActor.poseH = undefined;
    const bike = controllerManager.entities.cyclist;
    if (bike) bike.castModel = false;
    if (playerActor.onBike && controllerManager.activeMode !== 'cyclist') { releaseBikeRider(playerActor); playerActor.onBike = false; }
    if (controllerManager.activeMode === 'cyclist' && bike?.leanPivot && bike.bikeFrame) {
      rideBike(playerActor, bike, dt);
      p.castModel = false;
      hideGuns(weapon);
      return;
    }
    if (controllerManager.waterPose?.(playerActor, dt, { play, tickActor, faceLife, setHand, applyHands })) { // (swimming, or on a jetski: js/swim.js, js/jetski.js)
      resetScratch(playerActor);
      p.castModel = controllerManager.activeMode === 'person';
      hideGuns(weapon);
      return;
    }
    if (controllerManager.activeMode !== 'person') {
      // (out of sight: they start afresh when they're back, not fading from whatever they were doing before)
      const x = playerActor;
      if (x.cur) { x.mixer.stopAllAction(); x.cur = null; x.blend = null; x.loco = null; x.vs = 0; x.vhV = 0; x.vh = undefined; }
      playerActor.group.visible = false;
      p.castModel = false;
      hideGuns(weapon);
      return;
    }
    p.castModel = true; // controllers.js stops drawing its procedural stand-in
    const a = playerActor;
    a.fall = 0;
    a.dead = false;
    const sp = Math.abs(p.speed);
    a.still = sp < 0.1 ? a.still + dt : 0;
    // speed as the feet should see it: a quick ease (a start is a couple of strides, a stop a step), and its rate of change
    const prevVs = a.vs ?? sp;
    // (the controller's own speed now ramps with weight, so the gait follows it closely: a lag here would make the feet skate)
    a.vs = prevVs + (sp - prevVs) * Math.min(1, dt * 30);
    a.acc = (a.acc || 0) + (dt > 0 ? (a.vs - prevVs) / dt - (a.acc || 0) : 0) * Math.min(1, dt * 6);
    // in the air (a jump or a drop), and the landing
    const air = p.position.y - (p.perched ? Math.max(p.floorY ?? -1e9, controllerManager.getGroundHeight(p.position.x, p.position.z, 'person')) : controllerManager.getGroundHeight(p.position.x, p.position.z, 'person'));
    const airborne = air > 0.14 && !p.move; // (a vault or a climb has its own pose; on top of something is not the air)
    if (airborne) { a.fallV = Math.max(a.fallV || 0, -(p.verticalVel || 0)); if (!a.wasAir) a.legSide = Math.random() < 0.5 ? 1 : -1; }
    else if (a.wasAir) { a.land = Math.min(1, Math.max(0.3, (a.fallV || 0) / 7)); a.fallV = 0; }
    // the UAL jump: take-off while rising, the air loop, a landing crouch if you stop (running on, the procedural crouch is enough)
    const jumpClips = has(a, 'jump_start') && has(a, 'jump_air') && has(a, 'jump_land');
    if (jumpClips) {
      if (airborne) { a.airT = (a.airT || 0) + dt; a.landT = 0; }
      else {
        if (a.wasAir && a.land >= 0.35 && a.vs < 2.5) a.landT = 0.62;
        a.airT = 0;
        a.pastStart = false;
        a.landT = Math.max(0, (a.landT || 0) - dt);
      }
    }
    a.wasAir = airborne;
    a.land = Math.max(0, (a.land || 0) - dt * 3.4);
    a.landS = (a.landS || 0) + (a.land - (a.landS || 0)) * Math.min(1, dt * 18); // (the knees give over a few frames, not in one)
    a.airK = (a.airK || 0) + ((airborne ? 1 : 0) - (a.airK || 0)) * Math.min(1, dt * (airborne ? 16 : 10));
    // the body's heading: the controller swings it round at once; standing still it follows at a walking turn's pace, stepping
    // round (the turn clips) with the shoulders leading, not sliding round on the idle
    const standing = sp < 0.3 && !airborne;
    const loose = standing && !weapon.aiming && !playerAction && !(weapon.punch > 0);
    if (a.vh === undefined) a.vh = p.heading;
    const resid = wrapPi(p.heading - a.vh);
    const gunUp = weapon.armed && weapon.aiming && !p.move;
    const rate = loose ? 3.4 : gunUp ? 60 : 11; // (not standing free: the body catches up with the controller at once, in a tenth of a second; a gun up: with it)
    // Gun up and moving: the legs step the way they go while the chest stays on the aim. Going mostly forwards or mostly
    // backwards the hips turn into the direction; straight across they stay square and sidestep. Which of the three changes only
    // well past the diagonal (W+A held sits exactly on it, and would flicker between two clips every frame)
    let legWant = 0;
    if (gunUp && !standing && p._strafeX !== undefined) {
      const rel = wrapPi(Math.atan2(p._strafeX, p._strafeZ) - p.heading), r = Math.abs(rel), fast = a.vs > 2.6;
      const was = a.step || 'fwd', inF = fast ? 1.75 : 1.05, inB = fast ? 1.75 : 2.1, hyst = 0.17;
      a.step = r < inF + (was === 'fwd' ? hyst : -hyst) ? 'fwd' : r > inB + (was === 'back' ? -hyst : hyst) ? 'back' : was === 'fwd' || was === 'back' || was !== (rel > 0 ? 'strafe_left' : 'strafe_right') ? (rel > 0 ? 'strafe_left' : 'strafe_right') : was;
      legWant = a.step === 'fwd' ? THREE.MathUtils.clamp(rel, -1.05, 1.05) : a.step === 'back' ? THREE.MathUtils.clamp(wrapPi(rel - Math.PI), -0.8, 0.8) : 0;
    } else a.step = null;
    a.legOff = (a.legOff || 0) + (legWant - (a.legOff || 0)) * (1 - Math.exp(-dt * 11));
    if (gunUp) { a.vh += THREE.MathUtils.clamp(resid, -rate * dt, rate * dt); a.vhV = 0; } // (with the aim, no lag)
    else {
      // a turn gathers pace and settles, rather than starting and stopping dead like a turntable (only the body's look: the
      // controller's heading, the way they go, is unchanged)
      const want = THREE.MathUtils.clamp(resid * (loose ? 7 : 13), -(loose ? 5 : 10), loose ? 5 : 10);
      a.vhV = (a.vhV || 0) + (want - (a.vhV || 0)) * Math.min(1, dt * (loose ? 12 : 18));
      a.vh += a.vhV * dt;
    }
    a.lastHeading = p.heading;
    const turning = loose && Math.abs(resid) > 0.1 && has(a, 'turn_left');
    a.turnT = turning ? 0.2 : Math.max(0, a.turnT - dt);
    const dJ = a.jumpClips = jumpClips;
    if (p.move) play(a, 'idle', 1, 0.08);
    else if (p.stumble > 0 && has(a, 'roll')) play(a, 'roll', a.acts.roll ? Math.max(1, a.acts.roll.getClip().duration / 0.8) : 1.2, 0.06);
    else if (dJ && airborne && (a.airT > 0.12 || (p.verticalVel || 0) > 1.5)) { // (a few frames off the ground on a downhill run is not a jump)
      const rising = a.airT < 0.3 && (p.verticalVel || 0) > -1 && !a.pastStart;
      if (!rising) a.pastStart = true;
      if (rising) play(a, 'jump_start', a.acts.jump_start ? a.acts.jump_start.getClip().duration / 0.5 : 1.8, 0.06);
      else play(a, 'jump_air', 1, 0.15);
    } else if (dJ && a.landT > 0) play(a, 'jump_land', a.acts.jump_land ? a.acts.jump_land.getClip().duration / 0.62 : 1.9, 0.08);
    else if (playerPhone && standing && !weapon.aiming && !(weapon.punch > 0) && !playerHidden && !playerReach && !playerAction && (has(a, 'm_idle_talkingphone') || has(a, 'phone'))) play(a, has(a, 'm_idle_talkingphone') ? 'm_idle_talkingphone' : 'phone', 1, 0.45);
    else if (playerAction && standing) { const m = has(a, playerAction) ? playerAction : 'idle'; play(a, m, talkRate(m), 0.55); } // (a slow blend: a quick one takes the hands through the chest)
    else if (standing && weapon.armed && weapon.aiming && has(a, 'aim')) play(a, 'aim'); // the pistol stance (the arms then point it)
    else if (weapon.aiming && !standing && has(a, 'strafe_left') && p._strafeX !== undefined) {
      if (!a.step || a.step === 'fwd') gait(a, a.vs, 'idle');
      else play(a, a.step, THREE.MathUtils.clamp(Math.abs(a.vs) / (a.step === 'back' ? 1.05 : a.gaitSpeed.walk), 0.5, 2.8), 0.16);
    }
    else if (a.turnT > 0 && standing) play(a, resid > 0 ? 'turn_left' : 'turn_right', THREE.MathUtils.clamp(Math.abs(resid) * 3.4 / 1.62 + 0.4, 0.8, 2.2));
    else {
      if (!standing) playerAction = null;
      // standing a while, they look about, then wait
      gait(a, a.vs, a.still > 14 ? 'wait' : a.still > 5 ? 'look' : 'idle');
    }
    const ledge = p.move?.kind === 'climb' && Number.isFinite(p.move.front) && !weapon.armed;
    const leanOn = ledge ? 0.13 * Math.sin(Math.PI * Math.min(1, p.move.t / 0.66)) : 0;
    place(a, p.position.x + (ledge ? p.move.dx * leanOn : 0), p.position.y, p.position.z + (ledge ? p.move.dz * leanOn : 0), a.vh + a.legOff, dt, false);
    // a punch plays its clip on the upper body, over whatever the legs are doing
    const fistsOut = weapon.armed && WEAPON_BY_ID[weapon.id]?.melee;
    // standing a few seconds: they look about and shift a little (two slow waves that never quite repeat), eased in, gone as they move
    const idling = standing && !playerAction && !p.move && !weapon.aiming && !weapon.reload && !(weapon.raise > 0.1) && a.still > 3;
    a.lookK = (a.lookK || 0) + ((idling ? 1 : 0) - (a.lookK || 0)) * Math.min(1, dt * (idling ? 1.2 : 6));
    const look = a.lookK * (0.3 * Math.sin(clock * 0.47) + 0.14 * Math.sin(clock * 0.19 + 2)), shift = a.lookK * 0.035 * Math.sin(clock * 0.31 + 1);
    if (fistsOut && weapon.punch > 0 && !a.prevPunch) startLayer(a, weapon.punchLeft ? 'punch_jab' : 'punch_cross', 0.55);
    a.prevPunch = weapon.punch > 0;
    stepLayer(a, dt);
    tickActor(a, dt);
    faceLife(a, dt);
    // leaning into a turn: the heading's rate of turn at speed (left turns positive), eased
    const dh = a.prevHead === undefined || dt <= 0 ? 0 : wrapPi(p.heading - a.prevHead) / dt;
    a.prevHead = p.heading;
    a.yaw = (a.yaw || 0) + (THREE.MathUtils.clamp(dh, -6, 6) - (a.yaw || 0)) * Math.min(1, dt * 5);
    const bank = airborne ? 0 : THREE.MathUtils.clamp(a.yaw * 0.035 * THREE.MathUtils.clamp(a.vs / 5, 0, 1.6), -0.2, 0.2);
    // the body layer over the clip: the lean into a run, the aim's pitch through the spine, the recoil, a flinch, the jump
    const gs = weapon, spec = WEAPON_BY_ID[gs.id];
    gs.run = a.loco && a.loco.s > 2.4 ? 1 : 0;
    // The lean: the Ara clips carry their own (the UAL jog and sprint straightened to about 10 and 14 degrees by tools/ara/retarget_ual.py);
    // the CMU run stoops a little more than a jog should, so its share is eased back 8.5 degrees; the shoulders come forward a touch while
    // running (relaxed, not pinned back). Other bodies lean with the speed. Speeding up tips the body forward, slowing down back
    const L = a.loco, inGait = L && a.cur === a.acts.walk;
    const runW = inGait ? L.run + L.jog + L.sprint_ual : 0;
    const runLean = (a.acts.jog ? (inGait ? -0.15 * L.run : 0) : THREE.MathUtils.clamp((a.vs - 1.6) / 6, 0, 1) * 0.2)
      + THREE.MathUtils.clamp(a.acc * 0.012, -0.12, 0.14);
    const gun = gs.armed && spec && !spec.melee;
    const pitchUp = gun ? gs.pitch * gs.raise : 0;
    const rec = RECOIL[gs.id] || { torso: 0.05 };
    const blade = gun ? stanceTwist(gs, spec, a) : 0; // (a rifle's stance: the torso turned right, the left shoulder to the target)
    a.flinchK = Math.max(0, (a.flinchK || 0) - dt * 3.2);
    const fl = a.layerHit ? 0 : a.flinchK * a.flinchK * (a.flinchK > 0.7 ? 1 : 0.7); // (a hit clip, when there is one, does the flinch)
    const punchW = !a.layerAct && gs.armed && spec?.melee && gs.punch > 0 ? Math.sin(Math.PI * Math.min(1, gs.punch)) : 0;
    // Expressive character acting only: briefly glance down and draw the shoulders in
    // during the existing reload beat. No changes to the game action or its timing.
    const reloadLook = gun && gs.reload > 0 && !p.move && !airborne
      ? smoothK(Math.min(1, gs.reload * 5, (1 - gs.reload) * 5)) : 0;
    bodyLayer(a, {
      yaw: gun && gs.raise > 0.5 ? gs.yaw : undefined,
      fwd: runLean * (1 - 0.6 * gs.raise) - pitchUp * 0.55 - (gun ? (gs.recoil || 0) * rec.torso : 0) - fl * 0.3 + punchW * 0.08 + reloadLook * 0.12 + (turning ? 0 : 0),
      head: -pitchUp * 0.5 - fl * 0.35 + reloadLook * 0.45,
      twist: (turning ? THREE.MathUtils.clamp(resid * 0.4, -0.5, 0.5) : 0) - blade + (punchW ? (gs.punchLeft ? -1 : 1) * punchW * (gs.punchLeft ? 0.25 : 0.55) : 0) + fl * (a.flinchSide || 1) * 0.28 + shift,
      headTwist: (STANCE[gs.shownId] || 0) * gs.raise * 0.8 * (gun ? 1 : 0) + (gs.raise > 0.1 ? 0 : THREE.MathUtils.clamp(resid * 0.45, -0.55, 0.55)) + look, bank, protract: a.acts.jog ? runW * 0.15 * (1 - gs.raise) : 0, airK: p.move ? 0 : a.airK * (a.jumpClips ? 0.7 : 1), vy: p.verticalVel, mantle: p.move ? { kind: p.move.kind, t: p.move.t, over: p.move.over, ledge } : null, land: a.jumpClips && a.landT > 0 ? 0 : a.landS, crouch: a.landS * 0.1 + fl * 0.03 + (a.airK > 0.1 ? 0.03 * a.airK : 0)
    });
    groundFeet(a, dt, 1 - a.airK);
    convoLayer(a, dt, false);
    a.group.updateMatrixWorld(true);
    if (!p.move) clearArms(a, dt, playerPose?.anim === 'sit');
    poseGun(a, weapon, dt);
    earPhone(a, null);
    const climbingContact = !gs.armed && ledge && climbHands(a, p.move);
    if (playerReach) { a.group.updateMatrixWorld(true); for (const r of playerReach) if (r.w > 0.01) {
      const w = Math.min(1, r.w);
      if (r.gift && r.hand) { poseFingers(a, r.left ? 'L' : 'R', r.hand, w); reachWith(a, r, w, (t, k) => reachArm(a, t, k)); }
      else reachArm(a, r, w);
    } }
    const carrying = playerCargo && (!gs.armed || spec?.melee || !spec?.twoHanded) && !gs.aiming && !gs.reload && !gs.punch && !playerPhone && !playerHidden && !p.move && !playerAction && !playerReach && carryDuffel(a);
    const scratching = idleScratch(a, dt, !playerCargo && standing && sp < 0.1 && a.vs < 0.15 && a.still > 3 && !a.turnT && !playerAction && !playerReach
      && !playerHidden && !playerPhone && !(a.phoneW > 0.02) && !p.move && !p.stumble && !gs.armed && !gs.aiming
      && !(gs.punch > 0) && !a.layerAct && !(a.landT > 0) && !(a.flinchK > 0.01) && !convo);
    easeArms(a, carrying || climbingContact || scratching || !!playerReach?.some((r) => r.w > 0.5) || (gs.armed && !spec?.melee) || playerPhone, dt);
    posePhone(a, dt, playerPhone && !gs.aiming && !(gs.punch > 0) && !playerHidden && !p.move);
    if (a.phoneW > 0.02) hideGuns(weapon); // (the gun is put away for the call)
    if (playerHidden) { a.group.visible = false; if (a.phone) a.phone.visible = false; for (const g of Object.values(weapon.models)) g.visible = false; } // (seen from their own eyes)
  }
  // The player's arms kept out of their body (the captured clips are on a slimmer body): where an elbow, forearm or hand comes inside
  // an elliptical torso (half widths CLEAR.side and CLEAR.front) or a thigh, the upper arm is swung out by as much as it takes, eased
  // in and out so nothing pops. It runs before the gun hold and the reaches, which put the hands exactly where they belong.
  const CLEAR = { side: 0.215, front: 0.165, thigh: 0.12, rest: 0.045, max: 0.5 }; // m, m, m, rad (a touch of air under the arms), rad
  const _arma = new THREE.Vector3(), _armb = new THREE.Vector3(), _armc = new THREE.Vector3(), _armh = new THREE.Vector3(), _armu = new THREE.Vector3(),
    _arml = new THREE.Vector3(), _armf = new THREE.Vector3(), _armp = new THREE.Vector3(), _armq = new THREE.Vector3();
  function clearArms(a, dt, sitting) {
    const S = skelOf(a), B = bonesOf(a);
    if (!S.Hips || !S.Neck || !S.LeftArm || !S.RightArm) return;
    a.group.updateMatrixWorld(true);
    S.Hips.getWorldPosition(_armh); S.Neck.getWorldPosition(_armu).sub(_armh);
    const len = _armu.length(); _armu.normalize();
    S.LeftArm.getWorldPosition(_arml).sub(S.RightArm.getWorldPosition(_arma)).setY(0).normalize();
    _armf.crossVectors(_arml, _armu).normalize();
    const k = a.clear || (a.clear = { L: 0, R: 0 });
    for (const [side, sign, U, F, H] of [['L', 1, S.LeftArm, B.L_Forearm, B.L_Hand], ['R', -1, S.RightArm, B.R_Forearm, B.R_Hand]]) {
      if (!U || !F || !H) continue;
      U.getWorldPosition(_arma); F.getWorldPosition(_armb); H.getWorldPosition(_armc);
      let need = 0;
      for (let i = 0; i < 4; i++) { // elbow, mid forearm, wrist, knuckles
        if (i === 3) _armp.copy(_armc).sub(_armb).multiplyScalar(0.3).add(_armc); else _armp.copy(_armb).lerp(_armc, i / 2);
        const reach = Math.max(0.2, _armp.distanceTo(_arma));
        _armq.copy(_armp).sub(_armh);
        const t = Math.max(-0.08, Math.min(len * 0.8, _armq.dot(_armu)));
        _armq.addScaledVector(_armu, -t);
        const x = _armq.dot(_arml) * sign, z = _armq.dot(_armf), y = _armq.dot(_armu), q = 1 - (z / CLEAR.front) ** 2 - (y / 0.12) ** 2;
        if (q > 0) need = Math.max(need, (CLEAR.side * Math.sqrt(q) - x) / reach);
        if (sitting) continue; // (hands rest on the knees)
        for (const [hip, knee] of [[S.LeftUpLeg, S.LeftLeg], [S.RightUpLeg, S.RightLeg]]) {
          if (!hip || !knee) continue;
          hip.getWorldPosition(_armq); knee.getWorldPosition(_v0).sub(_armq);
          const tt = THREE.MathUtils.clamp(_v1.copy(_armp).sub(_armq).dot(_v0) / _v0.lengthSq(), 0, 1);
          if (tt > 0.15) need = Math.max(need, (CLEAR.thigh - _armp.distanceTo(_armq.addScaledVector(_v0, tt))) / reach);
        }
      }
      const want = Math.min(CLEAR.max, (sitting ? 0 : CLEAR.rest) + Math.max(0, need));
      k[side] += (want - k[side]) * (1 - Math.exp(-dt * (want > k[side] ? 16 : 6))); // (out quickly, back gently)
      swing(a, U, _armf, sign * k[side]);
    }
  }
  /** The player is hit: a flinch (the torso snaps back and round, the head jerks) over about 0.3 s */
  function flinch(side = 0) {
    if (!playerActor) return;
    playerActor.flinchK = 1;
    if (startLayer(playerActor, 'hit_chest', 0.45)) playerActor.layerHit = true;
    playerActor.flinchSide = side || (Math.random() < 0.5 ? 1 : -1);
  }

  // ---------------------------------------------------------------------------------------------------------------
  // Story characters at their jobs: on the phone while they wait, talking through the cut scene, facing the player
  const story = {};
  function setGiver(name, at = null, face = null, mood = null, dt = 0) {
    for (const [n, a] of Object.entries(story)) if (a && !a.seat && (n !== name || !at)) { a.group.visible = false; if (a.phone) a.phone.visible = false; }
    if (!name || !at) return;
    const id = STORY_CAST[name];
    if (!id) return;
    if (!templates.has(id)) { loadPerson(id); return; } // fetched the first time their job wants them
    if (!story[name]) {
      story[name] = makeActor(id, true);
      if (!story[name]) return;
    }
    const a = story[name];
    const heading = face ? Math.atan2(face.x - at.x, face.z - at.z) : a.heading;
    // waiting: on the phone until the player comes into view, then a wave, then impatient; in the cut scene, the mood
    // the story gives each line (talking or listening)
    const near = face && Math.hypot(face.x - at.x, face.z - at.z) < 28;
    if (mood && mood !== a.mood) a.onceUntil = 0; // a line of the story takes over from a wave at once
    a.mood = mood;
    a.cname = name;
    if (mood) { const m = has(a, mood) ? mood : mood.startsWith('talk') ? 'talk' : 'idle'; play(a, m, talkRate(m)); }
    else if (near && !a.waved && has(a, 'wave')) { a.waved = true; play(a, 'wave'); }
    else play(a, near ? (name === 'Kaz' ? 'angry_idle' : 'wait') : 'phone');
    if (!near) a.waved = false;
    place(a, at.x, at.y ?? 0, at.z, heading, dt || 0.016);
    tickActor(a, dt);
    convoLayer(a, dt, true);
    groundFeet(a, dt); // (after the conversation layer, which first undoes last frame's layers)
    faceLife(a, dt);
    posePhone(a, dt || 0.016);
    hands(a, dt || 0.016);
  }

  // Story characters sitting down (the café scene): at a seat { x, y, z, heading } playing a seated clip; null: gone
  function setSeated(name, seat, anim = 'sit') {
    const id = STORY_CAST[name];
    if (!id) return;
    if (!seat) { if (story[name]) { story[name].seat = null; story[name].group.visible = false; } return; }
    if (!story[name]) {
      story[name] = makeActor(id, true);
      if (!story[name]) return;
    }
    const a = story[name];
    a.seat = seat;
    a.cname = name;
    play(a, has(a, anim) ? anim : has(a, 'sit') ? 'sit' : 'idle');
    a.heading = seat.heading;
    place(a, seat.x, seat.y, seat.z, seat.heading, 0.016, false);
  }
  function animateSeated(dt) {
    for (const a of Object.values(story)) if (a && a.seat && a.group.visible) { tickActor(a, dt); convoLayer(a, dt, true); faceLife(a, dt); hands(a, dt); }
  }
  // Actors for a scene (the intro's shots): key → one person (by model id) standing at a pose playing a clip; null pose:
  // gone. Called every frame while wanted (a model still loading just appears a moment later)
  const extras = new Map();
  function setActor(key, id, pose, anim = 'idle') {
    let a = extras.get(key);
    if (!pose) { if (a) a.group.visible = false; return; }
    if (!templates.has(id)) { loadPerson(id); return; } // fetched the first time a scene wants them
    if (!a || a.id !== id) {
      if (a) a.group.visible = false;
      a = makeActor(id, true);
      if (!a) return;
      extras.set(key, a);
    }
    // pose.speed (m/s): a walker, stepping at the pace they really move and standing in `anim` once they arrive.
    // pose.ease (rad/s): the heading turns towards pose.heading at most that fast (and settles) instead of snapping
    a.cname = key.startsWith('cut_') ? key.slice(4) : null;
    const style = pose.speed > 0.15 && M2M_WALK[pose.walk] ? `m_walk_${pose.walk}` : null; // (their own way of walking)
    if (style && has(a, style)) play(a, style, THREE.MathUtils.clamp(pose.speed / M2M_WALK[pose.walk], 0.6, 1.6));
    else if (pose.speed !== undefined) gait(a, pose.speed, anim); else play(a, anim, pose.rate || talkRate(anim)); // (a mood they've no clip for plays the idle, but stays their mood: the phone comes out for 'phone')
    // pose.fall (0..1): tipped over backwards as the crowd's dead go down (a carjacked driver dragged out lands on
    // their back; 0 stands them up again)
    a.fall = pose.fall || 0;
    a.actReq = pose.act || null;
    a.reach = pose.reach?.length ? pose.reach : null; // arms reaching for points (a carjack's grab, hands thrown up): after the mixer, in tick()
    if (pose.ease && a.group.visible) {
      const dt = Math.min(0.1, Math.max(0, clock - (a.poseT ?? clock)));
      const d = Math.atan2(Math.sin(pose.heading - a.heading), Math.cos(pose.heading - a.heading));
      a.heading += THREE.MathUtils.clamp(d * Math.min(1, dt * 8), -pose.ease * dt, pose.ease * dt);
    } else a.heading = pose.heading;
    a.poseT = clock;
    place(a, pose.x, pose.y ?? 0, pose.z, a.heading, 0.016, false);
    // pose.hips: x, y, z is where the hips go (a car's seat), not the feet: tick() puts them there once the clip has moved them
    if (pose.hips) a.group.position.add(a.hipOff || (a.hipOff = new THREE.Vector3())); else a.hipOff = null;
    a.hipsAt = pose.hips ? (a.hipsAt || new THREE.Vector3()).set(pose.x, pose.y, pose.z) : null;
    a.upright = pose.upright; // (rad: see sitUp)
    a.tilt = pose.tilt || null; // (see tiltHead)
  }
  /** A head tilt over everything else, { roll (rad, over to their right), yaw (rad, a glance to their left), shrug (rad, the right shoulder
   *  up), phone: 'right' | 'left' (flat along that cheek) }: from pose.tilt (a phone wedged at the shoulder), or a reach with `phone`
   *  (js/story/rat-kit.js onEar: a phone held to the ear) */
  const _tf = new THREE.Vector3(), _tu = new THREE.Vector3(0, 1, 0), _tl = new THREE.Vector3(), _tq1 = new THREE.Quaternion();
  function tiltHead(a, t) {
    earPhone(a, t?.phone);
    const S = t && skelOf(a);
    if (!t || !a.group.visible || !S.Neck || !S.Head) return;
    a.group.updateMatrixWorld(true);
    _tf.set(Math.sin(a.heading), 0, Math.cos(a.heading));
    if (t.level) { // (the head held upright, whatever the clip and the looking about leave it at)
      const up = _tl.set(0, 1, 0).applyQuaternion(S.Head.getWorldQuaternion(_tq1)), off = -Math.atan2(up.x * -_tf.z + up.z * _tf.x, up.y);
      turnBone(S.Neck, _tf, off * 0.45); turnBone(S.Head, _tf, off * 0.55);
    }
    turnBone(S.Neck, _tu, (t.yaw || 0) * 0.45); turnBone(S.Head, _tu, (t.yaw || 0) * 0.55);
    turnBone(S.Neck, _tf, (t.roll || 0) * 0.45); turnBone(S.Head, _tf, (t.roll || 0) * 0.55);
    if (t.shrug && S.RightShoulder) turnBone(S.RightShoulder, _tf, -t.shrug);
  }
  /** The phone at the ear: a child of the head bone, so it lies along the cheek wherever the head goes (its back showing) */
  let phoneMesh = null;
  function earPhone(a, side) {
    const had = a.ear;
    if (had) had.visible = false;
    if (!side) return;
    if (had && had.userData.side === side) { had.visible = true; return; }
    had?.removeFromParent();
    // (measured on the untouched template: the skin's own bone matrices are in another space on the Rocketbox people)
    const tpl = templates.get(a.id), ref = tpl?.getObjectByName('Head') || tpl?.getObjectByName('Bip01_Head'), head = ref && a.root.getObjectByName(ref.name);
    if (!head) return;
    tpl.updateMatrixWorld(true);
    const rest = tpl.matrixWorld.clone().invert().multiply(ref.matrixWorld), at = new THREE.Vector3().setFromMatrixPosition(rest), s = side === 'left' ? 1 : -1;
    if (!phoneMesh) {
      phoneMesh = new THREE.Group();
      phoneMesh.add(new THREE.Mesh(new THREE.BoxGeometry(0.068, 0.14, 0.01), new THREE.MeshStandardNodeMaterial({ color: 0x2b2f36, roughness: 0.35, metalness: 0.4 })));
      const screen = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.126, 0.002), new THREE.MeshBasicNodeMaterial({ color: 0x16222e }));
      screen.position.z = -0.006; // (towards the cheek: what shows is the back)
      phoneMesh.add(screen);
    }
    // where it sits on the person as modelled (facing +z, their right is -x), then carried into the head bone's own frame: the
    // top at the ear, the lower end forward by the mouth
    const put = new THREE.Matrix4().compose(new THREE.Vector3(at.x + s * 0.086, at.y + 0.012, at.z + 0.05),
      new THREE.Quaternion().setFromEuler(new THREE.Euler(-0.7, s * 1.4, 0, 'YXZ')), new THREE.Vector3(1, 1, 1));
    const phone = phoneMesh.clone();
    phone.userData.side = side;
    rest.invert().multiply(put).decompose(phone.position, phone.quaternion, phone.scale);
    head.add(phone);
    a.ear = phone;
  }
  /** Someone in a car seat sits back in it: the captured sitting clips rock up to 28 cm forward over the knees. The torso is brought
   *  to a.upright (rad forward of straight up) with a little of the clip's sway left, the neck and head turned back so the look stays */
  function sitUp(a) {
    if (a.upright == null || !a.group.visible) return;
    const S = skelOf(a), hip = a.root.getObjectByName('Hips') || a.root.getObjectByName('Bip01_Pelvis');
    if (!S?.Spine || !S.Neck || !hip) return;
    a.group.updateMatrixWorld(true);
    const d = S.Neck.getWorldPosition(new THREE.Vector3()).sub(hip.getWorldPosition(new THREE.Vector3())), h = a.heading;
    const now = Math.atan2(d.x * Math.sin(h) + d.z * Math.cos(h), d.y), turn = (a.upright - now) * 0.88, L = new THREE.Vector3(Math.cos(h), 0, -Math.sin(h));
    swing(a, S.Spine, L, turn * 0.5); swing(a, S.Spine1, L, turn * 0.3); swing(a, S.Spine2, L, turn * 0.2);
    swing(a, S.Neck, L, -turn * 0.45); swing(a, S.Head, L, -turn * 0.4);
  }
  /** Before the arms are solved: moved after them, the hands left the wheel and what they held for a frame */
  function seatHips(a) {
    const H = a.hipsAt && (a.hipBone ||= a.root.getObjectByName('Hips') || a.root.getObjectByName('Bip01_Pelvis'));
    if (!H) return;
    a.group.updateMatrixWorld(true);
    H.getWorldPosition(_a).sub(a.hipsAt);
    a.group.position.sub(_a); a.hipOff.sub(_a);
    a.group.updateMatrixWorld(true);
  }
  // An armed hostile (js/combat.js), drawn each frame while wanted: key → one person (model id), o = { x, y, z, heading,
  // speed, weapon, armed, aiming, yaw, pitch, dead, fire, dt }; null: gone. Returns { muzzle } once the model is in (null
  // before: they don't shoot until they can be seen)
  const gunmen = new Map();
  function setGunman(key, id, o) {
    let a = gunmen.get(key);
    if (!o) { if (a) { a.group.visible = false; hideGuns(a.gs); } return null; }
    if (!templates.has(id)) { loadPerson(id); return null; }
    if (!a || a.id !== id) {
      if (a) { a.group.visible = false; hideGuns(a.gs); }
      a = makeActor(id, LEVEL.shadows);
      if (!a) return null;
      a.gs = newGunState();
      gunmen.set(key, a);
    }
    let dt = o.dt || 0.016;
    // animation LOD: a gunman well away from the player is posed one frame in three (with all three frames' time)
    const pp = controllerManager?.entities?.person?.position;
    const far = pp && Math.hypot(pp.x - o.x, pp.z - o.z) > 45;
    a.lodN = (a.lodN || 0) + 1;
    a.lodDt = (a.lodDt || 0) + dt;
    if (far && !o.dead && a.group.visible && a.lodN % 3 !== 0) {
      a.group.position.set(o.x, o.y, o.z);
      if (o.fire) a.gs.kick = 1;
      return { muzzle: a.gs.muzzleValid ? a.gs.muzzle : null, held: Object.entries(a.gs.models).find(([, g]) => g.visible)?.[0] || null };
    }
    dt = a.lodDt;
    a.lodDt = 0;
    if (o.dead) {
      if (has(a, 'die')) { a.dead = true; a.fall = 0; play(a, 'die', 1, 0.12); }
      else { a.dead = false; a.fall = Math.min(1, a.fall + dt / 0.55); if (a.cur) a.cur.timeScale = Math.max(0, 1 - a.fall * 2); }
    } else {
      a.fall = 0;
      a.dead = false;
      if (o.step && o.speed > 0.3 && has(a, o.step)) play(a, o.step, THREE.MathUtils.clamp(o.speed / (o.step === 'back' ? 1.05 : a.gaitSpeed?.walk || 1.4), 0.5, 2.8), 0.16); // (sideways or backwards, facing the aim)
      else if (o.speed > 0.3) gait(a, o.speed);
      else if (o.aiming && has(a, 'aim')) play(a, 'aim');
      // On-foot police keep their normal idle pose until a scene calls for another stance. The prop
      // is still placed by the existing renderer; this only stops the unused hand floating by the waist.
      else if (o.armed && !o.officer && has(a, 'ready')) play(a, 'ready');
      else play(a, 'idle');
    }
    place(a, o.x, o.y, o.z, o.dead ? a.heading : o.heading, dt, a.group.visible);
    tickActor(a, dt);
    if (o.vest) dressBikie(a);
    if (o.officer) dressOfficer(a);
    if (o.swat) dressSwat(a);
    if (o.tint && !a.tinted) tintBody(a, o.tint);
    faceLife(a, dt, false);
    a.vs = o.speed || 0;
    const gs = a.gs;
    gs.id = o.weapon; gs.armed = !!o.armed && !o.dead; gs.aiming = !!o.aiming; gs.yaw = o.yaw ?? o.heading; gs.pitch = o.pitch || 0;
    if (o.fire) gs.kick = 1;
    // a hit: the torso snaps back and round for a third of a second
    if (o.hurt && !a.wasHurt) { a.flinchK = 1; a.flinchSide = Math.random() < 0.5 ? 1 : -1; }
    a.wasHurt = !!o.hurt;
    a.flinchK = Math.max(0, (a.flinchK || 0) - dt * 3.2);
    const spec = WEAPON_BY_ID[gs.id];
    if (!o.dead) {
      const rec = RECOIL[gs.id] || { torso: 0.05 }, kk = gs.recoil || 0, blade = gs.armed && spec && !spec.melee ? stanceTwist(gs, spec, a) : 0, pitchUp = gs.armed && spec && !spec.melee ? gs.pitch * (gs.aiming ? 1 : 0) : 0;
      const fl = a.flinchK * a.flinchK;
      bodyLayer(a, { fwd: -pitchUp * 0.55 - kk * rec.torso - fl * 0.3, head: -pitchUp * 0.5 - fl * 0.35, twist: fl * (a.flinchSide || 1) * 0.28 - blade, headTwist: (STANCE[gs.shownId] || 0) * gs.raise * 0.8, crouch: fl * 0.03 });
    }
    a.group.updateMatrixWorld(true);
    poseGun(a, gs, dt);
    // Cosmetic free-hand animation for the officer's character: a relaxed hand at rest, a naturally
    // curling hand as the officer runs. Do not change the held prop, other characters, or game logic.
    if (o.officer && !o.dead && !o.aiming && (o.weapon === 'pistol' || !o.armed)) {
      poseFingers(a, 'L', 'relaxed', 1);
      poseFingers(a, 'L', 'fist', smoothK((a.vs - 0.6) / 2.8) * 0.48);
    }
    return { muzzle: gs.muzzleValid ? gs.muzzle : null, held: Object.entries(gs.models).find(([, g]) => g.visible)?.[0] || null };
  }
  // A darker outfit (the rival's gunman, js/rival.js): this one's body material (clothes and hands; the head keeps its own)
  // multiplied by `tint`, so a suit reads as black and the hands as gloved
  function tintBody(a, tint) {
    a.tinted = true;
    a.root.traverse((o) => {
      if (!o.isMesh || !o.material || !/body/i.test(o.material.name || '')) return;
      o.material = o.material.clone();
      o.material.color.multiply(new THREE.Color(tint));
    });
  }
  // A bikie's vest: a black block round the chest with a patch on the back, carried by the spine bone (bikies ride and fight in it)
  const vestMat = new THREE.MeshStandardNodeMaterial({ color: 0x0e0e10, roughness: 0.8, metalness: 0.1 });
  const patchMat = new THREE.MeshStandardNodeMaterial({ color: 0xb02020, roughness: 0.7, metalness: 0 });
  function dressBikie(a) {
    if (a.vested) return;
    a.vested = true;
    const sp = a.root.getObjectByName('Bip01_Spine1') || a.root.getObjectByName('Spine1') || a.root.getObjectByName('Bip01_Spine');
    if (!sp) return;
    a.group.updateMatrixWorld(true);
    const wq = sp.getWorldQuaternion(new THREE.Quaternion()), gq = a.group.getWorldQuaternion(new THREE.Quaternion());
    const ws = sp.getWorldScale(new THREE.Vector3());
    const rel = wq.clone().invert().multiply(gq); // bone space -> the group's axes
    const wp = sp.getWorldPosition(new THREE.Vector3());
    const box = new THREE.Mesh(new THREE.BoxGeometry(0.4, 0.36, 0.25), vestMat);
    box.position.copy(sp.worldToLocal(wp.clone()));
    box.quaternion.copy(rel);
    box.scale.set(1 / ws.x, 1 / ws.y, 1 / ws.z);
    const patch = new THREE.Mesh(new THREE.PlaneGeometry(0.2, 0.2), patchMat);
    patch.position.set(0, 0.02, -0.128);
    patch.rotation.y = Math.PI;
    box.add(patch);
    sp.add(box);
  }
  // ---- A police officer's cap and duty belt (js/police.js; combat.js passes `officer`) -------------------------------------
  // A navy cap with a blue and white chequer band and a peak on the head bone, a belt with a holster on the hips bone. Meshes
  // ride in a holder whose axes are the person's own (x right, y up, z forward, in metres), whatever the bone's rest pose.
  let chequerTex = null;
  function boneHolder(a, bone) {
    a.group.updateMatrixWorld(true);
    const wq = bone.getWorldQuaternion(new THREE.Quaternion()), gq = a.group.getWorldQuaternion(new THREE.Quaternion());
    const ws = bone.getWorldScale(new THREE.Vector3());
    const holder = new THREE.Group();
    holder.quaternion.copy(wq.invert().multiply(gq));
    holder.scale.set(1 / ws.x, 1 / ws.y, 1 / ws.z);
    bone.add(holder);
    return holder;
  }
  // how far the top of the head (hair included) is above the head bone, in the bind pose (metres; Ara bodies are in metres)
  function headTop(a, head) {
    let top = -Infinity, headY = null;
    const m = new THREE.Matrix4();
    a.root.traverse((o) => {
      if (!o.isSkinnedMesh) return;
      if (!o.geometry.boundingBox) o.geometry.computeBoundingBox();
      top = Math.max(top, o.geometry.boundingBox.max.y);
      const i = o.skeleton.bones.indexOf(head);
      if (i >= 0 && headY === null) headY = m.copy(o.skeleton.boneInverses[i]).invert().elements[13];
    });
    const d = headY === null ? NaN : top - headY;
    return d > 0.08 && d < 0.35 ? d : 0.2175;
  }
  function dressOfficer(a) {
    if (a.uniformed) return;
    a.uniformed = true;
    const head = a.root.getObjectByName('Head'), hips = a.root.getObjectByName('Hips') || a.root.getObjectByName('Bip01_Pelvis');
    if (!chequerTex) {
      const c = document.createElement('canvas');
      c.width = 16; c.height = 4;
      const x = c.getContext('2d');
      for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) { x.fillStyle = (i + j) % 2 ? '#f4f6f8' : '#10326e'; x.fillRect(i * 4, j, 4, 1); }
      chequerTex = new THREE.CanvasTexture(c);
      chequerTex.wrapS = chequerTex.wrapT = THREE.RepeatWrapping;
      chequerTex.magFilter = chequerTex.minFilter = THREE.NearestFilter;
      chequerTex.repeat.set(6, 1);
      chequerTex.colorSpace = THREE.SRGBColorSpace;
    }
    const navy = new THREE.MeshStandardNodeMaterial({ color: 0x0d1a33, roughness: 0.8, metalness: 0 });
    const band = new THREE.MeshStandardNodeMaterial({ map: chequerTex, roughness: 0.7, metalness: 0 });
    const black = new THREE.MeshStandardNodeMaterial({ color: 0x0a0a0c, roughness: 0.6, metalness: 0.2 });
    if (head) {
      const h = boneHolder(a, head);
      // the cap sits on this body's own head: the crown's top 2 cm over the top of the head (hair included, from the bind
      // pose), not at a fixed height that left it floating over the Ara heads
      const y = a.ara ? headTop(a, head) - 0.0175 : 0.2;
      const crown = new THREE.Mesh(new THREE.CylinderGeometry(0.108, 0.098, 0.075, 20), navy);
      crown.position.set(0, y, 0.02);
      const ring = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.1, 0.035, 20, 1, true), band);
      ring.position.set(0, y - 0.038, 0.02);
      const peak = new THREE.Mesh(new THREE.BoxGeometry(0.17, 0.008, 0.075), black);
      peak.position.set(0, y - 0.045, 0.125);
      peak.rotation.x = 0.15;
      h.add(crown, ring, peak);
    }
    if (hips) {
      const h = boneHolder(a, hips);
      const belt = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.055, 0.25), black);
      belt.position.set(0, 0.12, 0);
      const holster = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.16, 0.09), black);
      holster.position.set(0.2, 0.04, 0.0);
      h.add(belt, holster);
    }
  }
  // ---- SWAT (js/swat.js): black fatigues, a helmet, a plate vest with POLICE front and back ----------------------------
  let swatKit = null;
  function swatParts() {
    const c = document.createElement('canvas');
    c.width = 128; c.height = 40;
    const x = c.getContext('2d');
    x.fillStyle = '#0d0e10'; x.fillRect(0, 0, 128, 40);
    x.strokeStyle = '#f4f6f8'; x.lineWidth = 3; x.strokeRect(2, 2, 124, 36);
    x.fillStyle = '#f4f6f8'; x.font = 'bold 30px sans-serif'; x.textAlign = 'center'; x.textBaseline = 'middle'; x.fillText('POLICE', 64, 22, 114);
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    const std = (color, roughness, metalness = 0) => new THREE.MeshStandardNodeMaterial({ color, roughness, metalness });
    return {
      cloth: std(0x0b0c0e, 0.92), // (fatigues: in place of the sergeant's shirt and blue trousers)
      boots: std(0x050505, 0.55),
      black: std(0x0c0d0f, 0.45, 0.3), // (the helmet)
      vest: std(0x2b3038, 0.75, 0.1), // (a shade lighter than the fatigues, so it reads)
      sign: new THREE.MeshBasicNodeMaterial({ map: t }),
      dome: new THREE.SphereGeometry(0.15, 14, 7, 0, Math.PI * 2, 0, Math.PI * 0.54),
      nape: new THREE.SphereGeometry(0.149, 10, 3, Math.PI * 0.9, Math.PI * 1.2, Math.PI * 0.52, Math.PI * 0.22), // (down over the ears and neck)
      goggles: new THREE.BoxGeometry(0.17, 0.045, 0.04),
      body: new THREE.BoxGeometry(0.37, 0.37, 0.29),
      backPlate: new THREE.BoxGeometry(0.36, 0.22, 0.07),
      pouch: new THREE.BoxGeometry(0.09, 0.1, 0.05),
      plate: new THREE.PlaneGeometry(0.36, 0.115)
    };
  }
  function dressSwat(a) {
    if (a.swatted) return;
    a.swatted = true;
    swatKit ||= swatParts();
    a.root.traverse((o) => {
      const n = o.isMesh && o.material?.name;
      if (!n) return;
      if (/outfit|body/i.test(n)) o.material = swatKit.cloth;
      else if (/shoe/i.test(n)) o.material = swatKit.boots;
      else if (/^hair/i.test(n)) o.visible = false; // (under the helmet)
    });
    const head = a.root.getObjectByName('Head'), spine = a.root.getObjectByName('Bip01_Spine1') || a.root.getObjectByName('Spine1') || a.root.getObjectByName('Spine');
    const piece = (parent, geo, mat, x, y, z) => { const m = new THREE.Mesh(geo, mat); m.position.set(x, y, z); parent.add(m); return m; };
    if (head) {
      const h = boneHolder(a, head), y = (a.ara ? headTop(a, head) : 0.2175) - 0.115;
      piece(h, swatKit.dome, swatKit.black, 0, y, 0.008);
      piece(h, swatKit.nape, swatKit.black, 0, y, 0.008);
      piece(h, swatKit.goggles, swatKit.vest, 0, y + 0.045, 0.14); // (pushed up on the front of the helmet)
    }
    if (spine) {
      const h = boneHolder(a, spine), z = 0.05; // (the spine bone runs near the back: the chest is mostly in front of it)
      piece(h, swatKit.body, swatKit.vest, 0, 0.04, z);
      piece(h, swatKit.backPlate, swatKit.vest, 0, 0.12, -0.11);
      piece(h, swatKit.plate, swatKit.sign, 0, 0.12, z + 0.147);
      piece(h, swatKit.plate, swatKit.sign, 0, 0.12, -0.147).rotation.y = Math.PI;
      for (const x of [-0.11, 0, 0.11]) piece(h, swatKit.pouch, swatKit.black, x, -0.07, z + 0.155);
    }
  }
  // A rider seated on a motorbike (js/bikies.js), drawn each frame: key → one person (model id), o = { parent (the bike's
  // THREE group: the rider is carried in it), seat { y, z } (where the hips go, in the bike's space), grips [left, right] (Object3Ds on the bars), dt, plain (true: no bikie vest) }; null: gone. The seated clip with both hands solved onto the bars, a torso lean from
  // the bike. Returns false until the model is in.
  const riders = new Map();
  function setRider(key, id, o) {
    let a = riders.get(key);
    if (!o) { if (a) { a.group.visible = false; if (a.group.parent) a.group.parent.remove(a.group); } return true; }
    if (!templates.has(id)) { loadPerson(id); return false; }
    if (!a || a.id !== id) {
      if (a) a.group.visible = false;
      a = makeActor(id, LEVEL.shadows);
      if (!a) return false;
      riders.set(key, a);
    }
    const dt = o.dt || 0.016;
    if (a.group.parent !== o.parent) o.parent.add(a.group);
    play(a, has(a, 'sit') ? 'sit' : 'idle');
    tickActor(a, dt);
    a.group.rotation.set(0, 0, 0);
    if (!o.plain) dressBikie(a); // (o.plain: no bikie vest, for cyclists and delivery riders)
    a.group.scale.setScalar(1);
    a.group.position.set(0, 0, 0);
    a.group.visible = true;
    a.group.updateMatrixWorld(true);
    // the hips' height above the person's feet, measured once from the seated clip, then the person set so they land on the seat
    const hips = a.hipsBone || (a.hipsBone = a.root.getObjectByName('Bip01_Pelvis') || a.root.getObjectByName('Bip01') || a.root.getObjectByName('Hips'));
    if (hips && a.hipH === undefined) { const p = hips.getWorldPosition(new THREE.Vector3()); a.group.worldToLocal(p); a.hipH = p.y; a.hipZ = p.z; }
    a.group.position.set(o.seat.x || 0, o.seat.y - (a.hipH || 0.5), o.seat.z - (a.hipZ || 0));
    a.heading = 0;
    o.parent.updateMatrixWorld(true);
    a.group.updateMatrixWorld(true);
    const head = o.parent.getWorldDirection(_f.set(0, 0, 1)); // the bike's forward, for the arms' elbows
    a.heading = Math.atan2(head.x, head.z);
    if (o.inCar) { // sat back in a low car, shins and feet put away (they'd come out through its floor)
      a.shins ||= (() => { const l = []; a.root.traverse((b) => { if (b.isBone && /(Calf|(Left|Right)Leg)$/.test(b.name)) l.push(b); }); return l; })();
      for (const b of a.shins) b.scale.setScalar(0.001);
      a.upright = 0.05; sitUp(a);
      if (hips) { const p = hips.getWorldPosition(new THREE.Vector3()); o.parent.worldToLocal(p); a.group.position.x += (o.seat.x || 0) - p.x; a.group.position.y += o.seat.y - p.y; a.group.position.z += o.seat.z - p.z; }
      a.group.updateMatrixWorld(true);
    }
    if (!o.inCar && a.shins) { for (const b of a.shins) b.scale.setScalar(1); a.upright = null; }
    if (o.headSeat) {
      const H = a.root.getObjectByName('Head');
      if (H) {
        a.cabinHeadTop ??= headTop(a, H);
        const p = H.getWorldPosition(new THREE.Vector3());
        p.addScaledVector(new THREE.Vector3(0, 1, 0).applyQuaternion(H.getWorldQuaternion(new THREE.Quaternion())), a.cabinHeadTop * 0.46);
        o.parent.worldToLocal(p);
        a.group.position.add(new THREE.Vector3(o.headSeat.x - p.x, o.headSeat.y - p.y, o.headSeat.z - p.z));
        a.group.updateMatrixWorld(true);
      }
      // Grip orientations stay relaxed rather than the chair idle's open palms.
      setHand(a, 'right', 'wheel'); setHand(a, 'left', 'wheel');
      applyHands(a, dt);
    }
    if (o.grips) for (let i = 0; i < 2; i++) {
      const w = o.grips[i].getWorldPosition(new THREE.Vector3());
      reachArm(a, { x: w.x, y: w.y, z: w.z, left: i === 0 }, 1);
    }
    faceLife(a, dt, false);
    return true;
  }
  // The player sitting down (a scene): drawn at the seat whatever mode they're in
  let playerSeat = null, playerSeatAnim = 'sit';
  function setPlayerSeat(seat, anim = 'sit') { playerSeat = seat; playerSeatAnim = anim; }

  return {
    setActor,
    /** fn(x, y, z) for everyone of the cast standing about (js/people-solid.js): not the dead, the fallen or those sitting in a car */
    eachBody(fn, unarmed = false) { // (unarmed: without the gunmen, whom js/combat.js already lets a car run down)
      const each = (a) => { if (a?.group.visible && !a.dead && !(a.fall > 0.25) && !a.hipsAt) { const p = a.group.position; fn(p.x, p.y, p.z); } };
      for (const n in story) each(story[n]);
      for (const a of extras.values()) each(a);
      if (!unarmed) for (const a of gunmen.values()) each(a);
    },
    /** A setActor person (js/laneway-life.js dresses them) */
    actor: (key) => extras.get(key) || null,
    /** Start fetching people a scene will want soon (the intro's extras) */
    preload(ids) { for (const id of ids) if (id) loadPerson(id); },
    /** Whether a person's model is in (a scene can use them this frame) */
    isLoaded(id) { return templates.has(id); },
    /** The player's gun: { id, armed, aiming, yaw } from js/gameplay.js each frame */
    setPlayerWeapon(w) {
      weapon.id = w.id; weapon.armed = w.armed; weapon.aiming = w.aiming; weapon.yaw = w.yaw; weapon.pitch = w.pitch || 0;
      weapon.punch = w.punch || 0; weapon.punchLeft = !!w.punchLeft; weapon.reload = w.reload || 0;
      if (w.kick) weapon.kick = 1;
    },
    /** For checks: the weapon model in the player's hand now */
    heldGun() {
      const held = Object.entries(weapon.models).find(([, g]) => g.visible)?.[0] || null;
      return { held, drawK: weapon.drawK, raise: weapon.raise, muzzle: weapon.muzzleValid };
    },
    /** Seen through their own eyes (first person, a scope): the player's body isn't drawn */
    hidePlayer(v) { playerHidden = !!v; },
    setGunman,
    /** For checks (tools/ara/npc-sheet.html): the actor drawing a gunman */
    _gunman: (key) => gunmen.get(key) || null,
    setRider,
    /** Where the gun's muzzle is (for the flash and tracers), or null */
    muzzle() { return weapon.muzzleValid ? weapon.muzzle : null; },
    setSeated,
    setPlayerSeat,
    get ready() { return templates.has(PLAYER) && !!clips.m; },
    /** which model plays the player */
    get playerModel() { return PLAYER; },
    // The closed cabin only needs the bind-pose head, never another animated rig.
    get driverSource() { return PLAYER === 'ara:player' ? templates.get(PLAYER) : null; },
    get loaded() { return [...templates.keys()]; },
    level: LEVEL,
    active: ACTIVE,
    assign,
    posePed,
    drop,
    posePlayer,
    setGiver,
    get actors() { return live; },
    /** for checks: does this body (a model id) have a clip of this name, and a few bones' rotations summed (a pose that
     *  changes between two looks is moving). `who` is a story name ('Davo'), 'player' or an extra's key. */
    probe(who, name) {
      const a = who === 'player' ? playerActor : story[who] || extras.get(who);
      if (!a) return null;
      let sig = 0;
      a.root.traverse((o) => { if (o.isBone) sig += o.quaternion.x * 3 + o.quaternion.y * 5 + o.quaternion.z * 7 + o.quaternion.w; });
      return { id: a.id, clip: a.cur?.getClip().name || null, has: name ? has(a, name) : undefined, visible: a.group.visible, sig };
    },
    /** is the story clip set in */
    get storyLoaded() { return storyLoaded; },
    /** which clips a body (model id) has: `clipsFor('Male_Adult_09')` */
    clipNames(id) { return Object.keys(ownClips.get(id) || clips[isFemale(id) ? 'f' : 'm'] || {}); },
    setPlayerAction,
    /** The cut scene's current line (see convoLayer): { k, speaker, addressee, mood, question, lineT, left }, or null when none */
    setConversation(c) { missionConvo = c; convo = streetConvo || missionConvo; if (!convo) convoActors.clear(); },
    /** A street conversation (js/street-talk.js): as setConversation, and it wins over a job's while it plays */
    setStreetConversation(c) { streetConvo = c; convo = streetConvo || missionConvo; if (!convo) convoActors.clear(); },
    setPlayerReach(r) { playerReach = r && r.length ? r : null; },
    /** Who is speaking now ('player' or a setActor key): their mouth moves with the line (forceTalk) */
    setSpeaking(who, on) { const a = who === 'player' ? playerActor : extras.get(who); if (a) a.forceTalk = !!on; },
    /** Where a hand is: the palm's centre (a little past the wrist bone along the hand) and the hand's world rotation */
    handPos(who, left, outPos, outQuat = null) {
      const a = who === 'player' ? playerActor : extras.get(who);
      if (!a || !a.group.visible) return false;
      const B = bonesOf(a), H = left ? B.L_Hand : B.R_Hand, F = left ? B.L_Forearm : B.R_Forearm;
      if (!H || !F) return false;
      H.getWorldPosition(outPos);
      const e = F.getWorldPosition(new THREE.Vector3());
      outPos.addScaledVector(e.sub(outPos).normalize(), -0.075);
      if (outQuat) H.getWorldQuaternion(outQuat);
      return true;
    },
    /** A face held on someone ('player', a story name or a setActor key): a name in EXPRESSION (js/face-acting.js: annoyed, angry, amused, warm,
     *  worried, surprised, tired, cool, neutral), or null: their face follows the words again */
    setExpression(who, name) { const a = this.actor(who); if (a) { a.wantFace = EXPRESSION[name] ? name : null; } },
    /** Lips held some way over the words: { jaw, round, close (0..1), w } (closed on a vape, blowing out), or null */
    setLips(who, o) { const a = this.actor(who); if (a) faceState(a).hold = o || null; },
    /** A hand's pose: 'right' | 'left', a name in js/hand-poses.js (relaxed, open, flat, fist, point, pinch, vape, phone, wheel, cup), or null for
     *  their own; opts: { blend (s), prop (an Object3D carried in the grip, its +y along it), lean (rad), grip (m up the prop) }. Kept until changed.
     *  A setActor reach turns the hand too with { f, p, grip, along, up } (hand-poses.js reachWith) */
    setHand(who, side, pose, opts) { const a = this.actor(who); if (a) setHand(a, side, pose, opts); return !!a; },
    /** Where someone's lips are (world) */
    mouthAt(who, out) {
      const a = this.actor(who);
      if (!a) return null;
      return mouthOf(a, out);
    },
    flinch,
    /** Draw the player at a pose of the car sequence's (js/gameplay.js) while on foot: { x, y, z, heading, anim,
     *  timeScale, reach }, reach an arm's target { x, y, z, w (0..1), left }; null hands back to the controller */
    setPlayerPose(o) { playerPose = o; },
    /** Has whoever this is (a story key, or 'player') got that clip? */
    hasClip(key, name) { const a = key === 'player' ? playerActor : extras.get(key); return !!a && has(a, name); },
    setPlayerPhone(on) { playerPhone = !!on; },
    setPlayerCargo(on) { playerCargo = !!on; if (!playerCargo && carriedDuffel) { carriedDuffel.visible = false; carriedDuffel.removeFromParent(); } },
    /** for checks: a body's actor (the player's, a story character's, an extra's or a gunman's by key) */
    actor(who) { return who === 'player' ? playerActor : story[who] || extras.get(who) || gunmen.get(who) || null; },
    /** for checks: the player's gun state */
    gunState() { return weapon; },
    /** what the player and the story characters are playing */
    debug() {
      const name = (a) => a?.cur?.getClip().name || '-';
      return { player: name(playerActor), ...Object.fromEntries(Object.entries(story).map(([n, a]) => [n, a.group.visible ? name(a) : 'hidden'])) };
    },
    /** The line being spoken now (js/voice-manager.js `utterance`) or null, and where it is seen from: the lips of whoever says it follow it */
    setUtterance(u, from = null) { utter = u || null; eyeAt = from; },
    /** advance the cast's clock (gestures time out on it) */
    tick(dt) { clock += dt; animateSeated(dt); for (const a of extras.values()) { if (a.group.visible) { tickActor(a, dt); convoLayer(a, dt, true); sitUp(a); seatHips(a); faceLife(a, dt, false); hands(a, dt, a.reach); } posePhone(a, dt); } } // (extras' lips stay still: the voice over them is the narrator's)
  };
}

// The pedestrian system lives inside the traffic system, made before the cast: it finds the cast here
export const castHook = { cast: null };
