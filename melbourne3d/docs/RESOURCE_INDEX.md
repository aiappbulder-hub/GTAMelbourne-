# Resource index

What to look at before building something new. A baseline, not a cage: if something here is outdated or weak, or there is a better free
tool, use that instead. Read only the one to three rows that fit the job. Credit whatever ships in `CREDITS.md`.

Rules: free licences only (MIT, CC0, CC BY, GPL-3; CC BY-NC data only in its own separately licensed file). The game must still run on Low
(old PC and phone), so heavy things are for High only.

## Already in the project
| Job | Where |
|---|---|
| Human bodies and faces | MPFB in Blender: `tools/people/`, output `assets/people/New_*.glb` |
| Body movement | Quaternius UAL 1 and 2 (CC0), CMU motion capture, Talking With Hands (CC BY-NC, own file): `tools/mocap/`, `assets/mocap/` |
| Hands on things, phone at the ear, pouring, giving | `js/people.js` (reachArm, posePhone), `js/acts.js`, `js/story/rat-kit.js` (onEar) |
| Film scenes | `js/story/shots.js` (the header explains the format), examples `js/story/rat1.js` to `rat9.js` |
| Explosions, smoke, flying parts | `js/blast-fx.js`, `js/car-fire.js` |
| Road, wall and ground surfaces, props, skies | Poly Haven and ambientCG (CC0), both reachable by script |
| Fireworks, lasers, lit smoke (one instanced draw) | `js/story/nye-fireworks.js` |
| Water | `js/water.js` |
| Sounds | Freesound, CC0 only: `tools/sounds/cut.py` |

## To use next, best first
| Job | Resource | Licence | Notes |
|---|---|---|---|
| Fingers that grip: phone, glass, bottle, wheel, vape, money | Handcraft, github.com/kevintngo/handcraft (`library/catalog.json`, `library/hands.glb`) | MIT | 64 hand moves; take the finger poses (Cup, Pinch, TwistCap, Card, Handle), not the 9 MB model |
| Rigging a new model | Mesh2Motion; SkinTokens | MIT code, CC0 animations; MIT | SkinTokens needs a graphics card |
| Water on High | Clearwater, github.com/Aureliengmz/clearwater (one HTML file) | MIT | wave spectrum, Fresnel, caustics; WebGL2 GLSL, has to be ported |
| Bounce light on High | speedball-gi, github.com/norio/speedball-gi | MIT | WebGPU only, no fallback; costly in a whole city, good for rooms (Nan's kitchen, penthouse) |
| Real smoke and fire | EmberGen free VDBs | CC0 | bake to a flipbook in Blender, never ship the VDB |
| City scene to learn from | Tokyo Platform, github.com/norio/tokyo-platform | MIT, see its CREDITS | how it lights a station and skips avatars on phones |
| Smaller model files | glTF-Transform | MIT | texture and mesh compression |
| Menu icons | game-icons.net | CC BY 3.0 | needs credit |

## Looked at, not usable here
| Resource | Why |
|---|---|
| Humanoit | code is MIT but its characters come with a publisher's own terms; hand-driven editor |
| Mixamo, AccuRIG | need an account or a Windows desktop; Mixamo files may not be passed on as files, and this repository is public |
| TRELLIS.2, Tripo, Hunyuan | need a large graphics card |
| Unity, Unreal and Godot shaders, TrenchBroom, LDtk, Tiled | other engines or 2D |
