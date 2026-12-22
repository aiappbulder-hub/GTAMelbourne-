// Faces that say the words and people who are alive while they talk, over whatever the clip does (js/people.js calls this once a
// frame for each visible person; someone far away or silent only blinks).
//
//  - the mouth: js/lipsync.js gives the shape of the moment (jaw, round/wide, lips shut, lip under teeth...); here it becomes blend
//    shapes on an Ara head, or small moves of the face bones on a Rocketbox one (jaw, both lips, mouth corners, cheeks, brows, lids)
//  - the expression: a mood from the words themselves (or cast.setExpression): annoyed, amused, worried, warm, tired
//  - brows up and a small nod on the stressed words, blinks at the ends of phrases, a breath before the next one
//  - the hands: how busy the talking gestures are (gesture()): they start on a stressed word and settle again, so a loop never shows
// What the head should add (nod, tilt, turn) is left in a.fx for people.js's conversation layer to apply
import * as THREE from 'three/webgpu';
import { sample, newMouth } from './lipsync.js';

const clamp = THREE.MathUtils.clamp;
const smooth = (k) => { k = clamp(k, 0, 1); return k * k * (3 - 2 * k); };
const ease = (cur, to, dt, rate) => cur + (to - cur) * (1 - Math.exp(-dt * rate));
const hash = (n) => { const s = Math.sin(n * 127.1 + 11.7) * 43758.5453; return s - Math.floor(s); };

