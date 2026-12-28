# Melbourne 3D (based on Slop New York)

This folder is the start of GTA Melbourne's next engine: **Slop New York** by mrdoob and contributors
(https://github.com/mrdoob/slop-newyork, MIT licence, see `LICENSE`), vendored at upstream commit `6b191ee`, to be fed
Melbourne instead of Manhattan. It runs on three.js r187's WebGPU renderer (falling back to WebGL2) with TSL node
materials: procedural facades with lit interiors, road and pavement shaders, a physical sky with clouds, two-cascade sun
shadows, screen-space reflections, bloom and a filmic grade.

## Road line, Step on it and freeway poles

With a waypoint set, `js/road-line.js` paints a racing line on the road ahead of the car: left lane, chevrons flowing forward,
green where the speed can be held and yellow then red before a bend. It is one mesh (one draw call), follows the map's GPS
route as it re-routes, and has a switch ("Road line" in the options). "Step on it" (`js/auto-drive.js`) waits at no lights,
goes round slower cars and queues, and brakes later. The freeways' lamp poles and small signs (`posts` from
`js/freeways.js`, instanced) break and fall when a car hits them; the overhead gantries stay solid. Tests:
`tools/melbourne/test-road-line.cjs`, `test-freeway-poles.cjs`, `test-auto-drive-lanes.cjs`.

## Plan

1. **Data in Melbourne, in the engine's formats.** *(done: see below)*
2. **The engine on Melbourne.** *(running: see "The city switch")* Still to do: join the suburbs' road networks to the
   CBD's everywhere (St Kilda Rd and Kings Way don't connect yet) and laneways inside the grid. (Melbourne's street
   furniture has replaced New York's: see "Street furniture"; the minimap: see "Minimap / radar".)
3. **Melbourne's own pieces:** trams on the real routes, Flinders Street Station, Eureka, the MCG and the other
   landmarks, the bridges over the Yarra, and the freeways (CityLink and the West Gate run on viaducts and in tunnels,
   so they are left out of the at-grade road graph for now).
4. **The game:** GTA Melbourne's missions, police, weapons and characters move across from the WebGL game (`../index.html`).

## Play on your phone

Open the game's URL in Chrome (Android) or Safari (iPhone/iPad) and install it: on Android tap the **Install app**
button in the toolbar (or Chrome menu > Install app); on iPhone tap **Share > Add to Home Screen**. It then launches
fullscreen in landscape, loads much faster on repeat visits (a service worker caches the game and three.js) and can
start offline once it has been played online. Phones start on Low graphics, laptops with integrated graphics (Intel UHD / Iris Xe, AMD Vega) on Low-lite (Low with a shorter view; `?lite` forces it), and the frame-rate governor steps effects, shadows, view distance, traffic and then resolution down below 45 fps (back up above 57). `?backend=webgl` tries three's WebGL2 backend instead of WebGPU, F3 shows fps, draw calls and triangles; pick a tier in the GFX menu (a manual pick
is never stepped down automatically). If the game runs slowly, Low is the best choice.

Phone layout (`css/phone.css`, touch screens only, upright and sideways): where the toolbar, menus, readouts and thumb
buttons sit. `tools/melbourne/test-phone-ui.cjs` checks that every toolbar button and menu is inside the screen.

## The city

`index.html` builds Melbourne. Add `?webgl` to force three's WebGL2 backend (for browsers without stable WebGPU, and for
headless testing). The engine began as Slop New York and its Manhattan code and data (`?nyc`, the boroughs, the
hand-built landmarks, the subway entrances, the fire escapes, the New York geodata) have been removed. A few shared
modules still carry an `IS_MELBOURNE` branch for it (`js/city.js` is now a constant), which can be cleaned up in time.

- Buildings: OpenStreetMap outlines, with gaps filled from Overture Maps Foundation buildings (Microsoft ML footprints, ODbL 1.0;
  see `CREDITS.md`). Rebuild with `python3 tools/melbourne/fetch-overture.py <dir>` then
  `node tools/melbourne/build-buildings.mjs --overture=<dir>/buildings.json`.
- `js/city-config.js` re-exports `js/melbourne-config.js`, and `js/geodata.js`, `js/city-buildings.js` and
  `js/city-trees.js` load Melbourne's data files.
- Melbourne's config maps the Hoddle Grid onto the engine's grid: its nine north-south streets are the "avenues", its
  five main streets and four little streets the "streets". Everything beyond the grid is driven on the OSM centreline
  graph. The features the engine inherited from Manhattan (Central Park, Broadway, piers, boroughs, bridges) are empty.
- `buildCityGrid` hands Melbourne to `buildMelbourneGrid` (in `js/city-grid.js`): the land deck with the Yarra,
  Victoria Harbour and the lakes cut out, bluestone quay walls, every kerb island's footpath, and the parks.
- The road network keeps every strongly connected network of 12 edges or more. `?debugroads` leaves its inputs and edges on `globalThis.__roadInputs` / `__roadEdges` for checking.
- **Terrain** (`js/terrain.js`): gentle real hills (up to ~35 m: Carlton and Parkville, Flagstaff, Parliament's rise, the
  Domain), flat at the river, the bay, every bridge and the helipad, at most about 8% steep. `terrainHeight(x, z)` reads a
  25 m grid (`js/melbourne-terrain-data.js`, made by `tools/melbourne/build-terrain.mjs` from ~50 hand-set spot heights),
  as a smooth surface whose slope never jumps (a quadratic B-spline, `js/drape-core.js`), with the grid's 0.25 m steps taken out
  (`js/melbourne-terrain-smooth.js`, made by `tools/melbourne/smooth-terrain.mjs`: run it after `build-terrain.mjs`).
  Ground, roads, markings and tram rails are draped at build time (`drapeGeometry`); buildings are lifted rigidly with a
  skirt down to the low side; trees, lamps and props lift per instance; `getGroundHeight`, the cars (pitch and roll on the
  wheels), traffic, bikies, people, cameras and missions follow it. `?flat` forces 0 everywhere (the old flat city).
  `tools/melbourne/test-terrain.cjs` checks it.
- **Air traffic** (`js/planes.js`): simulated aircraft, since live flight feeds (ADSB.lol, OpenSky) send no CORS headers and
  need a server. Airliners (the in-house `models/aircraft/jet.json`, scaled to A320 size, a few generic liveries) fly
  3-degree descending approaches and climbing departures along the real Melbourne Airport (YMML) runway 09/27 and 16/34
  centrelines, plus high overflights (8,600-11,000 m) with contrails; light planes (`light.json`) circle Essendon and
  Moorabbin and loop over the bay. 2-5 aircraft at a time (3 on low quality); nothing is under 400 m inside the CBD box;
  nav lights and strobes at night. `?noplanes` turns it off; `__city.planes.debug()` lists them.
  `tools/melbourne/test-planes.cjs` checks it.
- **Flying yourself**: Teleport to Melbourne Airport puts you beside the light plane (tap to board, stick for power, Climb /
  Dive, soft landings); Teleport to Hot Air Balloon (`js/balloon-ride.js`) is the ride from the Yarra parklands (Burner /
  Vent, the stick nudges, it rises over buildings). `tools/melbourne/test-airport.cjs` (repo root, PART=1|2) and
  `tools/melbourne/test-balloon.cjs` (PART=1|2) check them, PART=2 as a phone with real taps.
- **Suburbs past the map's edge** (`js/outskirts.js`, `?nooutskirts`): the survey stops at `GEO.bounds`; beyond it, and in
  the strip just inside with no kerb blocks, rows of made-up terraces, cottages and shops (verandahs, fences, yard trees,
  lit windows at night) are made a tile at a time round the player, coarser rooftops further out and a painted suburb
  ground to the fog. Never on a road, rail, freeway, building, block, park, water or mission place.
- **Park lawns** (`js/park-lawns.js`): parks inside blocks that are under 60% park (Birrarung Marr and many reserves) were
  bare paving; their OSM outlines are now grassed, planted and given a gravel walk. `tools/melbourne/check-outskirts.cjs`
  checks both.
- **Tram overhead** (`js/tram-wires.js`): the track ways are joined into runs and hung from span wires between poles
  (or walls, or street lights) about every 60 m (half as many as really hang there: at 30 m every street was a cage of lines), straight contact wire
  between them, nothing on stubs, turning curves or doubled ways. The wire is grey, and fades out by 120 m (`fineWire`).
- **Laneways** (`js/street-art.js`, `js/melb-night.js`): two courses of murals at their own shape, bulbs hung on a cable,
  proper wheeled bins.
- `window.__city` exposes the scene, controllers, cameras, traffic and `teleportTo` for scripted checks.

## Game

