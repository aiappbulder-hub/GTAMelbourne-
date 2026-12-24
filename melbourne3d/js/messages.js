// Someone who rings or texts now and then when nothing else is going on (Tess, js/girlfriend.js, after her last job):
// the phone card (.gm-call) with their words, said aloud. No two in a session are the same until they have all been sent.

const FIRST = 45, EVERY = 280; // seconds of free time before the first one, and between them

export function createMessages({ ring = null, el, voices, list, from, unlocked, flagsMatch = () => true, idle = () => true, random = Math.random }) {
  const sent = new Set();
  let wait = FIRST, up = 0;
  function send() {
    const fits = list.filter((m) => flagsMatch(m.when));
    let fresh = fits.filter((m) => !sent.has(m.text));
    if (!fresh.length) { sent.clear(); fresh = fits; }
    if (!fresh.length) return null;
    const { text } = fresh[Math.floor(random() * fresh.length) % fresh.length];
    sent.add(text);
    if (ring) { ring(from, text); return text; } // (the phone rings: js/phone.js)
    el.textContent = '';
    const b = document.createElement('b'), t = document.createElement('span'), s = document.createElement('small');
    b.textContent = from;
    t.textContent = text;
    s.textContent = 'Tap to put the phone away';
    el.append(b, t, s);
    el.classList.remove('on'); void el.offsetWidth; el.classList.add('on');
    up = 10;
    voices?.sayText(text, { subtitle: false, who: from });
    return text;
  }
  return {
    update(dt) {
      if (up > 0) { up -= dt; if (up <= 0) el.classList.remove('on'); }
      if (!unlocked() || !idle()) return;
      wait -= dt;
      if (wait <= 0) { wait = EVERY; send(); }
    },
    /** Send one now (scripted checks) */
    send
  };
}
