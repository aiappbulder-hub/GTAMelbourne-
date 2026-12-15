// Driving effects for the player's car, ported from the owner's Skyline Run (skyline/src/fx.js, exhaust.js, vapour.js).
// Skyline's versions are hand-written GLSL on a road-coordinate simulation; here they are small CPU particle pools drawn as
// camera-facing quads with node (TSL) materials, so they work on WebGPU and WebGL2. Two pooled instanced meshes, so two
// draw calls in all:
//   haze (normal blending): tyre smoke from the rear wheels in a slide, handbrake or burnout (lit by night and day, red
//        from the brake lamps while young, thinner in the rain), rain spray behind the wheels on a wet road (the road
//        wetness uniform, roadState.wet), and the grey puff of a hard crash
//   glow (additive): sparks on scrapes and collisions, exhaust backfire pops on lift-off and gear shifts (cars with
//        `exhaust: true`, the Mustang), and the nitro flame from the tailpipes (replaces the plain cones of js/nitro.js)
// Pool sizes and emission drop on Low and Medium (js/quality.js); nothing is drawn or simulated when the car isn't driven.
//   const fx = createSkylineFx(scene);
//   fx.update(dt, { x, y, z, heading, vx, vz, speed, slipSpeed, hand, throttle, brake, wet, night, nitro, gear, exhaust })
//   fx.update(dt, null)   (not driving: the live particles finish and the meshes hide)
//   fx.collision(ev)  (a controllerManager collision event with the player's car)   fx.reset()   fx.count (live particles)
import * as THREE from 'three/webgpu';
import { attribute, positionGeometry, cameraViewMatrix, cameraProjectionMatrix, vec2, vec3, vec4, float, smoothstep, exp, dot, mx_noise_float } from 'three/tsl';
import { QUALITY } from './quality.js';

export const FX = {
  hazeMax: 320, glowMax: 384,        // pool sizes on High (x0.6 Medium, x0.3 Low)
  smokeRate: 60,                     // tyre smoke puffs per second per wheel at full slide
  sprayRate: 26,                     // rain spray puffs per second per wheel at full speed on a soaked road
  sprayMinSpeed: 12, sprayMinWet: 0.15,
  nitroRate: 230,                    // flame particles per second per tailpipe
  popGap: 14,                        // m/s: lift-off backfire above this speed
  mustang: { axle: 1.284, track: 0.919, tail: 2.372, pipes: [-0.056, 0.056], pipeY: 0.442 },
  generic: { axle: 1.3, track: 0.78, tail: 2.3, pipes: [-0.5, 0.5], pipeY: 0.42 }
};
const TIER = { high: 1, medium: 0.6, low: 0.3 }[QUALITY] ?? 1;
const clamp = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v));

// ---- materials (one per pool): a camera-facing quad per particle ------------------------------------------------------
// attributes per particle: pc = (x, y, z, size)   pd = (r, g, b, alpha)   ps = (seed, age 0..1, kind, 0)
function makeGeometry(max) {
  const g = new THREE.InstancedBufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, -1, 1, 0, 1, 1, 0], 3));
  g.setIndex([0, 1, 2, 2, 1, 3]);
  for (const k of ['pc', 'pd', 'ps', 'pv']) g.setAttribute(k, new THREE.InstancedBufferAttribute(new Float32Array(4 * max), 4).setUsage(THREE.DynamicDrawUsage));
  g.instanceCount = 0;
  return g;
}

