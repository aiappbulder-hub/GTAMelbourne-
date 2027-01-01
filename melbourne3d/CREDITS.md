# Credits

## Navigation meshes (js/vendor/recast/, js/navmesh.js)

recast-navigation-js 0.44.0 (https://github.com/isaac-mason/recast-navigation-js), MIT, Copyright 2025 Isaac Mason
(licence text in `js/vendor/recast/LICENSE`), a WebAssembly port of Recast & Detour
(https://github.com/recastnavigation/recastnavigation, zlib licence, Copyright 2009 Mikko Mononen; its notice is kept at the
top of `recast-navigation.wasm.js`). Vendored from npm: `@recast-navigation/core`'s ESM build (`recast-core.js`, its one
dynamic import pointed at the local file) and `@recast-navigation/wasm`'s WASM build (`recast-navigation.wasm.js` and
`.wasm`, unchanged). The per-tile build in `js/navmesh.js` follows `@recast-navigation/generators`'
`generateTileNavMeshData` (MIT) with the game's own area marking.

## PBR textures (assets/pbr/)

All CC0 1.0 (public domain) from ambientCG (https://ambientcg.com), 1K-JPG downloads, resized to 512 px and
re-compressed (colour, NormalGL normal and roughness maps only).

| Folder | ambientCG asset ID | Used for | Licence |
|---|---|---|---|
| asphalt | Asphalt031 | roads | CC0 |
| paver | PavingStones128 | footpaths | CC0 |
| cobble | PavingStones049 | kerbs, dark stone setts | CC0 |
| grass | Grass004 | parks and lawns | CC0 |
| brick | Bricks097 | low-rise brick facades, roof gable ends | CC0 |
| render | Plaster001 | rendered/sandstone facades | CC0 |
| concrete | Concrete034 | concrete (reserved, unused so far) | CC0 |
| tiles | RoofingTiles014A | terracotta tile roofs | CC0 |
| sandstone | Bricks084 | sandstone / limestone facades (style 0), 1K | CC0 |
| bluestone | Bricks076A | bluestone (grey basalt block) warehouses and banks (style 6), 1K | CC0 |
| panel | Concrete042A | post-war concrete panel facades (style 7), 1K | CC0 |
| paint | PaintedPlaster017 | painted render facades (style 5), 1K | CC0 |
| glass | Facade001 | glass curtain-wall panes on towers (styles 2-4), 1K | CC0 |
| corrugated | CorrugatedSteel009 | corrugated iron roofs | CC0 |

## Poly Haven ground textures and street props (assets/textures/polyhaven/, assets/props/)

All CC0 1.0 (public domain) from Poly Haven (https://polyhaven.com). Per-file notes in each folder's `PROVENANCE.txt`.

| Asset (Poly Haven slug) | Author | Used for |
|---|---|---|
| Asphalt 02 (asphalt_02) | Rob Tuytel | road detail layer (js/pbr.js phGround) |
| Cobblestone Pavement (cobblestone_pavement) | Charlotte Baglioni | kerb and laneway paving detail |
| Concrete Pavement (concrete_pavement) | Charlotte Baglioni | footpath detail |
| Outdoor Table Chair Set 01 (outdoor_table_chair_set_01) | James Ray Cock | cafe tables, assets/props/cafe-set.glb (decimated, 512 px colour map only) |
| Standing Chalkboard 01 (standing_chalkboard_01) | ParzivalCG | chalkboards, assets/props/chalkboard.glb |
| Utility Box 02 (utility_box_02) | James Ray Cock | footpath utility boxes, assets/props/utility-box.glb |

## Roof shapes (js/roofs.js)

Gabled, hipped and pyramidal roof construction is ported from Streets-GL (https://github.com/StrandedKitty/streets-gl),
MIT licence:

> MIT License
>
> Copyright (c) 2020-2023 StrandedKitty
>
> Permission is hereby granted, free of charge, to any person obtaining a copy of this software and associated
> documentation files (the "Software"), to deal in the Software without restriction, including without limitation the
> rights to use, copy, modify, merge, publish, distribute, sublicense, and/or sell copies of the Software, and to permit
> persons to whom the Software is furnished to do so, subject to the following conditions: The above copyright notice and
> this permission notice shall be included in all copies or substantial portions of the Software.
> THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR IMPLIED.
## Code and assets from other projects

- **rezvivo** (https://github.com/thpg/rezvivo), GPL-3.0-or-later. Ported to JavaScript: the walker gait maths from `AvatarGait.pas` (cadence, duty, step length, pelvis and shoulder yaw, 32-sample pelvis height curve) into `js/procedural-gait.js`; the cyclist motion layer from `RiderMotion.pas` (seated/standing/sprint blend, breathing, ankle flex, spine and scapula layering), the turn lean from `RiderDynamics.pas` and standing turns from `RiderGroundTurn.pas` into `js/procedural-rider.js`. Used by `js/pedestrians.js` and `js/controllers.js`. The GPL-3.0 text is in the repo root `LICENSE`; mrdoob's MIT notice stays in `melbourne3d/LICENSE`.
## Trees
Tree species (London plane, elm, eucalypt/gum, palm, honey locust) are generated procedurally at load time by
`js/trees.js` (own code, no third-party meshes or textures). Tree positions: OpenStreetMap contributors (ODbL),
see `js/melbourne-tree-geodata.js`.
- `assets/textures/water_normal.png`: water normal map from streets-gl (https://github.com/StrandedKitty/streets-gl),
  MIT licence, Copyright (c) 2020-2023 StrandedKitty. Used by `js/water.js`, whose normal-map layering and sun-glint
  approach follow streets-gl's water shader.
- `js/water.js` was written with Osm3dWaterShader.pas (GPL-3) in mind for ideas only; no code was ported.

## Quaternius Universal Animation Library (Standard)

- Project: Universal Animation Library by Quaternius (https://quaternius.com/packs/universalanimationlibrary.html), licence CC0 1.0.
- Used: the Jog, Sprint, Jump start/loop/land, Punch jab/cross, Hit chest/head and Roll clips, retargeted onto the Ara player rig by
  `tools/ara/retarget_ual.py` into `assets/ara/ual-clips.glb` and played by `js/people.js`. (Not verified whether they were captured or hand-keyed.)


## Street art decals (assets/streetart/, js/street-art.js)

Photographs of real Melbourne street art (Hosier Lane, AC/DC Lane and other laneways), found through Openverse, each under a
licence that allows reuse and modification (CC BY 2.0, CC BY-SA 2.0 or public domain). Every photo was cropped to the painted
wall, resized to 512 px and packed into two 2048x2048 WebP atlases (`atlas0.webp`: items 1-16, `atlas1.webp`: items 17-24).
The murals are the work of street artists the photographers did not name. If you are an artist or a photographer and want a
piece removed or credited differently, ask and it will be taken out. CC BY-SA images stay CC BY-SA 2.0 (the atlases combine
them; the rest of the game is GPL-3.0).

| # | Title | Photographer | Artist | Licence | File page | Changes |
|---|---|---|---|---|---|---|
| 1 | Melbourne, Hosier Lane 2012 | Tiws | not named by photographer | [CC BY 2.0](https://creativecommons.org/licenses/by/2.0/) | https://www.flickr.com/photos/43164453@N08/6859457547 | cropped, resized |
| 2 | Graffiti, Hosier Lane | Shiny Things | not named by photographer | [CC BY 2.0](https://creativecommons.org/licenses/by/2.0/) | https://www.flickr.com/photos/33389938@N00/17180367409 | cropped, resized |
| 3 | Shy | Mike Hauser | not named by photographer | [CC BY 2.0](https://creativecommons.org/licenses/by/2.0/) | https://www.flickr.com/photos/35314767@N00/9004013896 | cropped, resized |
| 4 | 46 melbourne street art | Looking Glass | not named by photographer | [CC BY-SA 2.0](https://creativecommons.org/licenses/by-sa/2.0/) | https://www.flickr.com/photos/31157339@N00/5163734734 | cropped, resized |
| 5 | Hosier Lane Street Art | feral arts | not named by photographer | [CC BY 2.0](https://creativecommons.org/licenses/by/2.0/) | https://www.flickr.com/photos/35080419@N04/3452605400 | cropped, resized |
| 6 | Hosier Lane Street Art | feral arts | not named by photographer | [CC BY 2.0](https://creativecommons.org/licenses/by/2.0/) | https://www.flickr.com/photos/35080419@N04/3448731029 | cropped, resized |
| 7 | Hosier Lane Street Art | feral arts | not named by photographer | [CC BY 2.0](https://creativecommons.org/licenses/by/2.0/) | https://www.flickr.com/photos/35080419@N04/3451840607 | cropped, resized |
| 8 | Hosier Lane Street Art | feral arts | not named by photographer | [CC BY 2.0](https://creativecommons.org/licenses/by/2.0/) | https://www.flickr.com/photos/35080419@N04/3448736789 | cropped, resized |
| 9 | trippy | jonolist | not named by photographer | [CC BY-SA 2.0](https://creativecommons.org/licenses/by-sa/2.0/) | https://www.flickr.com/photos/46635911@N00/2994894886 | cropped, resized |
| 10 | street art 006 | kennythemap | not named by photographer | [CC BY-SA 2.0](https://creativecommons.org/licenses/by-sa/2.0/) | https://www.flickr.com/photos/68347377@N08/8572615227 | cropped, resized |
| 11 | ACDC Lane Bon Scott with lightning bolts | ultrakml | not named by photographer | [CC BY 2.0](https://creativecommons.org/licenses/by/2.0/) | https://www.flickr.com/photos/34948727@N00/5949768181 | cropped, resized |
| 12 | ACDC Lane Angus in a circle | ultrakml | not named by photographer | [CC BY 2.0](https://creativecommons.org/licenses/by/2.0/) | https://www.flickr.com/photos/34948727@N00/5950329698 | cropped, resized |
| 13 | hippo in acdc lane | annieb | not named by photographer | [CC BY-SA 2.0](https://creativecommons.org/licenses/by-sa/2.0/) | https://www.flickr.com/photos/92828317@N00/5739325344 | cropped, resized |
| 14 | AC/DC Lane, Melbourne | Bex.Walton | not named by photographer | [CC BY 2.0](https://creativecommons.org/licenses/by/2.0/) | https://www.flickr.com/photos/7831824@N04/37631640295 | cropped, resized |
| 15 | A Street of Colour | Jocey K | not named by photographer | [CC BY-SA 2.0](https://creativecommons.org/licenses/by-sa/2.0/) | https://www.flickr.com/photos/48627921@N05/10317262743 | cropped, resized |
| 16 | Angel Wings | Jocey K | not named by photographer | [CC BY-SA 2.0](https://creativecommons.org/licenses/by-sa/2.0/) | https://www.flickr.com/photos/48627921@N05/10303983796 | cropped, resized |
| 17 | Melbourne Street Art | sneetchbeach | not named by photographer | [CC BY 2.0](https://creativecommons.org/licenses/by/2.0/) | https://www.flickr.com/photos/63168233@N06/6779033888 | cropped, resized |
| 18 | Graffiti-IMGP7526_queen-of-hearts | RaeAllen | not named by photographer | [CC BY 2.0](https://creativecommons.org/licenses/by/2.0/) | https://www.flickr.com/photos/30628871@N00/6844884111 | cropped, resized |
| 19 | Melbourne Street Art | wharman | not named by photographer | [CC BY 2.0](https://creativecommons.org/licenses/by/2.0/) | https://www.flickr.com/photos/96763131@N00/6526498525 | cropped, resized |
| 20 | Laneway graffiti | RaeAllen | not named by photographer | [CC BY 2.0](https://creativecommons.org/licenses/by/2.0/) | https://www.flickr.com/photos/30628871@N00/6813423957 | cropped, resized |
| 21 | TAG - DOES & NASH - LOVE LETTERS | bixentro | not named by photographer | [CC BY 2.0](https://creativecommons.org/licenses/by/2.0/) | https://www.flickr.com/photos/82947612@N00/6704254929 | cropped, resized |
| 22 | Street art in Melbourne, Australia | atlai | not named by photographer | [CC BY 2.0](https://creativecommons.org/licenses/by/2.0/) | https://www.flickr.com/photos/10815162@N07/9159172136 | cropped, resized |
| 23 | 3D Kardashians ...in graffiti, Melbourne Laneways | Angel Lite Photography | not named by photographer | [Public Domain Mark 1.0](https://creativecommons.org/publicdomain/mark/1.0/) | https://www.flickr.com/photos/136038519@N08/25773618252 | cropped, resized |
| 24 | Be Free | Derek Midgley | not named by photographer | [CC BY 2.0](https://creativecommons.org/licenses/by/2.0/) | https://www.flickr.com/photos/26258401@N03/12561362133 | cropped, resized |

## Young & Jackson and Flinders Street Station's hall

- *Chloé* (Jules Lefebvre, 1875), in the front bar: photograph of the painting from Wikimedia Commons
  (File:Chloé, par Jules Joseph Lefebvre.jpg). The artist died in 1911: public domain. Not shown in Kids mode.

- `js/pub-interior.js` (the front bar): modelled and painted in code for this game; the portrait of a woman in a hat is an original, the beer, the footy
  teams and the pictures are made up, and the murmur is synthesised (`js/pub.js`).
- `js/young-jackson.js` and `js/flinders-concourse.js` are modelled and painted in code for this game; the advertisers and
  shops on their signs are invented. *Chloé* is a drawing after Jules Lefebvre's painting (1875, public domain).

## Flinders Street Station (assets/landmarks/flinders-station.glb)

- Modelled for this game by `tools/fss/build_fss.py` (Blender 4.2, headless) on the station's OpenStreetMap footprint
  (© OpenStreetMap contributors, ODbL) and packed with gltfpack (meshoptimizer, MIT, https://github.com/zeux/meshoptimizer).
- Its trim sheet (facade bays, the corner portal with the row of clocks, red brick, copper, roof, clock face, night
  windows) is painted from scratch by `tools/fss/paint_textures.py` (Pillow); no photographs or third-party textures are
  in it. The look follows the real building as it appears in public photos (Wikimedia Commons, Category:Flinders Street
  railway station); none of those photos are shipped.
- Decoded in the browser with three.js's `meshopt_decoder.module.js` (meshoptimizer, MIT).

## Dogs (js/dogs.js)

- Built for this game: the dogs, the Fawkner Park off-leash fence, bowl and benches are procedural geometry; the bark and yelp are synthesised with the Web Audio API. No third-party assets or code.

## Sidney Myer Music Bowl (js/music-bowl.js)

- Built for this game: the tensile canopy (a parametric saddle surface), stage, masts, light towers, lawn and paths are procedural
  geometry modelled on the real bowl (Yuncken Freeman, 1959). Sited on the "Sidney Myer Music Bowl Reserve" park outline from
  OpenStreetMap (© OpenStreetMap contributors, ODbL). No third-party assets or code.

## Rail overpasses (js/rail-overpasses.js, js/rail-overpass-data.js)

- Built for this game: the girder decks, piers, abutments, bluestone embankments, tracks and masts are procedural geometry
  and TSL materials. Where the railway crosses the streets, its tracks and their names: OpenStreetMap (© OpenStreetMap
  contributors, ODbL), by `tools/melbourne/build-rail-overpasses.mjs`. No third-party assets or code.

## Red Clay Chase (js/pursuit.js, js/wanted.js, js/car-damage.js, js/rcc-cars.js)

- Project: Red Clay Chase by noclipepe, https://github.com/noclipepe/red-clay-chase. Licence: MIT, Copyright (c) 2026 noclipepe.
- Police pursuit roles (tail taps the bumper, two cars box you in from the sides, one gets ahead and brake-checks) and the
  five-star survive timer: adapted from the police AI in js/game.js into js/pursuit.js and js/wanted.js.
- Car damage (hood springs up and rips off in the wind, doors swing open on a broken latch and fly off, debris tumbles):
  the panel states, thresholds and dynamics from js/game.js adapted into js/car-damage.js.
- Car models: the lofted convertible and the sedan, pickup and van traffic shapes from js/car.js and js/traffic.js, rebuilt
  as merged geometry with our materials in js/rcc-cars.js (their MIT notice is at the top of that file).

## Talking, listening and phone body language (assets/ara/talk-clips.glb)

- Project: Universal Animation Library and Universal Animation Library 2 by Quaternius, https://quaternius.itch.io/universal-animation-library and
  https://quaternius.itch.io/universal-animation-library-2. Licence: CC0 1.0.
- Clips used, retargeted onto the Ara rig by tools/ara/retarget_ual.py: Idle_Talking_Loop, Sitting_Talking_Loop (UAL 1);
  Idle_FoldArms_Loop, Idle_No_Loop, Yes, Idle_TalkingPhone_Loop (UAL 2).

## Earth Online cars (assets/vehicles/eo/, js/eo-cars.js)

- Project: Earth Online by Duola, https://github.com/duolahypercho/earthonline, commit 0e2aaaa (its first release,
  2026-11-18). Licence: MIT, Copyright (c) 2026 Duola. Later versions are not under this licence and are not used.
- Files used (public/assets/vehicles/fleet-v3/, LOD1 and LOD2 .glb): compactHatch, sedan, wagon, compactSuv, pickup,
  deliveryVan, boxTruck and patrolSedan. The patrol sedan is repainted in Victoria Police livery in code. They are
  left-hand-drive US models. The notice is also in assets/vehicles/eo/LICENSE.
- Added later from the same commit (LOD1 and LOD2 each): coupe, exoticCoupe, sedanSport, fullSizeSuv, minivan, patrolSuv and
  cityBus (assets/vehicles/eo/<name>-lod1.glb and -lod2.glb). The police ute (pickup), ambulance (deliveryVan) and fire truck
  (boxTruck) are the existing models repainted, with decals, a light bar and a ladder made in code (js/eo-cars.js).

  MIT License

  Copyright (c) 2026 Duola

  Permission is hereby granted, free of charge, to any person obtaining a copy of this software and associated
  documentation files (the "Software"), to deal in the Software without restriction, including without limitation the
  rights to use, copy, modify, merge, publish, distribute, sublicense, and/or sell copies of the Software, and to permit
  persons to whom the Software is furnished to do so, subject to the following conditions:

  The above copyright notice and this permission notice shall be included in all copies or substantial portions of the
  Software.

  THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO THE
  WARRANTIES OF MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE AUTHORS OR
  COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR
  OTHERWISE, ARISING FROM, OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE SOFTWARE.

## Performance tuning ideas (js/quality.js, js/post-processing.js, js/main.js)

Threejs-Punk (https://github.com/andersonmancini/threejs-punk), MIT, Copyright 2026 Anderson Mancini and Sunag. No code
copied; the approach was used: a per-device performance profile (phones get a capped view, fewer actors, smaller shadow
tiles, no extra AA passes), post effects (SSR, AO, bloom) at reduced resolution, a static pixel-ratio cap on Safari / iOS,
and a one-way step-down of render quality when the frame rate stays low.

## Crown Casino props (assets/casino/)

Modelled for this game with **Forma** (https://github.com/wrong-nebula/forma, GPL-3.0), a headless 3D modelling tool:
the blackjack, roulette and baccarat tables, the roulette wheel's rotor, the gaming stool, the baccarat chair, the pokie
cabinet and the chandelier; and the landmarks in `assets/landmarks/forma/` (the Melbourne Star, State Library Victoria,
Melbourne Town Hall, Southern Cross Station's roof, St Patrick's Cathedral, Marvel Stadium, Melbourne Central's cone with
Coop's Shot Tower, Federation Square and Rod Laver Arena; scripts in `tools/forma/landmarks/`, the last four written out by the
`gen_*.py` beside them from the OpenStreetMap outlines and the game's terrain). Only the tool was used (no Forma code is in the game); the source scripts are in
`tools/forma/*.forma`, and `forma eval --scene --out ../../assets/casino/<name>.glb <name>.forma` rebuilds each one.

## Eureka penthouse furniture (assets/penthouse/)

Also modelled for this game with **Forma** (https://github.com/wrong-nebula/forma, GPL-3.0): the modular sofa, coffee
table, TV and credenza, dining table and chairs, linear and dome pendants, kitchen island, kitchen wall, counter stools,
home bar, king bed with bedside lamps, walk-in robe, freestanding bath, double vanity, arc lamp, lounge chair, fiddle-leaf
fig, bowl plant and sun lounger. Only the tool was used (no Forma code is in the game); the scripts are in
`tools/forma/penthouse/*.forma` and `tools/forma/penthouse/build.sh` rebuilds them. The penthouse's textures (oak, marble,
pavers, rug, paintings, the TV picture) are drawn in code (`js/penthouse.js`).

- **tranek/GASShooter** (https://github.com/tranek/GASShooter), MIT, Dan Kestranek: three gunplay mechanics re-implemented in JS (no code copied): spread bloom (`GSGATA_Trace`: base spread plus a per-shot increment capped at a max, scaled while aiming), the x1.5 headshot multiplier (`GSDamageExecutionCalc`) and the regenerating shield (`GSAttributeSetBase`: Shield, MaxShield, ShieldRegenRate). See `js/weapons.js`, `js/gameplay.js`.

## Skyline Run (ported in; source in tools/skyline-src/)

**Skyline Run** (Morax), the owner's own expressway driving game, is ported into this game (the Mustang, its handling,
audio, traffic, freeway look, scoring). Its source is kept for reference in `tools/skyline-src/` (not served as a page), with
its own `CREDITS.txt` and `TRAFFIC-CREDITS.txt` listing the models. Kept: the Ford Mustang GT-R by blakebella (CC BY-SA 4.0), traffic by takeover, Han66st,
SDC PERFORMANCE, fewdd/SeKali and spacelynxcanfly (CC BY 4.0), the LaFerrari by Ddiaz Design (CC BY-NC-SA 4.0; this game is
free and never sold), Poly Haven's Asphalt 01 and Concrete Wall 004 (CC0), three.js r180 (MIT) and Barlow (OFL).
**Left out** because their terms forbid redistribution: the BMW M8 (CC BY-NC-ND), the Cadillac Escalade (Sketchfab Standard)
and the UltraDrive cars (Furai, Skyline R34, Supra, Veneno, M3 GTR). Those cars are not in this repo.

- **Freeway surfaces** (`assets/skyline/world/`, `js/freeway-look.js`): Poly Haven **Asphalt 01** (https://polyhaven.com/a/asphalt_01) colour and normal and **Concrete Wall 004** (https://polyhaven.com/a/concrete_wall_004) colour, CC0, plus Skyline Run's wet-puddle roughness and normal maps (scaled to 1024 px), copied from `skyline/assets/world/`. The freeway deck, barrier, wet-road, lamp-pool and gantry-sign shading is ported from Skyline Run's `src/road.js` and `src/signs.js` (the owner's own game) to TSL.
- **Ford Mustang GT-R** by blakebella (https://sketchfab.com/3d-models/ford-mustang-gt-r-09680acc97da4d8eba10a2aa62e08312), CC BY-SA 4.0, via Skyline Run (its adapted model, `assets/skyline/mustang/`): a drivable player car in the city (`js/skyline-mustang.js`, loader ported from `skyline/src/car.js`, its shader replaced with three.js node materials). The adapted model stays under CC BY-SA 4.0.

## Skyline Run traffic cars (assets/skyline/traffic/, js/skyline-fleet.js)

Ported from the owner's Skyline Run into the ambient freeway traffic (about half the sedans, SUVs and minivans). Models were
adapted (re-centred, simplified, material roles, plates, lights, baked wheels); no endorsement is implied. Full notes in
`assets/skyline/traffic/CREDITS.txt`. Only the models actually used are listed.

- Toyota Altezza SXE10 BDB by takeover (https://sketchfab.com/takeoverteam), CC BY 4.0
- Lowpoly MPV/SUV by Han66st (https://sketchfab.com/Han66st), CC BY 4.0 (the MPV and SUV cars)
- Lamborghini Centenario LP-770 by SDC PERFORMANCE (Lambo_SC04), CC BY 4.0
- Aventador SVJ Katana by SDC PERFORMANCE, livery collaboration with BLACKDEATH, CC BY 4.0
- Porsche 911 Turbo S 2020 by fewdd / SeKali, via Objaverse, CC BY 4.0
- 2014 Ferrari LaFerrari by Ddiaz Design (https://sketchfab.com/ddiaz-design), CC BY-NC-SA 4.0 (the "rosso" car; this game is
  free and never sold; remove `rosso` from `SPECS` in `js/skyline-fleet.js` if a GPL-compatible build is needed)
- Zhiguli Soviet Cars by spacelynxcanfly (https://sketchfab.com/spacelynxcanfly), CC BY 4.0 (four variants, original paint maps)

These same models are now also **drivable player cars** (`js/skyline-cars.js`): the Centenario, Katana, 911 Turbo S, LaFerrari,
a Zhiguli (the red variant), the Altezza, the MPV and the SUV, parked in the "Skyline garage" on Flinders St and on the Car button.
They are built from the same adapted meshes with the wheels as separate meshes (they spin and steer); the licences above apply
unchanged (the LaFerrari stays CC BY-NC-SA 4.0).

From the owner's other game **Highvale** (source in `tools/highvale-src/`): its fleet is the same set of models plus a
procedural **cab-over delivery truck** (`delivery()` in Highvale's `src/fleet.js`, built from boxes in code, no third-party model;
the owner's own work), now drivable as `skyline-delivery`. Highvale's other cars are left out: the BMW M8 "Meridian" (CC BY-NC-ND 4.0,
no derivatives), the Cadillac Escalade "Graveline" (Sketchfab Free Standard, no separate redistribution) and the UltraDrive cars
(Furai, Skyline R34, Supra, Veneno, M3 GTR and the McLaren / Velora / Raijin / Tachyon loaded by the same `nativeUltra.js`; no
redistribution rights granted).

The Escalade, M8 and UltraDrive models are not included (their terms forbid redistribution).

Highvale's driving model (the owner's own work, `tools/highvale-src/src/drive.js`, `drivingTyres.js`, `drivingProfiles.js`,
`bodyMotion.js`, `drivingView.js`): ported as `js/highvale-handling.js` and the Highvale chase camera in `js/cameras.js`.
- **Highvale** (the owner's own game, https://highvale.basicdough1.chatgpt.site/, source in `tools/highvale-src`): ported, not copied as assets, for the Highvale look: the film grade, sun halo/streak and vignette (`finish.js`), the low-beam cookie (`headlights.js`), clear-coat paint values (`bmw.js`). No Highvale image assets are used.

## Highvale photo sky and ground (assets/highvale/)

From the owner's own game Highvale (https://highvale.basicdough1.chatgpt.site/), used while the Highvale look is on
(js/lighting.js, js/pbr.js). Resized/re-encoded; no car models are used.

| File | Source | Used for |
|---|---|---|
| hv-sky-1k.hdr, hv-sky-512.hdr | Three equirect skies stacked and downscaled (1024x512 each; 512x256 for Low/phones, peak values capped): `sky.hdr` (Highvale), `kloofendal_overcast_puresky` and `qwantani_dusk_2_puresky` (Poly Haven, CC0, https://polyhaven.com/hdris) | visible sky backdrop (clear / overcast / dusk by weather and sun height) |
| asphalt.webp, asphalt-detail-nor.jpg | `riverbend-asphalt.webp`, `riverbend-detail.png` from the owner's Highvale | road asphalt colour and detail normal |
| concrete.jpg | `concrete.jpg` from the owner's Highvale | footpath colour |
| grass.jpg | `ground.jpg` from the owner's Highvale | park and lawn colour |

Not used: Highvale's facade atlas (`architecture/facades.png`, Japanese shop signs: wrong for Melbourne), gravel and forest ground.

## Leonida (shops and money)

- **Leonida** (https://github.com/bridge-mind/leonida, MIT, (c) 2026 BridgeMind): the design and rules of its shop systems were ported to plain JS
  as `js/shops.js` and `js/shops-data.js`: the 24/7 stores that you rob by aiming at a clerk who fills a bag while the alarm raises the wanted
  level (`systems/shops/StoreRuntime`, `systems/robbery`), the Bullet Barn gun shop (`data/shops.ts`, `data/prices.ts`), the chop shop that pays by
  car value (`ChopShop`, `chopConfig`) and Pay 'n' Spray (`Respray`). Numbers, names, places and code are our own; no assets were taken.
  The wanted state machine (`systems/wanted/machine.ts`, `config.ts`: active / responding / searching, the growing search circle
  from the last-seen spot, the evasion timer with the slower count inside the circle) was ported to plain JS as `js/wanted-machine.js`
  (numbers retuned, the crime table and hot scenes left out), and the roadblock layout with a spike strip on the approach side
  (`systems/police/Roadblock.ts`) as `js/roadblock.js`; the dispatch idea is kept for later. The casino rules (`casino/Blackjack.ts`, `cards.ts`: the 6-deck shoe at 25% penetration, one split, split aces one card, double on two cards, 3:2; `Roulette.ts`: the bet kinds, odds and validation, made single-zero here; `LuckyWheel.ts`: 20 weighted segments, one spin a day, the pointer landing on the chosen segment, with cash and a car in place of chips and mystery prizes) were ported to plain JS as `js/casino-rules.js`; the panels and the wheel prop are our own. No assets were taken.
  MIT notice: Permission is hereby granted, free of charge, to any person obtaining a copy of this software and associated documentation files, to
  deal in the Software without restriction, subject to the copyright notice and this permission notice being included in copies or substantial
  portions of the Software. The Software is provided "as is", without warranty of any kind.

- Leonida (https://github.com/bridgemind/leonida, MIT, BridgeMind): pedestrian types, reactions and phone-call witness idea in `js/ped-brains.js` (re-implemented as plain JS, no code copied verbatim).
- Leonida (https://github.com/bridge-mind/leonida, MIT, BridgeMind): the per-star dispatch table idea (`js/police-dispatch.js`, from systems/police/dispatch.ts and config.ts) and the police helicopter's orbit, searchlight and sighter role (`js/police-heli.js`, from Helicopter.ts); re-implemented as plain JS, no code copied verbatim.

- **Sculta** (https://github.com/wrong-nebula/sculta, GPL-3.0, wrong-nebula; `sculta-3d` 0.4.7 on npm): the authoring tool for the city-clutter props in
  `assets/props/sculta/` (laneway skip, milk crates, pallets, wall AC unit with pipe run, drums, coffee cart, e-scooter, bollard, planter, traffic cone,
  water barrier, shade-cloth fence, arrow board). The models are original: they were modelled from scratch in the `.sculta` scripts in `tools/sculta/`
  (rebuilt with `node tools/sculta/build.mjs`), with fictional liveries and no real brands. No third-party model was used. Placement is `js/city-clutter.js`.

- **Open-Meteo** (https://open-meteo.com, weather data CC BY 4.0, free API, no key): the current Melbourne weather for Live Melbourne weather (`js/live-weather.js`). Only the data is used; no code.
- **City of Melbourne Open Data**: Public artworks, fountains and monuments; Public memorials and sculptures (https://data.melbourne.vic.gov.au, CC BY 4.0). Names, artists, years and locations of the public artworks placed by `js/artworks.js` (data built by `tools/melbourne/build-artworks.mjs` into `js/artworks-data.js`). Sculptures are simplified interpretations; artists retain rights to their works.

## Tram timetable

- Transport Victoria GTFS Schedule, CC BY 4.0 (https://opendata.transport.vic.gov.au/dataset/gtfs-schedule): the Yarra Trams headways and stop names/positions in js/tram-timetable.js (built by tools/melbourne/build-tram-timetable.mjs).

## Metro trains

- OpenStreetMap contributors (ODbL 1.0, https://www.openstreetmap.org/copyright): the route=train relations, rail ways, platforms and station names behind js/train-data.js (built by tools/melbourne/build-train-lines.mjs). No timetable data is used: the headways are plausible values (peak 8 min, day 15, evening 20).
- The train carriages (models/custom/train_cab.json, train_mid.json) are original, made in Blender by tools/make_trains.py, in a generic silver / blue / red / yellow livery with no real logos. The train rumble and horn are synthesised at run time with Web Audio (no samples, nothing to credit).

## Building gap fill

- Overture Maps Foundation, buildings theme, release 2026-12-16.0 (https://docs.overturemaps.org/guides/buildings/). Licence: ODbL 1.0 for the extract used here (every record in it comes from OpenStreetMap, © OpenStreetMap contributors, or Microsoft ML Buildings, both ODbL 1.0; Overture's buildings theme as a whole carries per-source licences, ODbL 1.0 or CDLA Permissive 2.0, e.g. Google Open Buildings footprints are CDLA Permissive 2.0). Only the Microsoft ML Buildings footprints (and any other non-OSM source) are used, to fill blocks where OpenStreetMap has no building: `tools/melbourne/fetch-overture.py` and `tools/melbourne/overture-gapfill.mjs`, called by `tools/melbourne/build-buildings.mjs --overture=<extract>`; the result is in `js/melbourne-building-geodata.bin.gz`.

## Recorded sounds (assets/audio/real/, js/real-sounds.js)

Horns, crashes, tyres, doors, guns, explosions, footsteps, dogs, birds, tram bells and street traffic, cut, filtered and levelled by
`tools/sounds/cut.py`. All from Freesound, each marked CC0 1.0 (https://creativecommons.org/publicdomain/zero/1.0/) on its own page:

- Chrysler LHS tire squeal 03 (04-25-2009).wav by audible-edge (https://freesound.org/s/71738/)
- Car_horn_mid.wav by deleted_user_2104797 (https://freesound.org/s/164626/)
- Car_horn_long.wav by deleted_user_2104797 (https://freesound.org/s/164627/)
- one bark of a poodle dog by fabiopx (https://freesound.org/s/170015/)
- traffic.wav by jjjeahh (https://freesound.org/s/319184/)
- Footsteps with Concrete and Gravel by Alhoon (https://freesound.org/s/321543/)
- 2000 Nissan Maxima Car Horn.wav by jmpeeples (https://freesound.org/s/331540/)
- 2013 Dodge Charger Car Horn .wav by jmpeeples (https://freesound.org/s/331542/)
- GullsChatter.wav by LouisDirector (https://freesound.org/s/331685/)
- Single Gunshot 2.wav by morganpurkis (https://freesound.org/s/370304/)
- Car Door Open and Close 01.wav by DCPoke (https://freesound.org/s/387983/)
- Dog barking.wav by MichelleGrobler (https://freesound.org/s/410555/)
- Blaser R8 close shots (clipped).wav by moosegravy (https://freesound.org/s/431838/)
- tram bell.wav by AmazingRolo (https://freesound.org/s/448366/)
- Magpie by kangaroovindaloo (https://freesound.org/s/584903/)
- Browning Hi-Power handgun having its magazine removed and replaced 3x by serøu (https://freesound.org/s/674743/)
- S38-23 Huge skid and good crash bits.wav by craigsmith (https://freesound.org/s/675844/)
- Glock 19X by areniporgen (https://freesound.org/s/828786/)
- Illegal Explosion by qubodup (https://freesound.org/s/840508/)
- Opening & closing a car door by randbsoundbites (https://freesound.org/s/848932/)
- A Glock handgun being cocked multiple times // with clicking foley at end by s (https://freesound.org/s/854459/)
- An M16 Assault Rifle being shot once with crackly tail // one take by serøutōn (https://freesound.org/s/881733/)
- A SPAS 12 Shotgun being shot once // has metallic sort of action // one take b (https://freesound.org/s/882375/)

## Car radio music

Free music for the invented car-radio stations (`assets/audio/radio/<station>/`, re-encoded to 64 kbps mp3, last track faded and long ones cut at 200 s; `js/music.js` TRACKS). All by **Kevin MacLeod** (https://incompetech.com), licensed **CC BY 4.0** (https://creativecommons.org/licenses/by/4.0/). Each is at `https://incompetech.com/music/royalty-free/mp3-royaltyfree/<title>.mp3`.

- Neon Tram FM (synthwave): "Neon Laser Horizon", "Cyborg Ninja", "Digital Lemonade", "Newer Wave", "Crypto"
- Tram Shed Beats (lo-fi): "Dreamy Flashback", "Lobby Time", "Local Forecast - Elevator", "Smooth Lovin", "Backbay Lounge"
- Westgate 104 (rock): "Volatile Reaction", "Take a Chance", "Rollin' at 5", "Protofunk", "Killers"
- Docklands 124 (house): "Funk Game Loop", "Electro Cabello", "Backed Vibes Clean", "EDM Detection Mode", "Mechanolith"
- Yarra Drift (ambient): "Ethereal Relaxation", "Healing", "Almost in F", "Dreamlike", "Floating Cities"

Music by Kevin MacLeod (incompetech.com), licensed under Creative Commons: By Attribution 4.0 (http://creativecommons.org/licenses/by/4.0/).

## Wildlife (js/wildlife.js)

Animal models and calls are original and procedural (low-poly geometry built in code, Web Audio synthesis); no samples or third-party assets. Habitat comes from the OpenStreetMap-derived geodata (see Melbourne data).

## Explosion, fire and smoke flipbooks (melbourne3d/assets/fx/)

- Project: Effekseer, https://github.com/effekseer/EffekseerForGodot4 (Demo/effects/sample-material3: `ef_fire01.efkefc`, `ef_fire01_projectile.efkefc`, texture `tx_smoke01_256.png`) and the EffekseerForWebGL 1.80.8 runtime (https://github.com/effekseer/EffekseerForWebGL) used offline by the baker.
- Licence: MIT. "MIT License. Copyright (c) 2020 Effekseer. Permission is hereby granted, free of charge, to any person obtaining a copy of this software and associated documentation files (the "Software"), to deal in the Software without restriction, including without limitation the rights to use, copy, modify, merge, publish, distribute, sublicense, and/or sell copies of the Software..." (EffekseerForWebGL: "The MIT License (MIT) Copyright (c) 2011 Effekseer Project", same grant.) The demo effects carry no separate asset licence in that repository.
- Used: `explosion.webp` (fireball explosion, 36 frames) and `flame.webp` (looping fire, 20 frames) are the two effects baked to premultiplied-alpha flipbook atlases by `tools/melbourne/bake-effekseer.cjs`; `smoke.png` is the demo smoke puff texture, used as is. The game does not load the Effekseer runtime.

## Voice acting (recorded offline, tools/voices/generate.py)

- Orpheus Australian-English TTS (ablmontazer/orpheus-australian-en-tts, Apache-2.0), GGUF quantisation by mradermacher, run with llama.cpp (MIT): the bad cop Sgt. Dolan, the passers-by's talk, hold-up, defiant and run-off lines.
- SNAC audio codec (hubertsiuzdak/snac_24khz, MIT) decodes the speech; faster-whisper small.en (MIT) checks each take against its script.

## Little G and Brayden up close (assets/people/Little_G.glb, Brayden.glb)

- Microsoft Rocketbox Avatar Library (https://github.com/microsoft/Microsoft-Rocketbox), MIT licence: Male_Adult_07 and Male_Adult_17 with their original 2048 px textures. Changes: roughness maps and stubble (`tools/people/detail.py`), curls made in code (`js/curls.js`).
- The same library, for the new story's cast (`?newcast`): Male_Adult_17 (Brayden: hoodie, trackies and thongs repainted, dreadlocks made in code) Female_Adult_04 (Tess: dark red hair, flannel shirt, jeans, apron), Female_Adult_09 (Nan: grey curls, glasses, cardigan, apron), Male_Adult_07 (Davo), Male_Adult_03 (Vince) and Male_Adult_14 (Snake), all by `tools/people/restyle.py`.
- MakeHuman / MPFB system assets (CC0): used by the experimental `tools/people/newcast.py`; nothing built with it is shipped.

## Little G's voice

- Recorded for this game by a person and supplied by the game's owner (`assets/audio/dialogue/little-g/`), not generated.

## Trystero
- Project: https://github.com/dmotz/trystero (Dan Motzenbecker), MIT licence, version 0.21.5 loaded from jsDelivr at run time.
- Used for: peer-to-peer WebRTC rooms with public signalling in the multiplayer mode (`js/multiplayer.js`).

## Food on the cafe tables (assets/props/food.glb, js/cafe-props.js)

Poly Haven (https://polyhaven.com), CC0 1.0: Croissant (Greg Zaal, Dario Barresi), Food Apple 01 (Oliver Harries), Carrot Cake
(Greg Zaal, James Ray Cock), Strawberry Chocolate Cake (Kuutti Siitonen), Hamburger Buns (Alexander Shulha). Changes: see
assets/props/food.PROVENANCE.txt. The plates are made in code.

## Traffic variety (js/eo-cars.js)

The hatch, sedan, wagon, compact SUV, utes, vans and box truck in the street traffic are the Earth Online models credited
above (MIT). Changes for traffic: meshes baked to a few draw calls, cabins mirrored to right-hand drive, brake calipers and
clear lamp covers left off; taxi signs, ladder racks, a toolbox and a roof box are made in code.

## 100STYLE motion capture (walking, running and standing)

- Project: 100STYLE, https://www.ianxmason.com/100style/ (files: https://zenodo.org/records/8127870). Authors: Ian Mason, Sebastian Starke, Taku Komura.
  Licence: Creative Commons Attribution 4.0 (CC BY 4.0), https://creativecommons.org/licenses/by/4.0/.
- Used: the Neutral (walk, run, idle), Rushed, Old, Proud, OnPhoneRight and HandsInPockets walking recordings.
- Changed: strides averaged and closed into loops, resampled and made smaller; turned into the street crowd's curves (`js/gait-data.js`);
  the walk (a blend of Neutral and Rushed, arm swing widened, feet re-planted) and idle retargeted to the Ara skeleton
  (`assets/mocap/cast-clips.json`). Made by `tools/mocap/build_gait.py`; the raw recordings are not included.

## Landmarks made in code

The MCG, Federation Square, Melbourne Town Hall, St Paul's Cathedral, Marvel Stadium's concourse, the Crown and Eureka entrances and
St Kilda Pier's pavilion (`js/mcg.js`, `js/fed-square.js`, `js/town-hall.js`, `js/st-pauls.js`, `js/marvel-fronts.js`,
`js/grand-entrances.js`, `js/pier-pavilion.js`) are original geometry on OpenStreetMap / Overture outlines. Federation Square's cladding
uses the pinwheel tiling described by John Conway and Charles Radin. The shops, bands and advertisers on their signs are made up.

## Melbourne Zoo, Parkville and Royal Park

- Streets, buildings, parks, tram tracks, trees and the zoo's enclosures, paths and buildings: © OpenStreetMap contributors (ODbL).
- The zoo's models, its animals and the kangaroo are own code, with no third-party meshes, textures or sounds. Not made by or for Zoos Victoria.

## Loading screen pictures (assets/ui/loading-lane.webp, loading-roo.webp)

Made for this game offline with RealVisXL V5.0 Lightning by SG161222 (https://huggingface.co/SG161222/RealVisXL_V5.0_Lightning,
CreativeML Open RAIL++-M licence), an SDXL model, run with Hugging Face diffusers (Apache-2.0). AI-generated, not photographs.

## Little G's phone calls (assets/audio/dialogue/little-g-calls/)

(Also his mission lines `little_g_040` to `little_g_104`, marked `"take": "clone"` in `data/character-voices.json`.)
AI-generated in the voice of the person who recorded Little G, with their agreement as confirmed by the game's owner. Made offline
with Chatterbox by Resemble AI (https://github.com/resemble-ai/chatterbox, MIT), tuned on the takes in `little-g/`. The clips carry
Chatterbox's inaudible Perth watermark.

## City of Melbourne tree survey

"Trees, with species and dimensions (Urban Forest)", City of Melbourne (data.melbourne.vic.gov.au), licensed CC BY 4.0.
Used: each tree's position, genus, trunk diameter and age class, in `js/council-trees.bin.gz` (projected into the game,
grouped into ten shapes, thinned; `tools/melbourne/build-council-trees.py`).


## Tess and the player's new voice

Ten lines each, made offline with **VoxCPM2** (OpenBMB, Apache-2.0) from two invented voices, designed from written
descriptions with VoxCPM2 (Tess) and **Qwen3-TTS VoiceDesign** (Alibaba Qwen, Apache-2.0; the player). No real person's voice.
Clips: `assets/audio/dialogue/tess/` and `assets/audio/dialogue/player/`.

## Motion-captured actions (`assets/mocap/acts.json`)

Drinking, passing, handshakes, talk and argument gestures, sweeping, mopping and the reach used for pouring are cut from the
**CMU Graphics Lab Motion Capture Database** (mocap.cs.cmu.edu), free for use in research and commercial projects.
"The data used in this project was obtained from mocap.cs.cmu.edu. The database was created with funding from NSF EIA-0196217."
The BVH conversion is by **Bruce Hahne** (cgspeed.com; no additional restrictions), fetched from
https://github.com/una-dinosauria/cmu-mocap. Cut by `tools/mocap/build_acts.py`.

## Standing, talking and listening motion

- CMU Graphics Lab Motion Capture Database (mocap.cs.cmu.edu), BVH conversion by B. Hahne: standing, waiting, listening, talking and arguing loops in `assets/mocap/stands.json` (`tools/mocap/build_stands.py`).
- Lee, Deng, Ma, Shiratori, Srinivasa, Sheikh, "Talking With Hands 16.2M", ICCV 2019; GENEA Challenge 2023, https://zenodo.org/records/8199133, CC BY-NC 4.0 (https://creativecommons.org/licenses/by-nc/4.0/): conversation gestures in `assets/mocap/talk-twh.json` (cut, resampled, retargeted; `tools/mocap/build_talk_twh.py`). **This file is not covered by the game's own licence and may not be used commercially** (`assets/mocap/LICENSE-talk-twh.txt`).

## Animations: Mesh2Motion

`assets/ara/m2m-clips.glb`: clips from [Mesh2Motion](https://github.com/Mesh2Motion/mesh2motion-app) by Scott Petrovic and contributors (animations CC0), retargeted onto the Ara rig by `tools/ara/retarget_m2m.py`.

## Finger poses: Handcraft

`js/hand-grips.js`: finger rotations from [Handcraft](https://github.com/kevintngo/handcraft) (clips Case, Stylus, Cup, Handle, Card, Rail),
fitted onto the Ara hand round the game's props by `tools/ara/fit_grips.py`. Its hand model is not used. MIT License, Copyright (c) 2026 Kevin Ngo:

MIT License

Copyright (c) 2026 Kevin Ngo

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in
all copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN
THE SOFTWARE.

## three.js

`vendor/three/`: unchanged files of [three.js](https://github.com/mrdoob/three.js) r187 (npm `three@0.187.0`), MIT, Copyright 2010-2026 three.js authors
(`vendor/three/LICENSE`). Only the modules the game imports, copied by `tools/vendor-three.py`.

## Callum's skin (assets/ara/player.glb, player-low.glb)

MakeHuman system asset `skins/middleage_caucasian_male` (Data Collection AB, Joel Palmius, Jonas Hauquier; CC0), used by
`tools/ara/callum_hq.py` as the base of the player's skin texture. The hair, wrinkles, stubble and clothing detail are generated by
that script.

## Riverfire hidden aircraft

Original fictional, unarmed jet mesh and cosmetic flame, glow and glass effects created for GTA Melbourne in code (Codex). No third-party aircraft model, textures, or sound recordings.

## Crayon Humans (police prototype only)

Made with Crayon Humans by Crayon. [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/), [source](https://github.com/hyp3rclaw/crayon-humans). See [prototype notes](docs/CRAYON-POLICE-PROTOTYPE.md) for modifications and [upstream credits](docs/CRAYON-UPSTREAM-CREDITS.md) for underlying sources. Not used by the live game.
