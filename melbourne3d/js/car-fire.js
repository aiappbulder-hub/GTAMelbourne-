// Car fire effects, all pooled (nothing is allocated per frame): soft dark smoke sprites, additive flame sprites, an explosion burst
// (expanding fireball sprites yellow -> orange -> dark, a flash light, thrown debris, black smoke that lingers ~3 s), a flickering fire
// light, and the charred hulks a destroyed car leaves. Used by js/gameplay.js (car health) and explode() (rockets and car blasts).
// The two lights exist from the start at intensity 0 (adding a light later would recompile the scene's shaders).
import * as THREE from 'three/webgpu';

const SMOKE_N = 90, FLAME_N = 48, BALL_N = 16, DEBRIS_N = 18, HULK_LIFE = 60;

function gradientTex(stops, noise = 0) {
  const S = 64, c = document.createElement('canvas');
  c.width = c.height = S;
  const g = c.getContext('2d');
  const gr = g.createRadialGradient(S / 2, S / 2, 0, S / 2, S / 2, S / 2);
  for (const [o, col] of stops) gr.addColorStop(o, col);
  g.fillStyle = gr; g.fillRect(0, 0, S, S);
  if (noise) { // a few soft lumps so it does not read as a perfect disc
    for (let i = 0; i < 9; i++) {
      const x = S * (0.25 + Math.random() * 0.5), y = S * (0.25 + Math.random() * 0.5), r = S * (0.1 + Math.random() * 0.14);
      const q = g.createRadialGradient(x, y, 0, x, y, r);
      q.addColorStop(0, `rgba(255,255,255,${noise})`); q.addColorStop(1, 'rgba(255,255,255,0)');
      g.globalCompositeOperation = 'source-over'; g.fillStyle = q; g.fillRect(0, 0, S, S);
    }
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

export function createCarFire({ scene }) {
  const smokeTex = gradientTex([[0, 'rgba(255,255,255,0.9)'], [0.45, 'rgba(255,255,255,0.45)'], [1, 'rgba(255,255,255,0)']], 0.35);
  const flameTex = gradientTex([[0, 'rgba(255,255,230,1)'], [0.25, 'rgba(255,200,80,0.95)'], [0.6, 'rgba(255,110,20,0.5)'], [1, 'rgba(255,60,0,0)']], 0.3);
  const ballTex = gradientTex([[0, 'rgba(255,255,255,1)'], [0.5, 'rgba(255,255,255,0.7)'], [1, 'rgba(255,255,255,0)']], 0.2);
  const mkSprites = (tex, n, additive, color) => Array.from({ length: n }, () => {
    const m = new THREE.SpriteNodeMaterial({ map: tex, color, transparent: true, depthWrite: false, opacity: 0, blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending });
    const s = new THREE.Sprite(m);
    s.visible = false; s.frustumCulled = false; s.userData = { t: 0, life: 1, big: 1, vy: 1, vx: 0, vz: 0, delay: 0, rot: 0 };
    scene.add(s);
    return s;
  });
  const smoke = mkSprites(smokeTex, SMOKE_N, false, 0x222222), flames = mkSprites(flameTex, FLAME_N, true, 0xffffff), balls = mkSprites(ballTex, BALL_N, true, 0xfff2b0);
  let sn = 0, fn = 0, bn = 0, dn = 0;
  const fireLight = new THREE.PointLight(0xff7a2a, 0, 16, 1.6), flashLight = new THREE.PointLight(0xffc070, 0, 46, 1.4);
  scene.add(fireLight, flashLight);
  let fireOn = 0, flashT = 0, flashPeak = 0, fireK = 0;
  const charMat = new THREE.MeshStandardNodeMaterial({ color: 0x0d0d0e, roughness: 0.95, metalness: 0.1 });
  const debrisMat = new THREE.MeshStandardNodeMaterial({ color: 0x1a1a1c, roughness: 0.8, metalness: 0.4 });
  const debrisGeo = new THREE.BoxGeometry(1, 1, 1);
  const debris = Array.from({ length: DEBRIS_N }, () => { const m = new THREE.Mesh(debrisGeo, debrisMat); m.visible = false; m.userData = { t: 0, vx: 0, vy: 0, vz: 0, wx: 0, wz: 0 }; scene.add(m); return m; });
  const hulks = []; // { root, t }
  const rnd = (a, b) => a + Math.random() * (b - a);

  /** One smoke puff. dark: 0 (grey) .. 1 (black); life s */
  function puff(x, y, z, big = 1, dark = 0.5, life = 1.8) {
    const s = smoke[sn++ % SMOKE_N], u = s.userData;
    s.position.set(x + rnd(-0.3, 0.3), y, z + rnd(-0.3, 0.3));
    u.t = u.life = life * rnd(0.8, 1.2); u.big = big; u.vy = rnd(1.2, 2.2); u.vx = rnd(0.2, 0.9); u.delay = 0; u.rot = rnd(-1, 1);
    s.material.color.setScalar(0.12 + 0.35 * (1 - dark)); s.material.opacity = 0; s.material.rotation = rnd(0, 6.28);
    s.visible = true;
  }
  /** One flame tongue (bright, additive, rising and flickering) */
  function flame(x, y, z, size = 1.4) {
    const s = flames[fn++ % FLAME_N], u = s.userData;
    s.position.set(x + rnd(-0.25, 0.25), y, z + rnd(-0.25, 0.25));
    u.t = u.life = rnd(0.28, 0.5); u.big = size * rnd(0.8, 1.2); u.vy = rnd(1.6, 3); u.vx = 0; u.delay = 0; u.rot = rnd(-3, 3);
    s.material.opacity = 0; s.material.rotation = rnd(0, 6.28);
    s.visible = true;
  }
  /** The fire's light follows the burning car (call each frame while one burns; null to let it die) */
  function setFire(x, y, z) {
    if (x === null) { fireOn = 0; return; }
    fireOn = 1; fireLight.position.set(x, y + 1.2, z);
  }
  /** An explosion of radius r: fireball burst, flash, debris, lingering black smoke */
  function burst(x, y, z, r = 8) {
    const k = Math.max(0.6, r / 8);
    for (let i = 0; i < 7; i++) {
      const s = balls[bn++ % BALL_N], u = s.userData;
      s.position.set(x + rnd(-1, 1) * k, y + rnd(0, 1.2) * k, z + rnd(-1, 1) * k);
      u.t = u.life = rnd(0.55, 0.95); u.big = rnd(3.5, 6.5) * k; u.vy = rnd(0.8, 2.6); u.vx = 0; u.delay = i * 0.04; u.rot = 0;
      s.material.opacity = 0; s.material.rotation = rnd(0, 6.28); s.visible = true;
    }
    for (let i = 0; i < 12; i++) puff(x + rnd(-1.5, 1.5) * k, y + rnd(0.5, 2.5) * k, z + rnd(-1.5, 1.5) * k, rnd(1.6, 3.2) * k, 1, 3.0);
    for (let i = 0; i < 6; i++) { const f = flames[fn++ % FLAME_N], u = f.userData; f.position.set(x + rnd(-1.5, 1.5), y + rnd(0, 1), z + rnd(-1.5, 1.5)); u.t = u.life = rnd(0.5, 0.9); u.big = rnd(2, 3.5) * k; u.vy = rnd(2, 4); u.vx = 0; u.delay = 0; u.rot = 0; f.material.opacity = 0; f.visible = true; }
    for (let i = 0; i < 7; i++) {
      const m = debris[dn++ % DEBRIS_N], u = m.userData, a = Math.random() * 6.28, sp = rnd(5, 11) * Math.sqrt(k);
      m.position.set(x, y + 0.3, z); m.scale.set(rnd(0.15, 0.5), rnd(0.08, 0.25), rnd(0.2, 0.6));
      u.t = rnd(1.4, 2.2); u.vx = Math.cos(a) * sp; u.vz = Math.sin(a) * sp; u.vy = rnd(5, 11); u.wx = rnd(-8, 8); u.wz = rnd(-8, 8);
      m.visible = true;
    }
    flashT = 0.5; flashPeak = 90 * k; flashLight.position.set(x, y + 1.5, z);
  }
  /** A charred copy of `root` where it stands (shared geometry, one dark material), removed after 60 s */
  function hulk(root, life = HULK_LIFE) {
    const h = root.clone(true);
    h.traverse((o) => { if (o.isMesh) { o.material = charMat; o.castShadow = true; } if (o.isSprite || o.isLight) o.visible = false; });
    h.visible = true;
    scene.add(h);
    h.updateMatrixWorld(true);
    hulks.push({ root: h, t: life });
    return h;
  }
  const C0 = new THREE.Color(0xfff2b0), C1 = new THREE.Color(0xff7a1a), C2 = new THREE.Color(0x3a1004);
  function update(dt) {
    const time = performance.now() * 0.001;
    for (const s of smoke) if (s.visible) {
      const u = s.userData; u.t -= dt;
      if (u.t <= 0) { s.visible = false; continue; }
      const k = 1 - u.t / u.life;
      s.position.y += dt * u.vy * (1 - 0.5 * k); s.position.x += dt * u.vx;
      s.scale.setScalar((0.9 + k * 2.4) * u.big);
      s.material.opacity = Math.min(1, k * 8) * (1 - k) * 0.7;
    }
    for (const s of flames) if (s.visible) {
      const u = s.userData; u.t -= dt;
      if (u.t <= 0) { s.visible = false; continue; }
      const k = 1 - u.t / u.life;
      s.position.y += dt * u.vy;
      const fl = 0.8 + 0.4 * Math.sin(time * 40 + u.rot * 9);
      s.scale.set(u.big * (1 - 0.5 * k) * fl, u.big * (1 + 0.3 * k) * 1.3 * fl, 1);
      s.material.opacity = Math.min(1, k * 10) * (1 - k * k);
      s.material.color.copy(C0).lerp(C1, Math.min(1, k * 1.6));
    }
    for (const s of balls) if (s.visible) {
      const u = s.userData;
      if (u.delay > 0) { u.delay -= dt; s.material.opacity = 0; continue; }
      u.t -= dt;
      if (u.t <= 0) { s.visible = false; continue; }
      const k = 1 - u.t / u.life;
      s.position.y += dt * u.vy;
      s.scale.setScalar(u.big * (0.25 + 0.75 * Math.sqrt(k)));
      s.material.opacity = Math.min(1, k * 12) * (1 - k);
      if (k < 0.35) s.material.color.copy(C0).lerp(C1, k / 0.35); else s.material.color.copy(C1).lerp(C2, (k - 0.35) / 0.65);
    }
    for (const m of debris) if (m.visible) {
      const u = m.userData; u.t -= dt;
      if (u.t <= 0) { m.visible = false; continue; }
      u.vy -= 22 * dt;
      m.position.x += u.vx * dt; m.position.y += u.vy * dt; m.position.z += u.vz * dt;
      m.rotation.x += u.wx * dt; m.rotation.z += u.wz * dt;
    }
    // the fire's light flickers while a car burns; the flash is a short bright decay
    fireK += ((fireOn ? 1 : 0) - fireK) * Math.min(1, dt * 6);
    fireLight.intensity = fireK * (28 + 14 * Math.sin(time * 31) + 8 * Math.sin(time * 17.3));
    flashT = Math.max(0, flashT - dt);
    flashLight.intensity = flashPeak * (flashT / 0.5) ** 2;
    for (let i = hulks.length - 1; i >= 0; i--) {
      hulks[i].t -= dt;
      if (hulks[i].t <= 0) { scene.remove(hulks[i].root); hulks.splice(i, 1); }
    }
  }
  return { puff, flame, burst, setFire, hulk, update, charMat, get hulks() { return hulks; }, flamePositions: () => flames.filter((m) => m.visible).slice(0, 3).map((m) => [+m.position.x.toFixed(1), +m.position.y.toFixed(1), +m.position.z.toFixed(1)]), get smokeLive() { return smoke.filter((m) => m.visible).length; }, get flameLive() { return flames.filter((m) => m.visible).length; } };
}
