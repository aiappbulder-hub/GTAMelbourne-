import { settings } from './settings.js';
import { playReal } from './real-sounds.js';
// The car's horn (a recording, or synthesised until it has loaded), tyres, doors and the police siren, on the game's audio context.
//  - Horn: two sawtooth tones a major third apart (about 400 and 500 Hz) through a low-pass, held for as long as the key
//    or the button is down. Short taps give a short beep.
//  - Nitrous: a hiss and whoosh (looped white noise through a band-pass whose pitch climbs with the speed), with a short
//    louder burst as the boost kicks in. `nitro(level, speed01)`: level 0 off, 1 on; call it every frame.
//  - Siren: a wail (a tone swept between 650 and 1500 Hz about once a second and a bit) whose loudness follows `level` (0..1),
//    which is how close the nearest police unit is. Level 0 switches it off.
export function createCarSounds({ audioSystem }) {
  let horn = null, siren = null, nitroFx = null;
  const ready = () => {
    const c = audioSystem?.context;
    return c && c.state === 'running' && audioSystem.master ? c : null;
  };

  function hornOn() {
    if (horn) return;
    const c = ready();
    if (!c) return;
    const real = playReal(c, audioSystem.master, 'horn-hold', { gain: 0, loop: true });
    if (real) {
      real.gain.gain.setTargetAtTime(0.3, c.currentTime, 0.012);
      horn = { real };
      return;
    }
    const out = c.createGain();
    out.gain.value = 0;
    const lp = c.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 2200;
    const a = c.createOscillator(), b = c.createOscillator();
    a.type = b.type = 'sawtooth';
    a.frequency.value = 405;
    b.frequency.value = 507;
    a.connect(lp);
    b.connect(lp);
    lp.connect(out);
    out.connect(audioSystem.master);
    a.start();
    b.start();
    const t = c.currentTime;
    out.gain.setValueAtTime(0, t);
    out.gain.linearRampToValueAtTime(0.32, t + 0.025); // a quick attack
    horn = { a, b, out, c };
  }
  function hornOff() {
    if (!horn) return;
    if (horn.real) { horn.real.stop(0.09); horn = null; return; }
    const { a, b, out, c } = horn;
    horn = null;
    const t = c.currentTime;
    out.gain.cancelScheduledValues(t);
    out.gain.setValueAtTime(out.gain.value, t);
    out.gain.linearRampToValueAtTime(0, t + 0.06);
    a.stop(t + 0.08);
    b.stop(t + 0.08);
  }

  function sirenLevel(level) {
    if (!settings.get('sirens') || !settings.get('police')) level = 0;
    if (level <= 0.01) {
      if (!siren) return;
      const { o, lfo, out, c } = siren;
      siren = null;
      const t = c.currentTime;
      out.gain.cancelScheduledValues(t);
      out.gain.linearRampToValueAtTime(0, t + 0.15);
      o.stop(t + 0.2);
      lfo.stop(t + 0.2);
      return;
    }
    if (!siren) {
      const c = ready();
      if (!c) return;
      const out = c.createGain();
      out.gain.value = 0;
      const o = c.createOscillator();
      o.type = 'square';
      o.frequency.value = 1075;
      const lfo = c.createOscillator(), depth = c.createGain();
      lfo.frequency.value = 0.85;
      depth.gain.value = 425; // 1075 +- 425 Hz
      lfo.connect(depth);
      depth.connect(o.frequency);
      const lp = c.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.value = 1800;
      o.connect(lp);
      lp.connect(out);
      out.connect(audioSystem.master);
      o.start();
      lfo.start();
      siren = { o, lfo, out, c };
    }
    const t = siren.c.currentTime;
    siren.out.gain.setTargetAtTime(Math.min(1, level) * 0.07, t, 0.12);
  }

  function nitroSound(level, speed01 = 0) {
    if (!settings.get('engine')) level = 0; // (the engine sounds option)
    if (level <= 0.01) {
      if (!nitroFx) return;
      const { src, out, c } = nitroFx;
      nitroFx = null;
      const t = c.currentTime;
      out.gain.cancelScheduledValues(t);
      out.gain.setValueAtTime(out.gain.value, t);
      out.gain.linearRampToValueAtTime(0, t + 0.25);
      src.stop(t + 0.3);
      return;
    }
    if (!nitroFx) {
      const c = ready();
      if (!c) return;
      const buf = c.createBuffer(1, c.sampleRate * 2, c.sampleRate);
      const data = buf.getChannelData(0);
      for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
      const src = c.createBufferSource();
      src.buffer = buf;
      src.loop = true;
      const bp = c.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.value = 1800;
      bp.Q.value = 0.8;
      const out = c.createGain();
      out.gain.value = 0;
      src.connect(bp);
      bp.connect(out);
      out.connect(audioSystem.master);
      src.start();
      nitroFx = { src, bp, out, c };
      const t = c.currentTime;
      out.gain.setValueAtTime(0, t);
      out.gain.linearRampToValueAtTime(0.34, t + 0.05); // the kick of the valve opening
      out.gain.setTargetAtTime(0.16, t + 0.12, 0.35);
    }
    const t = nitroFx.c.currentTime;
    nitroFx.bp.frequency.setTargetAtTime(1500 + 2500 * Math.min(1, speed01), t, 0.2);
  }

  // The tyres: a recorded squeal while the player's car slides or stands on its brakes. amount 0..1, every frame
  let squeal = null, squealEnd = 0;
  function tyres(amount) {
    const c = ready();
    if (!c || !settings.get('engine')) amount = 0;
    if (amount < 0.15) { if (squeal) { squeal.stop(0.15); squeal = null; } return; }
    const t = c.currentTime, g = 0.05 + 0.2 * Math.min(1, amount);
    if (!squeal || t > squealEnd) {
      squeal = playReal(c, audioSystem.master, 'skid', { gain: 0, rate: 0.92 + Math.random() * 0.14 });
      if (!squeal) return;
      const s = squeal.src.buffer.duration / squeal.src.playbackRate.value;
      squealEnd = t + s * 0.7; // (the next one starts under the end of this one)
    }
    squeal.gain.gain.setTargetAtTime(g, t, 0.06);
  }
  function door(open, delay = 0) {
    const c = ready();
    if (c && settings.get('engine')) playReal(c, audioSystem.master, open ? 'door-open' : 'door-shut', { gain: open ? 0.22 : 0.3, at: delay, rate: 0.95 + Math.random() * 0.1 });
  }

  return {
    tyres, door,
    get squealing() { return !!squeal; },
    nitro: nitroSound,
    get nitroOn() { return !!nitroFx; },
    horn(on) { if (on) hornOn(); else hornOff(); },
    get hornOn() { return !!horn; },
    siren: sirenLevel
  };
}
