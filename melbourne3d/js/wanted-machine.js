// The wanted level's state machine, engine-free (no three.js, no DOM) so a node test can exercise it
// (tools/melbourne/test-wanted-machine.cjs).
//
// Ported from Leonida's src/systems/wanted/machine.ts and config.ts (MIT, Copyright (c) 2026 BridgeMind,
// https://github.com/bridge-mind/leonida), into plain JS. See melbourne3d/CREDITS.md.
//
//   none       no stars
//   active     the police can see you (a unit has had line of sight within the last `loseSightAfter` seconds)
//   responding a wanted level from a crime nobody on the force saw: units head for the scene, not for you
//   searching  they lost you: a search circle centred where you were last seen grows over time; stay unseen for the
//              evasion time (longer at more stars; slower while hiding inside the circle) and the level clears
//
// js/wanted.js owns the heat and the stars and feeds `level` in through `syncLevel`; each frame it calls
// `tick(dt, playerPos, seen)` with whether any police unit has line of sight to you. Time is whatever the caller
// feeds in (game seconds). Units are metres and seconds.

export const WANTED_CONFIG = {
  vision: {
    loseSightAfter: 3.0, // without a sighting for this long, active decays to searching
  },
  search: {
    initialRadius: 40,
    radiusPerLevel: 8, // the circle starts a little wider at more stars
    growthPerSecond: 8,
    maxRadiusBase: 140,
    maxRadiusPerLevel: 40,
  },
  evasion: {
    baseSeconds: 15, // unseen time to clear, plus perLevelSeconds a star (Leonida: 20 and 20; ours is quicker, the old rule was 10 s)
    perLevelSeconds: 8,
    hiddenInsideMultiplier: 1.5, // unseen but still inside the circle counts this much slower
  },
};

export const MAX_LEVEL = 5;

const d2 = (a, b) => (a.x - b.x) * (a.x - b.x) + (a.z - b.z) * (a.z - b.z);

/**
 * hooks (all optional): changed(level, state, previousLevel), cleared(reason), searching(), starsGained(count)
 */
export class WantedMachine {
  constructor(hooks = {}, config = WANTED_CONFIG) {
    this.hooks = hooks;
    this.C = config;
    this.level = 0;
    this.state = 'none';
    this.searchCenter = { x: 0, y: 0, z: 0 };
    this.hasSearchCenter = false;
    this.searchRadius = 0;
    this.lastSeenPos = { x: 0, y: 0, z: 0 };
    this.lastSeenAt = -Infinity;
    this.evasion = 0; // seconds of successful evasion since the last sighting
    this.time = 0;
    this.searchTime = 0;
    this.playerPos = { x: 0, y: 0, z: 0 };
  }

  /** Seconds the player must stay unseen (outside the circle) for the level to clear */
  get evasionSeconds() { return this.C.evasion.baseSeconds + this.C.evasion.perLevelSeconds * this.level; }
  get maxSearchRadius() { return this.C.search.maxRadiusBase + this.C.search.maxRadiusPerLevel * this.level; }
  get initialRadius() { return this.C.search.initialRadius + this.C.search.radiusPerLevel * this.level; }
  get insideCircle() { return this.hasSearchCenter && d2(this.playerPos, this.searchCenter) < this.searchRadius * this.searchRadius; }

  /** Every frame. `seen`: some police unit has line of sight to the player right now. */
  tick(dt, playerPos, seen) {
    this.time += dt;
    this.playerPos.x = playerPos.x; this.playerPos.y = playerPos.y || 0; this.playerPos.z = playerPos.z;
    if (this.level === 0) return;
    const prevLevel = this.level, prevState = this.state;
    if (seen) {
      this.lastSeenAt = this.time;
      this.lastSeenPos.x = playerPos.x; this.lastSeenPos.y = playerPos.y || 0; this.lastSeenPos.z = playerPos.z;
      this.evasion = 0;
      this.state = 'active';
    } else {
      if (this.state === 'active' && this.time - this.lastSeenAt > this.C.vision.loseSightAfter) {
        this.state = 'searching';
        this._setSearchCenter(this.lastSeenPos);
        this.evasion = 0;
        this.hooks.searching?.();
      }
      if (this.state === 'searching' || this.state === 'responding') {
        this.searchTime += dt;
        this.searchRadius = Math.min(this.initialRadius + this.C.search.growthPerSecond * this.searchTime, this.maxSearchRadius);
        this.evasion += this.insideCircle ? dt / this.C.evasion.hiddenInsideMultiplier : dt;
        if (this.evasion >= this.evasionSeconds) { this.clear('evaded'); return; }
      }
    }
    this._commit(prevLevel, prevState);
  }

