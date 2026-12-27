# GTA Melbourne: working rules

The live game is `melbourne3d/` (see `melbourne3d/README.md`). The root `index.html` is the old game.

## Model budget (owner's standing rule, applies to every task)

Owner's update (2026-12-24): delegate to agents on cheaper models. Opus does 5-10% of the work, cheaper models the rest.
This is the owner's standing request to use subagents. Save usage as much as possible.

- Hand code reading, edits, test runs and screenshots to subagents: they use the `model: sonnet` pin in `.claude/agents/`; use `haiku`
  for simple searches and test runs. Use `opus` only for the hardest 5-10% (planning, hard bugs, the final review).
- One subagent at a time. Keep tasks small and prefer resuming an agent over starting a new one.
- The main session still reviews subagent screenshots itself before shipping.
- **Commit early.** Subagents commit working progress to their branch as they go, so a cut-off loses little.
- Subagents do the assigned task without stopping to ask for sign-off on file edits; they report what they did.

## Polish in small bits (owner's standing rule, 2026-12-24)

When there is no urgent request left, spend a little usage on non-urgent things that make the game look and feel better: character models,
buildings, animations. One small, finished, tested improvement at a time; the owner's own requests always come first.

## Shipping (owner's standing rule)

The owner can only play what is on `main`. When a change is finished and tested, merge the working branch into the default branch (`ccr-c003ea14-x4uzks`, the repo has no `main`)
and push it (as well as the working branch). Do this every time, without asking.

## Free resources (owner's list, 2026-12-27)

`melbourne3d/docs/RESOURCE_INDEX.md` maps jobs (hands, water, smoke, models) to free resources. Treat it as a baseline, not a cage: check it
before building a new system, read only the one to three rows that fit, and use something better if there is one.

## Licensing (owner's decision)

The owner is fine with the game being GPL-3.0 (it's a free fun game, never sold). Code may be ported from GPL-3
projects such as rezvivo (https://github.com/thpg/rezvivo), and from MIT/CC0 sources such as Streets-GL, Poly Haven
and ambientCG. Credit every source in `melbourne3d/CREDITS.md` (project, licence, what was used). Once any GPL code
is merged, add a GPL-3.0 `LICENSE` at the repo root and keep mrdoob's MIT notice in `melbourne3d/LICENSE`.

## Service worker (must do on every deploy)

`melbourne3d/sw.js` serves game files cache-first, so players keep the old version until its cache version changes.
Every change shipped to the default branch must bump `VERSION` in `melbourne3d/sw.js` in the same push.
