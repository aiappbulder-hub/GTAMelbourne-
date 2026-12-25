// js/water-fx.js: splashes, spray and ripples for swimming, jetskis and cars in the water (js/swim.js, js/jetski.js). Two pooled
// instanced draws (droplets facing the camera, rings flat on the water), hidden while nothing is live. No per-frame allocation.
import * as THREE from 'three/webgpu';
import { attribute, texture, uniform, vec4 } from 'three/tsl';

const DROPS = 220, RINGS = 30;
const dot = (ring) => {
  const c = document.createElement('canvas'); c.width = c.height = 64;
  const g = c.getContext('2d'), r = g.createRadialGradient(32, 32, 0, 32, 32, 31);
  if (ring) { r.addColorStop(0.74, 'rgba(255,255,255,0)'); r.addColorStop(0.88, 'rgba(255,255,255,.5)'); r.addColorStop(1, 'rgba(255,255,255,0)'); }
  else { r.addColorStop(0, 'rgba(255,255,255,.34)'); r.addColorStop(1, 'rgba(255,255,255,0)'); }
  g.fillStyle = r; g.fillRect(0, 0, 64, 64);
  if (!ring) { // a scatter of drops in a little mist, not one ball
    g.fillStyle = '#fff';
    for (let i = 0; i < 46; i++) { const a = Math.random() * 6.283, d = Math.sqrt(Math.random()) * 27; g.globalAlpha = (0.95 - d / 40); g.beginPath(); g.arc(32 + Math.cos(a) * d, 32 + Math.sin(a) * d, 0.7 + Math.random() * 2.1 * (1 - d / 36), 0, 7); g.fill(); }
  }
  return new THREE.CanvasTexture(c);
};

export function createWaterFx({ scene, camera, night }) {
  const light = uniform(1);
  const pool = (n, geo, tex) => {
    const fade = new THREE.InstancedBufferAttribute(new Float32Array(n), 1);
    fade.setUsage(THREE.DynamicDrawUsage);
    geo.setAttribute('aFade', fade);
    const m = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, side: THREE.DoubleSide });
    const t = texture(tex);
    m.colorNode = vec4(light, light, light, t.a.mul(attribute('aFade', 'float')));
    const mesh = new THREE.InstancedMesh(geo, m, n);
    mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    mesh.frustumCulled = false; mesh.castShadow = mesh.receiveShadow = false; mesh.renderOrder = 4; mesh.visible = false; mesh.count = 0;
    scene.add(mesh);
    return { mesh, fade, list: Array.from({ length: n }, () => ({ t: 0, life: 0, x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, s: 0, g: 0, a: 1, floor: 0 })), next: 0 };
  };
  const drops = pool(DROPS, new THREE.PlaneGeometry(1, 1), dot(false));
  const rings = pool(RINGS, new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2), dot(true));
  const take = (p) => p.list[p.next = (p.next + 1) % p.list.length];
  const M = new THREE.Matrix4(), Q = new THREE.Quaternion(), P = new THREE.Vector3(), V = new THREE.Vector3(), I = new THREE.Quaternion();
  const rnd = (a) => (Math.random() - 0.5) * 2 * a;

  function drop(x, y, z, vx, vy, vz, size, life, floor, a = 0.8) {
    const d = take(drops);
    d.t = 0; d.life = life; d.x = x; d.y = y; d.z = z; d.vx = vx; d.vy = vy; d.vz = vz; d.s = size; d.a = a; d.floor = floor;
  }
  function ripple(x, y, z, size = 1.6, life = 1.4, a = 0.5) {
    const d = take(rings);
    d.t = 0; d.life = life; d.x = x; d.y = y + 0.03; d.z = z; d.s = size; d.a = a;
  }
  /** power 1: a person; 3: a car */
  function splash(x, y, z, power = 1) {
    const n = Math.min(44, 12 + power * 10);
    for (let i = 0; i < n; i++) {
      const a = (i / n) * 6.283 + rnd(0.3), r = 0.8 + Math.random() * 1.6 * Math.sqrt(power);
      drop(x + Math.cos(a) * 0.3 * power, y + 0.1, z + Math.sin(a) * 0.3 * power, Math.cos(a) * r, 1.8 + Math.random() * 2.4 * Math.sqrt(power), Math.sin(a) * r, 0.22 + Math.random() * 0.3 * power, 0.7 + Math.random() * 0.5, y);
    }
    ripple(x, y, z, 2.6 * power, 1.6, 0.8); ripple(x, y, z, 4.4 * power, 2.4, 0.5);
  }

  function update(dt) {
    light.value = 1 - 0.68 * (night?.value ?? 0);
    for (const p of [drops, rings]) {
      let n = 0;
      const flat = p === rings, f = p.fade.array;
      for (const d of p.list) {
        if (d.life <= 0) continue;
        d.t += dt;
        const k = d.t / d.life;
        if (k >= 1) { d.life = 0; continue; }
        if (!flat) {
          d.vy -= 9.8 * dt; d.x += d.vx * dt; d.y += d.vy * dt; d.z += d.vz * dt;
          if (d.y < d.floor) { d.life = 0; continue; }
        }
        const s = flat ? d.s * (0.25 + 0.75 * Math.sqrt(k)) : d.s * (1.3 + 1.7 * k);
        M.compose(P.set(d.x, d.y, d.z), flat ? I : Q.copy(camera.quaternion), V.set(s, flat ? 1 : s, s));
        p.mesh.setMatrixAt(n, M);
        f[n++] = d.a * (1 - k);
      }
      p.mesh.count = n; p.mesh.visible = n > 0;
      if (n) { p.mesh.instanceMatrix.needsUpdate = true; p.fade.needsUpdate = true; }
    }
  }
  return { splash, ripple, drop, update, light };
}