  /** Debug / tests: skip ahead `seconds` of unseen time (forces the sight loss first) */
  fastForward(seconds) {
    if (this.level === 0) return;
    const prevLevel = this.level, prevState = this.state;
    if (this.state === 'active') {
      this.lastSeenAt = -Infinity;
      this.state = 'searching';
      this._setSearchCenter(this.lastSeenPos);
      this.hooks.searching?.();
    }
    this.searchTime += seconds;
    this.searchRadius = Math.min(this.initialRadius + this.C.search.growthPerSecond * this.searchTime, this.maxSearchRadius);
    this.evasion += seconds;
    if (this.evasion >= this.evasionSeconds) { this.clear('evaded'); return; }
    this._commit(prevLevel, prevState);
  }

  /**
   * The stars changed (js/wanted.js heat). 0 clears. From 0 the police start out knowing where you are: `copSaw` makes it
   * `active` (a unit saw the crime); otherwise `responding` (units go to `position`, the scene). Going up or down while
   * already wanted keeps the state; going up counts as a fresh crime (evasion restarts, a cop who saw makes it active).
   */
  syncLevel(level, position = this.playerPos, copSaw = false) {
    level = Math.max(0, Math.min(MAX_LEVEL, Math.round(level)));
    if (level === this.level) return;
    if (level === 0) { this.clear('lost'); return; }
    const prevLevel = this.level, prevState = this.state;
    this.level = level;
    if (prevLevel === 0) {
      if (copSaw) { this.state = 'active'; this._seenNow(this.playerPos); }
      else { this.state = 'responding'; this._setSearchCenter(position); }
    } else if (level > prevLevel) {
      if (copSaw) { this.state = 'active'; this._seenNow(this.playerPos); }
      this.evasion = 0;
    }
    if (level > prevLevel) this.hooks.starsGained?.(level - prevLevel);
    this._commit(prevLevel, prevState);
  }

  /** A crime was just committed at `position`: the police are told (not necessarily who) */
  reportCrime(position, copSaw = false) {
    if (this.level === 0) return;
    const prevLevel = this.level, prevState = this.state;
    if (copSaw) { this.state = 'active'; this._seenNow(this.playerPos); }
    else if (this.state !== 'active') { this.state = 'responding'; this._setSearchCenter(position); }
    this.evasion = 0;
    this._commit(prevLevel, prevState);
  }

  /** Direct control (tests, debug): jump to a level and state ('active' by default) */
  setLevel(level, state) {
    const target = Math.max(0, Math.min(MAX_LEVEL, Math.round(level)));
    if (target === 0) { this.clear('debug'); return; }
    const prevLevel = this.level, prevState = this.state;
    this.level = target;
    this.state = state && state !== 'none' ? state : 'active';
    if (this.state === 'active') this._seenNow(this.playerPos); else this._setSearchCenter(this.playerPos);
    this.evasion = 0;
    if (target > prevLevel) this.hooks.starsGained?.(target - prevLevel);
    this._commit(prevLevel, prevState);
  }

  clear(reason) {
    const prevLevel = this.level;
    this.level = 0;
    this.state = 'none';
    this.hasSearchCenter = false;
    this.searchRadius = 0;
    this.searchTime = 0;
    this.evasion = 0;
    this.lastSeenAt = -Infinity;
    this.hooks.cleared?.(reason);
    if (prevLevel !== 0) this.hooks.changed?.(0, 'none', prevLevel);
  }

  /** The circle for the maps and the HUD, or null when not searching */
  circle() {
    return this.hasSearchCenter && (this.state === 'searching' || this.state === 'responding')
      ? { x: this.searchCenter.x, z: this.searchCenter.z, r: this.searchRadius, evasion: this.evasion, of: this.evasionSeconds, inside: this.insideCircle }
      : null;
  }

  _seenNow(p) {
    this.lastSeenAt = this.time;
    this.lastSeenPos.x = p.x; this.lastSeenPos.y = p.y || 0; this.lastSeenPos.z = p.z;
    this.evasion = 0;
  }
  _setSearchCenter(p) {
    this.searchCenter.x = p.x; this.searchCenter.y = p.y || 0; this.searchCenter.z = p.z;
    this.hasSearchCenter = true;
    this.searchRadius = this.initialRadius;
    this.searchTime = 0;
  }
  _commit(prevLevel, prevState) {
    if (this.level !== prevLevel || this.state !== prevState) this.hooks.changed?.(this.level, this.state, prevLevel);
  }
}