function makeMaterial(additive) {
  const mat = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, side: THREE.DoubleSide, fog: false });
  mat.blending = additive ? THREE.AdditiveBlending : THREE.NormalBlending;
  const pc = attribute('pc', 'vec4'), pd = attribute('pd', 'vec4'), ps = attribute('ps', 'vec4');
  const pv = attribute('pv', 'vec4'); // (axis xyz, stretch in metres): a flame quad is elongated along the car's axis
  const eye = cameraViewMatrix.mul(vec4(pc.xyz, 1));
  const axis = cameraViewMatrix.mul(vec4(pv.xyz, 0)).xy;
  const lax = axis.length();
  const along = lax.greaterThan(0.001).select(axis.div(lax.max(0.001)), vec2(0, 1)); // (no axis: an upright billboard, not a collapsed quad)
  const across = vec2(along.y.negate(), along.x);
  const reach = pc.w.add(pv.w.mul(lax.min(1)));
  const off = across.mul(positionGeometry.x.mul(pc.w)).add(along.mul(positionGeometry.y.mul(reach)));
  mat.vertexNode = cameraProjectionMatrix.mul(vec4(eye.xy.add(off), eye.z, 1));
  const q = positionGeometry.xy;
  const r2 = dot(q, q);
  const n = mx_noise_float(vec3(q.mul(1.7).add(ps.x.mul(37.0)), ps.y.mul(1.4).add(ps.x.mul(11.0))));
  if (additive) {
    // kind 0: a soft flame/flash blob (noisy edge); kind 1: a small hard spark
    const blob = exp(r2.mul(-3.2)).mul(float(1).sub(smoothstep(0.55, 1.0, r2.add(n.mul(0.18)))));
    const spark = float(1).sub(smoothstep(0.1, 0.9, r2));
    const k = ps.z.greaterThan(0.5).select(spark, blob);
    mat.colorNode = pd.rgb;
    mat.opacityNode = k.mul(pd.a);
  } else {
    // billowing cloud: noise eats into a round falloff so each puff has its own ragged edge
    const body = float(1).sub(r2).add(n.mul(0.55));
    mat.colorNode = pd.rgb;
    mat.opacityNode = smoothstep(0.05, 0.85, body).mul(float(1).sub(smoothstep(0.55, 1.0, r2))).mul(pd.a);
  }
  return mat;
}

// ---- a ring-buffer particle pool -------------------------------------------------------------------------------------
function createPool(scene, name, max, additive, order) {
  const geo = makeGeometry(max), mesh = new THREE.Mesh(geo, makeMaterial(additive));
  mesh.name = name; mesh.frustumCulled = false; mesh.renderOrder = order; mesh.visible = false;
  scene.add(mesh);
  const P = Array.from({ length: max }, () => ({ life: 0, age: 0, x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, s0: 1, s1: 1, a: 1, r: 1, g: 1, b: 1, drag: 0, grav: 0, seed: 0, kind: 0, fire: 0, fade: 0, floor: -1e9, blue: 0, ax: 0, az: 0, stretch: 0 }));
  let head = 0, live = 0;
  const { pc, pd, ps, pv } = geo.attributes;
  return {
    mesh, get live() { return live; },
    emit(o) { const p = P[head++ % max]; p.blue = 0; p.fade = 0; p.fire = 0; p.stretch = 0; p.floor = -1e9; Object.assign(p, o); p.age = 0; p.seed = Math.random(); },
    clear() { for (const p of P) p.life = 0; live = 0; geo.instanceCount = 0; mesh.visible = false; },
    // age every particle and write the live ones; fire: colour ramp (white-blue, orange, dark red) over its life
    step(dt) {
      let n = 0;
      for (const p of P) {
        if (p.life <= 0) continue;
        p.age += dt;
        if (p.age >= p.life) { p.life = 0; continue; }
        const u = p.age / p.life, k = Math.exp(-p.drag * dt);
        p.vx *= k; p.vy = p.vy * k - p.grav * dt; p.vz *= k;
        p.x += p.vx * dt; p.y += p.vy * dt; p.z += p.vz * dt;
        if (p.y < p.floor && p.grav > 0) { p.y = p.floor; p.vy = -p.vy * 0.3; p.vx *= 0.6; p.vz *= 0.6; }
        let r = p.r, g = p.g, b = p.b;
        if (p.fire) { // hot blue core -> orange -> dark red tip (nitro); yellow-orange -> red (backfire). rgb stays under 1
          const m = (x, y, t) => x + (y - x) * clamp(t);
          if (p.blue) { const c = clamp(u * 2.2), d = clamp(u * 1.6 - 0.35); r = m(m(0.05, 1, c), 0.55, d); g = m(m(0.3, 0.42, c), 0.06, d); b = m(m(1, 0.04, c), 0.02, d); }
          else { const d = clamp(u * 1.3); r = m(1, 0.55, d); g = m(0.75, 0.07, d); b = m(0.25, 0.02, d); }
        }
        pc.setXYZW(n, p.x, p.y, p.z, p.s0 + (p.s1 - p.s0) * Math.sqrt(u));
        const fade = Math.min(clamp(p.age / 0.05), p.fade ? (1 - u) : (1 - u) * (1 - u) * 1.6);
        pd.setXYZW(n, r, g, b, p.a * clamp(fade));
        ps.setXYZW(n, p.seed, u, p.kind, 0);
        pv.setXYZW(n, p.ax, 0, p.az, p.stretch);
        n++;
      }
      live = n; geo.instanceCount = n; mesh.visible = n > 0;
      if (n) pc.needsUpdate = pd.needsUpdate = ps.needsUpdate = pv.needsUpdate = true;
    }
  };
}

