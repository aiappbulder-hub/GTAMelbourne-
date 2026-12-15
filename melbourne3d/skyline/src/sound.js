// Local Morax sound engine, derived from our Hanami/Slipstream road renderer,
// Meridian's V8 banks and UltraDrive's independent noise beds. No fetched media.
// SI units for road speed, distance and time. The AudioWorklet and the offline
// checks call the same deterministic stereo generator.

const clamp = (v, a = 0, b = 1) => Math.min(b, Math.max(a, Number.isFinite(v) ? v : 0));
const zones = {
  // early reflection, field noise, bird density, air exposure
  city:   [.20, .69, .77, .92],
  bridge: [.08, .34, .41, 1.25],
  park:   [.04, 1, 1, 1],
  port:   [.14, .54, .52, 1.08],
  tunnel: [.86, 0, 0, .61]
};

/** Calculate line-of-sight Doppler and constant-power pan in road coordinates. */
export function passVoice(p, car) {
  const dx = clamp(car.x - p.x, -5000, 5000);
  const dz = clamp(car.s - p.s, -5000, 5000);
  const d = Math.sqrt(dx * dx + dz * dz + 1.8);
  const velocity = clamp(car.speed, -150, 150);
  const relative = clamp(p.speed, -150, 150) - velocity;
  const closing = (relative * dz + clamp((p.vx || 0) - (car.vx || 0), -30, 30) * dx) / d;
  const pitch = 343 / (343 - clamp(closing, -155, 155));
  const pan = clamp(dx * 1.18 / d, -.98, .98);
  const volume = Math.min(1, 5 / d) * clamp((75 - d) / 56);
  const revs = clamp(Math.abs(velocity) / 40, .05, 1.7);
  return {
    left: volume * Math.sqrt(1 - pan), right: volume * Math.sqrt(1 + pan),
    hz: (49 + 31 * revs) * pitch,
    air: (.15 + .8 * revs + .86 * clamp(Math.abs(relative) / 42)) * pitch
  };
}

// Voices keep the same oscillator phase and pan as their car overtakes. Sorting
// simply by distance every tick makes the left and right channels jump.
class SpatialFrame {
  constructor() {
    this.ids = [null, null, null, null];
    this.near = [];
    this.dist = [];
    this.frame = new Float32Array(48);
  }
  read(p = {}, cars = []) {
    const f = this.frame;
    f[0] = clamp(p.rpm || 920, 550, 10500);
    f[1] = clamp(p.throttle);
    f[2] = clamp(Math.abs(p.speed), 0, 150);
    f[3] = clamp(p.brake);
    f[4] = clamp(p.slip);
    f[5] = clamp(p.accel / 12, -1, 1);
    f[6] = clamp(p.gear, -1, 12);
    f[7] = clamp(p.impact);
    f[8] = clamp(p.joint);
    f[9] = clamp(p.wet ?? p.wetness);
    const z = Array.isArray(zones[p.biome]) ? zones[p.biome] : zones.city;
    f[10] = z[0]; f[11] = z[1]; f[12] = z[2]; f[13] = z[3];
    f[30] = clamp(p.rain);
    f[31] = clamp(Math.max(p.thunder||0,p.flash||0));
    f[32] = p.biome === 'tunnel' ? 1 : 0;
    f[33] = clamp(+(p.nitroActive ?? p.boost));
    f[34] = Math.max(clamp(p.drift), clamp(p.hand) * clamp(f[2] / 12));
    f[35] = clamp((p.driftAngle ?? p.yaw) / .48, -1, 1);
    f[36] = p.exhaustTime >= 0 && p.exhaustTime < .14 ? clamp(p.exhaustPower) : 0;
    f[37] = clamp(p.shift / .076);
    f[38] = clamp(p.wind ?? .56);
    f[39] = +!!p.engineOff;
    f[47] = clamp(p.day);
    f[40] = f[43] = f[46] = 0;
    const events = cars?.events;
    if(events)for(let i=events.length-1;i>=0;i--){
      const e=events[i];
      if(p.time-e.time>.32)break;
      const n=e.type==='blast'?40:43;
      if(f[n])continue;
      const dx=e.x-p.x, dz=e.s-p.s;
      f[n]=e.id;
      f[n+1]=clamp(e.energy)*Math.min(1,14/Math.hypot(dx,dz));
      f[n+2]=clamp(dx/Math.hypot(dx,dz*.65,3),-1,1);
    }

    const { ids, near, dist } = this;
    near.length = dist.length = 0;
    for (const c of cars || []) {
      if (!c || c.active === false || c === p) continue;
      let d = (c.x - p.x) ** 2 + (c.s - p.s) ** 2;
      if (!(d < 75 * 75)) continue;
      if (ids.includes(c)) d *= .84;
      let k = near.length;
      if (k === 4 && d >= dist[3]) continue;
      while (k > 0 && d < dist[k - 1]) {
        if (k < 4) { near[k] = near[k - 1]; dist[k] = dist[k - 1]; }
        k--;
      }
      near[k] = c; dist[k] = d;
    }
    for (let i = 0; i < ids.length; i++) if (!near.includes(ids[i])) ids[i] = null;
    for (const c of near) if (!ids.includes(c)) ids[ids.indexOf(null)] = c;
    for (let i = 0; i < ids.length; i++) {
      const car = ids[i], n = 14 + i * 4;
      if (!car) {
        f[n] = f[n + 1] = 0;
        continue;
      }
      const v = passVoice(p, car);
      if(car.spin)f[46]=Math.max(f[46],(v.left+v.right)*.5*clamp(car.energy));
      f[n] = v.left;
      f[n + 1] = v.right;
      f[n + 2] = v.hz * [1, .89, 1.43, 1.11][i];
      f[n + 3] = v.air;
    }
    return f;
  }
}

