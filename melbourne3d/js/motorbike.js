// The player's motorbike: the bikies' chopper (js/bikies.js buildBike) as one of the player's cars (gameplay.addCar), so it drives on the car
// physics (camera, speedo, F to get on, collisions) with its own fast, light spec (js/vehicle-specs.js 'motorbike').
// What is added here: the bike leans into turns (from the yaw rate and speed, as the bikies' do), the front wheel and the bars steer,
// and it pops a wheelie off the line on hard acceleration. The rider is the player's own character seated as the bikies' riders are
// (js/people.js setRider via root.userData.driver). gameplay.js calls root.userData.ride(car, dt, keys) each frame it is driven.
import * as THREE from 'three/webgpu';
import { buildBike } from './bikies.js';

const REAR_AXLE = { y: 0.34, z: -0.97 };
const SEAT = { y: 0.74, z: -0.34 }; // where the rider's hips go (the bikies' seat)
const clamp = (x, a, b) => Math.max(a, Math.min(b, x));

export const MOTORBIKE = { id: 'motorbike', name: 'Motorbike', wheelbase: 1.95, line: 'The chopper. Lean into the corners, and hold on.' };

export function buildMotorbike() {
  const parts = buildBike(3);
  const root = new THREE.Group();
  root.name = 'PlayerMotorbike';
  root.rotation.order = 'YXZ';
  // the lean and the wheelie turn about the rear axle's height, so the wheels stay on the road
  const tilt = new THREE.Group();
  tilt.rotation.order = 'YXZ';
  tilt.position.set(0, REAR_AXLE.y, REAR_AXLE.z);
  parts.group.position.set(0, -REAR_AXLE.y, -REAR_AXLE.z);
  tilt.add(parts.group);
  root.add(tilt);
  parts.stand.visible = false;
  const st = { lean: 0, wheelie: 0, heading: null, speed: 0, acc: 0 };
  root.userData.driver = { seat: parts.group, spin: new THREE.Group(), grips: parts.grips, hip: SEAT };
  root.userData.ride = (car, dt, keys) => {
    if (dt <= 0) return;
    if (st.heading === null) { st.heading = car.heading; st.speed = car.speed; }
    const yaw = Math.atan2(Math.sin(car.heading - st.heading), Math.cos(car.heading - st.heading)) / dt;
    const acc = (car.speed - st.speed) / dt;
    st.heading = car.heading; st.speed = car.speed;
    st.acc += (acc - st.acc) * Math.min(1, dt * 8);
    // lean into the turn (left turn = lean to +x = negative roll about z)
    const lean = clamp(-yaw * Math.abs(car.speed) / 9.8, -0.6, 0.6);
    st.lean += (lean - st.lean) * Math.min(1, dt * 7);
    // a wheelie off the line: full throttle, strong acceleration, not yet fast
    const want = keys.forward && st.acc > 6 && car.speed > 1 && car.speed < 28 ? 0.38 : 0;
    st.wheelie += (want - st.wheelie) * Math.min(1, dt * (want ? 5 : 3));
    tilt.rotation.set(-st.wheelie, 0, st.lean);
  };
  return { root, wheels: { 'wheelspin-back': parts.wheelR.spin, 'wheelspin-front': parts.wheelF.spin, 'steer-bars': parts.steer }, wheelbase: MOTORBIKE.wheelbase, parts, state: st };
}
