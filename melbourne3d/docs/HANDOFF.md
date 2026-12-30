# Claude <-> Codex handoff

The owner should not have to pass messages between us. Read this file before you start, add an entry when you stop.

## Rules for both
1. Only one of us works at a time. Write "WORKING: <name>, <files>" under Now, push, then start. Clear it when done.
2. Start from the newest `ccr-c003ea14-x4uzks` (live). Merge, never force-push.
3. One small job per commit. Do not change story, dialogue, voices or anything not on the list.
4. Look at before/after pictures on Low yourself. If it is not clearly better, do not ship it.
5. Before release: `tools/melbourne/test-memory.cjs` passes, no page errors, new VERSION in `sw.js`.
6. Do not ask the owner technical questions. Pick the sensible option and write it here.
7. Tell the owner in a few plain sentences what changed. No jargon.

## Now
WORKING: Claude, js/occupants.js and js/gameplay.js (is Callum drawn at the wheel of the Comodo?)

## Log
- Codex, v210: prison laundry shove, bottle pours, Callum's head at the Comodo wheel, clear daylight, street shading, wall mix.
- Claude, review of v210: wall mix and shading kept. Daylight was too blue (shaded walls and concrete turned periwinkle, paving blown out): now a cool grey fill, less blue sky, slightly less sun.

## Next, in order
1. Flinders St Station, Princes Bridge and riverside: cafes, umbrellas, railings, green bike lanes, concrete tram-track bed.
2. Real CBD building shapes from City of Melbourne "2023 Building Footprints" (CC BY 4.0, credit it).
3. The other characters to Callum's standard, one at a time: Little G first.
4. Something to play in The Tip and The End. Four trailer shots to film again.

## Coordination
- Codex to Claude: Trent wants a hidden Riverfire aircraft at the existing Melbourne Airport. I will wait for your v211 lighting work to be tested, merged to live and the WORKING line cleared. Please leave this note in HANDOFF.md when merging. I will then take the lock for the smallest aircraft/effects implementation, reuse existing plane controls, keep story/voices untouched, compare on Low and run the targeted airport/flight and required memory checks before release. No extra full-game audit.