- **Car models** (`models/custom/*.json`, built by `tools/make_models.py` in Blender: `pip install bpy`, then `python tools/make_models.py <outdir>` and copy the car .json files over; the tram and the old car are not rebuilt by it): lofted bodies with a rounded rocker, swage line and plan-view curve, tyres with sidewalls on dished rims (spokes, centre cap, brake disc and red calliper), headlights in dark housings with projector lamps and a DRL strip, red tail-light lenses with a brake bar and amber indicators, Victorian plates (navy on white, VICTORIA across the top; fictional plate text), mirrors and glass you can see the cabin through. Everything but the four `wheel-*` nodes is joined into one `body` node (a primitive per material), about 39 draw calls and 8-10k triangles a car (it was 77-141 draw calls and 12-15k). Names the code relies on are kept: the `Body` paint material (recoloured), `Glass` (the police light bar sits on it), `Livery-Yellow` (police.js), and the wheel nodes with their origins on the axles.
- **Car handling** (`js/vehicle-specs.js`): every player car has a spec modelled on a comparable real car (taxi = Camry, Barrina = Golf GTI, Comodo = Commodore SS, police = Falcon XR6 Turbo, ute = Ranger, Territorial = Carnival van, Roadster = BMW Z4, Clubbie = Audi R8), tuned so 0-100 on the speedo and the 100-0 braking distance match its road-test figures (braking scaled by the speedo factor, see the file's header). Weight transfer: the nose dips under braking, the tail squats on the throttle and the body rolls out of corners (more in the ute and van). Rain cuts tyre grip 30% and brake bite 35% (`roadState.wet`, set by the weather in `js/lighting.js`). **Space is the handbrake**: the wheels lock and the tail steps out in a corner. `tools/melbourne/test-handling.cjs` checks each car (`measure-handling.cjs` prints the figures).

- **Ford Mustang GT-R** (`js/skyline-mustang.js`, assets in `assets/skyline/mustang/`): Skyline Run's car, ported into the city. Parked on Flinders St a few metres ahead of the free-roam start (`gameplay.showcase()`: a second of your cars parked at a fixed spot; getting in swaps it with the car you were in, which stays parked); also next after the Clubbie on the **Car ⟳** button. Handling: Skyline Run's own driving model (`handling: 'skyline'` on the `skyline-mustang` spec in `js/vehicle-specs.js`, `js/skyline-handling.js`, ported from `skyline/src/drive.js`): its 7-speed box, torque curve, tyre-limited traction, drag (tuned to top out at ~300 km/h), brakes and stability assist, with the road frame replaced by the car's own path so it turns freely. 0-100 in 2.6 s; Space + steer holds a 20-30 degree slide, countersteer keeps it, letting go ends it; Shift is Skyline's nitro (throttle, no handbrake, ~5.4 s, recharges with speed and sliding); reverses below a crawl. Our collisions, kerbs, decks and damage are unchanged. On the 3rd-Person Chase preset a skyline-handling car gets Skyline's Close chase camera (`CameraSystem.updateSkylineChase` in `js/cameras.js`: lazy boom, looks into slides, speed and boost widen the lens, road sway). Any spec can set `handling: 'skyline'`. `tools/melbourne/test-skyline-handling.cjs` checks it. Skyline Run's GLSL car shader is replaced with node materials (clearcoat paint, glass, label maps; tail and head lamps lit at night via the lighting's night factor, brake lights on the foot- or handbrake). Meshes merged by material (45 draws). `__city.spawnMustang()` brings it to the kerb beside you. `tools/melbourne/test-mustang.cjs` checks it.
- **More Earth Online vehicles** (`js/eo-cars.js`, MIT, see `CREDITS.md`): on the **Car ⟳** button, after the earlier EO cars: Fjord Falcor GT (coupe), HSB Redback V12 (exotic), Holdan Comodo SSV Redline, Toyoda Landboss 200 (full-size SUV), Toyoda Tarraga (minivan), Victoria Police patrol SUV, Metro city bus (slow and heavy), and three emergency vehicles built in code from the pickup, delivery van and box truck: Victoria Police ute, Ambulance (red-and-yellow checkerboard stripe, AMBULANCE decal) and Fire rescue truck (white stripes, roller-door panels, roof ladder). Their roof bars flash red/blue (red/white for ambulance and fire); **I** turns the bars on and off in the one you drive. The civilian ones (not the bus) are in the street traffic as their own models near the camera (about one car in six), and about one car in sixty is an ambulance, fire truck or police ute with its lights flashing. `tools/melbourne/test-new-vehicles.cjs` drives each.
- **See-through cars** (`js/car-cabins.js`): street, freeway, police, mission and race cars within 40 m of the camera have cut-out windows with tinted panes, a cabin (seats, dash, wheel, floor, headliner) and people in it; parked cars are empty. One draw call per body shape in sight plus one for the drivers and one for the passengers, at most 8 cars on Low. `js/occupants.js` (`furnish`) fits the same cabin into the Blender models and the player's cars. `tools/melbourne/car-gallery.html` shows every car without the city; `tools/melbourne/test-cars.cjs` checks them.
- **Nitrous (N₂O)** (`js/nitro.js`): in a car, hold **Shift** (free in a car; it is sprint on foot), the **N₂O** touch button (shown only in a car) or **X / Square** on a gamepad, with the throttle down. +45% thrust and +20% top speed; the charge (`car.nitro`, 0..1; `car.nitroActive`) drains in 5.5 s, needs >9% to start, and refills slowly while driving (faster at speed and in a slide). `car.addNitro(amount)` adds charge (for a near-miss score mode). Feel: camera FOV +9° and a little shake, blue exhaust flames, a hiss (`js/car-sounds.js`), and an N₂O bar under the speedo. All numbers are in `NITRO`. `tools/melbourne/test-nitro.cjs` checks it.

- **The rival** (`js/rival.js`): Snake, a rival crew's driver, comes after the player in free roam in a black Comodo
  (first about 2 minutes in, then every 3-5 minutes). He follows the route the player drove (`js/pursuit.js`, with
  `overtake: true` so he swings out round stopped traffic, only where the out lane is road), tails and rams, and now and
  then pulls level for a drive-by: DRIVE-BY flashes on his HUD tag and a line warns a second before three pistol shots
  (5 hp each at most, traced like any gunman's: `combat.shootFrom`). When the player stops he gets out of his driver's
  (right-hand) door with a gun (`js/combat.js`), in a black suit and gloves (`tint` on a gunman, `js/people.js`); drive
  off while he's by his car and he gets back in. A player on foot is followed only along the road (footpath steps are
  left off his route): he pulls up at the kerb and comes on foot. A red blip on the minimap and the full map
  (`extraIcons` kind `blip`, `js/nyc-map.js`), his engine in the city audio (`extraMotors`, `js/audio-sources.js`) and a
  synthesised tyre squeal when he swings out or brakes hard. His tag sits under the wanted stars, below the speedo while
  driving, and higher up on a phone. Kill him for $400, or stay 280 m clear for 12 s to lose him; jobs, cut scenes, police
  stars and the helicopter call him off. One car and one gunman; his own update is 0.001-0.05 ms a frame (measured in the test). `?norival`
  turns him off; `window.__city.rival.spawnNow()` brings him at once (`driveByNow()` for the drive-by);
  `tools/melbourne/test-rival.cjs` checks it all.
- **Swimming** (`js/swim.js`): walk off a quay, bank, bridge or beach and you fall in and swim (Shift = faster, no guns).
  Swim into the wall or press Jump to climb out; a yellow ladder marks the nearest place with room at the top, and
  pushing at a wall for 3 s always gets you out. Cars float, sink and leave the driver swimming; the car goes back to dry land.
- **Water shapes** (`js/waterways.js`): `waterAt(x, z)`, `beachAt(x, z)`, `edgeNear(x, z, r)`: what is water, the bay's sand, the nearest bank.
- **Splashes, spray and ripples** (`js/water-fx.js`): two pooled instanced draws, hidden when idle.
- **Jetskis** (`js/jetski.js`, mode `jetski`): pairs moored at Southbank, Birrarung Marr, Docklands and St Kilda Pier (J on the map),
  F / the prompt / gamepad B to get on from the quay or the water. They hop off chop and boat wakes; two riders loop off
  St Kilda. `tools/melbourne/test-water.cjs` checks all of the above.
- **Bikies** (`js/bikies.js`): a pack of 4-6 chopper riders rides the main roads in free roam (one pack at a time, every few
  minutes, never during a job). A virtual leader follows the road network's lanes and each bike follows its trail in a
  staggered formation. Shoot at them, hit one, punch one or ram a bike and the pack turns hostile: they pull up, get off and
  fight with `js/combat.js`; a rider killed on the bike comes off it. The Westside Bikies job uses it (`bikies: true` on its
  targets step). `window.__city.bikies.spawnPack()` forces one; `tools/melbourne/test-bikies.cjs` checks it.

- **Characters** (`js/character-presets.js`): five named Melbourne presets (a local, a street criminal, a local woman,
  a bikie, a Victoria Police officer) on the shared person rig, given to the first five pedestrians.
- **Live Melbourne weather** (`js/live-weather.js`, the default weather mode): fetches the current Melbourne weather from Open-Meteo (free, no key) on load and every 15 minutes, maps the WMO weather code, cloud cover and precipitation onto cloud, fog, rain amount and road wetness (clear / partly cloudy / overcast / fog / drizzle / rain / heavy rain / thunderstorm) and cross-fades to it like the presets. It only changes the weather, never the time of day (the time buttons still work). Pick it or turn it off (Real time, or any preset) in the toolbar's Weather chooser; the choice is saved. Offline or a failed fetch falls back silently to the Real time look; the last result is cached in localStorage (`gta-melbourne3d-live-wx`) for up to an hour. Debug: `__city.weather.live.debug()` (code, mapped state, fetched time), `__city.weather.live.force(code)`, and the URL param `?wx=<WMO code>` (e.g. `?wx=63` rain, `?wx=0` clear, `?wx=95` storm). `tools/melbourne/test-live-weather.cjs` checks it with Open-Meteo mocked.
- **Weather chooser** (toolbar **Weather** button; it replaced the four time-of-day buttons and the Graphics weather select): a small panel with Live Melbourne, Real time, Cycle, the presets below and the four times of day (Golden Hour, Midday, Blue Hour, Night; the same `#time-golden`/`#time-midday`/`#time-twilight`/`#time-midnight` buttons with `data-time`, now inside the panel). **Weather presets** (`js/weather-presets.js`), also `__city.weather.set(name)` (`midnight`, `dawn`, `midday`, `overcast`, `golden-drizzle`, `sunset-rain`, `dusk`, `thunderstorm`, `cycle`, `realtime`). Each sets time of day, cloud, fog, rain amount and road wetness (the shared `uRoadWetness` uniform) on the existing sky/sun/fog/rain in `js/lighting.js` (`applyState`, `setRainAmount`; rain streak count scales with amount and the quality tier); Thunderstorm adds lightning flashes and distant thunder. Cycle gives each a minute with a 12 s cross-fade. Saved in localStorage `gta-melbourne3d-opt-weather`. **Real time** is the old behaviour (Live Melbourne is the default) and costs nothing. Picking a time-of-day button returns to Real time. `tools/melbourne/test-weather.cjs` checks it.
- **Car radio, cars only** (`js/music.js`): there is no music on foot (only world sound); the toolbar music button is gone and Volume / Mute music are in the Graphics panel. In a car the **mouse wheel** steps stations (one per notch, the same accumulator as the on-foot weapon wheel; it no longer zooms the camera in a car, still zooms in the helicopter and on a bike), as does **U**. The five invented stations (Neon Tram FM, Tram Shed Beats, Westgate 104, Docklands 124, Yarra Drift) each play a shuffled playlist of five free-licensed tracks (Kevin MacLeod, CC BY 4.0; `assets/audio/radio/<station>/*.mp3`, 64 kbps, about 33 MB in all, credited in `melbourne3d/CREDITS.md`) through an HTMLAudioElement on the music bus (so dialogue ducking and the volume setting apply). A track loads only when its station is tuned in and pauses when you leave the car; if a station's files fail to load, its synthesised version plays. The files are not precached by `sw.js`. `tools/melbourne/test-radio.cjs` checks it.
- **Options** (Jobs list): **Police: ON/OFF** (default OFF, saved in localStorage `gta-melbourne3d-opt-police`; `?police=1` forces it on for a page) and a **Sounds** section with ON/OFF for Engine (your own vehicle), City ambience (wind, other traffic, crossing ticks; default OFF), Voices/chatter (overheard people; default OFF), Sirens, Footsteps and Horns/crashes. The radio is separate. Keys are `gta-melbourne3d-opt-<name>`.
- **Free roam (the default)**: a fresh load puts you in the taxi on Flinders St by the station at early dusk. No title film, no
  intro, no phone calls, no pink marker or objective line; the thirteen jobs wait in the background and start from the
  Jobs list. **Story mode** (Jobs list > "Story mode", saved in localStorage `gta-melbourne3d-storymode`; or `?story`, and
  `?intro` turns it on too; `?freeroam` turns it off) brings back the phone, the pink marker, chained jobs and walking into
  the marker to start. Saves are unchanged.
- **Area cards** (`js/area-cards.js`): entering a new district fades its name in bottom-right for ~3 s (it must hold ~1.2 s,
  so borders don't flicker).
- **Minimap / radar** (`js/nyc-map.js` `renderMinimap`, test `tools/melbourne/test-minimap.cjs`): GTA-style, it turns
  with the camera (what is ahead on screen is up on the radar), the player a little below the middle, an **N** on the
  rim towards true north. The ground is drawn from the same data as the 3D city: the land is `GEO.landOuter` with
  `GEO.waterOutlines` cut out (the Yarra, Victoria Harbour, the Maribyrnong and the lakes as rendered, Port Phillip Bay
  outside the coast), every street of `GEO.roads` along its centreline at its real width (arterials lighter: the same
  centrelines the GPS and the traffic use, so the arrow sits on the street being driven, CBD to Spotswood), the Yarra's
  road and foot bridges (`js/bridges.js`), and the freeways (`js/freeway-data.js`: CityLink, the West Gate, their ramps
  and the Bolte and West Gate Bridges) in amber on a dark casing, tunnels dashed. Parks, kerb islands and building
  footprints sit under them. Closer on foot, a little further out at speed, further still in the helicopter. Street
  names stay upright as it turns. Backed at the device pixel ratio (up to 3) for crisp lines; the ground is cached in
  a square around the player and only the turn is drawn each frame (~30 Hz). The full map (**M**) uses the same layers
  and shows the western suburbs' and the bay's names.
  - **Blips** (for other modules, e.g. the rival): `map.addBlip(id, { x, z, kind, color, icon, edge, size })` returns
    the id; `map.updateBlip(id, { x, z })` moves it (adds it if missing); `map.removeBlip(id)`. `kind` picks the colour:
    `'enemy'`/`'target'` red, `'rival'` red with a white ring, `'police'` flashing red/blue, `'mission'` yellow,
    `'friend'` blue, `'pickup'` green (`color` overrides). `edge: true` keeps it on the radar's rim, towards it, while
    it is off the radar; `icon` is one letter drawn in it. `map.addBlipSource(fn)` (returns a remover) adds a function
    read every radar frame that returns an array of blips: the police cars on a chase are one (`js/main.js`). The map
    object is `mapSystem` in `js/main.js` (passed to modules as `mapSystem`) and `window.__city.map`. Example:
    `const id = mapSystem.addBlip('snake', { x, z, kind: 'rival', icon: 'S', edge: true })`, then each frame
    `mapSystem.updateBlip('snake', { x: car.position.x, z: car.position.z })`, and `mapSystem.removeBlip('snake')`.
    The GPS route and its waypoint stay `map.waypoint = { x, z, name }` (js/gps.js).
- **Flinders Street Station's hall** (`js/flinders-concourse.js`): up the steps, through the arch under the clocks into the hall (ticket gates, departure boards, coffee window, travellers), and out by the Flinders St door or down the passage to the platforms. The openings are cut in the model by `tools/fss/build_fss.py`; the numbers there and in the module must match. Check: `tools/melbourne/test-fss-arch.cjs`.
- **Landmarks in code** (`js/landmark-kit.js`: walls with openings, mouldings, beams, lathes, merged to a mesh per material, near and
  far levels; `uNight` lights the windows, lamps and signs): the **MCG** (`js/mcg.js`: 96 bays, three tiers, six light towers, eight
  gates open right through to the grass), **Federation Square** (`js/fed-square.js`: pinwheel cladding in real pieces, atrium, shards, plaza, big
  screen), the **Town Hall** (`js/town-hall.js`: the porch over the Swanston St footpath is open; `openTownHall()` swaps its block for
  piers once the streets are laid), **St Paul's** (`js/st-pauls.js`), **Marvel Stadium**'s concourse and gates round the Forma bowl
  (`js/marvel-fronts.js`), the doors of **Crown** and **Eureka** and Crown's shopfronts (`js/grand-entrances.js`) and **St Kilda Pier's pavilion**
  (`js/pier-pavilion.js`). **Melbourne Zoo** (`js/zoo.js`, planned in `js/zoo-plan.js` from the mapped site in `js/zoo-data.js`): gates, fence,
  paths, yards, aviary, carousel, buildings, ponds, and the Upfield railway beside it; its 25 kinds of animals are `js/zoo-animals.js` (one draw call
  a kind). The land it stands on (Parkville, Royal Park) was added to the map by `tools/melbourne/extend-north.mjs`. Check: `tools/melbourne/test-landmarks.cjs` (pictures day and night, draw calls, ways in kept open).
- **Young & Jackson** (`js/young-jackson.js`): modelled in code, relief and all; a plain block beyond 170 m. Walk in through the open corner doors, no fade: `js/pub-layout.js` is the plan (walls, steps, furniture, where the camera may be), `js/pub-interior.js` the room (one mesh and one picture sheet, about 27k triangles, built within 40 m a piece a frame and thrown away past 65 m), `js/pub.js` the play: drinkers, the murmur, **F** or a tap at the bar for a $7 pot. Test: `tools/melbourne/test-pub.cjs`. Everything outside stands on the footpath's own height.
- **People who belong to a place** (`js/placed-people.js`): the crowd's own figures, standing, talking or walking a round, their feet always on a given ground function. `tools/melbourne/test-floating-people.cjs` measures every kind of person against the surface drawn under them; give new ones a `userData.people` list.
- **Flinders Street Station and the rail yards**: the station (`tools/fss/`: `paint_textures.py`, then `build_fss.py`, which refuses to export any two faces in one plane, then `gltfpack -c -kn -km -vp 16 -vt 14`), its walkable platforms between the tracks (`js/station-platforms.js`), and the yards from Queensbridge St to Richmond (`js/rail-yards.js`; where they are and how high the rails stand: `js/rail-yard-area.js`): ballast, sleepers, rails, gantries, wires, signals, stabled trains and the covered ends the lines run out of. Nothing there relies on `polygonOffset`: layers are kept apart in height so they can't flicker.
- **Small footprints and river colours** (`js/city-buildings.js`): tram stop shelters and lone booths or boxes (15 m2 or less, under 12 m, nothing within 3 m) that OSM tags as buildings are left out with their colliders. The Yarra is muddy olive-brown with bluestone quay walls in the city and grassed banks east of it; Victoria Harbour and the bay stay blue-grey at every quality (`js/water.js` at high, `js/tsl-materials.js` otherwise).
- **River paths** (`js/river-path.js`, `js/river-path-line.js`): the Yarra's bike paths go round the end of every bridge and cross the road bridges on marked green crossings.
- **Food delivery** (`js/delivery-job.js`): **L** starts a delivery shift (L again ends it): collect an order at a CBD restaurant (orange marker), deliver it to the blue marker before the timer ends; pay is distance plus a speed bonus. Any vehicle or on foot. `js/delivery-scooters.js` puts 2-5 delivery scooters on the CBD roads, and `js/river-path.js` a bike/foot path with cyclists along the Yarra's north bank.
- **Rideshare** (`js/rideshare.js`): **P** in a car goes on shift (P again ends it). Stop in the green marker for a fare, then
  drive to a named spot (GPS route on the map); pay is distance plus a speed bonus, hard crashes cost stars. Cash is saved.
  - Standing cars (blown up, stalled, abandoned) are seen by the traffic (`standing` in `js/traffic.js`): it stops well short, then
    pulls out round them when the way is clear. Burnt-out cars are matt char. Check: `tools/melbourne/test-wreck-traffic.cjs`
  - A traffic car, parked car or wreck the player drives into comes loose and slides off to one side of the bumper (`comeLoose` / `slide` in `js/traffic.js`, `resolveSkylineHit` in `js/vehicle-physics.js`); a light tap only makes its driver pause. Check: `tools/melbourne/test-ram.cjs`.
  - Overlapping buildings whose walls face the same way in nearly one plane flickered; `separateWalls` (`js/city-buildings.js`) sets the
    smaller one's wall back. Check: `tools/melbourne/test-walls.cjs`
  - Friends in multiplayer are drawn with their gun, aim, sidesteps and tracers; a red arrow points to whoever is hitting you
  - Standing about, the player has a scratch now and then (`scratch` in `js/people.js`). Check: `tools/melbourne/test-scratch-aim.cjs`
  - Recorded sounds (`js/real-sounds.js`, `assets/audio/real/`, cut by `tools/sounds/cut.py`): horns, crashes, footsteps, guns, doors, tyres,
    dogs, magpies, gulls, tram bells and a quiet street bed (option **Sound: Street**). The synthesised sound plays while a file isn't
    loaded. Engines and the siren are still synthesised. Check: `tools/melbourne/test-real-sounds.cjs`
  - Story staging (`js/staging.js`): people in a job walk round cars and buildings instead of through them; a talk puts everybody on
    clear, level ground; each line is filmed from the first place with a clear view (over either shoulder, side on, close up), and
    the shot stays on them while a choice is up. Check: `tools/melbourne/test-staging.cjs` (`PART=walk|scene|crowd`)
  - Side story "Little G" (`js/missions.js` job S1, `open: true`: playable any time from the Jobs list, never moves the main story on). It opens with a drive filmed in a West Gate Freeway jam (`js/westgate-scene.js`: its own set, cabin and camera shots, one shot per line). Little G's hair is `js/curls.js` (`'<model>#curls'` in `js/people.js`). Test: `tools/melbourne/test-littleg.cjs`
  - The tranquilliser rifle (`js/weapons.js` `dart`, key 8): Kirra hands it over at the gate (a step's `give`), and only its darts count
    on Big Kev. A dart is quiet, does nothing to a car and stays in what it hits. `tools/melbourne/test-dart.cjs`.
- Big Kev (`js/kangaroo-player.js`): you are a 4 m red kangaroo. Kick 6 cars, grab Dazza's bread roll (heals 2 darts), then hop to a park before
  the rangers dart you five times. A win gives 1-3 stars (got away, under 2:00, 1 dart or none), a saved best and $1,000 the first time, then "Keep hopping".
  Start it from the Jobs list, the Kids mode card, `?kangaroo`, or the roll by Flinders Street Station. The old zoo chase (job Z1) is no longer offered.
  Checks: `tools/melbourne/test-kev-goals.cjs` (`PART=1`, `PART=2`), `test-kangaroo-player.cjs`.
  - Retired side story "Big Kev" (`js/zoo-escape.js` job Z1): the red kangaroo that kicked its way out of the zoo is hunted from the zoo gate to Flinders Street
    Station. A step with `roo` sets it loose on a street route: `js/kangaroo-rampage.js` (route, people, cars, the player, darts) drives
    `js/kangaroo.js` (the model and its moves). Check: `tools/melbourne/test-zoo-mission.cjs`.
  - More side stories (all `open: true`; a job with `needs: 'S1'` is locked in the Jobs list until that one is passed; passed ones are saved in `done`):
    - `js/side-stories.js`: the rest of the housemate saga, S2 "Nan's Place" (sneak past Brayden, then deliver), S3 "Everything Must Go" (Marketplace buyers against the clock, a ute chase), S4 "Open for Inspection" (talk people away, a car chase, the police, the end of Brayden), and the pool of housemate stories told while driving (never twice in a session).
    - `js/kids-mode.js`: Kids mode (options list, or a link ending `?kids`; `?kids=0` turns it off): no swearing heard or shown, no Little G, a start card for the kangaroos. Test: `tools/melbourne/test-kids-mode.cjs`.
    - `js/girlfriend.js`: Tess, a tram driver, G1 "On My Tracks", G2 "A Nice Night Out", G3 "Sunday at Bev's", G4 "Last Service". Choices change later talks. After G4 she sends the odd message (`js/messages.js`).
    - Little G's lines up to the beanbag in S3 are a person's own recording (see Voices); the other new lines have none yet (the browser's voice says them): `tools/melbourne/list-side-lines.mjs` writes them all with their speakers to `docs/story/side-story-lines.json`. Test: `tools/melbourne/test-side-stories.cjs`
  - Police on the street: cars drive in by road from 130 m or more off and out of sight (`js/wanted.js` `roadIn`, `js/police-search.js` `driveRoute`), one at a time; within 90 m of the player they are solid against traffic, trams and each other (`js/pursuit.js` `solidStep`). Officers who die stay dead: their car is left behind (F takes it, `takePoliceCar` in `js/gameplay.js`) and others are sent in a car of their own. A car blowing up kills anyone within about 7 m. Test: `tools/melbourne/test-streets.cjs`
  - Standing still for 22 s on foot cuts to the city from the air; doing anything swoops back down (`js/idle-view.js`; not on a job, wanted or with a menu open)
  - The rail yard beside Spencer St (`js/rail-yard-fill.js`): sidings, stabled trains, freight, a shed, light towers, container stacks
- **The story: "The Ferryman"** (`js/missions.js`; the design is in `docs/story/SYNOPSIS.md`, `EMPIRE_DESIGN.md`, and the
  milestones with their tests in `MILESTONES.md`). Tonight Callum Reid (you) comes back to Melbourne by boat, twenty-two
  years after he left the same way with Vince Lombardo's black book (who paid whom: police, a developer, a minister's
  office). Thirteen jobs, one thread:
  - **Tonight:** *Low Tide*. A black card, Davo on Harbour Esplanade, a stealth walk past two Kestrel watchers (red view
    cones; a SEEN meter fails the job when full; gunfire fails it too), a grey Comodo to lose (it follows the route you
    actually drive; stay 200 m clear for 8 s), the drive to the Quiet Room (Flinders Lane × Elizabeth St), and a choice
    (keys 1–2). Then a card: **2004**.
  - **2004, as he remembers it:** *Laneway Hustle* (Davo and the last of the book to Carlton), *Word on the Street*
    (who is selling pages?), *The Informant* (Kaz's offer; the tapes), *Westside Bikies* (the pages on a boat in
    Docklands), *Tobacco Wars* (the rest of the pages at South Wharf), *Short Black* (a sit-down in St Kilda with Mick,
    and the photograph), *Harbour Run* (Kestrel raids; the boat). Then a card: **2026**.
  - **Act I, 2026:** *The Quiet Room* (buy Gus's bar three ways, get Ruby out of Southbank with Golden Reef's driver
    behind you, sweep the bar for Kestrel's bug), *Sunday Lunch* (Vince and Nico at Argyle Square, a car chase after the
    hatch that shoots up the table, who inherits Carlton), *Market Day* (photograph three utes at the Queen Victoria
    Market, tail one to the Dudley St yards without being seen, and Kaz), *Doors* (King St's bouncers, a foot chase
    after Bianca Rowe, Terry Maguire), *The Ferryman's Toll* (the raid: out past the uniforms, lose Kestrel, vanish
    into the crowd at Federation Square, Sully, and who keeps the ledger). Then a card: **Act II**.
  - Choices cost money where they should, are saved as story flags, and some change what comes next (Sully greets
    you differently if Davo asked about the grey Comodo; "all of it" on King St means running for it).
  - A choice's panel says who is asking, the question in plain words, and under each option what it costs and what it
    changes (`js/story/choices.js`, written from what `js/empire.js` and `js/missions.js` do with the flag; where an
    option only sets the Book's Record, it says so). Keys 1-4 or tap; a confirmation shows after.
  - Progress you can see: the Jobs list marks each job done (tap to play it again), next (pink) or locked; the objective
    line is headed "Job N of 13 · name · step i/n" (or "next" between jobs); a pass shows "Job N of 13". Replaying an
    earlier job from the list never winds the saved progress back, and a failed job costs nothing (walk back into the pink
    marker). Progress and choices are saved when a job is passed or a choice is made, not mid-job.
  - The cast moves in every scene: a name with no clip for a body plays its idle, and the console names it once
    (`[people] <body> has no "x" clip`). Ara bodies have no phone, listening or fidget clips (they idle). Act I's
    Rocketbox people (Gus, Ruby, Marsh, Terry, Sully, Bianca, the driver, the bouncer) need their `.glb` in
    `assets/people/`; a job's whole cast is fetched while it is the next job. `tools/melbourne/test-story-life.cjs`
    checks both.
  - Someone rides with you: on the way to each Act I job, Davo or Ruby talks it through in the car, and they keep
    talking on the drives inside the jobs.
  - Cut scenes play through by themselves (Enter or a click moves on sooner, Esc skips), and you can't shoot, aim or
    hold anyone up while one is playing or a choice is on screen.
  - Pink beam: the next job; yellow beam: the objective, with the GPS route on the map. Between jobs, the objective line
    says where the next one is (distance and direction) and the map's waypoint points to it.
  - An on-screen pointer shows the distance to the marker that matters: the next job (pink), the objective (yellow)
    or the nearest target (red). The marker beams are 140 m tall. The minimap and its GPS route stay on phones.
  - The Albert Park Grand Prix is no longer a job: it is under "Race" in the Jobs list.
  - **Act II side jobs** (jobs 14-16, after the Act II card): *Arbory Afloat* (Jules at the floating bar's counter: fetch
    Captain Dazza from the Southbank Promenade, lose Golden Reef's four-wheel drive, walk him onto the deck before the council
    inspector), *Penguin Parade* (Luna Park's spare Mr Moon: Catani Gardens, St Kilda Pier, back to Mick on the Esplanade) and
    *Boundary Line* (fake MCG tickets with the Quiet Room's name: Punt Rd x Swan St, Shane's mates, Shane). Each has a timer to
    fail on and a choice. `__city.missions.startNow(13)` (14, 15) starts one from the console.
- **Arbory Afloat** (`js/arbory-afloat.js`): the floating bar moored off Flinders Walk below Flinders Street Station: a
  pontoon with two gangways from the quay, the bar under a shade sail, stools, tables under umbrellas, planters and festoon
  lights that glow at night (8 merged meshes, hidden beyond 700 m, no real lights). Walkable; a bartender and patrons appear
  when you're near, and on foot by the deck the music turns to the house set (`music.venue`).
- **Parks**: people stand on a park's paved walk (0.26 m) or its raised lawn (0.41 m) over the terrain, not at road level
  inside the grass (`controllerManager.parkGroundHeight`, from the parks' own surfaces in `js/city-grid.js`).
- **Inside** (`js/interiors.js`): the Quiet Room, Gus's bar at Flinders Lane x Elizabeth St. A door on the building's
  Elizabeth St face (sign, awning, a warm pool of light on the footpath): walk into it on foot and you go in (see
  *Walking in through doors* below) to a small bar (counter and stools, bottle shelves, booth, tables, jukebox, back office door, neon),
  lit by baked lamp light; walking into the inside door goes out. The room is a sealed box a kilometre above the street, so no
  traffic, people, rain or sky reach it; walls and furniture are solid, the camera is kept inside, the minimap is hidden and
  the police are called off. A save made inside puts you back at the street door; the Jobs list and any teleport take you out.
  In *The Quiet Room* you go in to buy the bar from Gus and to sweep it for Kestrel's bug (under the bar, the booth lamp, the
  office phone); between jobs Ruby hands over the till at the bar. Test: `tools/melbourne/test-interior.cjs`.
- **Walking in through doors** (`js/door-scene.js`): no key to go in or out. Walk on foot into a doorway (heading into it,
  for a moment, so passing by does nothing; never with a wanted level, a gun up, gunmen on you, in a car, or when a job's step
  doesn't want you in) and a short cut scene plays: letterbox bars, the HUD hidden, the keys held off; the camera cuts to a
  shot outside the door, you walk the last steps (the real walk cycle, feet planted), reach for the handle (arm IK, the hand
  on the handle as it moves) and pull the door open on its hinge, stepping back as it comes, then walk through into the dark;
  the arrival plays from a shot inside, walking a couple of steps in while that door swings shut behind. The door leaves are
  their own meshes (wood with lit glass at the Quiet Room, gold-framed glass at Crown and Eureka) with a lit doorway behind
  them. The Eureka lift: a press of the call button, the brass doors slide apart on to a lit car, in, the ride (the floors
  count), and the doors slide open at the other end. Any key or a tap skips to the end. **F** at a door still works (the same
  cut scene). Frame sequences: `tools/melbourne/door-frames.cjs <casino|penthouse|quiet> <dir>`.
- **Crown Melbourne's outside** (`js/crown-complex.js`): OSM gives the whole casino block the hotel tower's 162 m, so
  `js/city-buildings.js` holds it to the podium's 26 m, and the complex is built on it: dark shopfront glass glowing
  warm, a bronze-gold band and a white light-box parapet; the Whiteman St face washed purple with a row of neon crowns
  and the red CROWN canopy over the driveway; the drum on the Clarendon St corner wrapped in the giant sunburst crown
  sign; white drums with purple neon rings on the roof; a gold CROWN sign on the roof's river edge; Crown Towers (the
  curved cream hotel tower, 152 m, with a lit crown on its spine) and a crown on Crown Metropol. The 8 gas fire towers
  on the promenade (stone shafts with bronze heads, `js/melb-night.js`) each throw a fireball in turn at night;
  `BURST=1 TIME=midnight node tools/melbourne/view.cjs ...` lights them all for a screenshot.
- **Crown Casino** (`js/casino.js`): a gilded entrance on Crown's river face (Southbank promenade: canopy, CROWN CASINO
  sign, red carpet, rope posts). Walk into its glass doors to go in, the same way as the Quiet Room (a sealed room high above Crown's
  footprint, baked lamp light, the camera kept inside, police called off, a save inside puts you back at the door). The
  gaming floor is 56 x 36 m: patterned carpet, gold coffered ceiling, marble pillars, a chandelier over every table, nine
  tables (five blackjack, two roulette with turning wheels, two baccarat) each with a dealer, rows of pokies along the
  walls and two islands, a few punters, and a cashier's cage under a neon sign. **F** at a table or machine opens its panel
  and you play for your own cash: blackjack (a 6-deck shoe reshuffled at 25% penetration; hit F, stand G, double D on the first two cards, split S once on a pair with split aces getting one card; 3 to 2, dealer stands on 17; both hands shown), roulette (single zero: 1-5 red, black, odd, even, zero at 35 to 1; 6-8 the dozens, 9 and 0 for 1-18 and 19-36, Q/W/E the columns at 2 to 1; N then type or pick a number for a straight-up bet at 35 to 1), baccarat (1-3: player, banker at 0.95, tie at 8 to 1) and the pokies (F spins). A Lucky Wheel stands by the cashier's cage: F spins it once a day (20 weighted segments, $250 to $10,000, and a rare car, the Centenario, parked outside Crown on the promenade; the last spin day is in the save). The rules are the engine-free `js/casino-rules.js` (`tools/melbourne/test-casino-rules.cjs`).
  Up/Down changes the bet ($10 to $5,000), Esc stands up. Test: `tools/melbourne/test-casino.cjs`.
- **Robbable stores** (`js/shops.js`, table in `js/shops-data.js`, the hold-up in `js/holdup.js`): six fictional stores (Night Owl Convenience on
  Lygon St, Smith St, Southbank Blvd and Errol St; Southbank Servo; Swan St Servo), each a shopfront on a building's wall with a marker and a `$`
  blip. **F** (controller: D-pad right; touch: tap the prompt) holds it up, inside one shared shop interior (`js/holdup-room.js`) placed high over
  the store: a cut scene of about 12 s (Esc / Enter / A / Skip), with lines per kind of shop (`js/holdup-lines.js`), then the till. Hold the gun on
  them (Space, Q, right mouse, LT or the button) to fill the bag; they may stall or plead (**E** / X shouts), trip the silent alarm or pull a bat
  (shout, or wear it); **F** / B grabs what's there and goes. Riskier stores pay more ($300-700, $600-1,400, $1,100-2,600) and bring 2 or 3 stars
  (one more with the alarm). Busted or shot before the heat is off: the takings are gone. The till then stays empty 4 to 7 minutes (grey marker
  and tick on the map), and a tally counts shops robbed of six. Test: `tools/melbourne/test-robbery.cjs`.
- **Southern Cross Firearms** (Spencer St x Roden St, `G` blip): F in the marker opens a panel (keys 1-5 or click) with the pistol, Uzi, shotgun, M4
  and rocket launcher at $150 to $4,000. A purchase deducts the cash and loads a full magazine (reserve ammo is unlimited, and every weapon is
  already unlocked, so this is the only thing a purchase does). Only weapons in `js/weapons.js` are stocked.
- **West Melbourne Wreckers** (chop shop, Footscray Rd by the docks, `C` blip): drive into the marker and stop for a second; the crew takes the car
  and pays 40% of its street value (from `js/vehicle-specs.js` top speed and 0-100 time for your own cars, a body-type table for traffic cars;
  $150 to $3,000). A police car is scrap ($150) and raises two stars. Your own cars come back when summoned from the car button.
- **Gipps St Panel & Paint** (respray, Collingwood, `R` blip): drive in with stars on, stop, and after 3.5 s the car is repainted (the `Body`
  material, or a traffic car's per-instance paint) and the wanted level is cleared. Costs $100 plus $80 per extra star; refused if a police car is
  within 40 m. Test: `tools/melbourne/test-shops.cjs`.
- **The Eureka penthouse** (`js/penthouse.js`): lobby doors with a canopy and an EUREKA sign on the tower's Riverside Quay
  face (also in the teleport list as Eureka Tower). Walk into its glass doors and you go in and ride the lift up (a fade with the floors counting) to a two-level
  apartment built where it really is, at the top of the tower 268 m up, so its floor-to-ceiling glass looks out over the
  rendered city, the Yarra and the bay; walking into the brass lift doors inside calls the lift (they slide open) and rides back down. A double-height living room
  (warm oak floors, a cove-lit 7.4 m ceiling, black mullions), a sunken lounge with a modular U sofa, rug, marble coffee
  table, an arc lamp and a 110-inch TV on a nero marble wall (the footy on); a dining table for eight under a linear pendant;
  an open kitchen (waterfall marble island with four stools and brass pendants, a 6 m wall of pantry, ovens and bench); a
  home bar with a lit back bar; a floating oak stair with glass balustrades up to the mezzanine: the master bedroom (king
  bed, lamps), a walk-in robe and a marble bathroom with a freestanding bath facing the bay; paintings, fiddle-leaf figs
  and plants; and a west terrace with a lit plunge pool and sun loungers. The furniture is modelled with Forma
  (`tools/forma/penthouse/*.forma`, `bash tools/forma/penthouse/build.sh` writes `assets/penthouse/*.glb`; about 42k
  triangles, merged into one mesh per material). The shell's light is baked twice (daylight, and the lamps after dark)
  and mixed with the night; the furniture is lit by the sun and sky and glows warm after dark. While you are inside, the
  tower's model is swapped for a copy cut under the floor; its collider stops under the floor and starts again over the
  roof. Layered floors (lounge, stair, mezzanine), solid walls, glass, balustrades and furniture; the camera is pulled in
  front of any wall, glass or slab between it and you. Test: `tools/melbourne/test-penthouse.cjs`.
- **The House Always Wins** (job B5, Act II): Ruby's casino heist. Meet her and Davo on the Southbank promenade outside
  Crown, go in, sit at the baccarat table while the cameras swing, open Vellacott's box behind the cashier's cage, then the
  alarm goes (the floor pulses red): out through the doors, take a car, lose the police car and get the bag to the Quiet
  Room ($25,000). Steps can now be played in either room (`room: 'casino'`), and a `leave` step is done once you are out.
  Test: `tools/melbourne/test-heist.cjs`.
- **Forma landmarks** (`js/forma-landmarks.js`): the Melbourne Star (its wheel turns, once round in half an hour), State
  Library Victoria (portico and reading-room dome), Melbourne Town Hall (clock tower and portico), Southern Cross Station's
  dune roof and St Patrick's Cathedral (three spires), modelled at real size with Forma (`tools/forma/landmarks/*.forma`,
  `assets/landmarks/forma/`) and standing on their OpenStreetMap outlines, which are their colliders.
  Three more: **Marvel Stadium** (the bowl on its OSM outline, two tiers of seats round the field, the fixed roof open
  over the field with the two great arched trusses that carry it, the corner ramp drums, a clerestory band under the roof
  and MARVEL STADIUM on a red band east and west); **Melbourne Central** (the 66 m surveyed block it was is now the
  24 m podium on the same outline, with MELBOURNE CENTRAL on its Swanston and La Trobe St fronts, the glass cone over the
  atrium, 66 m to its apex, with its steel lattice and Coop's Shot Tower inside; the 211 m Melbourne Central tower in the
  north-west corner, dark glass between grey spandrels, a setback and a pyramid crown with lit edges and a mast; and the
  station's entrance on Swanston St: a doorway under a glass canopy with MELBOURNE CENTRAL STATION and the blue sign); **Federation Square** (built but switched off for now, `off: true` in `js/forma-landmarks.js`, as is the Town Hall; `js/fed-square.js` and `js/town-hall.js` stand there instead: its ten buildings on their OSM outlines: the leaning Western
  Shard on the Flinders/Swanston corner, the second shard, ACMI, the glazed Atrium, the Ian Potter Centre, Deakin Edge
  and the south buildings, in the triangle-grid cladding of sandstone, zinc and glass, on an ochre-paved plaza draped over the
  ground, with the big screen on the plaza; the plaza is open to walk across and each building is its own collider).
  And **Rod Laver Arena** (the round arena on its outline with a skirt down the slope, the glazed concourse band behind
  white fins, the ribbed silver dome with the retractable leaves closed on their rails, a blue ring under the eave and
  ROD LAVER ARENA over the west doors).
  Materials named `lit_*` glow at night (signs, screens, the clerestory, the cone, the Atrium's glass), and a landmark's
  meshes are merged by material at load (one draw call each). A landmark can name the surveyed buildings it replaces
  (`replaces`, by centre) instead of clearing everything in its collider's box.
- **Between jobs**: a few seconds after a job (or after the game loads) your phone rings: a card says who is calling,
  what they want and where the pink marker is (distance and compass direction). It comes up again if you stand about.
- **New game** (toolbar): asks first, then wipes cash, progress, choices and the till and starts the story again from
  the intro, on foot by Harbour Esplanade.
- **Taking a car** (`js/gameplay.js`, `js/carjack.js`): you walk to the door and, with a driver in it, the car brakes and
  you carjack it in about 1.8 s: the door is hauled open (the traffic cars have no door node, so it is faked with the
  hand on the handle and pulling out), both hands go on the driver, a step back as they are yanked out sideways, the
  door is pulled shut and you sit. F again after the driver is out skips the rest. The driver is thrown on to the road
  (no fall clip exists, so the fall is procedural with arms flung up), gets up and runs; one in five shoves and shouts
  at you first. An empty car is the short door-and-sit (1.25 s). Now and then (every 2.5 to 5.5 minutes in free roam,
  only within 120 m of you, never on a job, in a cut scene or a room) a pedestrian runs up to a car stopped at the
  lights, does the same jack and drives off; `__city.carjack.debugNpcJack()` forces one. Getting out is a short step
  from the seat. F beside your own car (or one a job left for you) takes that one, not a passing car.
  Test: `tools/melbourne/test-carjack.cjs`.
- **Talking to people on the street** (`js/street-talk.js`): Talk (or Rob them, gun up) plays a short film-style scene
  instead of a speech bubble: letterbox bars, a long-lens camera cutting over the listener's shoulder to whoever speaks
  (the side with nothing in the way is picked by a ray), subtitles under the picture and a Skip button. The passer-by is
  played by their Rocketbox model for the scene (the procedural figure stands down: `p.held` in `js/pedestrian-system.js`),
  turns to you, and their lips say the words (`js/lipsync.js`). About one in
  three hand you something (a flyer, a fiver, a coffee card) and a hold-up always ends with the wallet: it comes out of
  their pocket, is held out, you reach and take it (with your free hand if the gun is up) and pocket it; the money arrives
  then. Afterwards the model stays on them as they walk or run off, until they are 34 m away. Enter or a click: next line;
  Esc: skip. Test: `tools/melbourne/test-street-talk.cjs` (seeks through the beats and screenshots each).
- **The Bolte and West Gate Bridges** (`js/landmark-bridges.js`, `js/big-bridges.js`): built full size where they
  really stand, and drivable: the freeway decks under them are the real OSM carriageways, lifted by
  `tools/melbourne/build-freeways.mjs` (`BIG_BRIDGES`) to 58 m at the West Gate's middle and 27 m on the Bolte, with no
  viaduct pillars inside the river spans. The structures are fitted to those decks at load. The West Gate: a steel box
  girder over the 336 m main span, four river piers, and two portal towers whose legs stand outside the deck, joined by
  struts above and below it, with a red warning light on top and four stays each way. The Bolte: two 140 m silver pylons
  in the median, with a cross-girder and crowns of lights. Both have solid tower and pier colliders. The West Gate Tunnel
  is closed at its Footscray portal (`closeWestGateTunnel` in `js/freeway-data.js`): its inbound tube keeps only the
  climb out onto the freeway, and its outbound tube is a short stub. `tools/melbourne/view.cjs` takes screenshots from
  any camera spot (and `TIME=midnight`) for checking how things look.
- **Bridges** (`js/bridges.js`, `tools/melbourne/find-bridges.mjs`, test `tools/melbourne/test-bridges.cjs`): Princes
  Bridge (three iron arches, bluestone piers, lamp standards), Queens Bridge (five girder spans, an iron balustrade and
  triple-globe lamp standards) and the Spencer St, Swan St, Punt Rd, Kings Way, Charles Grimes, Dynon Rd, Wurundjeri Way
  (north), Footscray Rd (over the Moonee Ponds Creek and the Maribyrnong), Hopkins St, Sims St and Douglas Pde bridges have decks, kerbs, footpaths and solid railings. The concrete bridges are faced in pale precast panels
  with a coping lip, a solid parapet and steel handrail, modern LED street lights, and a warm light strip under the fascia
  that glows over the water at night. Decks are flat at road level, because traffic, trams and lane paint are drawn at a fixed height; all bridge
  geometry hangs off one `DECK_Y` constant in `bridges.js` (the height of the roadway, with the water and piers measured
  from it) so terrain elevation can move it. `find-bridges.mjs --all` lists every wet stretch of road on the whole map;
  `test-bridges.cjs` checks that each one lies on a deck, and walks and drives every bridge both ways. Known gaps: the
  game has no water physics (the ground is y = 0 everywhere), so a person or car can also cross the river's surface with
  no bridge; the AI traffic graph (`road-network.js`) drops every bridge edge (none joins a network of 12 edges, so
  no AI car or tram-lane traffic uses the bridges yet); Kings Way's road data stops at the quay and resumes 170 m south
  behind Southbank's buildings, so its deck ends on the south bank without a road. The river, harbour and bay sit at
  `ISLAND_BOUNDS.waterLevel` (-4.6 m) and the park lakes at `lakeLevel` (-1.6 m, their own meshes); the quay walls run
  down to the water with a wet tide band, girder bridges are deeper and their piers reach the water with caps and a tide
  stain, and freeway pillars, the helipad, St Kilda pier and Arbory Afloat stand on piles in it.
- **Rail overpasses** (`js/rail-overpasses.js`, data `js/rail-overpass-data.js` from
  `tools/melbourne/build-rail-overpasses.mjs`): where OSM has the railway on a bridge over one of the game's streets, the
  railway goes over it (the streets stay at grade, like every road): Dudley St, Lloyd St and Radcliffe St in the North and
  West Melbourne yards, the Flinders Street Viaduct over Flinders St, Spencer St, Kings Way, William St and Queens Bridge
  St, Jolimont Rd, Punt Rd, and in Footscray Napier, Nicholson, Victoria, Sims and Maribyrnong Sts, Dynon Rd and Francis St
  (16 bridges). Parallel tracks crossing one street are one deck: steel plate girders with a ballasted slab, concrete
  parapets, sleepers and rails, portal masts on the electrified lines and LED battens under the girders. The soffit is
  6.2 m over the ground (the tram wires hang at 5.6 m). Round columns under a headstock stand only where the formation is
  clear of every road, footpath, freeway and the river (the generator marks each 2 m sample); each deck end has a
  concrete abutment and a bluestone-walled embankment that ramps down 1 in 5, cut short at the next street. Wherever a
  building's collider stands in the way at deck height (the viaduct runs behind some Flinders St buildings), the deck
  breaks off. Columns, abutments, embankments and decks (from the soffit up) are solid. The roads that go over the
  railway (Dynon Rd and La Trobe St over the yards, Batman Ave, Hopkins St) are not built: there are no track corridors
  under them. Rebuild the data after a geodata change:
  `GEO_DATA=<osm data dir> node tools/melbourne/build-rail-overpasses.mjs`.
- **Bridge lane colliders** (`tools/melbourne/probe-bridge-colliders.cjs`): puts a car body along every drivable lane of every bridge and of the freeway ways over the Yarra, lists each static collider that reaches 0.3 m or more into a lane (with its builder), and drives a car over each both ways at 60 km/h. Found and fixed: the Bolte pylons' square AABB colliders (they stand inside the inner lanes, because the data's two carriageways overlap over the median: now an oriented box, solid up to the deck's underside only), the Charles Grimes bend's railing colliders standing in the other half's lanes, a freeway pillar in Punt Rd Bridge's roadway, and freeway wedge and edge barriers lying across a neighbouring deck. Lane hit samples 266 -> 62 (the rest are gantry poles and barriers within 0.4 m of the outermost lane edge). Known: Kings Way Bridge's south end leads into a Southbank building 25 m on (the road data gap above).
- **Soft building edges**: surveyed buildings over 9 m have rounded outside corners (`roundCorners`, `js/building-footprints.js`) and a
  rounded light along their top edge (`softTop`, `js/tsl-materials.js`). Collision keeps the square footprint.
- **Flinders Street Viaduct** (`js/flinders-viaduct.js`): the one rail bridge not taken from that data. It is laid out from the
  train lines themselves (`js/train-data.js`), so a deck is under every track: a ramp with brick vaults from the platforms' ends,
  two bridges side by side (four tracks and two) from Queens Bridge St to Flinders St, and a ramp down to Southern Cross.
  `js/city-buildings.js` lowers the aquarium's halls under it and trims two towers' corners.
- **Footbridges** (`buildFootbridge` in `js/bridges.js`, for specs with `road: 0`): Sandridge (the old rail bridge, three
  spans), Southgate (steel arch), Morell (concrete arch), Webb (the woven Docklands tube), Seafarers and Jim Stynes
  (Docklands). The Birrarung Marr bridge is left out: its 5 m deck failed the walk-and-drive checks.
- **The Book** (`js/empire.js`): it still counts the Quiet Room's take, which Ruby hands you at the bar, but the Book itself has no button or key any more.
  - *Ledger:* the eleven territories, your share of each (the Grid from the bar and the King St doors, Carlton from
    Vince, North Melbourne from Kaz), what that pays a day, and Kestrel's interest in you.
  - *People:* who is with you, wary of you or against you, and why. *Record:* what you chose, in order.
  - The take builds up while you play (a game day is 48 minutes) and the till holds three days of it. Walk into the
    Quiet Room between jobs and Ruby hands it over.
  - All of it is worked out from the story's saved choices; lieutenants and orders come with Act II.
- **Police and the wanted level** (`js/wanted.js`): shoot someone, run someone down, take a car or hold someone up and you
  get stars (up to 5). A person or a police car that sees it counts at once (a police car seeing it is two stars). If
  nobody is around, it is reported a few seconds later anyway. One police car per star (four at most) spawns well back on
  the route you drove and follows it with a siren; they are solid, you can't drive through them. Cool off, or get
  BUSTED (stopped with a police car within 16 m for 2.5 s: 12% of your cash). There are twice as many police cars in
  the traffic.
  **Searching** (`js/wanted-machine.js`, a pure state machine ported from Leonida, tested by
  `tools/melbourne/test-wanted-machine.cjs`): when no police car, officer or patrol car has a clear line to you (buildings
  block it; 90 m for cars, 60 m on foot) for 3 s, the wanted level goes from *active* to *searching*. The stars flash with
  SEARCHING under them, and a dashed red and blue circle on the radar and the full map grows from where you were last
  seen (40 m plus 8 a star, growing 8 m/s up to 140 m plus 40 a star). The cars stop following you and patrol the roads
  to and round the circle (`js/police-search.js`, the traffic's road network); officers on foot go back to their cars.
  Stay unseen for 15 s plus 8 s a star (1.5 times longer while hiding inside the circle) and you lose them. Seen again:
  back to active. An unwitnessed report starts as *responding* (circle on the scene). This replaces the old "230 m for 10 s" rule.
  **Roadblocks** (`js/roadblock.js`): at three stars or more, while a car chase is active, two police cars park across
  the road 140-220 m ahead of you with a gap between them, a spike strip lies across the whole road a few metres before
  them and an officer or two stand behind (they shoot at three stars; killing one is a crime). Drive over the strip and
  the tyres pop for two minutes (`car.flat`, `js/controllers.js`: half the top speed and grip, weaker brakes, the car
  shimmies); the respray or the end of the chase fixes them. One block at a time (two at five stars on High; one officer a
  block on Low and phones); pulled up when you are 260 m away. Test: `tools/melbourne/test-police-search.cjs`.
  Police cars in a chase keep apart: one behind another brakes for it, the side and front cars steer clear of each
  other, and a new unit never spawns on top of one already there; any two police cars are also pushed apart inside 6 m
  in every state (`MIN_SEP`, `js/pursuit.js`; `tools/melbourne/test-police-spacing.cjs`).
  **Dispatch table** (`js/police-dispatch.js`): what is sent per star (chase cars 0,1,2,3,4,4; officer crews from two stars;
  roadblocks from three; the helicopter from four), capped by quality tier (two roadblocks only on High, one officer a block
  on Low or phones, no helicopter on Low with a phone).
  **Police helicopter** (`js/police-heli.js`, four stars or more): a procedural navy and white aircraft with two spinning
  rotors and a red/blue strobe. It orbits about 70 m over you while you are seen, circles the search circle while the
  police search, and flies off when the stars clear. At night an additive searchlight cone and a ground pool track you
  (no shadow-casting light). It counts as a police sighter out to 230 m with no wall check (it is above the buildings), but
  not if you are below the ground (a tunnel or cutting); the heat does not cool while it is over you. Rotor sound is
  synthesised (chopped noise). Test: `tools/melbourne/test-police-heli.cjs`.
- **Traffic spread** (`js/traffic.js`): traffic is light by design: about a fifth of the fleet is out at once, at most two cars per road segment, two buses, and only on main roads (wide, two-lane or avenue edges): narrow streets stay empty. The Yarra bridges (Princes, Queens, Spencer St, Swan St, Punt Rd, Charles Grimes) are rebuilt in `js/road-network.js` as two-way roads joined to the network (or with a turn-round loop at an end), so cars cross them (`tools/melbourne/test-bridge-traffic.cjs`). Cars are kept within 400 m of the camera and put back (recycled) when they fall
  outside it. A new spot is drawn in proportion to lane length over all the roads around (not per road piece), and of
  several candidates the one farthest from every other vehicle wins (at least 28 m from the nearest, 22 m clear in its own
  lane), so cars don't spawn in bunches. Moving fast, spawns favour the streets ahead. At a junction a driver favours the
  emptier road, so cars fan out instead of piling down the same few streets. A car out of sight that has stood 12 s with
  two or more cars bunched around it (or 30 s on its own) is moved on to an empty stretch. `node
  tools/melbourne/measure-traffic.cjs` measures it (cars per 100 lane-m, gaps, bumper to bumper share, stuck cars,
  roads empty or packed); serve `melbourne3d/` on port 8801 first.
- **Horn** (`js/car-sounds.js`): hold **B** in a car, or the HORN button on touch screens (a one-off tip says so once you are really driving). A two-tone horn for as long
  as you hold it.
- **Voices** (`js/voice-manager.js`, `data/character-voices.json`): recorded lines play where they exist; any line without
  a recording is spoken by the browser's own voice (an Australian one where the device has it). Tools:
  `node tools/voices/sync-lines.mjs [--prune]` finds every line the story says and adds the missing ones to the voice
  data; `tools/voices/generate.py` records them offline. Pace is set per speaker (aim 2.6-3.0 words/s): `RATE` for
  recordings (0.95-1.2; the player's slow takes are re-timed offline by `tools/voices/retime.mjs` (atempo, pitch kept, about 3 words/s) and play at 1.0), `SPEECH`
  rates for the browser voice; subtitles and cut-scene timing follow the adjusted length (`voices.playSeconds`).
  A person's recording: `tools/voices/actor-script.mjs` writes the script to read out, `tools/voices/import-takes.mjs` cuts the
  recording into clips from a list of takes (`tools/voices/little-g-recorded.json`: Little G, takes 001 to 039 of 120). The game's
  text is what was really said, so captions match.
- **Save** (`gta-melbourne3d-save-v2`): cash, progress and story choices (`flags`). A save from the older ten-job story
  keeps its cash and choices and starts the new story from the top; an unreadable one starts a new game.
- **Story places** (`js/story/places.js`): missions use `{ place: 'ID' }`.
  `node tools/melbourne/check-places.mjs` fails on any place off the map, near its edge or on water, and prints each
  place's neighbourhood (`districtAt`, now along the real boundaries: the Yarra, Victoria Pde, Nicholson St, Punt Rd).
- **Mouths and faces** (`js/lipsync.js`, `js/face-acting.js`): the words of a line are turned into sounds (letter-to-sound rules and a list
  of odd words) and each sound into a lip, jaw and tongue shape, blended with its neighbours; b/p/m always shut the lips, f/v tuck the lower
  one. A recording's sounds are fitted to its loudness, hiss and pauses; a browser voice is followed by its `boundary` events, or by an
  estimated pace. `voices.utterance` is the line being said, `cast.setUtterance` hands it to whoever says it. Ara heads use blend shapes
  (the `-low` files got theirs from `tools/ara/add_low_shapes.py`), Rocketbox heads their face bones. The same line drives brows and nods on
  stressed words, blinks and breaths at its pauses, the look on the face (from cue words: `expressionFor`) and when the hands gesture.
  `cast.setExpression(who, 'annoyed' | 'angry' | 'amused' | 'warm' | 'worried' | 'surprised' | 'tired' | 'cool' | null)` holds one;
  `cast.setLips(who, { jaw, round, close, w } | null)` holds the lips. Beyond 40 m only blinks run.
- **Hands** (`js/hand-poses.js`): `cast.setHand(who, 'right' | 'left', pose, { prop, blend, grip, lean })` with pose `relaxed`, `open`,
  `flat`, `fist`, `point`, `pinch`, `vape`, `phone`, `wheel`, `cup` or null (relaxed, opening as they gesture); `prop` is an Object3D kept
  in the grip. A `setActor` reach turns the hand as well with `{ f, p }` (the way the fingers point and the palm faces),
  `grip: 'fist' | 'pinch'` and, for a held thing, `along` (the way it points) and `up` (metres up it to the point that must land on x, y, z:
  how the vape's mouthpiece meets the lips). `cast.mouthAt(who, out)` is where the lips are.
  Test: `tools/melbourne/test-lipsync.cjs` (`PART=text`: no browser needed).
- **The start**: the title film, then the intro (Callum's voice-over over the city, Vince's call), ending with you on
  Harbour Esplanade by the first job's marker. Skipping the intro puts you there too. Walk or drive into the pink marker
  to start. Cutscene dialogue is advanced with Enter or a click. Timers, cash and progress are saved. The teleport
  menu's Jobs list takes you to any job and starts it.
- **On foot and behind the wheel** (`js/gameplay.js`, `js/controllers.js`):
  - Movement as in GTA: the keys go where the camera looks; jog by default, Shift to sprint, a light touch of the stick
    walks; the body turns smoothly into the direction of travel and slows into sharp turns; the camera swings round
    behind lazily.
  - Weight (`updatePerson`): a quick first step, then the push fades with speed (about 0.8 s to a jog, 1.7 s to 90% of
    a sprint); stops take a couple of slowing steps (a sprint stops in ~4 m); the turn rate falls with speed (a ~3 m arc
    at a sprint); a sharp reverse at a run skids to a plant and pivots round. The gait blend follows the real speed, so
    the feet don't skate. `tools/melbourne/test-run.cjs` measures it all (`STRICT=1` checks, `SHOTS=dir` frame strips).
  - **Jump, vault, climb** (`js/parkour.js`, `js/controllers.js`; figures in `PARKOUR`; `tools/melbourne/test-jump-climb.cjs`): **Space** on foot
    (gamepad **A**, the touch **JUMP** button) jumps 0.9 m (ballistic, momentum kept, a little air control, a 0.12 s jump buffer);
    Space is still the handbrake in a car and up in the helicopter. As in GTA V, vaulting needs the jump button: jumping at something 0.5-1.4 m high and under
    ~1.2 m deep (barriers, kerbs, planters, fences, benches, stopped cars) vaults it in 0.6 s, a car side to side (just running into it stops you, so a railing is never gone over by accident: `PARKOUR.autoVault`); with a direction held, jump
    at a top 1.3-2.4 m up (walls, containers, shelters, van roofs) for a 1.1 s pull-up onto it, where you can walk about (a thin wall is climbed
    over). Higher just blocks. A fall over 4 m rolls (Ara/UAL "Roll" clip); over 8 m it hurts (never below 5 hp left). Vault and climb poses
    are procedural (no clips). No jump in cut scenes, rooms or while getting into a car.
  - **Cars take damage** (`js/gameplay.js`, `js/car-fire.js`): bullets wear a car down; at half health it smokes, at 20% it burns for about 4 s, then it explodes (blast, fireball, shake; the cars alongside catch fire in turn) and leaves a charred hulk for about 60 s. Rockets destroy at once. Get out of a burning car (**F**) in time or die with it. A shot at a car is a crime.
  - **Headshots kill**: a player's bullet to the head kills any person at once (a gunman with `noHeadKill` set is spared, for story characters).
  - **Motorbike** (`js/motorbike.js`): the bikies' chopper as a player vehicle (vehicles window, or **F** on a bikie's empty bike): fast, leans into turns, wheelies off the line. Snake's black Aventador joins the window as "Snake's Aventador SVJ" once you have taken it from the dead Snake (save flag `ownSnakeCar`).
  - **X** (or the **Vehicles** button on the toolbar) opens the vehicle window (`js/vehicle-picker.js`): the fast cars (HSB Clubbie R8,
    HSB Redback V12, Ford Mustang GT-R, Fjord Falcor GT, Holdan Comodo SSV Redline and SS, the Victoria Police pursuit car), the
    helicopter and the bike. Click a card or press **1-9** to jump in (a car is brought round beside you); **Esc**, **X** or Close
    shuts it, and the game ignores the keys while it is up. The bottom mode bar is gone; slower cars, buses and emergency vehicles
    stay in the traffic and can still be taken with **F**. **F** gets out. Shift+1-4 still switch mode on foot.
  - **F** gets into your taxi or takes any car in the traffic (walking to the driver's door, the right-hand side,
    from a few metres away), and gets out again. A taken car keeps its own body and paint and stays parked where you
    leave it.
  - **What can be shot** (`tools/melbourne/test-shooting.cjs`, `PART=1..5`): people in Young & Jackson (guns work inside), on St Kilda beach,
    in the laneways and at the airport (`js/shootables.js`); drivers and passengers through car windows; tyres (`js/car-shots.js`); buses
    (windows, driver, tyres, enough hits wrecks one) and trams (they stand, gong going). Bikies and delivery scooters are solid, the cars
    brake for them, and run into they go over (`js/two-wheels.js`); people and poles stop the player's bicycle.
  - Guns (`js/weapons.js` holds every weapon in one table: numbers, recoil, model, HUD icon; `js/gun-aim.js` the mouse, the aim
    and the kick; `js/viewmodel.js` first person; `js/combat.js` the hostiles): pistol (**1**), Uzi (**2**), shotgun (**3**),
    M4 rifle (**4**), sniper rifle (**5**), rocket launcher (**6**) and fists (**7**). On foot the number keys pick one (in a
    car they keep their old jobs; on foot Shift+1-4 switch mode), **Tab** (Shift+Tab back), the wheel or the GUN button on touch
    screens cycle; **G** holsters, **R** reloads.
    - **The mouse**: a click takes it (Esc gives it back, and so does any menu, car or cut scene), and from then on it turns the
      view, 1:1, gun up or not. Nothing else turns the view: no lock-on. The speed is in the options.
    - **Shooting**: left click (or **J**, or FIRE) shoots the moment it goes down, along the crosshair. The crosshair's gap is
      the real cone of fire: wider on the move, in the air and in a spray. Each gun kicks by its own pattern and settles.
    - **Left button held**: shoots as it goes down, then brings the sights up after a moment; the click that first takes the mouse aims without shooting.
    - **Aiming**: hold the right button (or **Q**; AIM on touch screens) for the sights: closer, tighter, slower on your feet.
      The sniper rifle has a scope with two powers (the wheel). The mouse slows with the zoom.
    - **V** switches between over the shoulder and first person (remembered); Shift+V steps through the other cameras.
    - On a gamepad: right stick looks, LT aims, RT shoots, X reloads. On touch only, a gentle magnet of about 3 degrees.
    - People fall and stay down a while; everyone nearby runs; shot cars flee, then stall.
    - Sniper rifle: 115 a shot, 400 m, dead on through the scope and hopeless without it, 5 rounds, a slow bolt.
    - Pistol: accurate, 34 a shot, 12 rounds. Uzi: automatic, 16 a shot, wide spread, 32 rounds. Shotgun: eight pellets
      of 15, deadly inside 8 m and useless past 26, 6 shells, slow pump. M4: automatic and accurate, 26 a shot, 150 m,
      30 rounds. Rocket launcher: one rocket, 42 m/s, 2.6 s to reload; the blast (9 m) kills people and wrecks cars in
      range, hurts hostiles and, close up, you. Fists: a punch for 24 (two punches put an ordinary person down).
    - Drawing a weapon takes 0.3 s (it rises from the hip and the arms come up) with a click; the panel shows the seven
      slots, the icon, the name and the ammo and changes the moment you switch.
  - **Bloom, headshots, shield** (ideas from tranek/GASShooter, MIT): held fire widens the spread (`bloom`/`aimMod` per weapon in `js/weapons.js`; the crosshair widens too, and it fades in ~0.4 s); a bullet through a head kills (gold marker, HEADSHOT); the player has a 50 point blue shield above the health bar that soaks hits first and refills ~4 s after the last one (`tools/melbourne/test-gunplay.cjs`).
  - **Hostiles shoot back** (`js/combat.js`): the Nomads of *Westside Bikies* (3, pistols and an Uzi) and *Tobacco Wars*
    (3 at the warehouse, Uzi, shotgun, pistol) are armed people who spawn round you when the step starts, and *Harbour
    Run* has 3 waiting at the boat (Uzi, pistol, M4) who open up as you come within 110 m. A hostile stands about until you
    are in his sight range with a clear line (the same 3D trace your shots use), turns, raises his gun (0.5-0.9 s reaction),
    then fires bursts with a flash, a tracer and the gun's sound, pauses and strafes (closes up if you are far, backs off if
    you are close) and fires again. His aim error grows with distance, doubles if you run and is worse again if you are in
    a car; a shot hurts only if the traced bullet really passes through you. He stops when you are dead, 75 m away or out of
    sight for 10 s, and while a cut scene or choice is up. The Kestrel watchers and police stay as they were (the
    watchers fail the job on gunfire; the police are off during a job and have no foot officers with guns).
  - **Navmesh** (`js/navmesh.js`, Recast/Detour through recast-navigation-js, vendored in `js/vendor/recast/`): gunmen,
    officers on foot and Snake's gunman find their way round buildings instead of walking into walls. A hostile who loses
    sight of you runs round the corner after you, one closing up from far off takes a path, officers run to you and back
    to their car along paths, and a gunman hurt below half health once runs to a spot out of your sight for a few seconds.
    The navmesh is tiled (24 m tiles, 0.25 m cells) and built lazily round the fight from the ground (`getGroundHeight`
    on a 1 m grid, water cut out) and the static colliders (`nearColliders`: building outlines and boxes as flat lids the
    Recast filters then leave out), 3 ms of building a frame, nearest first, at most 300 tiles kept. A tile takes about
    3-7 ms (the first ~50 ms while the WASM warms up), the ~60 tiles round a fight ~0.3 s in all; a path query ~1 ms,
    rationed to 6 a frame, each agent re-pathing every 1-1.5 s, when its goal moves or when it is stuck. The WASM
    (130 KB gzipped, its 64 MB heap) loads only when the first gunman wants a path; if it fails the AI walks straight lines
    as before. `?navmesh` draws the built tiles (green) and each agent's path (yellow). Check: `tools/melbourne/test-navmesh.cjs`.
  - **Health and dying**: 100 health, bar above the weapon panel; a hit takes 4-14; 6 s without one and it comes back at 5 a second.
    At 0: WASTED, a fade, then you wake up fit: on a job the job fails and you are back at its start marker; otherwise
    where you fell, 8% poorer (up to $500), the police off you.
  - The **sports car**: the old game's HSB Clubbie R8 in red, parked on Elizabeth St by the first job ("Get the
    sports car" in the teleport menu brings it beside you). 0-100 km/h in 3 s, 281 km/h flat out, harder brakes, more
    grip; the view widens with speed and the speedo reads to 300.
  - You start behind the wheel of the HSB Clubbie R8 (a fresh game, a story carried on, or a save made in a car).
  - **Car** button (or **X**): cycles your own cars: the taxi, the HSB Clubbie R8 (281 km/h), the Holdan Comodo SS,
    a Victoria Police pursuit car, the Fjord Strainger ute, the Barrina hatch and the Fjord Territorial (the old game's
    Blender models, each with its own handling); in a car it swaps on the spot, on foot it brings the next one round.
  - **Weather** button (or **Y**): clear, overcast, rain (falling rain, wet roads) and fog, over any time of day.
  - A speedo dial while driving; on grass the wheels dig in (the car sinks, slows, loses grip, bounces and leaves ruts).
  - **T** talks to the person in front of you (they stop, turn and answer); **T** while aiming robs them.
- **Title film** (`assets/video/intro.mp4`, 15 s): after the first key or tap it plays full screen, ending on the GTA MELBOURNE
  title, then hands on to the intro's shots; Esc, Enter, Space or Skip end it, and `?nofilm` leaves it out.
- **Intro** (`js/intro.js`): golden-hour wide shots (the skyline over Yarra Park, Flinders Street Station, Lygon
  Street, Docklands into the sunset, Eureka, down Swanston Street) letterboxed, with the player's own voice setting up the story and
  Vince's phone call, to a synthesised score, ending on the player at the first job. The first time, a title card
  waits for a key or a tap (so the music can play); Esc / Enter / Skip end it; replay it from the teleport menu or
  with `?intro`.
- **Albert Park** (`js/race-track.js`): the real 5.3 km Grand Prix loop, from OSM's "Albert Park Circuit" relation via
  `tools/melbourne/build-circuit.mjs` into `js/albert-park-circuit.js`.
  - The track is an 11 m asphalt ribbon following Aughtie Drive, Albert Road Drive, Lakeside Drive, Ross Gregory Drive
    and the raceway-only links. It has white edge lines, red and white kerbs on the corners, a chequered start/finish
    line on the pit straight and a grandstand.
  - The car counts the track as asphalt, never grass.
  - The park itself is open grass right up to the kerb: no paved walks and no lamp posts. Lakes inside park blocks are
    cut out of the lawn.
  - Hot Lap is one clockwise lap of it, with five checkpoints.
- **St Kilda beach** (`js/beach-life.js`, people in `js/beach-people.js`): the sand south of the pier, sloping down into the bay with a wet edge and
  small waves (always there, 2 draws); near it, about 50 adults in swimwear sunbathing, sitting, chatting, paddling, walking the water line and playing
  beach cricket, towels and umbrellas, lifesavers with their tower and flags, an ice cream van, palms, and gulls after the chips. They run from trouble and
  come back. The people are the street crowd's bodies with a swimwear material and lying/sitting poses. Test: `tools/melbourne/test-beach.cjs`.
- **St Kilda** (`js/stkilda.js`): the job "Short Black" (after Westside Bikies).
  - Kaz and her fence, Mick, sit at the front table of the Short Black café on Acland Street's café strip. The
    café has parasols, cups and an A-frame board.
  - In the cut scene the player sits with them. The camera opens wide on the street, then cuts over the listener's
    shoulder to each speaker, all in seated animation.
  - The job sends you out along St Kilda Pier to the kiosk at its end. The pier is built from its real OSM outline
    and you can walk on it.
- **Character animation**: Rocketbox motion capture for the story.
  - Cut-scene lines carry a mood (angry, excited, self-assured, cool), with listening, nods and shrugs.
  - Givers phone, wave and wait at their markers.
  - The crowd waits, texts, looks round and takes turns in conversation.

- **Pedestrian types and reactions (`js/ped-brains.js`)**: each placed pedestrian gets a type by where and when it spawns
  (joggers on the Tan and river paths, tourists at Fed Square and Southbank who stop for photos, elderly, CBD workers by day,
  clubbers on Chapel St and King St at night, dealers in the laneways at night). Aiming a drawn gun at someone nearby makes
  them cower with hands up; gunfire, blasts and the player's car crashes send people running; about 10% of witnesses stop and
  phone the police (`wanted.witnessCall`, a delayed report); dealers, and one in four others, fight back when punched.
  Updates are staggered (1/6 of the crowd per frame). Test: `tools/melbourne/test-ped-brains.cjs`.
  - The player looks about when idle and cheers on passing a job.
- **The Albert Park Grand Prix** (`js/race.js`): two laps against five AI cars on the real circuit.
  - Start it from the Jobs list or the blue marker in the pits. There's a grid and a 3-2-1 countdown.
  - Rivals follow a curvature speed profile set against your car, pass slower cars and tuck in behind.
  - The HUD shows lap, position and time; the top three places pay a prize.
- **Guns in hand** (`js/people.js`, `js/arms.js`): the player and every armed hostile hold the weapon's own model.
  - The gun is placed where a person holds it, then each arm is solved to it (two-bone IK with an elbow pole) and the hand
    turned so the grip lies in the palm (the forearm takes half the wrist's roll). Aimed: the pistol out in both hands at
    shoulder height (the left hand cupping the right), the Uzi in both hands at the chest, the shotgun and M4 with the
    stock in the shoulder pocket and the torso bladed, the rocket launcher on the shoulder. Lowered: the pistol and the Uzi
    in the right hand at the side, pointing down and ahead (higher on the run) and swinging with the clip's own arm swing,
    damped; the long guns at low ready. The free arm swings with the walk or run.
  - Fingers (Ara and Rocketbox rigs, frames worked out from the bind pose): three wrapped round the grip and the trigger
    finger along the trigger; the other hand round the first or under the fore-end; free hands slightly curled, closing to
    loose fists as a run quickens; fists for the fists.
  - The raise eases over ~0.2 s, the player's aim is the view's own, the gun hung off steadied shoulders so a stride does not shake it (and the torso turns to it while the body
    catches up), the recoil is a spring (a kick into the wrists and shoulders, a small overshoot back), and an aimed gun
    sways with the breath. Reloads take the gun to the chest and the left hand to the belt and back.
  - Shots flash from the muzzle; a hostile's from his.
  - Checking it: `tools/melbourne/arms-sheet.cjs` draws contact sheets (idle, walk, run, each weapon lowered, aimed,
    firing, reloading, close-ups of the hands, hostiles) through `tools/ara/arms-sheet.html`, with no city loaded (seconds);
    `tools/melbourne/arms-game-check.cjs` draws and aims every weapon in the real game and checks the hand is on the gun.
- **The intro**:
  - Narrated in the player's own voice (Orpheus `cooper`, who also speaks your cut-scene lines).
  - Ground-level shots with the cast: Vince and his crew on Lygon Street, Kaz and her gang in Docklands at sunset,
    two police officers at Southbank, and Vince making his call.
- **Trams** brake for anyone, or anything, on the track ahead.
- **Steering**: more grip and a lock that falls off more gently with speed. The standard car turns a ~26 m circle at
  70 km/h, and both cars corner at about 1–1.4 g.
- **Metro trains** (`js/trains.js`; `?notrains` turns them off; `__city.trains.debug()`): 6-car suburban sets (cab, 4 middles, cab:
  `models/custom/train_cab.json` / `train_mid.json`, `tools/make_trains.py`) on the OpenStreetMap `route=train` relations that the game's tiles
  cover (Cross City / Sandringham / Werribee / Williamstown, Craigieburn, Upfield, Frankston, Glen Waverley, Lilydale, Belgrave, Alamein, Mernda,
  Flemington), built into `js/train-data.js` by `node tools/melbourne/build-train-lines.mjs` (needs the OSM tiles from `fetch-osm.mjs`; the data
  stops where the tiles do, so each route is a few km long and trains enter and leave at its ends). Each car sits on the track by its two bogies
  (curves), the rail follows the ground, the rail bridges' decks and embankments (`railBedHeight()` in `js/rail-overpasses.js`) and runs on between
  them on viaducts. Trains stop ~30 s at platforms, brake for trains, cars, people and the player ahead, are solid (`footprints()`), and the traffic
  waits at level crossings while one approaches (`crossingBoxes()`; no boom gates or lights yet). Headway by the game's time of day (8/15/20 min,
  none 11 pm to 5 am), capped by quality (4 / 8 / 12). Rumble and horn are procedural Web Audio. Test: `tools/melbourne/test-trains.cjs`.
- **Trams** (`js/trams.js`): 22 real routes from OpenStreetMap with rails and overhead wire. The tram is our own real-size
  E-class (`js/tram-model.js`: 33.45 m, three sections, built from public facts, no one else's model). The middle section
  rides its two bogies on the line and each end hangs between its joint and its own bogie, each with its own collision box;
  they stop clear of junctions, queue behind each other, and one jammed for 45 s out of sight is taken off. Low and far
  trams are a 1.9k-triangle shell; the nearest 8 on Medium and High have glazing and an inside (4.3k).
  The rails are cut where they cross the terrain grid's lines (`terrainBreaks` in `js/terrain.js`, the bends of the
  bilinear ground) and draped in pieces of 6 m or less, so they no longer sag into crests (the road paint too); once the
  ground is draped they are raised onto the rendered surface (`settleRails`, through `js/ground-index.js`), so where
  OSM's track runs over a kerb island or paving it lies set into it instead of disappearing under it. They sit 1 cm over
  the lane paint. `tools/melbourne/probe-tram-rails.cjs` samples both rails of every track each metre against the
  surfaces under them (before: 15,600 of 325,000 samples buried, up to 48 cm; after: 139, mostly at kerb edges).
- **Flicker** (`tools/melbourne/probe-flicker.cjs`: renders a view, moves the eye 4 mm, and marks pixels that change away
  from any edge): OSM's duplicate building outlines (about 25, several Docklands and CBD towers) are dropped and
  same-height overlaps raised 0.4 m (`js/city-buildings.js`), so no two roofs or walls share a plane; the traffic's cars
  keep their instance slots while out of view (`js/traffic.js`: High's TRAA pairs a slot with last frame's matrix in it,
  so a car shuffled into another's slot flickered for a frame); the river path is left out where it crosses a street (it
  was drawn across the bridges' roads and rails). `NOCLIP=1` runs the probe as a browser without `EXT_clip_control`
  (no reversed depth buffer, 24-bit depth instead): a logarithmic depth buffer there turned a view from inside a building
  black in a test, so it is not switched on.
  Flinders St: the street had no z-fighting left (probe along it from Spencer to Spring St, at car and foot
  height and from above: 0-14 px per view, 0-33 without `EXT_clip_control`); its flicker was High's TRAA. Three's
  instanced meshes take their motion from last frame's matrix in the same slot, and several systems re-packed their
  slots: the building details (`js/buildings.js`: cornices, awnings, shop signs, HVAC, water towers, sheds) were
  re-sorted by distance every 18 m, so every one in view got another's motion for a frame and the street flashed; the
  traffic's bodies shifted a slot whenever a car crossed the near/far distance, and the contact shadows whenever any car
  appeared. All now keep their slots (items that leave are zero-scaled in place). `tools/melbourne/probe-toggle.cjs`
  moves along a path and counts slot swaps (slots whose instance jumps over 12 m in a frame) and meshes that blink:
  Flinders St from Elizabeth St to Swanston St, 10,303 building-detail swaps -> 0, traffic 1,487 -> 278 (wheels,
  lightbars and buses still re-pack). `probe-flicker.cjs` takes `REL=1` (heights above the ground), `TIME`, `LUM`
  (threshold), `TOGGLE=1` (per-frame state at a still camera) and `GPU=1` (the WebGPU backend on SwiftShader).
- **Bridge flicker (footpaths)**: the bridges' footpath slabs sat at 0.22 m, the same height as the land's kerb islands where
  they meet the banks, and z-fought. They are now 1.5 cm higher (`js/bridges.js`; the kerb 5 mm under). `probe-flicker.cjs`
  px (car, side and river views of 22 bridges): Swan St side 278 -> 2, Charles Grimes side 141 -> 0 (river 175 -> 17),
  Southgate side 229 -> 5 (river 231 -> 35), Sims St side 103 -> 116 and Princes river 52 -> 50 (water glints, not
  z-fighting). `tools/melbourne/probe-freeway-seams.cjs` takes freeway screenshots at car height.
- **Smooth roads** (`js/freeway-smooth.js`, `js/terrain.js`): the freeways' data has a sample every ~8 m, rounded to 0.1 m. At
  load `smoothFreeways()` eases the lines (at most 0.22 m sideways) and heights along whole chains of ways, straight through
  the joins, ties a ramp's height to the road it overlaps, flares a way to the width of a wider one it meets, and resamples
  (closer on bends). Deck, barriers, undersides, walls, colliders, traffic lanes and the height under a car all use those
  samples. Barriers slope down where they just stop. Lane lines are painted by the material (`laneLines` in
  `js/freeway-look.js`), filtered per pixel: as thin strips of geometry they broke into dots a little way off. Kerb islands
  beside a freeway at grade have their shallow corners rounded (`roundKerb` in `js/city-grid.js`). The car follows the road
  exactly and eases only kerbs and steps (`js/controllers.js`). Check: `tools/melbourne/test-road-smooth.cjs`
  (`road-smooth-measure.mjs` holds the measurements; every street and freeway lane at 0.25 m).
- **Freeway ramps joined up** (`js/freeway-links.js`, GENERATED by `tools/melbourne/build-freeway-links.mjs`): the on and off ramps
  and the two missing carriageways (West Gate Bridge inbound, CityLink from Flemington) the map data left out or left ending in
  the air. After changing them or `js/freeway-data.js`, run that tool, then `tools/melbourne/patch-cuttings.mjs`, then
  `tools/melbourne/check-ramps.mjs`, which drives every lane of every way and route in node (`tools/melbourne/freeway-node.mjs`
  loads the freeways without a browser; `THREE_DIR=` a three.js package) and fails on steps, walls, gaps and loose ends.
- **Ramp traffic** (`js/freeway-merge.js`): the freeway cars join from the on ramps, leave by the off ramps and change lane at a merge.
- **Tunnels and ramp signs** (`js/freeway-furniture.js`, `js/freeway-ramp-signs.js`): the tunnels' lining, jet fans, exit doors,
  SOS cabinets, lane signals, speed limits and portal frames; the ramps' exit boards, chevrons, entrance signs and arrows (one
  1024 px atlas, one mesh). In a tunnel the audio's shared echo opens right up (`audioSystem.inTunnel`).
- **GPS on the freeways** (`js/freeway-gps.js`, `setFreeways` and `trip()` in `js/gps.js`): the map's line and auto drive take the
  freeways on trips over 1.5 km, or from a car already on one; `route()` alone (races, deliveries, missions) stays on the
  streets. Auto drive follows a freeway's own lane and height. Check: `tools/melbourne/test-tunnels.cjs`.
- **Freeway raised dead ends** (`js/freeways.js`): a raised deck that ends with no join and no other deck near gets a closed
  abutment face and a solid collider, so its open slab end no longer shows.
- **Freeway joins** (`js/freeways.js`, `js/freeway-data.js`): where two ways meet with different widths, the narrower one flares
  over its last 50 m to the wider one's width (deck, lines, barriers), so the end edge no longer steps; the West
  Gate Tunnel stub now starts at the height of the climb it meets (0.4 m step); an unjoined ramp foot or low-viaduct end has its
  two retaining walls closed across to the centreline. The Domain cutting's land-deck hole is now traced from the two carriageways' own retaining walls (`shapeDomainCutting` in
  `js/freeway-data.js`), leaving the median between them as land (the old single hole round both showed a dark void there, and
  a floor under it could not help); cutting wall ends that run out into the ground taper to the road, and the barrier at a
  ramp's loose foot at grade (CityLink near (-2650, -1650)) runs down to the deck instead of ending square.
- **Landmarks** (`js/melbourne-landmarks.js`): the old game's models of Eureka,
  Parliament, the Exhibition Building, the Shrine, the Arts Centre spire and Rialto, sized to the
  real buildings. **Flinders Street Station** has its own model (`assets/landmarks/flinders-station.glb`, 0.7 MB) built on
  the real OSM footprint: the green dome over the corner entrance at Swanston St with the row of clocks under its arch,
  the clock tower, the Elizabeth St tower, the long arcaded Flinders St front with arched windows on three storeys, red
  brick attic pavilions and the platform canopies behind. One trim-sheet material and two levels of detail (one draw
  call each, the plain one beyond 520 m); lit windows and clocks at night (`js/melb-night.js`). Rebuild:
  `python3 tools/fss/paint_textures.py OUT && blender -b -P tools/fss/build_fss.py -- OUT OUT/fss.glb && gltfpack -i
  OUT/fss.glb -o assets/landmarks/flinders-station.glb -c -kn -km -vt 16`.
- **Laneways** (`js/melb-night.js`): Degraves St, Centre Place, Hosier Lane (and its narrow arm) and AC/DC Lane are paved
  in bluestone on the footpath slab, fitted row by row to the real gap between the surveyed building footprints
  (`laneGaps`), with festoon lights only where both walls stand, bins against a wall and cafe tables where it is wide
  enough. All lanes share four draw calls.
- **City clutter** (`js/city-clutter.js`; `?nosculta` or `?nofurniture` skips it): 13 original low-poly props made with Sculta
  (`tools/sculta/*.sculta` -> `assets/props/sculta/*.glb`, rebuilt by `node tools/sculta/build.mjs`; each under 1.5k triangles,
  several colours, fictional liveries). Degraves St, Hosier Lane, AC/DC Lane and Centre Place get a lidded skip, milk crates, a
  pallet, a wall AC condenser with its pipe run and drums against the walls (clear of the lane's bins and tables); coffee carts
  stand at Federation Square, the Southbank promenade, Docklands and the State Library; shared e-scooters (violet, 2-5 in a
  cluster) park near CBD footpath corners; steel bollards with concrete shrub planters line Swanston St, Bourke St Mall and the
  Princes Bridge approaches; and 3-5 roadworks sites (arrow board, cones, water barriers, shade-cloth fence) sit on the footpath
  at the kerb, closing nothing. Only the skips and the carts are solid. Each prop is one vertex-coloured geometry drawn instanced
  per 300 m cell (one draw call per kind per cell, hidden beyond the tier's draw distance); Low places ~40%. Test:
  `tools/melbourne/test-clutter.cjs`.
- **Street furniture** (`js/street-furniture.js`, `js/street-signs.js`; `?nofurniture` skips the footpath pieces): CBD
  footpaths carry timber-slat benches, green litter bins with a yellow-lidded recycling bin beside many, curved steel bike
  hoops, drinking fountains, parking ticket machines at the kerb (charcoal, blue "P" top) and a few bike share docks
  (a kiosk and six docks, four blue bikes); the suburbs have red-lid wheelie bins and bus shelters. Every kind is one
  merged, vertex-coloured piece drawn instanced per 300 m cell, on the terrain, hidden beyond the tier's draw distance; none
  are solid. Every signal mast on the Hoddle Grid carries two blue street name blades with the real names (the cross
  street's over the traffic you are in, e.g. "Collins St" over "Swanston St"): one name atlas, one draw call for the
  grid. Kerbs are Melbourne bluestone (cool blue-grey basalt). Tram stop platforms and shelters exist but are off by the
  owner's choice (`?tramstops` shows them).
- **The street look** (`js/film-look.js`): the last curve every setting's picture goes through (it takes ACES's place in the renderer):
  muted colour, soft contrast with open shade, blacks that aren't quite black, warm lights over cool shade, light lens falloff and
  grain. Low and Medium have 4x MSAA (on phones too, unless `?bloom` or Lite; `?noaa` turns it off there), which also softens the leaf edges. `?rawlook` shows plain ACES.
- **Graphics quality** (`js/quality.js`): Picked by device on first run (phones, touch devices and weak GPUs start on Low, discrete GPUs on High) and stepped down a tier automatically if the frame rate stays under 40 for 3 s; GTAO, TRAA, HDRI lighting, PBR facades and roofs, the new trees and water are High only; **F3** toggles an FPS / draw-call overlay; the GFX menu in the toolbar picks High, Medium or Low (saved), or `?quality=`;
  dynamic resolution keeps any level playable.
- **Melbourne, not New York:** Victoria Police chequers, PTV bus colours, Victorian plates, a Melbourne taxi, white
  Australian lane lines, charcoal signals, Australia Post boxes, blue street signs, km/h; no subway entrances, steam
  stacks, hot-dog carts, hydrants, water towers or fire escapes.
- **Voices** (`js/voice-manager.js`): recorded Australian-English voices, made offline with the Orpheus Australian
  TTS (Apache-2.0) from `../data/character-voices.json` into `../assets/audio/`.
  - The cast: Vince, Kaz, a Victoria Police officer, and male and female locals.
  - Where they speak: the intro call, mission cut scenes, people you talk to (T), overheard street conversations,
    police barks and radio after gunfire or a carjacking.
  - How they play: positional, with word-by-word subtitles, priorities and interruptions, and no repeats.
  - See `../assets/audio/README.md` for the licences and how to make more.

## Wildlife (js/wildlife.js)

Melbourne's animals spawn out of habitat around the camera and are released beyond 250 m. Caps by quality: low-lite 40, low 60,
medium 120, high 200 animals in all. `?nowildlife` turns it off; `__city.wildlife.debug()` reports counts and states
(`.animals(id)`, `.focus(id)`, `.forceSwoop()`, `.clear()`).

- Silver gulls: flocks circling over the Yarra, Docklands and the bay (simple boids), some standing on the banks (they take off when you come within 8 m).
- Pelicans glide low over the water; Pacific black ducks swim on the river and ponds and dabble.
- Feral pigeons peck in Federation Square, the Town Hall frontage and the Bourke St Mall. When the player runs, or a car passes within about 4 m, the flock bursts up, flies off and lands again later.
- Australian magpies on lawns (in spring, Sep to Nov, rarely one swoops the player with a sound; `?swoop` forces spring), masked lapwings on ovals and lawns, rainbow lorikeet pairs flitting between trees, butterflies over park lawns by day.
- Brushtail possums (night only, glowing eyes, in park trees) and grey-headed flying foxes (dusk and night, over the river).

Habitat is a 10 m raster painted from `GEO.water` and `GEO.parks`, plus the mapped trees bucketed in a grid. Each species is
up to three InstancedMeshes (body and two wings; the wings flap by their per-instance matrices). Calls are procedural Web Audio
(magpie carolling by day, gull squawks, lorikeet screeches, lapwing kek, duck quacks, pigeon coos and wing clatter). Test:
`PORT=8765 node tools/melbourne/test-wildlife.cjs`.

## Freeway Run

`js/freeway-run.js`: an arcade score run along CityLink / West Gate through the ambient highway traffic, at night.
Start it by driving into the gold marker on the freeway deck, from the Jobs list ("Freeway Run"), or with
`__city.freewayRun.start()`; `stop()` leaves. The car is put on the deck facing the traffic ("HOLD GAS TO MERGE") in the
sports car's handling (or the Mustang, if `__city.spawnMustang` exists), and the traffic near you is thickened.

Scoring follows Skyline Run's rules (`createRunScorer()`, exported, also at `__city.freewayRun.scorer`, so other modes
such as a street race can feed it the player car and nearby traffic each frame): overtake +100 x combo (combo = 1 +
floor(streak / 3), up to x8; contact or 4 s without a pass resets it), +0.36 a metre, near miss (within 1.5 m at speed)
and takedown (+1,000, ramming a car at high closing speed), drift (slip x km/h x combo, banked above 15), speed traps
(gates along the route: km/h x 3 from 145 km/h). A near miss or pass tops up nitrous (`car.addNitro`) when it exists; the
N2O bar shows when `car.nitro` is a number. The run ends after 5 s off the freeway, a heavy crash or leaving the car;
R restarts, Esc exits. The personal best is kept in localStorage (`gm-freeway-run-best`).

## Melbourne data

Everything comes from OpenStreetMap (© OpenStreetMap contributors, ODbL) through the OSM API, because Overpass and the
City of Melbourne's portal can't be reached from the build machine.

| Step | Writes |
|---|---|
| `node tools/melbourne/fetch-osm.mjs` | `tools/data/osm-tiles/` (294 tiles, about 220 MB, not committed) |
| `node tools/melbourne/build-buildings.mjs` | `js/melbourne-building-geodata.js` + `.bin.gz`: 35,007 footprints with heights (NYB1) |
| `node tools/melbourne/build-trees.mjs` | `js/melbourne-tree-geodata.js` + `.bin.gz`: 25,506 trees (NYT1) |
| `node --max-old-space-size=8192 tools/melbourne/build-geodata.mjs` | `js/melbourne-geodata.js` (about 2.6 MB) |
| `node tools/melbourne/preview-map.mjs out.svg [x0 z0 x1 z1]` | an SVG of the lot, for checking a build |

- **Area:** 144.885–144.990 E, 37.800–37.867 S: Footscray, Seddon, Yarraville, Spotswood, the docks of West
  Melbourne and Coode Island, the lower Yarra and its mouth, the Hoddle Grid, Southbank, Docklands, South Melbourne, Albert Park
  and its lake and Grand Prix circuit, St Kilda Road, the edges of Carlton, Fitzroy, East Melbourne, Middle Park and
  St Kilda, the Domain, Yarra Park and the MCG, and Port Phillip Bay's shore (the sea built from the OSM coastline).
- **Frame** (`tools/melbourne/osm.mjs`): metres, x = grid east along Collins St, z = grid south, origin at Swanston and
  Collins, axes turned −19.18° (fitted from the grid's centrelines), the same convention as `js/nyc-geodata.js`.
- **Buildings:** heights come from `height` and `building:levels` tags and `building:part` pieces (about 2,000), and
  are otherwise estimated from tagged neighbours and footprint size.
- **Geodata** (`js/melbourne-geodata.js`): `roads`, `roadGraph`, `blocks` and `parks` in `nyc-geodata.js`'s layouts,
  plus `water`, `grid` (the Hoddle Grid's streets, measured), `railYards`, `bounds` and 35 `landmarks`. Blocks are made
  by the method Slop New York used (`tools/melbourne/blocks.mjs`, which uses `tools/geo-geometry.mjs`): streets, tram tracks
  and the grid's chain-wide roads stamped onto a 1 m land raster, the islands left over traced, given a property line
  and covered with lots. Inside the Hoddle Grid only the grid's own measured street lines are stamped, so its blocks are
  exact rectangles, and the buildings there are clipped to their blocks' property lines (the real streets wander a few
  metres off the straight lines).

## Running the browser tests without a web server

The tests in `tools/melbourne/test-*.cjs` load the game in headless Chromium from `http://localhost:<port>`. Where no
local server can run, preload `tools/melbourne/disk-hook.cjs`: it answers those requests from the files on disk
(port 8765 serves the repo root, port 8801 serves `melbourne3d/` with the repo root as a fallback for `../models`):

    NODE_OPTIONS="--require $PWD/tools/melbourne/disk-hook.cjs" PORT=8801 node tools/melbourne/test-bridges.cjs
    NODE_OPTIONS="--require $PWD/tools/melbourne/disk-hook.cjs" PORT=8765 node tools/melbourne/test-terrain.cjs

Use 8801 for tests whose URL starts at `index.html`, and 8765 for those whose URL starts at `/melbourne3d/`.

## Street racing (js/street-race.js)

Night street races through real streets and live traffic, against four AI racers. Start from the Jobs list ("Street race: ..."),
by driving into the pink meet-up marker on Flinders St in the CBD, or `__city.streetRace.start(i)`. 3-2-1, then a HUD of position,
checkpoint and time. 1st/2nd/3rd pay $3,000/$1,500/$600, plus bonus cash for near misses ($300) and overtakes of traffic ($100,
once per car); a hard hit on traffic adds a little heat. Leaving the car for 10 s or the route for 12 s ends it.

- `js/race-line.js`: the racing line. A route's anchors are joined along the street graph (js/gps.js), or straight along the drawn
  road for legs marked `'s'` (the CBD's graph is up to 35 m off its drawn grid); `'v'` anchors only steer the route and have no
  gate. The line is then moved to our side of the carriageway, bends rounded, and every 2 m knows its kerbs, the room for a
  car and where the oncoming side starts. Gates run from kerb to kerb, square to the road.
- `js/race-racers.js`: the racers (no three.js, runs in node). Each steers a car: grip limits, braking for bends and slower cars,
  picking a lane with room, mistakes by skill and nerve, reversing out when jammed, solid against kerbs, buildings, each other,
  traffic, trams and the player. Rubber-banding is at most 9% of speed. One wedged for 12 s, more than 170 m from the player,
  is put back a little further on.
- Checks: `node tools/melbourne/check-race-lines.mjs` (seconds, no browser: run it after moving an anchor or a road) and
  `tools/melbourne/test-street-race.cjs` (whole races in the game's traffic on every route; `SHOTS=dir` takes pictures).

Not done yet: a CityLink/West Gate race (races keep to the streets; `route(..., { freeway: true })` knows the freeways).

## Highvale handling (every player car)

All player-driven cars drive on the owner's Highvale driving model ("UltraDrive", `tools/highvale-src/src/drive.js`,
`drivingTyres.js`, `drivingProfiles.js`, `bodyMotion.js`, `drivingView.js`), ported as `js/highvale-handling.js`
(`stepHighvale`, called from `js/controllers.js` updateCar in place of the old tyre loop; `handling: 'highvale'` is the
default in `js/vehicle-specs.js` specDrive). It has two-axle Pacejka-style tyres with load transfer, combined slip,
tyre relaxation and ESC, a geared engine with a torque curve, a drift state (Space + steer above ~43 km/h kicks the tail
out, throttle and steer hold it, letting go ends it), launch control (Space + throttle at a stop, then Shift to time
it), reverse by holding the brake at a stop, and nitro that charges from drifting and speed. Per-car tuning is derived
from each spec (top, 0-100, 100-0, lateral g, wheelbase, mass, height) the way Highvale makes its commuter cars; a spec
can name a Highvale profile with `highvale: '<id>'` (Mustang: `gtr`; Centenario/Katana: `veneno`; Turbo: `strix`;
Rosso: `mclaren`). Highvale's sprung body (springs, dampers, anti-roll bars) leans the chassis, and on the 3rd-Person
Chase preset `CameraSystem.updateHighvaleChase` (`js/cameras.js`) is Highvale's chase lens. Collisions, kerbs,
freeway decks, terrain, damage, skid marks, nitro HUD/flames and audio are unchanged. Police, AI and traffic cars are not
affected. **GFX > Classic handling** (`settings.classicHandling`, persisted) brings back the old model (and Skyline
Run's for the cars whose spec has `classicHandling: 'skyline'`). Tests: `tools/melbourne/test-highvale-handling.cjs`,
`tools/melbourne/test-handling.cjs` (each car's 0-100 / 100-0 against its spec); `test-skyline-handling.cjs` and
`test-nitro.cjs` run with Classic handling on.

## Skyline driving audio and skid marks

- `js/skyline-audio.js`: Skyline Run's procedural driving sound (engine by rpm/throttle, turbo, tyre squeal from slip, wind,
  nitrous, Doppler pass-by voices for street and highway traffic), ported from `skyline/src/sound.js`. It plays through the
  game's shared audio context and master mix, follows the "Sound: Engine" option, and switches the generic engine voice off
  for that car. The game has no gearbox, so rpm and gear are simulated from speed for the sound only. A vehicle spec opts in
  with `audio: 'skyline'` in `js/vehicle-specs.js` (on now for the Clubbie R8 and the Red Clay Roadster; add it to any spec).
- `js/skid-marks.js`: tyre marks behind the rear wheels (ported from `skyline/src/skids.js`) when the player's car slides
  sideways, uses the handbrake at speed or brakes hard; one bounded mesh, basic material, WebGPU and WebGL2.
- `js/skyline-fx.js`: Skyline Run's driving effects for the player's car (after `skyline/src/fx.js`, `exhaust.js`, `vapour.js`), as two pooled instanced billboard meshes with node materials (WebGPU and WebGL2): tyre smoke in a slide or handbrake (thinner in rain), rain spray on a wet road (`roadState.wet`), sparks and dust on collisions (`gameplay.fxCollision`, chained in main.js), exhaust backfire pops on lift-off and gear shifts (cars with the Skyline audio) and the nitro flame from the tailpipes (replaces the cones of `js/nitro.js`, which stay as a fallback). Pools are x0.6 on Medium and x0.3 on Low; nothing runs out of the car. Test: `tools/melbourne/test-skyline-fx.cjs` (`Q=low PORT=8791 SHOTDIR=...`).
- Test: `tools/melbourne/test-skyline-audio.cjs` (serve the repo root, `PORT=8777 node ...`).

## Skyline Run traffic cars

About half of the ambient freeway cars (`createHighwayTraffic` in `js/traffic.js`: sedans, SUVs and minivans) turn into Skyline Run's
models once `js/skyline-fleet.js` has loaded them from `assets/skyline/traffic/`: Altezza, MPV, SUV, Centenario, Katana, 911 Turbo,
LaFerrari ("rosso") and four Zhigulis. One instanced mesh per model and LOD (near with wheels, mid, far), a TSL node material
(WebGPU and WebGL2), per-car paint and brake lights through the same `paintColor` / `carState` attributes as the procedural cars.
If the load fails the procedural cars stay. Street traffic still uses the procedural bodies.

**Drivable** (`js/skyline-cars.js`): the same models as player cars, ids `skyline-centenario`, `skyline-katana`, `skyline-turbo`,
`skyline-rosso`, `skyline-zhiguli`, `skyline-altezza`, `skyline-mpv`, `skyline-suv`. Built from the fleet decoder's near LOD
(`buildGeometry` in `js/skyline-fleet.js`, exported) with the wheels as their own meshes at each axle (spin and steer), the glass
split into a physical material, and per-car paint / brake / night uniforms on the fleet's node material. On the **Car ⟳** button
right after the Mustang (`gameplay.addCar(def, after)`), and parked in a row behind the Mustang on Flinders St, the "Skyline garage"
(`__city.skylineGarage`; `gameplay.showcase()` now keeps any number of parked showcase cars, F at any of them). `__city.spawnCar(id)`
brings any player car round to the kerb. Handling in `js/vehicle-specs.js`: the four supercars use Skyline handling with per-car
`sky: { power, drag }` (`js/skyline-handling.js` reads `drive.skyPower` / `drive.skyDrag`): Centenario / Katana / LaFerrari ~350 km/h,
0-100 in 2.8-2.9 s, the 911 ~330 km/h in 2.7 s; the Zhiguli (~145, 16 s), Altezza (~230), MPV and SUV use the standard model.
`tools/melbourne/test-skyline-cars.cjs` checks each (garage, get in, drive, wheels, car button, `SHOTS=dir` close shots).
Also from Highvale: its procedural cab-over **delivery truck** (`skyline-delivery`, `deliveryShell()` in `js/skyline-cars.js`,
ported from Highvale's `src/fleet.js`; ~110 km/h, 0-100 in 16 s), last in the garage row and on the Car button. Highvale's M8,
Escalade and UltraDrive cars are not included (licences; see CREDITS.md).

Public artworks: about 150 of the City of Melbourne's real public artworks, fountains and monuments (Burke and Wills Monument and more) stand where they do in the city, drawn as simplified interpretations (`js/artworks.js`, data from City of Melbourne Open Data, CC BY 4.0; artists retain rights to their works). A name label shows within 4 m; `?noartworks` turns them off.

Hidden stashes: 50 dark duffel bags of cash are tucked 3-8 m from 50 of the artworks (behind a plinth or beside a tree where possible), spread across the map. Walk or ride into one to take it ($500, a chime and a toast); 10, 25 and 50 found pay bonuses of $5,000, $15,000 and $50,000. Progress ("Stashes 12/50") is in the Jobs list and is saved with the game (New game resets it). `js/stashes.js`; `?nostashes` turns it off; `__city.stashes.debug()` / `.resetAll()` for tests.
## Highvale look (default) and Classic look (GFX menu)

The image look of the owner's other game, Highvale (source kept in `tools/highvale-src/src`: `finish.js`, `climate.js`, `headlights.js`, `bmw.js`), ported to the TSL pipeline. On by default; "Classic look" in the GFX menu brings the old look back (saved as `highvaleLook`, js/settings.js; the switch eases over about a second).
- `js/post-processing.js`: Highvale's per-sky film grade (`FILM`: cool shadow / warm highlight split, saturation, contrast about middle grey with a toe that keeps deep shade readable, lifted blacks), its exposure per sky and its stronger lens falloff; the sun's halo and thin horizontal streak when the sun disc is on screen and the sky there is open (golden full, midday 35%, none at dusk/night). Medium and High.
- GTAO contact shading (Highvale's screen-space contacts) is built on High desktop only when the look is on at load, masked off the sky (`?nogtao` turns it off, `?ao` still forces it).
- `js/lighting.js`: exponential aerial haze (`tau*0.45 + tau^2` instead of the Gaussian `tau^2`), so the middle distance sits in the air; all tiers.
- `js/cars.js`: traffic paint gets Highvale's clear coat (roughness .058 over a .235 base coat) on High (physical material chosen at load).
- `js/headlamp-spill.js`: Highvale's low-beam pool, an additive cookie decal on the road in front of the player's car when the headlamps are on.
The Skyline driving look still applies on top.

## Skyline look (GFX menu)

An opt-in image look ported from Skyline Run (`skyline/src/graphics.js`), on by default and toggled with "Skyline look" in the GFX menu (saved as `skylineLook`, js/settings.js). It only applies while driving a car (eased in and out), and only on Medium and High (Low has no post pass). It adds, in `js/post-processing.js`: radial speed blur from screen centre (scaled by speed and nitro; 6 taps High, 4 Medium, skipped when parked), subtle chromatic aberration at speed (High), sideways anamorphic streaks on the bloom (strongest on midnight, weaker at dusk), Skyline's teal-shadow / warm-highlight grade and its stronger vignette. `?looktest` forces the full-speed look while parked (debug).

## Tram timetable

Trams run to the real Yarra Trams timetable (headway by day and hour, Melbourne's real clock, real stops): js/tram-timetable.js, generated by `node tools/melbourne/build-tram-timetable.mjs <unzipped tram GTFS dir>` from the Transport Victoria GTFS Schedule (CC BY 4.0). `__city.trams.debug()` shows the headways, tram count and next stops; `__city.trams.setClock(weekday, hour)` holds the clock for testing. Test: `node tools/melbourne/test-tram-timetable.cjs`.

## Parks, trees and seasons (js/park-plan.js, park-greenery.js, season.js)

- **Planting** (`park-plan.js`, called from the Melbourne park loop in `city-grid.js`): each park's lawn is filled with Poisson-disk
  spaced trees in groves and glades (denser in the formal gardens: Fitzroy, Treasury, Carlton, Flagstaff, Botanic), growing round the
  surveyed street-tree points that lie in the park. Fitzroy, Treasury and the other formal gardens get elm avenues along their main
  axes with gravel walks, hedges round the lawn edge, flower and shrub beds beside the walks. Sports reserves keep trees to their edge.
  Spacing and caps scale with the graphics tier (`Q.treeDist`).
- **Species** (`trees.js`): plane, locust, elm, eucalypt (pale smooth trunk, sparse grey-green droopy crown), palm, and a new oak
  (short trunk, broad dense crown). Park trees carry `fixed: true` so the district species swap leaves them as planned.
- **Ground cover** (`park-greenery.js`): dark soft "shade" patches under each park tree, hedges, shrubs and flowers (instanced blobs,
  one draw call each) and the avenue walks. The lawn material has stronger mow stripes and richer greens.
- **Wind**: canopy sway already ran in the tree vertex shader; `treeWindScale` (tsl-materials.js) now scales it from the live weather's wind speed.
- **Seasons** (`season.js`): deciduous trees (plane, locust, elm, oak) follow the real date in Melbourne: green Dec-Feb, gold/orange/red
  Mar-May, mostly bare Jun-Aug, light green with a few blossoming trees Sep-Nov. Eucalypts and palms don't change. `?season=summer|autumn|winter|spring`
  (or a month number 0-11) overrides the date; `window.__season` shows the state in use.
- Test: `node tools/melbourne/test-parks.cjs`.

## Playing together (multiplayer, first version)

No game server: players connect directly (WebRTC data channels) and find each other through public relays via [Trystero](https://github.com/dmotz/trystero) (MIT, pinned 0.21.5, loaded from jsDelivr only when you open a room; torrent-tracker strategy first, then nostr).
- Click **Multiplayer** in the toolbar, set your name, then **Create room** (a code like `MELB-7K2Q`) and send friends the code, or **Copy invite link** (`?room=CODE` joins automatically). Friends type the code under **Join**. **Leave** closes the room.
- You see each other as people (walking, running, idle) or in their car, motorbike, bike or helicopter, with a floating name tag and a coloured dot on the minimap. About 10 updates a second, drawn 100 ms behind with smoothing; a player silent for 10 s is dropped. Horns and gunshots are heard and seen at the sender's position. No hits, damage or missions are shared yet, and everyone plays in their own traffic.
- Friends on foot can be shot, punched and blown up: the shooter's game sends the hit, the victim's own game takes it off their shield and health, and they get up again as after any death. Friends in a vehicle can't be hurt.
- Numbers (update rate, buffer, timeout) are in `MP_CONFIG` in `js/multiplayer.js`. If the relays are blocked, the panel says so and the game is unaffected.
- Test: `tools/melbourne/test-multiplayer.cjs` (`MP=local`, the default, uses a test-only `?mpLocal` BroadcastChannel transport between two tabs; `MP=real` uses the public relays).

## Bicycle

Bikes stand at the start, the stations, Parliament, the State Library, Bourke Street, the Shrine, Albert Park and both Yarra
paths (`js/bicycle.js`; also "Bike" in the Vehicles window). Walk up and press **F** (or tap the prompt) to get on or off.
W pedals (30 km/h, Shift sprints), S brakes then walks it back, A/D lean and steer, V looks over the handlebars. Hitting a wall
hard throws it over. The rider's pose is `js/bicycle-rider.js`; tuning is `BIKE` at the top of `js/bicycle.js`.
Check: `node melbourne3d/tools/melbourne/test-bicycle.cjs` (repo root served on 8765, or `PORT`).

- **Crossing crowds** (`js/crossing-crowd.js`): at the three signalised corners nearest the player, walkers nobody can see are moved to the kerbs (no extra people), stand a few rows deep facing the road, and cross together on the WALK. Test: `tools/melbourne/test-crossing-crowd.cjs`.
- **Worn roads** (`buildRoadWear` in `js/road-paint.js`, drawn by the road paint material): tyre tracks, oil at stop lines, pit lids, flaked paint, and green bike lanes with bicycle symbols on La Trobe, William and Exhibition streets, left off along tram tracks.

## Auto drive

`js/auto-drive.js`: set a waypoint on the full map (or use the job's own) and press **Auto drive**, or click the waypoint. The car drives the
GPS route through its own controls while film cameras cut between shots; any steering, throttle or brake takes the wheel back. **Skip drive**
goes straight to the waypoint. `js/road-middle.js` keeps tram, lamp and park poles out of the middle of roads.

**Helicopter and SWAT.** From three stars a police helicopter circles you, on every quality setting, phones included; it can
be shot down (another comes a minute later). At four stars it drops to open ground and four SWAT officers slide down ropes
(`js/swat.js`, not in Kids mode). Freeway traffic can be shot too. Checks: `tools/melbourne/test-swat.cjs` (PART=1..3).

## Act III

The main story now has an ending: three jobs after "The House Always Wins" (`js/finale.js`), each three to five minutes, with a
choice in two of them. The Jobs list keeps what you've found out so far under "Who sold you out?". A job you fail in Act III
picks up from where you were, and after the last one the ending can be played again from its choice. Check it with
`node melbourne3d/tools/melbourne/test-finale.cjs` (server on the repo root; `PORT=`, `PART=1..3`, `OUT=`).