// Passed by value to an AudioWorklet. Keep the factory free of module bindings.
export function makeDriveSignal(rate) {
  const tau = Math.PI * 2;
  const size = 4096, mask = size - 1;
  const sin = Float32Array.from({ length: size }, (_, i) => Math.sin(i * tau / size));
  const hz = size / rate;
  const decay = t => Math.exp(-1 / (rate * t));
  const pole = f => 1 - Math.exp(-tau * f / rate);
  const sat = x => x / (1 + Math.abs(x));
  const cap = x => Math.min(1, Math.max(0, x));
  let rng = 0x46a291fb;
  function noise() {
    rng ^= rng << 13; rng ^= rng >>> 17; rng ^= rng << 5;
    return rng / 2147483648;
  }
  function low(f) {
    let y = 0;
    const b = pole(f);
    return x => y += b * (x - y);
  }
  // Constant-peak bandpass. Resonances in Hertz remain fixed as pitch rises.
  function resonance(f, q) {
    f = Math.min(.43 * rate, f);
    const a = Math.sin(tau * f / rate) / (2 * q);
    const b = a / (1 + a), c = 2 * Math.cos(tau * f / rate) / (1 + a), d = (a - 1) / (1 + a);
    let x1 = 0, x2 = 0, y1 = 0, y2 = 0;
    return x => {
      const y = b * (x - x2) + c * y1 + d * y2;
      x2 = x1; x1 = x; y2 = y1; y1 = y;
      return y;
    };
  }

  // The spectrum repeats every 720 degrees. Mirror-image collector pulses
  // and unequal delays preserve stereo bank articulation down to idle.
  function wave(partials) {
    const table = new Float32Array(size);
    for (const [order, level, phase] of partials) {
      const offset = phase * size | 0;
      for (let j = 0; j < size; j++) table[j] += sin[(j * order + offset) & mask] * level;
    }
    return table;
  }
  const idle = wave([[3,.25,.14],[4,.54,.1],[5,.22,.08],[7,.18,.55],[8,.83,.25],
    [9,.13,.28],[12,.31,.35],[16,.28,.23],[20,.18,.36],[24,.16,.18],[31,.08,.25]]);
  const torque = wave([[2,.13,.15],[3,.17,.1],[4,.65,.07],[5,.19,.15],[7,.12,.57],
    [8,.81,.24],[11,.12,.07],[12,.37,.11],[16,.24,.77],[19,.18,.28],[20,.14,.12],
    [24,.28,.45],[27,.14,.74],[32,.15,.6],[35,.08,.64],[40,.09,.13],[44,.06,.58]]);
  const redline = wave([[2,.16,.32],[3,.16,.07],[4,.48,.08],[5,.19,.19],[7,.2,.5],
    [8,.74,.18],[11,.12,.41],[12,.33,.24],[16,.31,.74],[19,.18,.21],[24,.4,.56],
    [27,.12,.6],[31,.1,.28],[32,.13,.48],[35,.085,.35],[40,.074,.55]]);
  const trafficWave = wave([[1,1,.05],[2,.6,.86],[3,.42,.5],[5,.2,.18],[6,.14,.3],[8,.12,.3]]);
  // Uneven exhaust bank intervals of 90, 180 and 270 crank degrees.
  const bankR = [1,1,0,1,0,0,1,0];
  const cylinder = [1.04,.93,1.19,.89,1.08,.92,1.11,.93];
  let phase = 0, firing = -1, leftPulse = 0, rightPulse = 0, exNoise = 0;
  let exhaustActive = false, release = 0, cut = 0, whine = 0;
  let rpm = 910, load = 0, flutter = 0, speed = 0;
  let gear = 0, lastThrottle = 0, shift = 0, pop = 0, overrun = 0, blip = 0;
  let joint = 0, rearDelay = 0, rearJoint = 0, impact = 0, prevHit = 0, prevJoint = 0;
  // Independent wildlife clock and random stream keep the two roadside
  // insect colonies and distant bird calls independent of traffic and RPM.
  let fieldSeed = 0x75a62b19;
  function wild() {
    fieldSeed ^= fieldSeed << 13; fieldSeed ^= fieldSeed >>> 17; fieldSeed ^= fieldSeed << 5;
    return fieldSeed / 2147483648;
  }
  function cricket(base, start) {
    let wait = start * rate, age = 0, left = 0, cycles = 0, pitch, amp, length;
    return () => {
      if (--wait <= 0) {
        if (!left) {
          left = 3 + (wild() > 0 ? 1 : 0);
          pitch = base + wild() * 83;
          amp = .0085 + .0035 * wild();
        }
        age = 0;
        length = Math.round(rate * (.029 + wild() * .005));
        wait = Math.round(rate * (--left ? .047 + .004 * wild() : .55 + .31 * wild()));
      }
      if (!length || age >= length) return 0;
      const f = age++ / length;
      cycles += hz * (pitch + 97 * (1 - f));
      if (cycles >= size) cycles -= size;
      const env = sin[(f * size * .5) | 0];
      return sin[cycles & mask] * env * env * amp;
    };
  }
  const trillL = cricket(3980, .19), trillR = cricket(4510, .79);
  const leafL = resonance(1950, .77), leafR = resonance(2180, .69);
  const grassL = resonance(5260, 8), grassR = resonance(5500, 7.5);
  const forestGust = low(1.7), distantRoad = low(149);
  let chirp = 0, birdPan = 0, birdDelay = 1.75, notes = 0, sweep = 0, birdHz = 1730;
  let birdGain = 0, chirpStep = 0, leaves = .5;
  let windL = 0, windR = 0, squeal = 0;
  let field = 0, air = 1, reverb = 0, orbit = 0, traction = 0;
  const motorBody = resonance(101,1.17), chamber = resonance(207,1.7);
  const manifold = resonance(442,2.12), induction = resonance(1020,1.59);
  const metallic = resonance(2180,1.72), breath = low(3900), valve = low(4550);
  const pipeL = low(1350), pipeR = low(1570), pulseBody = resonance(142,1.41);
  const releaseFilter = resonance(1450,1.24);
  const dc = low(33), popBass = resonance(93,1.75), clatter = resonance(480,2.8);
  const pressure = low(1320), foundation = low(570), drone = resonance(125,1.4);
  const pipe = new Float32Array(Math.round(.00361 * rate));
  const ducts = new Float32Array(Math.round(.00592 * rate));
  let pipePos = 0, ductPos = 0;
  const muffler = low(2520), chamberAir = low(1880), diffuser = low(4750);
  const knockBass = resonance(75,1.8), crunch = resonance(1870,1.3);
  const bodyShake = resonance(52,1.1), flutterNoise = low(11);
  const wheel = resonance(213,2.4), scrape = resonance(989,4.5);
  const tireHi = low(4200), tireLo = low(410), slipTone = low(95);
  const treadL = resonance(694, 2.7), treadR = resonance(739, 2.5);
  const jetL = resonance(3250, 1.28), jetR = resonance(3430, 1.31);
  const intakeRush = resonance(588, 1.05);
  const jetOpen = 1 - decay(.015), jetClose = 1 - decay(.075);
  let boost = 0, slide = 0, lean = 0;
  const breezeL = low(800), breezeR = low(780), turbulent = low(186);
  const windTopL = low(6500), windTopR = low(6750), airBass = low(64);
  const passAir = low(1850), passBody = low(440), passes = [];
  const speedTau = 1 - decay(.025), rpmTau = 1 - decay(.019);
  const smooth = 1 - decay(.03), farTau = 1 - decay(.21);
  const fade = decay(.044), popDecay = decay(.022), hitDecay = decay(.12);
  const jointDecay = decay(.026), crackleDecay = decay(.27), pulseDecay = decay(.00091);
  for (let j = 0; j < 4; j++) passes.push({ left: 0, right: 0, phase: j*479, inc: 0, air: 0 });

  // Slightly different exhaust lengths plus broadband stereo wall reflections.
  const echoL = new Float32Array(Math.round(.0571 * rate));
  const echoR = new Float32Array(Math.round(.0737 * rate));
  const spread = new Float32Array(Math.round(.0068 * rate));
  let pL = 0, pR = 0, pS = 0;
  const wallL = low(3100), wallR = low(2930);
  // Unequal bank pulses and soft saturation can bias the output. Stop this
  // sub-bass content at the master to preserve headroom through shifts.
  const biasL = low(13), biasR = low(13);
  // Weather has a separate random stream. Enabling rain cannot disturb engine
  // timing. The stereo spray is independent of the bodywork's drop impacts.
  let weatherSeed = 0x6b4f2d9d, stormSeed = 0x3614d7fb;
  function waterNoise() {
    weatherSeed ^= weatherSeed << 13; weatherSeed ^= weatherSeed >>> 17; weatherSeed ^= weatherSeed << 5;
    return weatherSeed / 2147483648;
  }
  function skyNoise() {
    stormSeed ^= stormSeed << 13; stormSeed ^= stormSeed >>> 17; stormSeed ^= stormSeed << 5;
    return stormSeed / 2147483648;
  }
  const rainLP = low(4700), rainRP = low(5300), rainWash = low(840);
  const sprayL = low(1550), sprayR = low(1650), splatterL = low(8200), splatterR = low(7970);
  const glass = resonance(2870,7.3), panel = resonance(740,4.7);
  const gusts = low(2.7), puddles = low(9.5);
  const roofFade = 1 - decay(.125), roadFade = 1 - decay(.35);
  const dropTail = decay(.0034), ringTail = decay(.014);
  let rain = 0, film = 0, roof = 0, dropDelay = 0, fastTap = 0, slowTap = 0, dropPan = 0;
  const rumble = resonance(48,1.05), rollFar = resonance(84,1.28), thunderMid = resonance(186,1.1);
  const boomLP = low(295), crackLP = low(740), hazeL = low(147), hazeR = low(124);
  const fadeTail = decay(1.22), fadePeal = decay(.39), fadeCrack = decay(.13);
  const boomAttack = 1 - decay(.045), cloudFlutter = low(3);
  let thunderLeft = 0, lockout = 0, pulseUp = false, swell = 0, peal = 0;
  let level = 0, skyPan = 0, rumbleTail = 0, crack = 0, repeat = 0, second = 0;
  const ventDecay = decay(.085);
  // Starter and crash events use their own envelopes, clocked in samples.
  // Holding an event for several video frames must not retrigger the sound.
  const blastLow=resonance(61,1.17),blastMid=resonance(176,1.28),blastCrack=low(2320);
  const sparkTone=resonance(3500,2.7),sparkBody=resonance(725,2.96);
  const starterGear=resonance(670,3.4),starterLow=resonance(109,2.4);
  const blastDecay=decay(.37), blastAttack=1-decay(.007), sparkDecay=decay(.123);
  let blastId=0,blast=0,blastPan=0,boom=0,sparkId=0,spark=0,sparkPan=0,spin=0;
  let off=false,initial=true,starter=0,starterPhase=0,starterPitch=0,motorGain=0;
  const target = new Float32Array(48);
  target[0] = 920; target[10] = .2; target[11] = .69; target[12] = .77;
  target[13] = 1; target[38] = .56;
  function set(f) {
    if(initial){motorGain=f[39]?0:1;initial=false;}
    if(off&&!f[39]){starter=1;starterPhase=starterPitch=0;}
    off=!!f[39];
    if(off)starter=0;
    if(f[40]&&f[40]!==blastId){
      blastId=f[40];blast=f[41];blastPan=f[42]*.49;
    }
    if(f[43]&&f[43]!==sparkId){
      sparkId=f[43];spark=f[44];sparkPan=f[45]*.61;
    }
    if (target[33] > .4 && f[33] <= .4) release = .88;
    target.set(f);
    if (f[36] > .03 && !exhaustActive && f[2] > 1) {
      pop = .36 + .34 * f[36];
      overrun = Math.max(overrun, .36 * f[36]);
    }
    exhaustActive = f[36] > .03;
    if (gear && f[6] && f[6] !== gear && f[2] > 1.5) {
      shift = .6 + .4 * lastThrottle;
      if (f[6] < gear) blip = .9;
      else if (!exhaustActive && lastThrottle > .45 && rpm > 4200) pop = .55;
    }
    gear = f[6];
    if (lastThrottle > .4 && f[1] <= .4 && rpm > 3450) overrun = .31 + rpm / 14600;
    lastThrottle = f[1];
    if (f[7] > prevHit + .045) impact = Math.max(impact, Math.sqrt(f[7]));
    if (f[8] > prevJoint + .08 && f[2] > 3) {
      joint = f[8] * cap(f[2] / 43);
      rearJoint = joint * .72;
      rearDelay = Math.round(2.72 / f[2] * rate);
    }
    prevHit = f[7]; prevJoint = f[8];
    // Keep multiple light pulses within one stroke from retriggering the peal.
    const active = f[31] > .015;
    if (active && !pulseUp && lockout <= 0) {
      level = .47 + .53 * f[31];
      skyPan = skyNoise() * .39;
      thunderLeft = Math.round(rate * 5.2);
      lockout = Math.round(rate * 9);
      repeat = Math.round(rate * (.39 + skyNoise() * .15));
      second = Math.round(rate * (1.26 + skyNoise() * .38));
      peal = 1; rumbleTail = .72; crack = 1; swell = 0;
    }
    pulseUp = active;
  }
  function render(l, r) {
    const t = target;
    const sec = l.length / rate;
    const k = 1 - Math.exp(-sec * 42);
    lockout = Math.max(0, lockout - l.length);
    const weather = t[30] > 0 || t[9] > 0 || rain > .0001 || film > .0001;
    birdDelay -= sec;
    if (birdDelay <= 0 && t[12] > 0 && t[2] < 29 && t[30] < .55) {
      if (notes <= 0) {
        notes = 2 + (wild() > .35 ? 1 : 0);
        birdPan = .76 * wild();
        birdHz = 1730 + 411 * wild();
      }
      chirp = 1;
      sweep = .29 * wild();
      const duration = .14 + .047 * wild();
      chirpStep = 1 / (rate * duration);
      birdDelay = --notes > 0 ? duration + .067 + .041 * wild() :
        (7.8 + wild() * 3.2) / Math.max(.45,t[12]*(1+.87*t[47]));
    }
    // Cull completely silent voices and update Doppler once per audio quantum.
    let passCount = 0;
    for (let j = 0; j < 4; j++) {
      const a = passes[j], n = 14 + j * 4;
      a.dl = (t[n] - a.left) * k / l.length;
      a.dr = (t[n+1] - a.right) * k / l.length;
      a.inc += (t[n+2] * hz - a.inc) * k;
      a.air += (t[n+3] - a.air) * k;
      if (a.left + a.right + t[n] + t[n+1] > .0001) passCount = j + 1;
    }
    for (let i = 0; i < l.length; i++) {
      const a = noise(), b = noise(), c = noise();
      speed += speedTau * (t[2] - speed);
      const v = cap(speed / 87);
      rpm += rpmTau * (t[0] + (starter>0&&starter<.42 ? 2250*starter:0) - rpm);
      const u = cap((rpm - 850) / 6750);
      shift *= fade; blip *= hitDecay; overrun *= crackleDecay; pop *= popDecay;
      cut += rpmTau * (Math.max(shift, .89 * t[37]) - cut);
      const throttle = cap(t[1] * (1 - cut) + blip + t[5] * .12);
      load += smooth * (throttle - load);
      air += farTau * (t[13] - air);
      field += farTau * (t[11] - field);
      leaves += farTau * (t[38] - leaves);
      birdGain += farTau * (t[12] - birdGain);
      reverb += farTau * (t[10] - reverb);

      const drift = flutterNoise(a);
      phase += hz * rpm / 120 * (1 + drift * (.58 - .39 * u) + exNoise * (.032 - .024 * u));
      if (phase >= size) phase -= size;
      const angle = phase | 0, cyl = (phase * 8 / size) | 0;
      if (cyl !== firing) {
        const pressure = cylinder[cyl] * (1 + b * (.32 - .18 * load));
        if (bankR[cyl]) rightPulse += pressure;
        else leftPulse += pressure;
        firing = cyl;
        flutter = c;
        if (overrun > .03 && noise() > .975) pop = Math.max(pop, overrun * (.72 + .19 * b));
      }
      leftPulse *= pulseDecay; rightPulse *= pulseDecay;
      const pulse = leftPulse + rightPulse, difference = leftPulse - rightPulse;
      const split = pipeL(leftPulse) - pipeR(rightPulse);
      const rough = .4 + load * .52 + u * .08;
      const tipIn = cap(3.8 * u + .75 * load);
      const body = idle[angle] + tipIn * (torque[angle] - idle[angle]);
      const harmonic = body + cap((u - .49) * 1.95) * (redline[angle] - body);
      exNoise += .014 * (flutter - exNoise);
      const gases = breath(c * (.16 + pulse * 1.18) * rough);
      const exhaust = valve((pulse + .31 * difference) * (.74 + load * .44) + gases * 1.53);
      const src = harmonic * (.53 + .22 * exNoise) + exhaust * .97 + .42 * split;
      const high = src - dc(src);
      const feed = pressure(high);
      const bass = motorBody(feed) * .83 + chamber(feed) * .63 + foundation(feed) * .59;
      const throat = manifold(high) * .45 + induction(high) * (.15 + (.42 + .29 * u) * load);
      const edge = metallic(exhaust + gases + harmonic * .26) * (.12 + load * .41);
      const reflected = muffler(pipe[pipePos]);
      pipe[pipePos] = high - reflected * .41;
      if (++pipePos === pipe.length) pipePos = 0;
      const intake = chamberAir(ducts[ductPos]);
      ducts[ductPos] = feed + intake * .39;
      if (++ductPos === ducts.length) ductPos = 0;
      const block = high * .48 + bass + throat + edge - reflected * .42 + intake * .36;
      const drive = diffuser(sat(block * (.98 + .48 * load)));
      const volume = (.19 + .102 * u + load * (.22 - .045 * u)) * (1 - .24 * cut);
      const bang = pop * (c * .35 + popBass(c) * 6.55);
      let engine = drive * volume + bang + drone(a * (.55 + pulse)) * (.24 + .47 * load + .26 * u);
      engine += shift * (clatter(a) * .32 + .019 * b) + pulseBody(split) * (.14 + .052 * load);
      whine += hz * (143 + speed * 18 + rpm * .018);
      if (whine >= size) whine -= size;
      engine += sin[whine & mask] * cap(speed / 19) * (.003 + .01 * load);
      const side = .125 * (spread[pS] - engine) + (.024 + .033 * load) * split;
      spread[pS] = engine;
      if (++pS === spread.length) pS = 0;

      // Road hiss, cavity resonance and tread. At a bridge joint the second
      // axle follows the first at a delay determined by actual road speed.
      if (rearDelay > 0 && --rearDelay === 0) joint = rearJoint;
      joint *= jointDecay;
      impact *= hitDecay;
      const casing = wheel(b);
      const thud = joint * (.38 * casing + .1 * b) + knockBass(a * joint) * 1.5;
      const crash = impact * (.27 * b + .61 * crunch(c)) + bodyShake(c * impact) * 2.9;
      roof += roofFade * (t[32] - roof);
      if (weather) {
        rain += roofFade * (t[30] - rain);
        film += roadFade * (Math.max(t[9], t[30]) * (1 - .92 * roof) - film);
      }
      const hiss = tireHi(a) - tireLo(a);
      const roll = cap(speed / 13) * (.053 + .092 * v + .032 * film);
      const road = (hiss + casing * 2.8) * roll;
      slide += smooth * (t[34] * cap(speed / 9) - slide);
      lean += smooth * (t[35] - lean);
      // Handbrake slip and sideways travel describe the same contact patch.
      const scrub = cap(t[4] * 1.25 + t[3] * t[3] * .135) * cap(speed / 7);
      traction += smooth * (Math.max(scrub, slide) - traction);
      const rub = slipTone(b);
      squeal += hz * (840 + 257 * traction + 590 * rub + speed * 1.1);
      if (squeal > size) squeal -= size;
      const squeak = sin[squeal & mask] + .38 * sin[(2 * squeal) & mask];
      const skid = traction * (.66 * scrape(c) + .071 * squeak * traction + .041 * hiss) * (1 - slide * (.17 + .43 * film));

      // Airflow intensity rises with air speed, low-frequency buffet becomes
      // more noticeable at bridge exposure. Wide stereo, unlike the engine.
      const gust = cap(speed / 8) * (.062 + v * .34 + .34 * v * v) * air;
      const buff = airBass(b);
      const open = (1 - .97 * roof) * (1 - .77 * rain) * (1 - cap(speed / 36));
      const tide = 1 + 26 * forestGust(c);
      const canopy = field * (.39 + leaves) * open * tide;
      const city = .047 * distantRoad(c) * open;
      const env = (.037 * canopy + .022 * open) * (1 + 5 * drift);
      const lowWind = turbulent(c) * gust * (1.02 + drift * 9) + buff * gust * 1.72;
      windL = (breezeL(a) * .83 + windTopL(a) * .127) * (gust + env) + lowWind;
      windR = (breezeR(b) * .83 + windTopR(b) * .127) * (gust + env) + lowWind;
      const insects=open*birdGain*(1-.92*t[47]);
      windL += city + canopy * (.028 * leafL(a) + .019 * grassL(a)) + insects * trillL();
      windR += city + canopy * (.026 * leafR(b) + .018 * grassR(b)) + insects * trillR();
      if (slide > .0001) {
        const grind = slide * (.25 + .22 * v) * (1 - .48 * film);
        const pan = .39 * slide * lean;
        windL += grind * treadL(a) * (1 - pan) - skid * pan;
        windR += grind * treadR(b) * (1 + pan) + skid * pan;
      }
      // Open quickly, vent gently. Reuse independent noise channels so
      // toggling boost never changes the crank, tyre or weather sequences.
      boost += (t[33] > boost ? jetOpen : jetClose) * (t[33] - boost);
      if (boost > .0001) {
        const jet = boost * cap(speed / 8) * (.105 + .188 * v);
        const surge = intakeRush(c) * (1.36 - .74 * v);
        windL += jet * (surge + jetL(a));
        windR += jet * (surge + jetR(b));
      }
      if (release > .0001) {
        const vent = release * releaseFilter(b) * .43;
        windL += vent; windR += vent * .83;
        release *= ventDecay;
      }
      if (chirp > 0) {
        orbit += hz * birdHz * (1 + sweep * chirp - .32 * chirp * chirp);
        if (orbit >= size) orbit -= size;
        const bird = (sin[orbit & mask] + .12 * sin[(2 * orbit) & mask]) *
          chirp * (1 - chirp) * birdGain * .113 * open;
        windL += bird * (1 - birdPan); windR += bird * (1 + birdPan);
        chirp -= chirpStep;
      }
      if (weather) {
        const wa = waterNoise(), wb = waterNoise(), wc = waterNoise();
        const wash = rainWash(wc), sweep = cap(.7 + gusts(wc) * 16);
        const sky = rain * (1 - .967 * roof) * (.83 + .21 * air);
        // Individual near droplets couple to different resonant surfaces. The
        // distant shower is a lower, softly gusting decorrelated stereo bed.
        if (--dropDelay <= 0) {
          dropDelay = rate * (1.07 + waterNoise()) / (7 + 104 * rain + 81 * v);
          fastTap = .14 + .74 * wa * wa; slowTap = .23 + .63 * wb * wb;
          dropPan = waterNoise() * .82;
        }
        fastTap *= dropTail; slowTap *= ringTail;
        const tap = glass(wc * fastTap) * .74 + panel(wc * slowTap) * .82;
        const downpour = .108 + .093 * sweep;
        // Faster wheels displace a wider sheet of water. Short changes in film
        // depth add irregular splashes, with no spray from a stationary car.
        const water = film * cap(speed / 12) * (.057 + .24 * v + t[3] * .032) *
          (.61 + cap(.41 + puddles(wa) * 12));
        windL += sky * (rainLP(wa) * downpour + .135 * wash + tap * (1 - dropPan))
               + water * (splatterL(wa) - sprayL(wa));
        windR += sky * (rainRP(wb) * downpour + .135 * wash + tap * (1 + dropPan))
               + water * (splatterR(wb) - sprayR(wb));
      }
      if (thunderLeft > 0) {
        const sky = skyNoise(), diff = skyNoise();
        if (--repeat === 0) { peal += .49; crack += .27; }
        if (--second === 0) { peal += .29; rumbleTail += .16; }
        peal *= fadePeal; crack *= fadeCrack; rumbleTail *= fadeTail;
        swell += boomAttack * (peal - swell);
        const energy = level * (1 - .79 * roof) * Math.min(1, thunderLeft-- / (rate * .23));
        const turbulence = .72 + cap(.4 + cloudFlutter(diff) * 24);
        const body = boomLP(sky);
        const rumbling = (rumble(body) * 3.45 + rollFar(body) * 1.92) *
          (rumbleTail + .75 * swell) * turbulence;
        const rolling = thunderMid(body) * (1.07 * swell + .23 * rumbleTail);
        const clap = crackLP(diff) * .54 * crack;
        windL += energy * (rumbling + (rolling + clap) * (1 - skyPan) + hazeL(diff) * swell);
        windR += energy * (rumbling + (rolling + clap) * (1 + skyPan) - hazeR(diff) * swell);
      }
      const rush = (.15 * passAir(a) + .125 * passBody(a) + .019 * b) * (1 + .39 * film);
      for (let j = 0; j < passCount; j++) {
        const voice = passes[j];
        voice.left += voice.dl; voice.right += voice.dr;
        voice.phase += voice.inc;
        if (voice.phase >= size) voice.phase -= size;
        const sound = trafficWave[voice.phase & mask] * .067 + rush * voice.air*1.24;
        windL += sound * voice.left;
        windR += sound * voice.right;
      }
      // Starter engages before the first ignition stroke and disengages
      // as the V8 briefly flares to fast idle. Keep the street alive on foot.
      let crank=0;
      if(starter>0){
        const engage=cap((1-starter)*48)*cap((starter-.31)*13);
        starterPhase+=hz*(17-8*starter);
        if(starterPhase>=size)starterPhase-=size;
        const pulse=sin[starterPhase&mask];
        starterPitch+=hz*(764-321*starter+41*pulse);
        if(starterPitch>=size)starterPitch-=size;
        crank=engage*((.68+.31*pulse)*(.044*sin[starterPitch&mask]+.39*starterGear(a))+
          starterLow(c)*1.65+(.047+.31*cap((starter-.95)*22))*b);
        starter-=1/(rate*.85);
      }
      motorGain+=rpmTau*((initial||off||starter>.42?0:1)-motorGain);
      if(blast>.0001||boom>.0001){
        boom+=(blast-boom)*blastAttack;
        const detonation=boom*(8.2*blastLow(a)+3.27*blastMid(b)+boom*boom*2.24*blastCrack(c));
        windL+=detonation*(1-blastPan);windR+=detonation*(1+blastPan);
        blast*=blastDecay;
      }
      if(spark>.0001){
        const rasp=spark*(.96*sparkBody(c)+.49*sparkTone(a)+.09*b);
        windL+=rasp*(1-sparkPan);windR+=rasp*(1+sparkPan);
        spark*=sparkDecay;
      }
      spin+=smooth*(t[46]-spin);
      const dry=engine*motorGain+thud+crash+road+skid+crank+spin*(.34*hiss+.054*squeak);
      const dryL = dry + windL + side*motorGain, dryR = dry + windR - side*motorGain;
      const left = wallL(echoL[pL]), right = wallR(echoR[pR]);
      echoL[pL] = dryL + right * (.13 + .42 * reverb);
      echoR[pR] = dryR + left * (.13 + .45 * reverb);
      if (++pL === echoL.length) pL = 0;
      if (++pR === echoR.length) pR = 0;
      const masterL = sat(1.53 * (dryL + reverb * (.54 * left + .15 * right)));
      const masterR = sat(1.53 * (dryR + reverb * (.5 * right + .13 * left)));
      l[i] = Math.max(-1, Math.min(1, masterL - biasL(masterL)));
      r[i] = Math.max(-1, Math.min(1, masterR - biasR(masterR)));
    }
  }
  return { set, render };
}

