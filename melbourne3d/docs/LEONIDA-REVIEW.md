# Leonida review: what GTA Melbourne can take from it

Source: https://github.com/bridge-mind/leonida (MIT, (c) 2026 BridgeMind). A GTA VI-style browser sandbox in
TypeScript on Three.js + Rapier, about 39k lines, every asset generated in code. Leonida is MIT, so code we port
only needs crediting in `CREDITS.md` with its MIT notice kept.

Leonida is built differently from us: TypeScript, Vite, Rapier physics, and an ECS-like `Game` with one system
per folder. melbourne3d is plain ES modules on three.js WebGPU with its own car physics. Nothing drops in as is.
What ports cleanly is **pure logic** (state machines, rules, tables). The rendering and physics glue has to be
rewritten against our `gameplay.js`, `wanted.js`, `police.js`, `pursuit.js` and `traffic.js`.

## Side by side

| Area | melbourne3d today | Leonida | Worth taking |
|---|---|---|---|
| Wanted level | 5 stars, witness reports, lose them at 230 m for 10 s, BUSTED | 6 stars; `WantedMachine` (`src/systems/wanted/machine.ts`) is pure: crime table, *responding / active / searching* states driven by cop line of sight, a search circle that grows from the last-seen spot, hot crime scenes, heat | **Yes.** The searching state and the search circle on the minimap are the GTA feel we lack. The machine is engine-free. |
| Police units | Police cars that follow your route; a helicopter module exists | Cruisers, cops on foot (`CopBrain`), SWAT vans (`SwatBrain`), a helicopter with a searchlight, roadblocks with spike strips (`Roadblock.ts`), dispatch by star level (`dispatch.ts`) | **Roadblocks and spike strips** at 3+ stars, **cops on foot** leaving their cars, and the **dispatch table**. |
| Losing the cops | Distance only | Respray shop clears stars; hiding out of sight | **Pay 'n' Spray** (a Melbourne panel shop). |
| Shops and money | Cash from jobs; T + aim robs a person | 24/7 stores you rob (the clerk fills a bag while you aim, the alarm brings the cops), Bullet Barn gun shop, chop shop that buys cars by value, food | **All new for us.** Robbable servos and 7-Elevens, a gun shop, a chop shop in the docks or Footscray, respray. |
| Casino | Crown: blackjack (hit, stand, double), roulette (5 bets), baccarat, pokies | Blackjack with a 6-deck shoe and splits, full American roulette bets, slots, a **Lucky Wheel** (one spin per day), cashier, guards | **Blackjack splits and a real shoe**, **more roulette bets** (dozens, columns, numbers), **Lucky Wheel**. Logic in `src/casino/*.ts` is pure and unit-tested. |
| Other | | Phone, weapon wheel, adrenaline ability, character switching | Not for now. |

## Order of work

1. **Shops and money** (all new): robbable stores, gun shop, chop shop, respray.
2. **Wanted and police**: searching state with the search circle, roadblocks with spike strips, cops on foot.
   Respray from step 1 clears stars.
3. **Casino**: blackjack splits with a shoe, full roulette bets, the Lucky Wheel at Crown.

Each step ships on its own, tested, with the service-worker version bumped.
