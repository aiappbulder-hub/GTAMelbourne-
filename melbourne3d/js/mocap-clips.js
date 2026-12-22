// The player's and story cast's walk and standing idle from recorded human motion: the 100STYLE dataset (Ian Mason,
// Sebastian Starke, Taku Komura; CC BY 4.0), averaged and retargeted onto the Ara skeleton by tools/mocap/build_gait.py
// into assets/mocap/cast-clips.json. In the walk the planted foot goes back exactly `stride` metres a cycle, and phase 0
// is the left heel strike.
import * as THREE from 'three/webgpu';

export const MOCAP_URL = new URL('../assets/mocap/cast-clips.json', import.meta.url);

const unpack = (text, scale) => {
  const bytes = Uint8Array.from(atob(text), (c) => c.charCodeAt(0));
  return Float32Array.from(new Int16Array(bytes.buffer), (v) => v / scale);
};

/** A clip with the recorded body; `old` (the clip it replaces) still supplies the fingers (held) and the face */
function buildClip(data, old) {
  const times = Float32Array.from({ length: data.frames }, (_, i) => (i / (data.frames - 1)) * data.duration);
  const tracks = [new THREE.VectorKeyframeTrack('Hips.position', times, unpack(data.hips, 10000))];
  for (const [bone, packed] of Object.entries(data.bones)) tracks.push(new THREE.QuaternionKeyframeTrack(`${bone}.quaternion`, times, unpack(packed, 32767)));
  const recorded = new Set(tracks.map((t) => t.name));
  for (const t of old.tracks) {
    if (recorded.has(t.name) || t.name.endsWith('.position')) continue;
    const copy = t.clone();
    if (t.name.includes('morphTargetInfluences')) copy.times = copy.times.map((v) => (v / old.duration) * data.duration);
    else {
      const first = copy.values.slice(0, copy.getValueSize());
      copy.times = new Float32Array([0]);
      copy.values = first;
    }
    tracks.push(copy);
  }
  return new THREE.AnimationClip(old.name, data.duration, tracks);
}

/** Swaps 'walk' and 'idle' in a set of clips by the game's names. Returns the walk's { stride, duration }, or null */
export function applyMocap(set, json) {
  if (!json?.clips || !set.walk || !set.idle) return null;
  const { walk, idle } = json.clips;
  set.walk = buildClip(walk, set.walk);
  set.idle = buildClip(idle, set.idle);
  return { stride: walk.stride, duration: walk.duration };
}
