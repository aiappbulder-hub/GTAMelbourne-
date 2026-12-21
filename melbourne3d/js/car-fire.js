// Car fire effects: pooled smoke puffs and flames (no allocation per frame), and the charred hulks a destroyed car leaves.
// Used by js/gameplay.js (car health: bullets, blasts; smoke at 50%, fire at 20% for ~4 s, then explode()).
import * as THREE from 'three/webgpu';

const SMOKE_N = 56, FLAME_N = 24, HULK_LIFE = 60;

export function createCarFire({ scene }) {
  const smokeMat = new THREE.MeshBasicNodeMaterial({ color: 0x3a3a3c, transparent: true, opacity: 0.5, depthWrite: false });
  const flameMat = new THREE.MeshBasicNodeMaterial({ color: 0xff7a1a, transparent: true, opacity: 0.85, depthWrite: false, blending: THREE.AdditiveBlending });
  const smokeGeo = new THREE.SphereGeometry(0.3, 6, 4), flameGeo = new THREE.SphereGeometry(0.22, 6, 4);
  const mk = (geo, mat, n) => Array.from({ length: n }, () => { const m = new THREE.Mesh(geo, mat); m.visible = false; m.frustumCulled = false; m.userData.t = 0; m.userData.life = 1; scene.add(m); return m; });
  const smoke = mk(smokeGeo, smokeMat, SMOKE_N), flames = mk(flameGeo, flameMat, FLAME_N);
  let sn = 0, fn = 0;
  const charMat = new THREE.MeshStandardNodeMaterial({ color: 0x0d0d0e, roughness: 0.95, metalness: 0.1 });
  const hulks = []; // { root, t }

  function puff(x, y, z, big = 1) {
    const m = smoke[sn++ % SMOKE_N];
    m.position.set(x + (Math.random() - 0.5) * 0.4, y, z + (Math.random() - 0.5) * 0.4);
    m.userData.t = m.userData.life = 1.6 + Math.random() * 0.8;
    m.userData.big = big;
    m.visible = true;
  }
  function flame(x, y, z) {
    const m = flames[fn++ % FLAME_N];
    m.position.set(x + (Math.random() - 0.5) * 0.8, y, z + (Math.random() - 0.5) * 0.8);
    m.userData.t = m.userData.life = 0.35 + Math.random() * 0.2;
    m.visible = true;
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
  function update(dt) {
    for (const m of smoke) if (m.visible) {
      const u = m.userData; u.t -= dt;
      if (u.t <= 0) { m.visible = false; continue; }
      const k = 1 - u.t / u.life;
      m.position.y += dt * (1.4 + k);
      m.position.x += dt * 0.5;
      m.scale.setScalar((0.6 + k * 2.6) * u.big);
    }
    for (const m of flames) if (m.visible) {
      const u = m.userData; u.t -= dt;
      if (u.t <= 0) { m.visible = false; continue; }
      const k = u.t / u.life;
      m.position.y += dt * 2.2;
      m.scale.setScalar(0.4 + k * 1.3);
    }
    for (let i = hulks.length - 1; i >= 0; i--) {
      hulks[i].t -= dt;
      if (hulks[i].t <= 0) { scene.remove(hulks[i].root); hulks.splice(i, 1); }
    }
  }
  return { puff, flame, hulk, update, charMat, get hulks() { return hulks; }, get smokeLive() { return smoke.filter((m) => m.visible).length; }, get flameLive() { return flames.filter((m) => m.visible).length; } };
}
