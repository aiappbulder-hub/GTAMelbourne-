// js/story/credits.js: the end of the new story (?rat): about 25 s of names over the city at night, Little G still shouting at
// Brayden over the top (his recorded lines, data/character-voices.json). Played with js/story/shots.js; Esc or the button skips.
const ROLLS = [
  ['MELBOURNE', 'A free game. Made in Melbourne.'],
  ['CALLUM', 'who does not rat'], ['DAVO', 'who worries'], ['LITTLE G', 'who yells'], ['BRAYDEN', 'the dishwasher'],
  ['TESS', 'who knocks off at ten'], ['VINCE', 'the old king'], ['MARSH', 'who was after Vince all along'], ['SNAKE', 'works for whoever is winning'], ['NAN', 'who knows nothing'],
  ['A free game. Made in Melbourne.', 'Code, models, sounds and map data: sources and licences in CREDITS.md']
];
const HTML = `<style>@keyframes cr-roll{from{transform:translateY(62vh)}to{transform:translateY(-100%)}}</style>
<div style="position:absolute;inset:0;overflow:hidden;background:rgba(4,6,14,.35)"><div style="animation:cr-roll 24s linear both;text-align:center;color:#fff;font-family:Inter,system-ui,sans-serif;text-shadow:0 2px 10px #000;padding:0 16px">
${ROLLS.map(([a, b]) => `<div style="margin:0 0 34px"><div style="font:900 clamp(20px,4vw,34px)/1.2 Inter,sans-serif;letter-spacing:.08em">${a}</div><div style="font:600 14px/1.5 Inter,sans-serif;color:#ffcf6e">${b}</div></div>`).join('')}
</div></div><button id="cr-skip" style="position:absolute;right:18px;bottom:18px;pointer-events:auto;font:700 14px Inter,sans-serif;color:#fff;background:rgba(10,12,16,.8);border:1px solid #fff6;border-radius:999px;padding:10px 20px">Skip</button>`;

/** Play them; `done` when they end or are skipped */
export function playCredits(shots, done) {
  const tap = (e) => { if (e.target?.id === 'cr-skip') shots.skip(); };
  window.addEventListener('pointerdown', tap, true);
  shots.play({
    at: { x: -386, z: 596 }, time: 'midnight',
    end: () => window.removeEventListener('pointerdown', tap, true),
    shots: [{ seconds: 25, html: HTML, cam: { from: [-60, 190, 330], look: [40, 40, -420], to: [120, 230, 200], fov: 55 },
      lines: [['Little G', 'Six hundred bucks, Brayden. And my air fryer.', 2],
        ['Little G', "Bro. Emergency. Brayden's moved in with my fucking nan. My nan! Clarendon Street.", 8],
        ['Little G', "She says you're a lovely boy. You're in the will now. Behind Brayden, fucking cunt.", 15]] }]
  }, done);
}
