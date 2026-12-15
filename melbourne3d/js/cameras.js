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
   * The over-the-shoulder aim view for a person aiming along (yaw, pitch). The camera orbits a pivot 0.7 m right of and
   * 1.55 m above the feet, 2.4 m back along the aim, pushed out of any wall. Sets pos and the unit view direction dir.
   * gameplay.js casts the shot along this pose before the view has glided into it.
   */
  aimPose(entity, yaw, pitch, pos, dir) {
    const cp = Math.cos(pitch), sp = Math.sin(pitch);
    const ax = Math.sin(yaw), az = Math.cos(yaw), rx = -az, rz = ax;
    const px = entity.position.x + rx * 0.7, py = entity.position.y + 1.55, pz = entity.position.z + rz * 0.7;
    pos.set(px - ax * cp * 2.4, py - sp * 2.4, pz - az * cp * 2.4);
    // never inside a wall: pushed back out of any building it ends up in (standing with your back to one)
    this.controllerManager.resolveHorizontalCollision?.(pos, 0.35);
    dir.set(ax * cp, sp, az * cp);
  }

  update(dt, elapsed) {
    const entity = this.controllerManager.getActiveEntity();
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

    // On foot the camera swings round behind the player lazily (and not while aiming or standing still), so the
    // camera-relative movement keys keep their meaning (controllers.js); vehicles keep it locked behind them
    if (entity.type === 'person') {
      if (this.personYaw === undefined || !this.initialized) this.personYaw = entity.heading;
      let d = entity.heading - this.personYaw;
      d = Math.atan2(Math.sin(d), Math.cos(d));
      const follow = this.controllerManager.aiming ? 6.0 : Math.min(1, Math.abs(entity.speed) / 3) * 1.6;
      this.personYaw += d * Math.min(1, follow * dt);
    } else {
      this.personYaw = entity.heading;
    }
    // aiming: the view's yaw is the aim's own (gameplay.js), straight, so turning is instant and the crosshair ray is exact
    if (entity.type === 'person' && this.controllerManager.aiming && this.controllerManager.aimCamYaw != null) { this.personYaw = this.controllerManager.aimCamYaw; this.orbitYawOffset = 0; }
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
        if (entity.type === 'person' && this.controllerManager.aiming) {
          // aiming: over the right shoulder, looking exactly along the aim (free pitch), so the crosshair at screen centre is
          // where the shot goes; the camera orbits a shoulder pivot, so looking up or down swings it down or up behind
          this.aimPose(entity, totalYaw, this.controllerManager.aimPitch || 0, desiredPos, desiredLook);
          desiredLook.multiplyScalar(20).add(desiredPos);
          break;
        }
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
      // aiming over the shoulder: a quick glide into the aim view (0.2 s), then the view tracks the aim exactly, frame for
      // frame, so the crosshair never trails the mouse and the camera drawn is the one the shot is cast from (gameplay.js)
      const shoulder = entity.type === 'person' && this.controllerManager.aiming && this.activePresetId === 'chase';
      this.aimBlend = shoulder ? Math.min(1, (this.aimBlend || 0) + dt / 0.2) : 0;
      const k = shoulder && this.aimBlend >= 1 ? 1 : 1 - Math.exp(-dt * (this.controllerManager.aiming ? 22 : 8.5));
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
    // the view is in its aim framing (the crosshair is shown on it): over the shoulder once the glide in is done, any other view at once
    this.aimSettled = !!this.controllerManager.aiming && (this.activePresetId !== 'chase' || (this.aimBlend || 0) >= 1);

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
    const px = p.x, py = p.y + (entity.type === 'helicopter' ? 1.0 : 1.35), pz = p.z;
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