export function createSkylineFx(scene, opts = {}) {
  const haze = createPool(scene, 'Skyline FX haze', Math.max(24, Math.round(FX.hazeMax * TIER)), false, 5);
  const glow = createPool(scene, 'Skyline FX glow', Math.max(48, Math.round(FX.glowMax * TIER)), true, 6);
  const rnd = (a, b) => a + Math.random() * (b - a);
  let carry = { smoke: [0, 0], spray: [0, 0], nitro: [0, 0] };
  let prevThrottle = 0, prevGear = 0, pops = [], popClock = 0, wasNitro = false, scrapeAt = 0, lastT = 0;

  const api = {
    haze, glow,
    get count() { return haze.live + glow.live; },
    reset() { haze.clear(); glow.clear(); carry = { smoke: [0, 0], spray: [0, 0], nitro: [0, 0] }; pops = []; prevThrottle = 0; },
    update(dt, s) {
      dt = Math.min(dt, 0.05);
      if (s && dt > 0) drive(dt, s);
      else { pops = []; prevThrottle = 0; }
      haze.step(dt); glow.step(dt);
    },
    /** A crash or scrape involving the player's car: sparks, and a puff of dust on a hard hit (ev: x, y, z, nx, nz, speed) */
    collision(ev, car) {
      const sp = Math.abs(ev.speed || 0);
      if (!(sp > 1.5)) return;
      const t = performance.now();
      if (t - scrapeAt < 40) return; // (a grinding scrape reports every frame)
      scrapeAt = t;
      const nx = ev.nx || 0, nz = ev.nz || 0, n = Math.round(clamp((4 + sp * 1.1) * Math.sqrt(TIER), 0, 36));
      const vx = car?.vx || 0, vz = car?.vz || 0;
      for (let i = 0; i < n; i++) {
        const v = rnd(2, 4 + sp * 0.5), a = rnd(-1.2, 1.2), c = Math.cos(a), si = Math.sin(a);
        glow.emit({ life: rnd(0.25, 0.7), x: ev.x, y: Math.max(0.1, ev.y || 0.5) + rnd(-0.2, 0.2), z: ev.z,
          vx: vx * 0.4 + (nx * c - nz * si) * v + rnd(-1, 1), vy: rnd(1, 4.5), vz: vz * 0.4 + (nz * c + nx * si) * v + rnd(-1, 1),
          s0: 0.045, s1: 0.025, a: 1, r: 3.2, g: 1.7, b: 0.5, fire: 0, floor: (car?.position?.y ?? (ev.y || 0.5) - 0.5) + 0.03, drag: 1.2, grav: 12, kind: 1 });
      }
      glow.emit({ life: 0.12, x: ev.x, y: ev.y || 0.5, z: ev.z, vx: 0, vy: 0, vz: 0, s0: 0.5, s1: 1.1, a: 0.9, r: 3, g: 1.5, b: 0.5, kind: 0 });
      if (sp > 5) for (let i = 0; i < 5; i++) {
        haze.emit({ life: rnd(0.8, 1.5), x: ev.x + rnd(-0.3, 0.3), y: (ev.y || 0.5) - 0.1, z: ev.z + rnd(-0.3, 0.3), vx: vx * 0.3 + rnd(-1, 1), vy: rnd(0.4, 1.2), vz: vz * 0.3 + rnd(-1, 1),
          s0: 0.5, s1: 1.5 + sp * 0.04, a: 0.35, r: 0.45, g: 0.43, b: 0.4, drag: 2, grav: 0, kind: 0 });
      }
    }
  };

  function drive(dt, s) {
    const L = s.exhaust ? FX.mustang : FX.generic;
    const sin = Math.sin(s.heading), cos = Math.cos(s.heading);
    const fx = sin, fz = cos, rx = cos, rz = -sin; // forward and right, on the ground
    const speed = Math.abs(s.speed), vx = s.vx ?? fx * s.speed, vz = s.vz ?? fz * s.speed;
    const night = clamp(s.night || 0), wet = clamp(s.wet || 0);
    // daylight tint for the haze: pale grey in the day, dark and cool at night
    const lit = 1.0 - 0.2 * night;
    const slide = clamp((Math.abs(s.slipSpeed || 0) - 2.2) / 3.8);
    const burn = s.hand && speed > 2 ? 0.85 : 0;
    const smokeK = Math.max(slide, burn) * clamp((speed - 2) / 6) * (1 - 0.64 * wet);
    const brake = (s.hand || s.brake) ? 1 : 0;
    const wheels = [-1, 1];

    if (smokeK > 0.05) for (const side of [0, 1]) {
      carry.smoke[side] += dt * FX.smokeRate * smokeK * TIER;
      while (carry.smoke[side] >= 1) {
        carry.smoke[side]--;
        const k = wheels[side], bx = s.x - fx * L.axle + rx * L.track * k, bz = s.z - fz * L.axle + rz * L.track * k;
        haze.emit({ life: rnd(2.2, 2.8), x: bx + rnd(-0.1, 0.1), y: (s.y || 0) + 0.5, z: bz + rnd(-0.1, 0.1),
          vx: vx * 0.6 + rx * k * rnd(0.3, 1.1) + rnd(-0.3, 0.3), vy: rnd(0.5, 1.2), vz: vz * 0.6 + rz * k * rnd(0.3, 1.1) + rnd(-0.3, 0.3),
          s0: 0.8, s1: rnd(2.2, 3.0), a: clamp(0.4 + 0.15 * smokeK), fade: 1, r: (0.82 + brake * 0.08) * lit, g: 0.8 * lit, b: 0.78 * lit, drag: 2.4, grav: -0.1, kind: 0 });
      }
    } else carry.smoke[0] = carry.smoke[1] = 0;

    // rain spray: a fine mist thrown up and back behind the rear wheels on a wet road
    const sprayK = clamp((wet - FX.sprayMinWet) / 0.6) * clamp((speed - FX.sprayMinSpeed) / 25);
    if (sprayK > 0.02 && !s.hand) for (const side of [0, 1]) {
      carry.spray[side] += dt * FX.sprayRate * sprayK * TIER;
      while (carry.spray[side] >= 1) {
        carry.spray[side]--;
        const k = wheels[side], bx = s.x - fx * L.axle + rx * L.track * k, bz = s.z - fz * L.axle + rz * L.track * k;
        haze.emit({ life: rnd(0.6, 1.1), x: bx, y: (s.y || 0) + 0.15, z: bz, vx: vx * 0.7 + rx * k * rnd(0.2, 1.4), vy: rnd(0.8, 1.9), vz: vz * 0.7 + rz * k * rnd(0.2, 1.4),
          s0: 0.2, s1: rnd(0.9, 1.4), a: 0.2 * sprayK + 0.04, r: 0.55 * (0.5 + lit * 0.6), g: 0.57 * (0.5 + lit * 0.6), b: 0.6 * (0.5 + lit * 0.6), drag: 2.2, grav: -0.2, kind: 0 });
      }
    } else carry.spray[0] = carry.spray[1] = 0;

    // exhaust: nitro stream, and backfire pops on lift-off and shifts
    const pipes = L.pipes.map((px) => ({ x: s.x - fx * L.tail + rx * px, y: (s.y || 0) + L.pipeY, z: s.z - fz * L.tail + rz * px }));
    if (s.nitro) {
      for (let i = 0; i < pipes.length; i++) {
        carry.nitro[i] += dt * FX.nitroRate * Math.sqrt(TIER);
        while (carry.nitro[i] >= 1) {
          carry.nitro[i]--;
          const p = pipes[i], back = rnd(4, 8);
          glow.emit({ life: rnd(0.1, 0.2), x: p.x + vx * -0.01 + rnd(-0.03, 0.03), y: p.y + rnd(-0.03, 0.03), z: p.z, vx: vx * 0.85 - fx * back + rnd(-0.9, 0.9), vy: rnd(-0.2, 0.7), vz: vz * 0.85 - fz * back + rnd(-0.9, 0.9),
            s0: 0.2, s1: 0.5, a: 0.6, fire: 1, blue: 1, ax: fx, az: fz, stretch: 2.6, drag: 3, grav: 0, kind: 0 });
        }
      }
      if (!wasNitro) for (const p of pipes) glow.emit({ life: 0.14, x: p.x, y: p.y, z: p.z, vx: vx, vy: 0, vz: vz, s0: 0.2, s1: 0.4, a: 0.8, fire: 1, blue: 1, kind: 0 }); // ignition flash
    }
    wasNitro = !!s.nitro;
    if (s.exhaust) {
      const th = s.throttle || 0;
      if (prevThrottle > 0.5 && th < 0.1 && speed > FX.popGap && Math.random() < 0.85 && !s.nitro) {
        const n = 2 + Math.floor(Math.random() * 3);
        for (let i = 0; i < n; i++) pops.push({ at: 0.04 + i * rnd(0.07, 0.14) + (i ? 0.05 : 0), big: i === 0 ? 1 : 0.6 });
        popClock = 0;
      }
      if (s.gear && prevGear && s.gear > prevGear && th > 0.4 && speed > 6) pops.push({ at: 0.02, big: 0.5, both: Math.random() < 0.5 });
      prevThrottle = th; prevGear = s.gear || 0;
      if (pops.length) {
        popClock += dt;
        pops = pops.filter((q) => {
          if (popClock < q.at) return true;
          const idx = q.both ? [0, 1] : [Math.random() < 0.5 ? 0 : 1];
          for (const i of idx) {
            const p = pipes[i], m = Math.round((7 + 6 * q.big) * Math.sqrt(TIER));
            for (let j = 0; j < m; j++) glow.emit({ life: rnd(0.08, 0.2) * (0.6 + q.big * 0.5), x: p.x, y: p.y, z: p.z, vx: vx * 0.9 - fx * rnd(3, 9) + rnd(-0.6, 0.6), vy: rnd(0, 1), vz: vz * 0.9 - fz * rnd(3, 9) + rnd(-0.6, 0.6),
              s0: 0.07, s1: 0.2 + 0.15 * q.big, a: 0.8, fire: 1, ax: fx, az: fz, stretch: 0.5, drag: 3.5, grav: 0, kind: 0 });
            for (let j = 0; j < 4; j++) glow.emit({ life: rnd(0.2, 0.5), x: p.x, y: p.y, z: p.z, vx: vx * 0.8 - fx * rnd(2, 8) + rnd(-2, 2), vy: rnd(0.5, 3), vz: vz * 0.8 - fz * rnd(2, 8) + rnd(-2, 2),
              s0: 0.04, s1: 0.02, a: 1, r: 3.2, g: 1.6, b: 0.4, floor: (s.y || 0) + 0.03, drag: 1.5, grav: 10, kind: 1 });
          }
          return false;
        });
      }
    } else { prevThrottle = 0; prevGear = 0; pops = []; }
  }
  return api;
}