// ---------------------------------------------------------------------------------------------------------------------------
// Expressions: how far each part goes (0..1), before the talking. `head`: chin up (+) or down, `gest`: how busy the hands are
const NEUTRAL = { smile: 0, frown: 0, inner: 0, down: 0, squint: 0, wide: 0, head: 0, gest: 1 };
export const EXPRESSION = {
  neutral: NEUTRAL,
  annoyed: { ...NEUTRAL, frown: 0.22, down: 0.62, squint: 0.3, head: -0.02, gest: 1.2 },
  angry: { ...NEUTRAL, frown: 0.3, down: 1, squint: 0.35, head: -0.05, gest: 1.4 },
  amused: { ...NEUTRAL, smile: 0.5, inner: 0.12, squint: 0.24, head: 0.02 },
  warm: { ...NEUTRAL, smile: 0.32, inner: 0.15, squint: 0.12 },
  worried: { ...NEUTRAL, frown: 0.24, inner: 0.85, down: 0.12, head: 0.01, gest: 0.8 },
  surprised: { ...NEUTRAL, inner: 0.9, wide: 0.6, head: 0.03 },
  tired: { ...NEUTRAL, frown: 0.12, inner: 0.2, squint: 0.34, head: -0.02, gest: 0.6 },
  cool: { ...NEUTRAL, squint: 0.16, down: 0.12, gest: 0.7 }
};
const CUES = [
  ['surprised', /\b(what the|you're joking|no way|serious(ly)?\?|are you kidding|holy)\b|\?!|!\?/i],
  ['worried', /\b(sorry|scared|worried|worry|dead|dying|help|the cops|trouble|careful|run|hide|hurry|gone|lost|missing|please|emergency|hospital|what have you done)\b/i],
  ['annoyed', /\b(bloody|hell|shit|bastard|bugger|piss|idiot|useless|sick of|fed up|hate|stole|stolen|nicked|owes?|rent|shut up|every time|again and again|never (paid|pays|cleans|washed|asks)|how many times|don't make me|get out|enough|joke)\b/i],
  ['amused', /\b(ha(ha)+|laugh|funny|legend|beauty|ripper|cheers|party|reckon|classic|fair enough|you little)\b/i],
  ['warm', /\b(love|thanks|thank you|good man|good on|mum|family|beautiful|welcome|miss you|well done|nice)\b/i]
];
const BY_MOOD = { talk_angry: 'annoyed', listen_angry: 'annoyed', talk_nervous: 'worried', talk_excited: 'amused', talk_cool: 'cool', laugh: 'amused', cheer: 'amused' };
/** The expression a line asks for, from its words (and its mood, if the scene gives one) */
export function expressionFor(text, mood = null) {
  for (const [name, re] of CUES) if (re.test(text || '')) return name === 'worried' && mood === 'talk_angry' ? 'annoyed' : name;
  return BY_MOOD[mood] || 'neutral';
}

// ---------------------------------------------------------------------------------------------------------------------------
// The two kinds of face
const SHAPES = ['jawOpen', 'viseme_PP', 'viseme_FF', 'viseme_I', 'viseme_O', 'viseme_U', 'mouthSmile', 'mouthFrown', 'browInnerUp', 'browDownLeft', 'browDownRight', 'eyeBlinkLeft', 'eyeBlinkRight'];
function faceRig(a) {
  if (a.faceRig !== undefined) return a.faceRig;
  a.faceRig = null;
  const morphs = [];
  a.root.traverse((o) => { if (o.isMesh && o.morphTargetDictionary && o.morphTargetInfluences) morphs.push(o); });
  if (morphs.some((o) => o.morphTargetDictionary.jawOpen !== undefined)) {
    const parts = morphs.map((o) => ({ w: o.morphTargetInfluences, i: SHAPES.map((k) => o.morphTargetDictionary[k] ?? -1), rest: Object.entries(o.morphTargetDictionary).filter(([k]) => k.startsWith('viseme_') && !SHAPES.includes(k)).map(([, i]) => i) }));
    return (a.faceRig = { morph: true, parts, v: new Float32Array(SHAPES.length) });
  }
  const B = (n) => a.root.getObjectByName(`Bip01_${n}`), head = B('Head'), jaw = B('MJaw');
  if (!head || !jaw) return null;
  // Rocketbox: each bone with its pose at rest, and the head's own left / up / forward in its parent's space (centimetres)
  const bones = {};
  const qh = new THREE.Quaternion();
  for (const n of ['MJaw', 'MBottomLip', 'LMouthBottom', 'RMouthBottom', 'MUpperLip', 'LUpperlip', 'RUpperlip', 'LMouthCorner', 'RMouthCorner', 'LCaninus', 'RCaninus', 'LCheek', 'RCheek',
    'LInnerEyebrow', 'RInnerEyebrow', 'MMiddleEyebrow', 'LOuterEyebrow', 'ROuterEyebrow', 'LEyeBlinkTop', 'REyeBlinkTop', 'LEyeBlinkBottom', 'REyeBlinkBottom', 'MTongue']) {
    const b = B(n);
    if (!b) continue;
    qh.identity();
    if (b.parent !== head) qh.copy(b.parent.quaternion).invert(); // (the lower lip hangs on the jaw)
    const ax = (x, y, z) => new THREE.Vector3(x, y, z).applyQuaternion(qh);
    bones[n] = { b, p: b.position.clone(), q: b.quaternion.clone(), L: ax(0, 0, 1), U: ax(1, 0, 0), F: ax(0, 1, 0), at: new THREE.Vector3(NaN) };
  }
  return (a.faceRig = { morph: false, bones });
}
const _q = new THREE.Quaternion(), _z = new THREE.Vector3(0, 0, 1);
/** E: { smile, frown, inner, down, squint, wide, blink }, M: the mouth (lipsync.js sample) */
function setFace(R, E, M) {
  const wide = Math.max(0, -M.round), round = Math.max(0, M.round);
  const lid = clamp(Math.max(E.blink, E.squint * 0.32 * (1 - E.blink)) - E.wide * 0.12 * (1 - E.blink), -0.12, 1);
  if (R.morph) {
    // Each shape here carries some jaw of its own (measured on the mesh: viseme_I 0.14 of a jawOpen, O 0.40, FF 0.10), taken back out, so
    // the jaw is only ever as open as the word wants (a full jawOpen is 31 mm: speech uses a third of it at the most)
    const o = round * (0.18 + 0.4 * M.jaw), u = round * 0.55 * (1 - 0.45 * M.jaw), i = wide * 0.85, ff = Math.max(M.tuck, M.lift * 0.4);
    const v = R.v;
    v[0] = Math.max(-0.19 * M.tuck - 0.03 * M.close, 0.34 * M.jaw + 0.02 * M.lift - 0.4 * o - 0.02 * u - 0.14 * i - 0.1 * ff * (1 - M.tuck) - 0.19 * M.tuck);
    v[1] = M.close * 0.9; v[2] = ff; v[3] = i; v[4] = o; v[5] = u;
    v[6] = E.smile * (1 - 0.5 * round) * (1 - 0.4 * M.close); v[7] = E.frown * (1 - 0.5 * round) + M.close * 0.42; // (this rig's shut lips pull the corners up: evened out)
    v[8] = E.inner; v[9] = v[10] = E.down; v[11] = v[12] = lid;
    for (const p of R.parts) {
      for (let k = 0; k < v.length; k++) if (p.i[k] >= 0) p.w[p.i[k]] = v[k];
      for (const k of p.rest) p.w[k] = 0;
    }
    return;
  }
  const B = R.bones;
  const put = (n, l, u, f, rz = 0) => { // (centimetres left, up, forward of where it rests)
    const r = B[n];
    if (!r) return;
    r.b.position.copy(r.p).addScaledVector(r.L, l).addScaledVector(r.U, u).addScaledVector(r.F, f);
    if (rz) r.b.quaternion.copy(r.q).multiply(_q.setFromAxisAngle(_z, rz)); else r.b.quaternion.copy(r.q);
  };
  const { jaw, close, tuck, lift } = M, sm = E.smile * 1.35, fr = E.frown * 1.2;
  put('MJaw', 0, 0, 0, jaw * 0.135 - close * 0.004 - tuck * 0.012 + 0.012 * lift);
  const cx = wide * 0.45 - round * 1.05 + sm * 0.42 - jaw * 0.1, cu = sm * 0.5 - fr * 0.35 - jaw * 0.42 - round * 0.05, cf = round * 0.6 - wide * 0.14 - sm * 0.2;
  put('LMouthCorner', cx, cu, cf); put('RMouthCorner', -cx, cu, cf);
  const uu = lift * 0.2 + jaw * 0.13 - close * 0.13 + tuck * 0.14 - round * 0.04 + sm * 0.08, uf = round * 0.62 - close * 0.05 - wide * 0.08, ux = wide * 0.16 - round * 0.42 + sm * 0.1;
  put('MUpperLip', 0, uu, uf); put('LUpperlip', ux, uu, uf); put('RUpperlip', -ux, uu, uf);
  const lu = close * 0.1 + tuck * 0.36 - lift * 0.1 + sm * 0.06, lf = round * 0.62 - tuck * 0.42 - wide * 0.05 - jaw * 0.05, lx = wide * 0.16 - round * 0.45 + sm * 0.08;
  put('MBottomLip', 0, lu, lf, close * -0.12 + jaw * 0.12); put('LMouthBottom', lx, lu, lf); put('RMouthBottom', -lx, lu, lf);
  put('LCaninus', sm * 0.18, sm * 0.22 + lift * 0.1, 0); put('RCaninus', -sm * 0.18, sm * 0.22 + lift * 0.1, 0);
  const ch = sm * 0.3 + E.squint * 0.12;
  put('LCheek', 0, ch, sm * 0.1); put('RCheek', 0, ch, sm * 0.1);
  const bi = E.inner * 0.42 - E.down * 0.48, bo = E.inner * 0.12 - E.down * 0.12 + E.wide * 0.25, bx = -E.down * 0.3;
  put('LInnerEyebrow', bx, bi, 0); put('RInnerEyebrow', -bx, bi, 0); put('MMiddleEyebrow', 0, bi * 0.8, 0); put('LOuterEyebrow', 0, bo, 0); put('ROuterEyebrow', 0, bo, 0);
  put('LEyeBlinkTop', 0, 0, 0, lid * 0.45); put('REyeBlinkTop', 0, 0, 0, lid * 0.45);
  const lb = Math.max(0, lid) * 0.12 + E.squint * 0.06 + sm * 0.04;
  put('LEyeBlinkBottom', 0, lb, 0); put('REyeBlinkBottom', 0, lb, 0);
  put('MTongue', 0, M.tongue * 0.35, M.tongue * 0.25);
}

// ---------------------------------------------------------------------------------------------------------------------------
// The beats of a line: which stressed words a gesture starts on, and how the hands' business rises and settles about them
/** 0..1: how busy the hands are at t. The arms start just before the word, are quickest on it and settle after it */
export function gestureAt(track, t, seed = 0) {
  let g = 0;
  for (let i = 0; i < track.words.length; i++) {
    const w = track.words[i];
    if (w.accent < 0.5 || t < w.t - 0.3 || t > w.end + 1.1) continue;
    if (w.accent < 1 && hash(i * 3.1 + seed * 17) > 0.45) continue; // (not every beat gets a hand)
    const k = t < w.t ? smooth((t - w.t + 0.3) / 0.3) : t < w.end ? 1 : 1 - smooth((t - w.end) / 1.1);
    g = Math.max(g, k * (0.6 + 0.4 * w.accent));
  }
  return g;
}

/** What a person's face is doing (made the first time it is asked for) */
export function faceState(a) {
  return a.fx || (a.fx = { M: newMouth(), T: newMouth(), E: { ...NEUTRAL, blink: 0 }, line: null, expr: 'neutral', want: null, blinkAt: 1 + Math.random() * 3, blinkT: -1, brow: 0, nod: 0, nodV: 0, roll: 0, turn: 0, breath: 0, gest: 0, quiet: 0,
    paused: false, seed: Math.random(), on: false, look: 0, t: 0 });
}
/** One frame of one face. o: { u (the line being said, js/lipsync.js createUtterance, or null), speaks (it is theirs), hears (it is said
 *  to them), mood (the scene's), near (close enough to be worth it) } */
export function actFace(a, dt, o = {}) {
  const R = faceRig(a), S = faceState(a), E = S.E;
  if (!R) return;
  S.t += dt;
  // a blink: the lids shut and open over 0.17 s (the first frame of one always shuts them, so a slow frame rate never skips it)
  S.blinkAt -= dt;
  if (S.blinkAt <= 0 && S.blinkT < 0) { S.blinkT = 0; S.blinkAt = 2 + Math.random() * 4.2; }
  let blink = 0;
  if (S.blinkT >= 0) { const k = S.blinkT / 0.17; blink = S.blinkT === 0 ? 1 : k < 0.35 ? smooth(k / 0.35) : 1 - smooth((k - 0.35) / 0.65); S.blinkT += dt; if (S.blinkT >= 0.17) S.blinkT = -1; }
  const u = o.near === false ? null : o.u, speaks = !!(u && o.speaks && !u.done), hears = !!(u && o.hears && !speaks);
  // a new line: the face it asks for
  if ((speaks || hears) && S.line !== u) { S.line = u; S.expr = expressionFor(u.text, o.mood); S.paused = false; }
  if (!speaks && !hears) { S.line = null; }
  const T = S.T, t = speaks || hears ? u.time() : -1;
  if (speaks && t >= 0) sample(u.track, t, T); else { T.jaw = T.round = T.close = T.tuck = T.lift = T.tongue = T.stress = 0; T.talking = 0; T.sound = '_'; }
  // a phrase ends (theirs, or the one they are hearing): a blink, a breath, the brows down again
  if (speaks || hears) {
    const gap = t >= 0 && u.track.sounds.length && (hears ? phraseGap(u.track, t) : !T.talking);
    if (gap && !S.paused) { S.paused = true; if (hash(t * 7 + S.seed) < (speaks ? 0.8 : 0.5) && S.blinkT < 0) { S.blinkT = 0; S.blinkAt = 2 + Math.random() * 3.5; } if (hears && hash(t * 3 + S.seed) < 0.6) S.nodV += 0.9; if (speaks) S.look = hash(t * 5 + S.seed) < 0.4 ? 1 : 0; }
    else if (!gap && t >= 0) { S.paused = false; S.look = 0; }
  } else S.look = 0;
  // the mouth moves as muscle does: no faster than about 25 ms a step (at a low frame rate it simply arrives)
  const M = S.M, km = 1 - Math.exp(-dt * 55);
  for (const k of ['jaw', 'round', 'lift', 'tongue']) M[k] += (T[k] - M[k]) * km;
  M.close += (T.close - M.close) * Math.min(1, km * 1.3); M.tuck += (T.tuck - M.tuck) * Math.min(1, km * 1.3);
  // (lips held some way by a scene, over the words: closed on a vape, blowing out. S.hold: { jaw, round, close, w })
  const H = S.hold;
  if (H) { const w = Math.min(1, H.w ?? 1) * Math.min(1, dt * 14 + 0.2); for (const k of ['jaw', 'round', 'close']) M[k] += ((H[k] || 0) - M[k]) * w; }
  M.sound = T.sound; M.talking = T.talking;
  // the expression: whole while they speak, a share of it (or their own answer to it) while they listen
  const want = EXPRESSION[S.want || (speaks || hears ? S.expr : 'neutral')] || NEUTRAL, share = S.want || speaks ? 1 : hears ? (S.expr === 'annoyed' || S.expr === 'angry' ? 0.35 : 0.6) : 0;
  for (const k of ['smile', 'frown', 'inner', 'down', 'squint', 'wide']) E[k] = ease(E[k], want[k] * share, dt, 4);
  // brows and a nod on the stressed words: up quickly, down slowly. A question lifts them at its end
  const beat = speaks && T.stress > 0.8 ? 1 : 0, q = (speaks || hears) && t > u.track.dur - 0.7 && /\?\s*$/.test(u.text) ? 0.55 : 0;
  S.brow = ease(S.brow, Math.max(beat * 0.38, q), dt, beat || q ? 13 : 4);
  if (beat && !S.beat) S.nodV += 0.75 + 0.6 * hash(t * 11 + S.seed);
  S.beat = beat;
  // (the nod is a spring: a dip on the beat that swings back; positive: chin down)
  for (let n = Math.max(1, Math.ceil(dt / 0.016)), h = Math.min(dt, 0.2) / n, i = 0; i < n; i++) { S.nodV += (-95 * S.nod - 13 * S.nodV) * h; S.nod += S.nodV * h; }
  S.nod = clamp(S.nod, -0.1, 0.13);
  // the head is never quite still while they talk, and tips a little to one side for a phrase
  const live = speaks && t >= 0 ? 1 : 0, ph = S.seed * 40;
  S.turn = ease(S.turn, live * (0.035 * Math.sin(S.t * 1.3 + ph) + 0.02 * Math.sin(S.t * 2.7 + ph * 2)), dt, 5);
  S.roll = ease(S.roll, live * 0.035 * Math.sin(S.t * 0.8 + ph * 3) + (hears ? 0.02 * Math.sin(ph) : 0), dt, 3);
  S.lift = ease(S.lift || 0, (want.head || 0) * share, dt, 3);
  // breath: in while the mouth is shut between phrases, let out over the words
  S.breath = ease(S.breath, speaks ? (T.talking ? 0 : 1) : 0.5 + 0.5 * Math.sin(S.t * 1.5 + ph), dt, speaks && !T.talking ? 6 : 1.4);
  S.gest = ease(S.gest, live ? gestureAt(u.track, t, S.seed) * (want.gest || 1) : 0, dt, live ? 9 : 3);
  S.speaking = live;
  const active = live || M.jaw > 0.004 || Math.abs(M.round) > 0.01 || M.close > 0.01 || blink > 0 || S.on || E.smile + E.frown + E.inner + E.down + E.squint + E.wide + S.brow > 0.01;
  if (!active) return;
  S.on = live || blink > 0 || M.jaw > 0.004 || Math.abs(M.round) > 0.01 || M.close > 0.01 || E.smile + E.frown + E.inner + E.down + E.squint + E.wide + S.brow > 0.01; // (one more frame after it ends, at rest)
  E.blink = blink;
  const inner = E.inner;
  E.inner = Math.min(1, inner + S.brow);
  setFace(R, E, M);
  E.inner = inner;
}
function phraseGap(track, t) {
  for (const s of track.sounds) if (s.p === '_' && s.d > 0.14 && t >= s.t && t < s.t + s.d) return true;
  return t > track.dur;
}
