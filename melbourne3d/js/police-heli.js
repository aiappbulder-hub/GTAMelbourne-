// The police helicopter (three stars or more, js/police-dispatch.js). A procedural aircraft: navy body with a white band, tail
// boom and fin, two spinning rotors, skids and a red/blue strobe. While you are in sight it orbits about 70 m over you;
// while the police are searching it circles the search circle and sweeps its light over the ground. At night a cheap
// additive cone from its belly and a soft spot on the ground follow you when it sees you (no shadow-casting light).
//
// It is a police sighter (js/wanted.js copSees, observers()): it sees over the buildings from a long way off, but not a
// player below the ground's surface (a tunnel or an underpass cutting). It is only visual: it carries no gun.
// The player's own helicopter is js/helicopter.js (not touched). Layout and orbit idea after Leonida's Helicopter.ts
// (MIT, Copyright (c) 2026 BridgeMind), see CREDITS.md.
import * as THREE from 'three/webgpu';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { terrainHeight } from './terrain.js';
import { dispatchFor } from './police-dispatch.js';
import { settings } from './settings.js';

export const HELI_TUNING = {
  altitude: 22, // metres over the player (low and wide enough to be on screen from the chase camera, on a phone too)
  orbitRadius: 75,
  hp: 500, // bullets it takes before it breaks off
  cooldown: 60, // seconds before another comes after one was shot down
  orbitSpeed: 0.32, // rad/s
  speed: 38, // m/s top speed
  sightRange: 230, // horizontal metres it can see you from
  spawnDistance: 200,
  leaveSeconds: 5,
  rotorSpeed: 28 // rad/s
};