export class DriveAudio {
  constructor() {
    this.ctx = null;
    this.volume = .75;
    this.paused = false;
    this.driver = new SpatialFrame();
    this.mode = 'off';
  }
  async start() {
    const Context = globalThis.AudioContext || globalThis.webkitAudioContext;
    if (!Context) return false;
    let ctx = this.ctx;
    try {
      if (!ctx || ctx.state === 'closed') {
        ctx = this.ctx = new Context({ latencyHint: 'interactive' });
        this.gain = ctx.createGain();
        this.gain.gain.value = 0;
        this.gain.connect(ctx.destination);
        this.ready = this._startNode(ctx).catch(() => false);
      }
      // Resume synchronously in the gesture, before awaiting the module.
      if (!this.paused && ctx.state !== 'running') await ctx.resume();
      const ready = await this.ready;
      if (ctx !== this.ctx) return false;
      if (!ready) {
        await this.close();
        return false;
      }
      this._ramp();
      return true;
    } catch {
      if (ctx && ctx === this.ctx) await this.close();
      return false;
    }
  }
  async _startNode(ctx) {
    if (ctx.audioWorklet && globalThis.AudioWorkletNode) {
      let url;
      try {
        const source = 'const makeDriveSignal=' + makeDriveSignal.toString() + ';' +
          'class MustangOutput extends AudioWorkletProcessor {' +
          'constructor(){super();this.signal=makeDriveSignal(sampleRate);' +
          'this.port.onmessage=e=>this.signal.set(e.data)}' +
          'process(_,outputs){this.signal.render(outputs[0][0],outputs[0][1]);return true}}' +
          'registerProcessor("morax-crossplane",MustangOutput);';
        url = URL.createObjectURL(new Blob([source], { type: 'text/javascript' }));
        await ctx.audioWorklet.addModule(url);
        if (this.ctx !== ctx) return false;
        const node = new AudioWorkletNode(ctx, 'morax-crossplane', {
          numberOfInputs: 0, numberOfOutputs: 1, outputChannelCount: [2]
        });
        node.connect(this.gain);
        this.mode = 'worklet';
        this.node = node;
        this.send = frame => node.port.postMessage(frame);
        return true;
      } catch {
        // Local WebViews may deny blob modules or worklet access.
      } finally {
        if (url) URL.revokeObjectURL(url);
      }
    }
    if (this.ctx !== ctx || !ctx.createScriptProcessor) return false;
    const node = ctx.createScriptProcessor(2048, 0, 2);
    const signal = makeDriveSignal(ctx.sampleRate);
    node.onaudioprocess = e => signal.render(e.outputBuffer.getChannelData(0), e.outputBuffer.getChannelData(1));
    node.connect(this.gain);
    this.node = node;
    this.send = signal.set;
    this.mode = 'buffered';
    return true;
  }
  setVolume(v) {
    this.volume = clamp(v);
    this._ramp();
  }
  _ramp() {
    if (!this.ctx) return;
    this.gain.gain.setTargetAtTime(this.paused ? 0 : this.volume, this.ctx.currentTime, .013);
  }
  pause(paused) {
    this.paused = Boolean(paused);
    if (!this.ctx) return;
    clearTimeout(this.timer);
    this._ramp();
    if (this.paused) {
      this.timer = setTimeout(() => {
        if (this.paused && this.ctx?.state === 'running') this.ctx.suspend().catch(() => {});
      }, 85);
    } else if (this.ctx.state !== 'running') this.ctx.resume().catch(() => {});
  }
  update(dt, state, cars) {
    if (this.send && !this.paused) this.send(this.driver.read(state, cars));
  }
  async close() {
    clearTimeout(this.timer);
    this.node?.disconnect();
    if (this.node?.port) this.node.port.close();
    if (this.mode === 'buffered') this.node.onaudioprocess = null;
    this.gain?.disconnect();
    const ctx = this.ctx;
    this.send = this.node = this.ctx = this.ready = this.gain = null;
    this.mode = 'off';
    try { await ctx?.close(); } catch { /* The host may have closed it first. */ }
  }
}
