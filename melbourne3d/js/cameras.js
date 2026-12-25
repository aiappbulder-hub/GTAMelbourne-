import * as THREE from 'three/webgpu';
import { Q } from './quality.js';
import { NITRO } from './nitro.js';
import { SCENIC_VIEWS } from './city-config.js';
import { terrainHeight, floorAt } from './terrain.js';

// Chase, action, cockpit, fixed-location and aerial cameras, with mouse/touch orbit and zoom.

const CAMERA_PRESETS = [
  { id: 'chase',       name: '3rd-Person Chase',         category: 'follow', fov: 56 },
  { id: 'action',      name: 'Low-Angle Action',         category: 'follow', fov: 60 },
  { id: 'pov',         name: 'First-Person / Cockpit',   category: 'follow', fov: 68 },
  { id: 'centralPark', name: 'Central Park Oasis',       category: 'scenic', fov: 52 },
  { id: 'fifthAve',    name: '5th Ave & Empire State',   category: 'scenic', fov: 48 },
  { id: 'timesSquare', name: 'Times Square Crossroads',  category: 'scenic', fov: 58 },
  { id: 'chryslerGCT', name: '42nd St · Chrysler & GCT', category: 'scenic', fov: 50 },
  { id: 'observatory', name: 'Empire State 86th Deck',   category: 'scenic', fov: 52 },
  { id: 'bryantPark',  name: 'Bryant Park & NYPL',       category: 'scenic', fov: 52 },
  { id: 'waterfront',  name: 'East River & Skyline',     category: 'scenic', fov: 46 },
  { id: 'drone',       name: 'Auto-Director Aerial',     category: 'scenic', fov: 50 }
];
// A city with its own scenic views (Melbourne) renames the presets
if (SCENIC_VIEWS) for (const p of CAMERA_PRESETS) if (SCENIC_VIEWS[p.id]) p.name = SCENIC_VIEWS[p.id].name;

class CameraSystem {
  constructor(domElement, controllerManager) {
    this.domElement = domElement;
    this.controllerManager = controllerManager;

    this.camera = new THREE.PerspectiveCamera(
      56,
      window.innerWidth / window.innerHeight,
      0.35,
      Q.cameraFar // (js/quality.js; 60 km on high:) at 1:1 the boroughs & harbor run out ~20-40 km to the fogged horizon (reversed float depth keeps precision)
    );

    this.activePresetId = 'chase';
    this.orbitYawOffset = 0.0;
    this.orbitPitchOffset = 0.09;
    this.zoomMultiplier = 1.0;
    this.isDragging = false;
    this.userOrbitTimer = 0;

    this.currentPos = new THREE.Vector3(0, 10, 380);
    this.currentLookAt = new THREE.Vector3(0, 8, 440);
    this.initialized = false;

    // Follow cameras (chase / action) are smoothed relative to the followed entity, see update()
    this.followEntity = null;
    this.followOffset = new THREE.Vector3();
    this.followLookOffset = new THREE.Vector3();
    this.followBaseY = 0;
    this.smoothedSpeed = 0;
    this._desiredPos = new THREE.Vector3();
    this._desiredLook = new THREE.Vector3();

    this.bindPointerControls();
  }

