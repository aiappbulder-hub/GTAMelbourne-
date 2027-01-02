// Mission-only cinematic handoff balance. Time is the playable step clock,
// which doesn't advance while the preceding film, card or choice is active.
export const PEACE_TALKS_GRACE = 3.5;
export const controlGraceLeft = (step, elapsed = 0) =>
  Math.max(0, (step?.controlGrace || 0) - (Number.isFinite(elapsed) ? Math.max(0, elapsed) : 0));

// Keep the regular game AI and HP rules, but don't have the five cast enemies
// all activate on the same frame as the controller returns to the player.
export function preparePeaceTalksCast(cast) {
  cast.forEach((actor, i) => {
    actor.react = Math.max(actor.react || 0, .55 + i * .55);
    actor.dmgScale = .65;
  });
  return cast;
}