export function createPoliceHeli({ scene, controllerManager, wanted, lightingSystem = null, audioSystem = null }) {
  const T = { ...HELI_TUNING };
  const player = () => controllerManager.getActiveEntity();
  const night = () => lightingSystem?.uNightFactor?.value ?? 0;

  const navy = new THREE.MeshStandardNodeMaterial({ color: 0x17306e, roughness: 0.45, metalness: 0.35 });
  const white = new THREE.MeshStandardNodeMaterial({ color: 0xeef1f6, roughness: 0.5 });
  const dark = new THREE.MeshStandardNodeMaterial({ color: 0x1b1d22, roughness: 0.8 });
  const glass = new THREE.MeshStandardNodeMaterial({ color: 0x223a52, roughness: 0.15, metalness: 0.6 });
  const redM = new THREE.MeshBasicNodeMaterial({ color: 0xff2a2a });
  const blueM = new THREE.MeshBasicNodeMaterial({ color: 0x2a5cff });
  const discM = new THREE.MeshBasicNodeMaterial({ color: 0x222222, transparent: true, opacity: 0.1, side: THREE.DoubleSide, depthWrite: false });

  const root = new THREE.Group();
  root.visible = false;
  const body = new THREE.Mesh(new THREE.SphereGeometry(1, 14, 10), navy);
  body.scale.set(1.2, 1.1, 2.3);
  const band = new THREE.Mesh(new THREE.BoxGeometry(2.45, 0.35, 2.6), white);
  band.position.set(0, -0.1, 0.1);
  const canopy = new THREE.Mesh(new THREE.SphereGeometry(1, 10, 8), glass);
  canopy.scale.set(1.0, 0.8, 1.2);
  canopy.position.set(0, 0.3, 1.3);
  const boom = new THREE.Mesh(new THREE.BoxGeometry(0.45, 0.5, 5.2), navy);
  boom.position.set(0, 0.35, -4.2);
  const fin = new THREE.Mesh(new THREE.BoxGeometry(0.12, 1.5, 1.0), white);
  fin.position.set(0, 1.0, -6.4);
  const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.12, 0.6, 6), dark);
  mast.position.set(0, 1.35, 0);
  const rotor = new THREE.Group();
  rotor.position.set(0, 1.7, 0);
  for (const a of [0, Math.PI / 2]) { const b = new THREE.Mesh(new THREE.BoxGeometry(12, 0.05, 0.38), dark); b.rotation.y = a; rotor.add(b); }
  const disc = new THREE.Mesh(new THREE.CircleGeometry(6, 20), discM);
  disc.rotation.x = -Math.PI / 2;
  rotor.add(disc);
  const tailRotor = new THREE.Group();
  tailRotor.position.set(0.25, 1.1, -6.5);
  for (const a of [0, Math.PI / 2]) { const b = new THREE.Mesh(new THREE.BoxGeometry(0.05, 1.6, 0.18), dark); b.rotation.x = a; tailRotor.add(b); }
  const skids = [-1, 1].map((s) => { const k = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.1, 3.4), dark); k.position.set(s * 1.0, -1.35, 0.1); return k; });
  const struts = [-1, 1].flatMap((s) => [-0.8, 0.9].map((z) => { const k = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.35, 0.08), dark); k.position.set(s * 0.95, -1.15, z); return k; }));
  const navRed = new THREE.Mesh(new THREE.SphereGeometry(0.16, 6, 5), redM);
  navRed.position.set(-1.2, 0.2, -0.2);
  const navBlue = new THREE.Mesh(new THREE.SphereGeometry(0.16, 6, 5), blueM);
  navBlue.position.set(1.2, 0.2, -0.2);
  const tailLight = new THREE.Mesh(new THREE.SphereGeometry(0.14, 6, 5), redM);
  tailLight.position.set(0, 1.7, -6.7);
  // everything that does not move on its own is merged, one mesh a material (few draw calls on a phone)
  const merged = (parts) => {
    const geos = parts.map((m) => { m.updateMatrix(); const g = m.geometry.clone().applyMatrix4(m.matrix); m.geometry.dispose(); return g; });
    const out = new THREE.Mesh(mergeGeometries(geos), parts[0].material);
    geos.forEach((g) => g.dispose());
    return out;
  };
  const rotorBlades = merged(rotor.children.filter((c) => c !== disc));
  rotor.clear(); rotor.add(rotorBlades, disc);
  const tailBlades = merged([...tailRotor.children]);
  tailRotor.clear(); tailRotor.add(tailBlades);
  root.add(merged([body, boom]), merged([band, fin]), merged([canopy]), merged([mast, ...skids, ...struts]), rotor, tailRotor, navRed, navBlue, tailLight);

  // searchlight: an open additive cone (apex at its origin, pointing +Z) and a soft pool on the ground
  const coneGeo = new THREE.ConeGeometry(1, 1, 16, 1, true);
  coneGeo.translate(0, -0.5, 0);
  coneGeo.rotateX(-Math.PI / 2);
  const coneMat = new THREE.MeshBasicNodeMaterial({ color: 0xfff2c8, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, fog: false });
  const cone = new THREE.Mesh(coneGeo, coneMat);
  cone.visible = false;
  cone.frustumCulled = false;
  const cv = document.createElement('canvas');
  cv.width = cv.height = 64;
  const g2 = cv.getContext('2d'), grad = g2.createRadialGradient(32, 32, 2, 32, 32, 31);
  grad.addColorStop(0, 'rgba(255,244,210,1)'); grad.addColorStop(0.6, 'rgba(255,240,200,0.55)'); grad.addColorStop(1, 'rgba(255,240,200,0)');
  g2.fillStyle = grad; g2.fillRect(0, 0, 64, 64);
  const spotMat = new THREE.MeshBasicNodeMaterial({ map: new THREE.CanvasTexture(cv), transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, fog: false });
  const spot = new THREE.Mesh(new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2), spotMat);
  spot.visible = false;
  spot.frustumCulled = false;
  spot.scale.set(18, 1, 18);
  scene.add(root, cone, spot);

  // rotor sound: filtered noise chopped at the blade rate (its own synth, like js/car-sounds.js)
  let snd = null;
  function sound(level) {
    const c = audioSystem?.context;
    if (!settings.get('engine')) level = 0;
    if (level <= 0.005) { if (snd) snd.out.gain.setTargetAtTime(0, snd.c.currentTime, 0.1); return; }
    if (!snd) {
      if (!c || c.state !== 'running' || !audioSystem.master) return;
      const buf = c.createBuffer(1, c.sampleRate * 2, c.sampleRate), d = buf.getChannelData(0);
      for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
      const src = c.createBufferSource(); src.buffer = buf; src.loop = true;
      const lp = c.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 420;
      const chop = c.createGain(); chop.gain.value = 0.5;
      const lfo = c.createOscillator(), depth = c.createGain(); lfo.frequency.value = 13; depth.gain.value = 0.5;
      lfo.connect(depth); depth.connect(chop.gain);
      const out = c.createGain(); out.gain.value = 0;
      src.connect(lp); lp.connect(chop); chop.connect(out); out.connect(audioSystem.master);
      src.start(); lfo.start();
      snd = { src, lfo, out, c };
    }
    snd.out.gain.setTargetAtTime(level * 0.5, snd.c.currentTime, 0.15);
  }
  function killSound() { if (!snd) return; const { src, lfo, out, c } = snd; snd = null; out.gain.setTargetAtTime(0, c.currentTime, 0.05); src.stop(c.currentTime + 0.3); lfo.stop(c.currentTime + 0.3); }

  let present = false, leaving = 0, angle = 0, heading = 0, clock = 0, aimX = 0, aimZ = 0, seesPlayer = false;
  const pos = new THREE.Vector3();
  const tgt = new THREE.Vector3();
  const aim = new THREE.Vector3();

  let job = false;
  let roof = -Infinity, roofT = 0; // the highest roof just round it (looked up a few times a second): it goes over, not through
  let hp = T.hp, down = 0, hover = null; // hover: { x, y, z } set by js/swat.js while officers rope down

  function spawn() {
    hp = T.hp; hover = null;
    const p = player().position, a = Math.random() * Math.PI * 2;
    angle = a + Math.PI; // (it arrives on the orbit's near side)
    pos.set(p.x + Math.cos(a) * T.spawnDistance, p.y + T.altitude + 15, p.z + Math.sin(a) * T.spawnDistance);
    heading = Math.atan2(p.x - pos.x, p.z - pos.z);
    present = true; leaving = 0;
    root.visible = true;
    aimX = p.x; aimZ = p.z;
  }
  function remove() {
    present = false; leaving = 0; hover = null; root.visible = false; cone.visible = false; spot.visible = false; seesPlayer = false;
    killSound();
  }
  /** Is the player somewhere the helicopter can't see: below the ground's surface (a tunnel or cutting)? */
  function covered(p) { return p.y < terrainHeight(p.x, p.z) - 2.5; }

  function update(dt) {
    dt = Math.min(dt, 0.1);
    clock += dt;
    const stars = wanted.stars;
    down = Math.max(0, down - dt);
    if (!stars && !job) down = 0;
    const want = down <= 0 && (job || (stars > 0 && settings.get('police'))) ? (job ? 1 : dispatchFor(stars).heli) : 0;
    // (the wanted level dipping to two stars does not send it home: it goes when the stars are gone)
    if (want && !present) spawn();
    if (!want && present && !leaving && !job && (!stars || !settings.get('police'))) leaving = 0.001;
    if (!present) return;
    const P = player().position;
    const circle = wanted.searchCircle();
    if (leaving) {
      leaving += dt;
      // climb and fly off away from the player
      const dx = pos.x - P.x, dz = pos.z - P.z, d = Math.hypot(dx, dz) || 1;
      tgt.set(pos.x + (dx / d) * 80, pos.y + 25, pos.z + (dz / d) * 80);
      if (leaving > T.leaveSeconds) { remove(); return; }
    } else if (hover) {
      tgt.set(hover.x, hover.y, hover.z);
    } else if (circle && wanted.state !== 'active') { // searching: circle the search area, a little in from its rim
      angle += T.orbitSpeed * 0.6 * dt;
      const r = Math.max(30, circle.r * 0.6);
      tgt.set(circle.x + Math.cos(angle) * r, P.y + T.altitude, circle.z + Math.sin(angle) * r);
    } else {
      angle += T.orbitSpeed * dt;
      const r = job ? 40 : T.orbitRadius; // (closer in on a job, so it is seen)
      tgt.set(P.x + Math.cos(angle) * r, P.y + T.altitude, P.z + Math.sin(angle) * r);
    }
    roofT -= dt;
    if (roofT <= 0) {
      roofT = 0.3;
      roof = -Infinity;
      for (const c of controllerManager.nearColliders?.(pos.x, pos.z, 12) || []) if (Number.isFinite(c.maxY) && c.maxY > roof) roof = c.maxY;
    }
    if (!hover && !leaving) tgt.y = Math.max(tgt.y, roof + 7);
    // fly at the target (eased)
    const dx = tgt.x - pos.x, dy = tgt.y - pos.y, dz = tgt.z - pos.z, d = Math.hypot(dx, dy, dz);
    if (d > 0.01) {
      const sp = Math.min(T.speed, d * 0.9 + 4) * dt, k = Math.min(1, sp / d);
      pos.x += dx * k; pos.y += dy * k; pos.z += dz * k;
      if (Math.hypot(dx, dz) > 2) heading += Math.atan2(Math.sin(Math.atan2(dx, dz) - heading), Math.cos(Math.atan2(dx, dz) - heading)) * Math.min(1, dt * 2);
    }
    // sees you: close enough horizontally and not under the ground
    seesPlayer = !leaving && Math.hypot(P.x - pos.x, P.z - pos.z) < T.sightRange && !covered(P) && !P.dead;
    const bank = Math.max(-0.35, Math.min(0.35, Math.atan2(Math.sin(Math.atan2(dx, dz) - heading), Math.cos(Math.atan2(dx, dz) - heading)) * 0.3));
    root.position.copy(pos);
    root.rotation.set(0.06, heading, -bank, 'YXZ');
    rotor.rotation.y += T.rotorSpeed * dt;
    tailRotor.rotation.x += T.rotorSpeed * 1.6 * dt;
    const flip = Math.floor(clock * 3) % 2 === 0;
    navRed.visible = flip; navBlue.visible = !flip; tailLight.visible = Math.floor(clock * 1.2) % 2 === 0;

    // searchlight
    const n = night();
    const lit = !leaving && n > 0.3;
    if (lit) {
      let ax, az;
      if (seesPlayer && wanted.state === 'active') { ax = P.x; az = P.z; } // tracks you
      else { ax = pos.x + Math.sin(clock * 0.7) * 38 + Math.sin(heading) * 25; az = pos.z + Math.cos(clock * 0.9) * 38 + Math.cos(heading) * 25; } // sweeps
      const e = Math.min(1, dt * (seesPlayer ? 5 : 1.5));
      aimX += (ax - aimX) * e; aimZ += (az - aimZ) * e;
      const gy = terrainHeight(aimX, aimZ) + (seesPlayer ? Math.max(0, P.y - terrainHeight(P.x, P.z)) : 0) + 0.15;
      aim.set(aimX, gy, aimZ);
      const sx = pos.x + Math.sin(heading) * 1.0, sy = pos.y - 1.3, sz = pos.z + Math.cos(heading) * 1.0;
      const len = Math.hypot(aim.x - sx, aim.y - sy, aim.z - sz);
      cone.position.set(sx, sy, sz);
      cone.lookAt(aim);
      cone.scale.set(len * 0.11, len * 0.11, len);
      coneMat.opacity = 0.07 * Math.min(1, n);
      cone.visible = true;
      spot.position.set(aim.x, aim.y, aim.z);
      spotMat.opacity = 0.4 * Math.min(1, n);
      spot.visible = true;
    } else { cone.visible = false; spot.visible = false; }
    const ds = Math.hypot(P.x - pos.x, P.z - pos.z);
    sound(leaving ? 0 : Math.max(0, 1 - ds / 320) * 0.5);
  }

  /** Where a bullet meets it: the distance along the ray (unit d) from o, or null (two spheres: the body and the tail) */
  function rayHit(ox, oy, oz, dx, dy, dz, max) {
    if (!present) return null;
    let best = null;
    for (const [back, r] of [[0, 2.4], [4.6, 1.2]]) {
      const vx = pos.x - Math.sin(heading) * back - ox, vy = pos.y - oy, vz = pos.z - Math.cos(heading) * back - oz;
      const a = vx * dx + vy * dy + vz * dz, q = r * r - (vx * vx + vy * vy + vz * vz - a * a);
      if (q < 0) continue;
      const t = a - Math.sqrt(q);
      if (t > 0 && t < max && (best === null || t < best)) best = t;
    }
    return best;
  }
  /** A bullet in it. true: that was the last one it could take (it is gone; another comes after the cooldown) */
  function damage(d) {
    if (!present) return false;
    hp -= d;
    if (hp > 0) return false;
    down = T.cooldown;
    remove();
    return true;
  }

  return {
    update,
    rayHit,
    damage,
    get hp() { return hp; },
    /** A story job's own chase (js/story/heat.js): overhead with no wanted level */
    set job(v) { job = !!v; if (job) down = 0; },
    set hover(h) { hover = h; },
    get hover() { return hover; },
    get heading() { return heading; },
    tuning: T,
    get present() { return present; },
    get leaving() { return leaving > 0; },
    get position() { return pos; },
    get lightOn() { return cone.visible; },
    get root() { return root; },
    /** wanted.js copSees: where it can see from (range in metres, no wall check: it is above them), or null */
    observer() { return present && !leaving ? { x: pos.x, z: pos.z, range: T.sightRange, covered: covered(player().position) } : null; },
    debug() { const P = player().position; return { present, leaving: leaving > 0, x: +pos.x.toFixed(1), y: +pos.y.toFixed(1), z: +pos.z.toFixed(1), dist: +Math.hypot(P.x - pos.x, P.z - pos.z).toFixed(1), alt: +(pos.y - P.y).toFixed(1), sees: seesPlayer, light: cone.visible }; }
  };
}