  bindPointerControls() {
    const canvas = this.domElement;
    const pointers = new Map();
    canvas.style.touchAction = 'none';

    canvas.addEventListener('pointerdown', (e) => {
      if (e.button !== 0 || pointers.size >= 2) return;
      // on foot the mouse is the shooter's (js/gun-aim.js). (Cancelling its pointerdown here would also stop every mousedown and
      // mousemove until the button came up)
      if (e.pointerType === 'mouse' && this.controllerManager?.activeMode === 'person' && this.controllerManager.look) return;
      // Only two touch pointers may share a gesture; mouse and pen drags stay independent.
      if (pointers.size && (e.pointerType !== 'touch' || pointers.values().next().value.type !== 'touch')) return;
      e.preventDefault();
      pointers.set(e.pointerId, { x: e.clientX, y: e.clientY, type: e.pointerType });
      try { canvas.setPointerCapture(e.pointerId); } catch { /* (not allowed: the mouse is captured) */ }
      this.isDragging = true;
      this.userOrbitTimer = 4.0;
    });

    canvas.addEventListener('pointermove', (e) => {
      const pointer = pointers.get(e.pointerId);
      if (!pointer) return;
      e.preventDefault();
      const dx = e.clientX - pointer.x;
      const dy = e.clientY - pointer.y;
      const pair = pointers.size === 2 ? [...pointers.values()] : null;
      const previousDistance = pair ? Math.hypot(pair[0].x - pair[1].x, pair[0].y - pair[1].y) : 0;
      pointer.x = e.clientX;
      pointer.y = e.clientY;

      if (pair) {
        const distance = Math.hypot(pair[0].x - pair[1].x, pair[0].y - pair[1].y);
        if (previousDistance > 1 && distance > 1) {
          this.zoomMultiplier = Math.max(0.45, Math.min(2.4, this.zoomMultiplier * previousDistance / distance));
        }
      } else {
        this.orbitYawOffset -= dx * 0.0065;
        this.orbitPitchOffset = Math.max(-0.32, Math.min(0.68, this.orbitPitchOffset + dy * 0.005));
      }
      this.userOrbitTimer = 4.0;
    });

    const releasePointer = (id) => {
      if (!pointers.delete(id)) return;
      this.isDragging = pointers.size > 0;
      if (canvas.hasPointerCapture(id)) canvas.releasePointerCapture(id);
    };
    for (const type of ['pointerup', 'pointercancel', 'lostpointercapture']) {
      canvas.addEventListener(type, (e) => releasePointer(e.pointerId));
    }
    const clearPointers = () => {
      for (const id of pointers.keys()) releasePointer(id);
    };
    this._clearPointers = clearPointers;
    window.addEventListener('blur', clearPointers);
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) clearPointers();
    });

    canvas.addEventListener('wheel', (e) => {
      e.preventDefault();
      const mode = this.controllerManager?.activeMode;
      if (mode === 'person' || mode === 'car') return; // on foot the wheel changes weapon, in a car the radio station (js/gameplay.js); it zooms in the helicopter and on a bike
      this.zoomMultiplier = Math.max(0.45, Math.min(2.4, this.zoomMultiplier + e.deltaY * 0.001));
    }, { passive: false });
  }

  setCameraPreset(presetId, snapImmediately = false) {
    const preset = CAMERA_PRESETS.find((p) => p.id === presetId);
    if (!preset) return;
    this.activePresetId = preset.id;
    this.camera.fov = preset.fov;
    this.camera.updateProjectionMatrix();
    if (snapImmediately) {
      this.initialized = false;
    }
  }

  applyGamepadInput(lookX, lookY, zoom, dt) {
    if (!(dt > 0) || !Number.isFinite(dt)) return;
    if (this.activePresetId !== 'chase' && this.activePresetId !== 'pov') return;
    // POV uses the orbit angles, but only chase renders a zoomed camera distance.
    if (this.activePresetId !== 'chase') zoom = 0;
    if (!lookX && !lookY && !zoom) return;
    this.orbitYawOffset -= lookX * 2.0 * dt;
    this.orbitPitchOffset = Math.max(-0.32, Math.min(0.68, this.orbitPitchOffset + lookY * 1.25 * dt));
    this.zoomMultiplier = Math.max(0.45, Math.min(2.4, this.zoomMultiplier + zoom * 0.9 * dt));
    this.userOrbitTimer = 4.0;
  }

  resetOrbit() {
    this.orbitYawOffset = 0;
    this.orbitPitchOffset = 0.09;
    this.zoomMultiplier = 1;
    this.userOrbitTimer = 0;
  }

  resetForTeleport() {
    // Arrive with a fresh chase view, without carrying a previous drive or gesture into the destination.
    this._clearPointers();
    this.isDragging = false;
    this.resetOrbit();
    this.smoothedSpeed = 0;
    this.followEntity = null;
    this.followOffset.set(0, 0, 0);
    this.followLookOffset.set(0, 0, 0);
    this.followBaseY = 0;
    this._hvCam = null;
    this._look = null;
    this.setCameraPreset('chase', true);
  }

  getActivePreset() {
    return CAMERA_PRESETS.find((p) => p.id === this.activePresetId) || CAMERA_PRESETS[0];
  }

  onResize(width, height) {
    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();
  }

  /**
   * On foot with the mouse captured, or a gun up (js/gun-aim.js `view`): over the right shoulder, or from the eyes in first
   * person and through a scope. The direction is exactly the view's own, never eased; only the camera's place glides, when the
   * framing changes. The arm shortens for a wall or the ground behind (in at once, out gently) instead of sliding round it.
   */
  updateLook(entity, L, dt) {
    const P = entity.position, eyes = L.first || L.scoped;
    const cp = Math.cos(L.pitch), sp = Math.sin(L.pitch), ax = Math.sin(L.yaw), az = Math.cos(L.yaw), rx = -az, rz = ax;
    if (!this._look) this._look = { t: 0, from: new THREE.Vector3().subVectors(this.currentPos, P), eyes, y: P.y, arm: 1, dur: 0.22, off: new THREE.Vector3() };
    const S = this._look;
    if (S.eyes !== eyes) { S.eyes = eyes; S.from.copy(S.off); S.t = 0; S.dur = 0.07; }
    // (kerbs and steps are eased; a jump or a fall isn't)
    S.y = entity.airborne || Math.abs(P.y - S.y) > 0.7 ? P.y : S.y + (P.y - S.y) * (1 - Math.exp(-dt * 18));
    const to = this._desiredPos;
    if (eyes) to.set(P.x + ax * 0.12, S.y + 1.66, P.z + az * 0.12);
    else {
      const side = 0.5 + 0.08 * L.k, lift = entity.swimLift || 0, back = 3.0 - 1.25 * L.k + lift, h = 1.6 + lift * 0.9; // (lift: swimming, js/swim.js)
      const wall = (ox, oy, oz, dx, dy, dz, len) => this.wallRay?.(ox, oy, oz, dx, dy, dz, len) ?? len;
      const s = Math.max(0.05, wall(P.x, S.y + h, P.z, rx, 0, rz, side + 0.3) - 0.3); // (the shoulder's own side, with a wall there)
      const sx = P.x + rx * Math.min(side, s), sy = S.y + h, sz = P.z + rz * Math.min(side, s);
      let d = Math.min(back, Math.max(0.25, wall(sx, sy, sz, -ax * cp, -sp, -az * cp, back + 0.35) - 0.35));
      for (let k = 1; k <= 10; k++) {
        const f = (d * k) / 10, x = sx - ax * cp * f, y = sy - sp * f, z = sz - az * cp * f;
        if (y < floorAt(x, z, y + 0.4) + 0.22) { d = Math.max(0.25, (d * (k - 1)) / 10); break; }
      }
      const arm = d / back;
      S.arm = arm < S.arm ? arm : Math.min(arm, S.arm + dt * 2.2);
      const r = back * S.arm;
      to.set(sx - ax * cp * r, sy - sp * r, sz - az * cp * r);
    }
    S.t = Math.min(1, S.t + dt / S.dur);
    const k = S.t * S.t * (3 - 2 * S.t);
    S.off.subVectors(to, P);
    if (k < 1) S.off.lerpVectors(S.from, S.off, k);
    this.currentPos.copy(P).add(S.off);
    this.currentLookAt.set(this.currentPos.x + ax * cp * 20, this.currentPos.y + sp * 20, this.currentPos.z + az * cp * 20);
    this.personYaw = L.yaw;
    this.orbitYawOffset = 0;
    this.initialized = true;
    this.followEntity = null;
    this.aimSettled = S.t >= 1;
    const cam = this.camera;
    cam.position.copy(this.currentPos);
    cam.lookAt(this.currentLookAt);
    // the lens: in and out of a scope at once, the rest over about a tenth of a second
    const fov = L.scoped || this._scoped ? L.fov : cam.fov + (L.fov - cam.fov) * (1 - Math.exp(-dt * 20));
    this._scoped = L.scoped;
    const near = L.first && !L.scoped ? 0.02 : 0.2; // (the gun in the hands is drawn small and close: js/viewmodel.js)
    if (Math.abs(cam.fov - fov) > 0.01 || cam.near !== near) { cam.fov = fov; cam.near = near; cam.updateProjectionMatrix(); }
    cam.updateMatrixWorld();
  }

  update(dt, elapsed) {
    const entity = this.controllerManager.getActiveEntity();
    // first person on the bicycle (js/bicycle.js): from the rider's eyes over the handlebars
    if (entity.povCamera && this.activePresetId === 'pov') { this._bikePov = true; entity.povCamera(this, dt); return; }
    if (this._bikePov) { this._bikePov = false; this.camera.near = 0.35; this.camera.fov = this.getActivePreset().fov; this.camera.updateProjectionMatrix(); }
    const L = this.controllerManager.look;
    if (L?.on && entity.type === 'person' && (this.activePresetId === 'chase' || this.activePresetId === 'pov')) { this.updateLook(entity, L, dt); return; }
    if (this._look) { // back to the follow camera, from where the view is
      this._look = null; this._scoped = false; this.aimSettled = false; this.followEntity = null;
      this.camera.near = 0.35; this.camera.updateProjectionMatrix();
      this.orbitPitchOffset = 0.09;
    }
    // A car on Skyline Run's handling (js/skyline-handling.js) gets Skyline's own chase camera on the default preset
    if (this.activePresetId === 'chase' && entity.type === 'car' && entity.handlingMode === 'skyline' && entity.skyline) {
      this.updateSkylineChase(entity, dt);
      return;
    }
    this._sky = null;
    // A car on Highvale's handling (js/highvale-handling.js, every player car by default) gets Highvale's chase camera
    if (this.activePresetId === 'chase' && entity.type === 'car' && entity.handlingMode === 'highvale' && entity.highvale) {
      this.updateHighvaleChase(entity, dt, elapsed);
      return;
    }
    this._hvCam = null;
    const desiredPos = this._desiredPos;
    const desiredLook = this._desiredLook;

    if (this.userOrbitTimer > 0 && !this.isDragging) {
      this.userOrbitTimer = Math.max(0, this.userOrbitTimer - dt);
    }

    if (!this.isDragging && this.userOrbitTimer <= 0 && Math.abs(entity.speed) > 0.5) {
      this.orbitYawOffset -= Math.round(this.orbitYawOffset / (Math.PI * 2)) * (Math.PI * 2);
      this.orbitYawOffset += (0.0 - this.orbitYawOffset) * (1 - Math.exp(-dt * 2.2));
    }

    // The follow cameras pull back with speed, eased so that they drift back as the entity speeds up (and in as it
    // slows down); speedLag is about how far their former world-space smoothing left them trailing at 60 FPS
    this.smoothedSpeed += (Math.abs(entity.speed) - this.smoothedSpeed) * (1 - Math.exp(-dt * 3.0));
    const speedLag = this.smoothedSpeed * 0.1;

    // On foot the camera swings round behind the player lazily (and not while standing still), so the
    // camera-relative movement keys keep their meaning (controllers.js); vehicles keep it locked behind them
    if (entity.type === 'person') {
      if (this.personYaw === undefined || !this.initialized) this.personYaw = entity.heading;
      let d = entity.heading - this.personYaw;
      d = Math.atan2(Math.sin(d), Math.cos(d));
      const follow = Math.min(1, Math.abs(entity.speed) / 3) * 1.6;
      this.personYaw += d * Math.min(1, follow * dt);
    } else {
      this.personYaw = entity.heading;
    }
    const totalYaw = (entity.type === 'person' ? this.personYaw : entity.heading) + this.orbitYawOffset;

    // A city with its own scenic views (Melbourne) takes them instead of New York's built-in ones below
    const view = SCENIC_VIEWS && SCENIC_VIEWS[this.activePresetId];
    switch (view ? 'cityView' : this.activePresetId) {
      case 'cityView': {
        if (view.centre) {
          // circling the centre
          const [cx, cy, cz] = view.centre;
          const angle = elapsed * 0.07 + 0.65;
          const radius = 820.0 + Math.sin(elapsed * 0.23) * 140.0;
          desiredPos.set(cx + Math.cos(angle) * radius, 330.0 + Math.cos(elapsed * 0.19) * 90.0, cz + Math.sin(angle) * radius);
          desiredLook.set(cx, cy, cz);
        } else {
          const sway = Math.sin(elapsed * 0.22) * 2.5;
          desiredPos.set(view.pos[0] + sway, view.pos[1], view.pos[2]);
          desiredLook.set(view.look[0], view.look[1], view.look[2]);
        }
        break;
      }
      case 'chase': {
        const dist = entity.chaseDistance * this.zoomMultiplier * (1 + Math.min(0.4, this.smoothedSpeed * 0.01));
        const height = entity.chaseHeight * this.zoomMultiplier + Math.sin(this.orbitPitchOffset) * dist * 0.85;
        const horizDist = Math.cos(this.orbitPitchOffset) * dist + speedLag;

        // (kept over a rise in the ground behind; a floor far above the entity is a tunnel's or a cutting's side, which
        // the camera arm below keeps the camera out of, rather than lifting it up to the ground over the tunnel)
        const backX = entity.position.x - Math.sin(totalYaw) * horizDist, backZ = entity.position.z - Math.cos(totalYaw) * horizDist;
        const backFloor = 0.65 + floorAt(backX, backZ, entity.position.y + height);
        desiredPos.set(backX, backFloor < entity.position.y + height + 1.5 ? Math.max(backFloor, entity.position.y + height) : entity.position.y + height, backZ);

        this._floorRef = entity.position.y + 1.5; // (the floor the camera keeps above is the one at the entity's level)
        const lookUpBias = entity.type === 'helicopter' ? 0.2 : (entity.type === 'car' ? 0.52 : 1.55);
        const lookYaw = entity.type === 'person' ? totalYaw : entity.heading;
        desiredLook.set(
          entity.position.x + Math.sin(lookYaw) * 5.2,
          entity.position.y + entity.cameraTargetOffset.y + lookUpBias,
          entity.position.z + Math.cos(lookYaw) * 5.2
        );
        break;
      }

      case 'action': {
        const sideOffset = entity.type === 'car' ? 2.65 : (entity.type === 'helicopter' ? 4.2 : 0.95);
        const backDist = (entity.type === 'car' ? 3.6 : (entity.type === 'helicopter' ? 8.5 : 2.8)) + speedLag;
        const lowY = entity.type === 'helicopter' ? entity.position.y + 1.2 : entity.position.y + 0.92;

        desiredPos.set(
          entity.position.x - Math.sin(entity.heading) * backDist + Math.cos(entity.heading) * sideOffset,
          Math.max(0.55, lowY),
          entity.position.z - Math.cos(entity.heading) * backDist - Math.sin(entity.heading) * sideOffset
        );
        desiredLook.set(
          entity.position.x + Math.sin(entity.heading) * 3.2,
          entity.position.y + 1.05,
          entity.position.z + Math.cos(entity.heading) * 3.2
        );
        break;
      }

      case 'pov': {
        let fwdOffset = 0.35;
        let eyeY = 1.68;
        if (entity.type === 'car') {
          fwdOffset = 0.55;
          eyeY = 1.52;
        } else if (entity.type === 'cyclist') {
          fwdOffset = 0.35;
          eyeY = 1.55;
        } else if (entity.type === 'helicopter') {
          fwdOffset = 1.65;
          eyeY = 1.65;
        }

        desiredPos.set(
          entity.position.x + Math.sin(entity.heading) * fwdOffset,
          entity.position.y + eyeY,
          entity.position.z + Math.cos(entity.heading) * fwdOffset
        );
        desiredLook.set(
          entity.position.x + Math.sin(totalYaw) * 40.0,
          entity.position.y + eyeY + Math.sin(-this.orbitPitchOffset) * 18.0 + 1.5,
          entity.position.z + Math.cos(totalYaw) * 40.0
        );
        break;
      }

      case 'centralPark': {
        // Above the southern canopy, looking across The Pond toward the park and skyline.
        const sway = Math.sin(elapsed * 0.22) * 3.5;
        desiredPos.set(-70.0 + sway, 26.0, -1425.0);
        desiredLook.set(-250.0, 6.5, -1690.0);
        break;
      }

      case 'fifthAve': {
        // 5th Avenue & 42nd St looking South down the 5th Ave canyon toward the Empire State Building
        const sway = Math.sin(elapsed * 0.25) * 1.8;
        desiredPos.set(0.0 + sway, 6.5, -20.0);
        desiredLook.set(-60.0, 150.0, 686.0);
        break;
      }

      case 'timesSquare': {
        // Times Square & Broadway looking across Duffy Square red steps and One Times Square billboards
        const sway = Math.sin(elapsed * 0.3) * 3.0;
        desiredPos.set(-603.0 + sway, 5.5, -290.0);
        desiredLook.set(-566.0, 40.0, -40.0);
        break;
      }

      case 'chryslerGCT': {
        // Park Ave & 42nd St intersection looking straight at Grand Central, MetLife, and Chrysler Building Crown
        const sway = Math.cos(elapsed * 0.22) * 2.5;
        desiredPos.set(300.0 + sway, 9.5, 95.0);
        desiredLook.set(470.0, 120.0, -50.0);
        break;
      }

      case 'observatory': {
        // Empire State Building 86th Floor Deck looking North-East across Midtown skyline
        const pan = Math.sin(elapsed * 0.18) * 80.0;
        desiredPos.set(-58.0, 322.0, 660.0);
        desiredLook.set(420.0 + pan, 150.0, -200.0);
        break;
      }

      case 'bryantPark': {
        // Inside Bryant Park Great Lawn looking East toward NYPL portico, One Vanderbilt & Chrysler Building
        const sway = Math.sin(elapsed * 0.25) * 1.5;
        const lawn = { minX: -260, maxX: -150, minZ: 40, maxZ: 120, top: 1.3 }; // (New York's lawn: the scenic view below replaces this in Melbourne)
        const lz = (lawn.minZ + lawn.maxZ) * 0.5;
        desiredPos.set(lawn.minX + 18.0, lawn.top + 1.7, lz + sway);
        desiredLook.set(lawn.maxX + 260.0, 70.0, lz - 60.0);
        break;
      }

      case 'waterfront': {
        // Over the shimmering East River looking across the FDR Drive, Queensboro Bridge & Midtown Skyline
        const drift = Math.sin(elapsed * 0.15) * 40.0;
        desiredPos.set(1640.0, 60.0, 60.0 + drift);
        desiredLook.set(150.0, 150.0, -150.0);
        break;
      }

      case 'drone': {
        const angle = elapsed * 0.07 + 0.65;
        const radius = 720.0 + Math.sin(elapsed * 0.23) * 140.0;
        const alt = 330.0 + Math.cos(elapsed * 0.19) * 90.0;
        desiredPos.set(
          Math.cos(angle) * radius + 60.0,
          alt,
          Math.sin(angle) * radius + 250.0
        );
        desiredLook.set(60.0, 160.0, 250.0);
        break;
      }
    }

    if (!this.initialized || this.activePresetId === 'pov') {
      this.currentPos.copy(desiredPos);
      this.currentLookAt.copy(desiredLook);
      this.initialized = true;
      this.followEntity = null; // the follow cameras re-anchor from here
    } else if (this.activePresetId === 'chase' || this.activePresetId === 'action') {
      // Smoothed in the followed entity's frame rather than in world space. A world-space follower trails a moving
      // target by a distance that depends on the frame time (about speed x dt), so with uneven frame times the camera
      // surged back and forth behind an accelerating or fast car. Relative to the entity a steady drive keeps the
      // camera steady, while turns, orbit drags, zoom & the speed pull-back are still eased. The entity's height is
      // eased in world space (curbs, park lawns, jumps, the helicopter climbing).
      if (this.followEntity !== entity) {
        // preset or mode switch: start from where the camera is and glide over to the new framing
        this.followEntity = entity;
        this.followBaseY = entity.position.y;
        this.followOffset.subVectors(this.currentPos, entity.position);
        this.followLookOffset.subVectors(this.currentLookAt, entity.position);
      }
      const k = 1 - Math.exp(-dt * 8.5);
      this.followBaseY += (entity.position.y - this.followBaseY) * k;
      this.followOffset.lerp(desiredPos.sub(entity.position), k);
      this.followLookOffset.lerp(desiredLook.sub(entity.position), k);
      this.currentPos.set(entity.position.x, this.followBaseY, entity.position.z).add(this.followOffset);
      this.currentLookAt.set(entity.position.x, this.followBaseY, entity.position.z).add(this.followLookOffset);
      this.clampArm(entity, dt);
    } else {
      this.followEntity = null;
      const k = 1 - Math.exp(-dt * 8.5);
      this.currentPos.lerp(desiredPos, k);
      this.currentLookAt.lerp(desiredLook, k);
    }

    // never under the hills (the follow cameras: clampArm)
    if (!this.followEntity) this.currentPos.y = Math.max(this.currentPos.y, floorAt(this.currentPos.x, this.currentPos.z, Math.min(this.currentPos.y, this._floorRef ?? Infinity)) + 0.55);
    this.camera.position.copy(this.currentPos);
    // Nitrous (js/nitro.js): a slight extra shake while the boost is on (a smooth wobble, not per-frame noise)
    const nitroOn = entity.type === 'car' && !!entity.nitroActive;
    this._nitroK = (this._nitroK || 0) + ((nitroOn ? 1 : 0) - (this._nitroK || 0)) * Math.min(1, dt * (nitroOn ? 3 : 2));
    if (this._nitroK > 0.01) {
      const t = performance.now() * 0.001, a = NITRO.shake * this._nitroK;
      this.camera.position.x += (Math.sin(t * 47) + Math.sin(t * 29.3)) * 0.5 * a;
      this.camera.position.y += (Math.sin(t * 53.1) + Math.sin(t * 31.7)) * 0.5 * a;
    }
    this.camera.lookAt(this.currentLookAt);
    // Speed: in a car on the follow cameras the view widens as it goes faster (up to 14 degrees at ~250 km/h)
    const preset = this.getActivePreset();
    const baseFov = preset.fov || 56;
    const fast = entity.type === 'car' && preset.category === 'follow' ? Math.max(0, Math.abs(entity.speed) - 15) : 0;
    const targetFov = baseFov + Math.min(16, fast * 0.26) + (preset.category === 'follow' ? NITRO.fovKick * (this._nitroK || 0) : 0); // (+ the nitro's kick, eased)
    if (Math.abs(this.camera.fov - targetFov) > 0.05) {
      this.camera.fov += (targetFov - this.camera.fov) * Math.min(1, dt * 2.5);
      this.camera.updateProjectionMatrix();
    }
  }

  /**
   * Skyline Run's chase camera (skyline/src/camera.js track(), its default 'Close' view) on our world: the boom swings
   * round lazily, looks ahead into a slide (up to .55 x the slip angle), stretches a little with speed, sits back under
   * acceleration and forward under braking, widens the lens with speed and the boost, and rides the road with a light
   * suspension sway. Speeds are in Skyline's m/s (world / DISPLAY_DIV). Mouse/touch orbit and zoom still apply; the arm is
   * kept out of the ground (clampArm). Smoothing is all exponential in dt. No allocation.
   */
  updateSkylineChase(entity, dt) {
    const S = this._sky || (this._sky = { reset: true });
    const p = entity.skyline, H = entity.heading;
    const clamp = (v, lo = 0, hi = 1) => Math.max(lo, Math.min(hi, v));
    const ease = (v) => { const u = clamp(v); return u * u * (3 - 2 * u); };
    const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));
    const follow = (value, target, hz, h) => value + (target - value) * (-Math.expm1(-hz * h));
    if (this.userOrbitTimer > 0 && !this.isDragging) this.userOrbitTimer = Math.max(0, this.userOrbitTimer - dt);
    if (!this.isDragging && this.userOrbitTimer <= 0) {
      this.orbitYawOffset -= Math.round(this.orbitYawOffset / (Math.PI * 2)) * (Math.PI * 2);
      this.orbitYawOffset += (0.0 - this.orbitYawOffset) * (1 - Math.exp(-dt * 2.2));
    }
    const sinH = Math.sin(H), cosH = Math.cos(H);
    const Vx = sinH * entity.speed + (entity.vx || 0), Vz = cosH * entity.speed + (entity.vz || 0);
    const speed = Math.hypot(Vx, Vz) / 1.8; // (Skyline m/s)
    this.smoothedSpeed += (Math.abs(entity.speed) - this.smoothedSpeed) * (1 - Math.exp(-dt * 3.0));
    const ratio = clamp(speed / 55), fast = ease((speed - 20) / 50);
    const poseDt = Math.min(dt, 1 / 30);
    const reset = S.reset || this.followEntity !== entity || !this.initialized || dt > 0.45;
    this.followEntity = entity;
    S.reset = false;
    const moving = ease(speed / 5);
    const smooth = (value, target, hz, h = dt) => reset || !moving || value === undefined ? target : target + (follow(value, target, hz, h) - target) * moving;
    // Close view: distance 5.46, height 1.88, look .80, breathe .083, lens +3.6 with speed
    const view = { distance: 5.46, height: 1.88, look: 0.8, breathe: 0.083, boost: 3.6 };
    // look ahead into a slide: the velocity's angle off the nose
    let target = H;
    if (speed > 3) {
      const slip = wrap(Math.atan2(Vx, Vz) - H);
      if (Math.abs(slip) <= Math.PI * 0.6) target += clamp(slip, -0.9, 0.9) * 0.55 * (1 - 0.7 * fast);
    }
    const rate = 4.5 + 2.5 * ease((speed - 5) / 25) - 3.8 * fast;
    S.heading = reset || S.heading === undefined ? target : target + smooth(wrap(S.heading - target), 0, rate);
    const vertical = clamp((1.57 - this.camera.aspect) / 0.76);
    const framing = clamp(speed / 100);
    const preset = this.getActivePreset();
    S.lens = smooth(S.lens, (preset.fov || 56) - 4.5 + 7 * vertical + 4.3 * (p.boost || 0) + view.boost * framing + NITRO.fovKick * 0.5 * (p.boost || 0), 2.5);
    const zoom = this.zoomMultiplier;
    const neutralArm = (view.distance - 0.22 * vertical + framing * view.breathe) * zoom;
    const neutralRise = (view.height + 0.025 * vertical) * zoom + Math.sin(this.orbitPitchOffset - 0.09) * neutralArm * 0.85;
    const steer = p.steerInput || 0;
    const a = S.heading + this.orbitYawOffset - 0.16 * steer * ratio;
    S.arm = smooth(S.arm, neutralArm, 3);
    S.rise = smooth(S.rise, neutralRise, 3);
    // the boom sits back under acceleration and comes forward under braking
    const push = Math.max(-0.19, clamp((p.accel || 0) * 0.55 / 9.81, -0.6, 0.8) * moving * 0.62);
    const backX = -Math.sin(a), backZ = -Math.cos(a);
    S.lagX = smooth(S.lagX, backX * push, 3.5);
    S.lagZ = smooth(S.lagZ, backZ * push, 3.5);
    S.eyeX = smooth(S.eyeX, backX * S.arm + S.lagX, 18, poseDt);
    S.eyeZ = smooth(S.eyeZ, backZ * S.arm + S.lagZ, 18, poseDt);
    S.eyeY = smooth(S.eyeY, Math.max(0.46, S.rise), 10 - 5 * fast, poseDt);
    const side = ease(Math.abs(wrap(this.orbitYawOffset)) / 0.85);
    const ahead = 2.2 + 3 * ratio;
    S.aimX = smooth(S.aimX, Math.sin(S.heading) * ahead * (1 - side), 14);
    S.aimZ = smooth(S.aimZ, Math.cos(S.heading) * ahead * (1 - side), 14);
    S.aimY = smooth(S.aimY, view.look, 8 - 4 * fast, poseDt);
    // the car's height is eased (kerbs, ramps), as for the other follow cameras
    this.followBaseY = reset ? entity.position.y : this.followBaseY + (entity.position.y - this.followBaseY) * (1 - Math.exp(-dt * 8.5));
    const radius = Math.hypot(S.eyeX, S.eyeZ), scale = Math.max(1, (S.arm - 0.66) / Math.max(0.001, radius));
    const ex = entity.position.x, ez = entity.position.z, by = this.followBaseY;
    this.currentPos.set(ex + S.eyeX * scale, by + S.eyeY, ez + S.eyeZ * scale);
    this.currentLookAt.set(ex + S.aimX, by + S.aimY, ez + S.aimZ);
    this.followOffset.subVectors(this.currentPos, entity.position);
    this.followLookOffset.subVectors(this.currentLookAt, entity.position);
    this.initialized = true;
    this.clampArm(entity, dt);
    this.camera.position.copy(this.currentPos);
    this.camera.lookAt(this.currentLookAt);
    // Close keeps the original Slipstream framing: a slightly lower aim
    const baseline = Math.atan2(neutralRise - view.look, neutralArm + ahead);
    this.camera.rotateX((baseline - 0.186 - 0.024 * vertical) * (1 - side));
    // road motion: heave, sway and bounce that scale with speed and load (camera.js roadMotion)
    const shake = 0.62;
    if (speed > 0) {
      const load = clamp(Math.abs(p.accel || 0) / 10 + 0.45 * Math.abs(p.lateralAcc || 0) / 10);
      const gain = shake * ease(speed / 10) * (0.72 + 0.28 * ease(speed / 31)) * (1 - 0.48 * fast) * (1 + 0.22 * load);
      const t = p.time || 0, s = (S.dist = (S.dist || 0) + speed * dt);
      const heave = 0.68 * Math.sin(6 * t + 0.09 * s) + 0.32 * Math.sin(11.4 * t + 0.122 * s + 0.8);
      const sway = 0.69 * Math.sin(5.7 * t + 0.081 * s + 0.5) + 0.31 * Math.sin(11.2 * t + 0.128 * s);
      const bounce = 0.76 * heave + 0.24 * Math.sin(15.4 * t + 0.085 * s + 1.2);
      this.camera.position.y += 0.013 * gain * heave;
      this.camera.rotateX(0.0055 * gain * bounce);
      this.camera.rotateY(0.0031 * gain * sway);
      this.camera.rotateZ(0.0042 * gain * (0.68 * sway + 0.32 * Math.sin(8.1 * t + 0.10 * s)));
    }
    // the nitro's extra shake (as in update())
    const nitroOn = !!entity.nitroActive;
    this._nitroK = (this._nitroK || 0) + ((nitroOn ? 1 : 0) - (this._nitroK || 0)) * Math.min(1, dt * (nitroOn ? 3 : 2));
    if (this._nitroK > 0.01) {
      const t = performance.now() * 0.001, k = NITRO.shake * this._nitroK;
      this.camera.position.x += (Math.sin(t * 47) + Math.sin(t * 29.3)) * 0.5 * k;
      this.camera.position.y += (Math.sin(t * 53.1) + Math.sin(t * 31.7)) * 0.5 * k;
    }
    this.aimSettled = false;
    if (Math.abs(this.camera.fov - S.lens) > 0.01) { this.camera.fov = S.lens; this.camera.updateProjectionMatrix(); }
  }

  /**
   * Highvale's chase camera (tools/highvale-src/src/drivingView.js chase(), its default 'Chase' lens) on our world: the
   * heading follows the car lazily, blends toward the direction of travel in a slide and leads a bend by the yaw rate;
   * the arm stretches with speed (breathe), sits back under acceleration, rides the slope, and the lens widens with
   * speed and the nitro, with a little boost shake. Highvale is -Z forward, so its yaw is our heading + PI; slip and yaw
   * rate carry over. Speeds are Highvale's m/s (world / DISPLAY_DIV). Mouse/touch orbit and zoom still apply; the arm is
   * kept out of the ground by clampArm (Highvale sweeps its own world instead). Exponential smoothing in dt; no allocation.
   */
  updateHighvaleChase(entity, dt, elapsed) {
    const S = this._hvCam || (this._hvCam = { snap: true });
    const car = entity.highvale;
    const clamp = (v, lo = 0, hi = 1) => Math.max(lo, Math.min(hi, v));
    const smooth = (a, b, x) => { const t = clamp((x - a) / (b - a)); return t * t * (3 - 2 * t); };
    const drift = (x, y, t, h) => x + (y - x) * (1 - Math.exp(-h * t));
    const angle = (a, b) => Math.atan2(Math.sin(b - a), Math.cos(b - a));
    const mix = (a, b, f) => a + (b - a) * f;
    dt = Math.min(dt, 1 / 30);
    if (this.userOrbitTimer > 0 && !this.isDragging) this.userOrbitTimer = Math.max(0, this.userOrbitTimer - dt);
    const u = Math.abs(car.speed), k = clamp(u / 55), fast = smooth(20, 70, u);
    if (!this.isDragging && this.userOrbitTimer <= 0 && u > 1.5) {
      this.orbitYawOffset -= Math.round(this.orbitYawOffset / (Math.PI * 2)) * (Math.PI * 2);
      this.orbitYawOffset = drift(this.orbitYawOffset, 0, 3, dt);
    }
    this.smoothedSpeed += (Math.abs(entity.speed) - this.smoothedSpeed) * (1 - Math.exp(-dt * 3.0));
    const snap = S.snap || this.followEntity !== entity || !this.initialized;
    this.followEntity = entity;
    const v = { distance: 5.8, height: 1.85, look: 0.95, fovBoost: 9, breathe: 0.6 };
    const yawHV = entity.heading + Math.PI;
    // followHeading(): the URP velocity blend while manoeuvring, the web rig's damping at speed
    const moving = clamp((car.speed - 3) / 21);
    const slip = clamp(-car.slip, -0.9, 0.9);
    const weight = mix(0.28 * moving, 0.55 * (1 - 0.7 * fast), smooth(3, 24, car.speed));
    const heading = yawHV + slip * weight;
    const rate = mix(9, 4.5 + 2.5 * smooth(5, 30, u) - 3.8 * fast, smooth(3, 24, u));
    S.yaw = snap ? heading : S.yaw + angle(S.yaw, heading) * (1 - Math.exp(-rate * dt));
    const lead = clamp(angle(S.yaw, yawHV + slip) + 0.14 * car.yawRate, -0.32, 0.32);
    const targetYaw = S.yaw + moving * lead;
    // chase()
    const body = Math.max(0, (car.height || 1.45) - 1.4);
    const zoom = this.zoomMultiplier;
    const dist = (v.distance + body * 1.4 + k * v.breathe) * zoom;
    const height = (v.height + body * 0.9 + k * 0.15) * zoom;
    const slope = clamp(Math.tan(-(entity.kerbPitch || 0)), -0.42, 0.42);
    if (snap) { S.distance = dist; S.lift = height; S.lag = 0; }
    S.distance = drift(S.distance, dist, 3, dt);
    S.lift = drift(S.lift, height, 3, dt);
    S.lag = drift(S.lag, clamp(car.longitudinalG * 0.55, -0.6, 0.8) * smooth(0.05, 1.5, u), 3.5, dt);
    const a = S.yaw + this.orbitYawOffset;
    S.armYaw = snap ? a : S.armYaw + angle(S.armYaw, a) * (1 - Math.exp(-18 * dt));
    S.armLength = snap ? S.distance + S.lag : drift(S.armLength, S.distance + S.lag, 18, dt);
    const tilt = -this.orbitPitchOffset;
    const y = S.lift - tilt * S.distance * 0.8 - slope * S.armLength * Math.cos(S.armYaw - yawHV);
    S.armY = snap ? y : drift(S.armY, y, 10 - 5 * fast, dt);
    this.followBaseY = snap ? entity.position.y : this.followBaseY + (entity.position.y - this.followBaseY) * (1 - Math.exp(-dt * 8.5));
    const by = this.followBaseY;
    const ex = entity.position.x, ez = entity.position.z;
    // Highvale's arm: +sin/cos of its yaw is behind the car
    this.currentPos.set(ex + S.armLength * Math.sin(S.armYaw), by + Math.max(0.45, S.armY), ez + S.armLength * Math.cos(S.armYaw));
    const side = smooth(0, 0.62, Math.abs(angle(0, this.orbitYawOffset)));
    const look = (2.2 + k * 3) * (1 - side);
    const tx = -Math.sin(targetYaw) * look, tz = -Math.cos(targetYaw) * look;
    const ty = v.look + body * 0.5 + slope * look * Math.cos(targetYaw - yawHV);
    S.aimX = snap ? tx : drift(S.aimX, tx, 14, dt); S.aimZ = snap ? tz : drift(S.aimZ, tz, 14, dt);
    S.aimY = snap ? ty : drift(S.aimY, ty, 8 - 4 * fast, dt);
    this.currentLookAt.set(ex + S.aimX, by + S.aimY, ez + S.aimZ);
    this.followOffset.subVectors(this.currentPos, entity.position);
    this.followLookOffset.subVectors(this.currentLookAt, entity.position);
    this.initialized = true;
    this.clampArm(entity, dt);
    this.camera.position.copy(this.currentPos);
    this.camera.up.set(0, 1, 0);
    this.camera.lookAt(this.currentLookAt);
    // boost shake and the speed / boost lens
    const mv = smooth(0.1, 3, u);
    S.boost = drift(S.boost || 0, car.boosting ? mv : 0, car.boosting ? 6 : 2.5, dt);
    const m = S.boost * 0.0035 * mv;
    if (m > 0.0001) {
      const time = elapsed || 0;
      this.camera.rotateX((Math.sin(time * 37.1) + Math.sin(time * 23.7)) * m * 0.5);
      this.camera.rotateY((Math.sin(time * 31.3) + Math.sin(time * 17.9)) * m * 0.35);
      this.camera.rotateZ(Math.sin(time * 29.3) * m * 0.4);
    }
    const preset = this.getActivePreset();
    const fov = (preset.fov || 56) + 4 + v.fovBoost * k * k + S.boost * 9;
    S.lens = snap ? fov : drift(S.lens, fov, 2.5, dt);
    S.snap = false;
    this.aimSettled = false;
    if (Math.abs(this.camera.fov - S.lens) > 0.01) { this.camera.fov = S.lens; this.camera.updateProjectionMatrix(); }
  }

  /**
   * The follow cameras' arm: the camera stays where the line from a pivot over the entity to it is clear of the ground
   * layer at each point's own height (js/terrain.js floorAt: the terrain, a freeway's deck, a cutting's floor, a
   * tunnel's floor, and beyond a tunnel's ceiling or a cutting's side the ground over it). Where the line enters solid
   * ground (a tunnel's ceiling or wall, a deck's slab, a hill), the camera is pulled in along it at once to just short
   * of that point, and lets out again at two arm-lengths a second once the way is clear, so it can't stick inside
   * geometry or lose the car on a bend in a tunnel. Not thread-safe (runs on the main thread each frame); no allocation.
   * Example: `this.clampArm(entity, dt)` after `currentPos` has been eased to its framing.
   */
  clampArm(entity, dt) {
    const p = entity.position, cur = this.currentPos;
    const px = p.x, py = p.y + (entity.type === 'helicopter' ? 1.0 : 1.35) + (entity.swimLift || 0), pz = p.z;
    const dx = cur.x - px, dy = cur.y - py, dz = cur.z - pz;
    const free = (f) => { const x = px + dx * f, y = py + dy * f, z = pz + dz * f; return y > floorAt(x, z, y) + 0.45; };
    const N = 14;
    let reach = 1;
    for (let k = 1; k <= N; k++) {
      if (free(k / N)) continue;
      // blocked between (k - 1) / N and k / N: halve the gap three times, then stop a little short of it
      let lo = (k - 1) / N, hi = k / N;
      for (let it = 0; it < 3; it++) { const m = (lo + hi) / 2; if (free(m)) lo = m; else hi = m; }
      reach = Math.max(0, lo - 0.04);
      break;
    }
    this._arm = reach < (this._arm ?? 1) ? reach : Math.min(reach, (this._arm ?? 1) + dt * 2);
    if (this._arm < 1) cur.set(px + dx * this._arm, py + dy * this._arm, pz + dz * this._arm);
  }
}

export { CAMERA_PRESETS, CameraSystem };
