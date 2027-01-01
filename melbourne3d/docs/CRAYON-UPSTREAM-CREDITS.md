# Credits and licences

## Crayon

Crayon Humans is a project of Crayon. Copyright 2026 Crayon.

| Part | Licence |
| --- | --- |
| Code of the builder, tools, tests, documentation and add-ons, except the Blender add-on | [Apache License 2.0](https://www.apache.org/licenses/LICENSE-2.0), text in `LICENSE` |
| Art made for this project: hair, simulated outfits, skin detail, the ready-made people and our own animations | [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) |
| Characters you export | [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) for our part. What you add yourself stays yours |
| Blender add-on, `addons/blender/`, also packed in `site/addons.json` | GPL-3.0-or-later, text in `licenses/GPL-3.0.txt` |

Credit for the art and for characters, in a place where people will see it, such as the credits of a game or the description of a video:

> Made with Crayon Humans by Crayon

If you share the code or a changed version of it, keep `LICENSE` and `NOTICE` with it and say what you changed.

You may say that something was made with Crayon Humans. The licences do not give other rights to the name Crayon or its logo.

The parts from other people listed below keep their own licences. Taken by themselves from their sources they need no credit to Crayon, and crediting Crayon does not replace the notices they ask for.

## Sources and their licences

| Part | Source | Licence |
| --- | --- | --- |
| Bodies, base skins, older clothes such as `casualsuit` and `worksuit`, and `shoes01` to `shoes04` | [MakeHuman and MPFB](https://github.com/makehumancommunity), partly by way of [humanforge](https://github.com/abdulrehman043/humanforge), changed | CC0. humanforge itself is MIT, see below |
| Suits | `toigo_male_suit_3` and `toigo_female_suit_2` from the MakeHuman pack [Suits 01](http://static.makehumancommunity.org/assets/assetpacks/suits01.html) by MargaretToigo, changed | CC0 |
| Part of the animations | [Mesh2Motion](https://github.com/Mesh2Motion/mesh2motion-app) | CC0 |
| Part of the animations | CMU Graphics Lab Motion Capture Database, by way of [cmu-mocap](https://github.com/una-dinosauria/cmu-mocap) | See below |
| Part of the animations | [Microsoft Rocketbox](https://github.com/microsoft/Microsoft-Rocketbox), converted and changed | MIT, see below |
| Part of the animations | [HOLD: Humanoid Omniskill Loco-manipulation Dataset](https://github.com/rai-opensource/hold) by RAI Institute and Boston Dynamics, converted and changed | [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/), see below |
| Cloth scans in `site/fab` | [Poly Haven](https://polyhaven.com) photographed by colormass, processed by Rico Cilliers: denim_fabric_04, terlenka, stretch_poplin, rough_linen, ribbed_corduroy, crepe_satin, crepe_georgette, poly_wool_herringbone, terry_cloth, waffle_pique_cotton, velour_velvet, knitted_fleece, jogging_melange. By Rob Tuytel: brown_leather. [ambientCG](https://ambientcg.com): Fabric019. Changed | CC0 |
| Reading compressed glTF, `site/meshopt.js` | [meshoptimizer](https://github.com/zeux/meshoptimizer) by Arseny Kapoulkine, part of its reference decoder, changed | MIT, notice in the file |
| meshoptimizer decoder, `meshopt_decoder.module.js` in `site/vendor` | [meshoptimizer](https://github.com/zeux/meshoptimizer) by Arseny Kapoulkine | MIT, text in `licenses/meshoptimizer-MIT.txt` |
| Unpacking files, `fflate.module.js` in `site/vendor` | [fflate](https://github.com/101arrowz/fflate) by Arjun Barrett | MIT, text in `licenses/fflate-MIT.txt` |
| 3D library | [three.js](https://github.com/mrdoob/three.js) | MIT |
| Icons in `site/ui/icons.js` | [Phosphor Icons](https://github.com/phosphor-icons/core) | MIT, text in `licenses/Phosphor-MIT.txt` |
| Typefaces in `site/ui` | [Geist and Geist Mono](https://github.com/vercel/geist-font) | SIL Open Font License 1.1, text in `licenses/Geist-OFL.txt` |

Made for this project:

| Part | How |
| --- | --- |
| Clothes that move, `site/wear` | Cut from our own flat patterns, sewn and settled on the bodies by script |
| Training clothes `TankTop`, `SportsTop` and `Shorts` | Cut from the surface of the body, so their shape starts from MakeHuman's (CC0). Panels, cloth and seams drawn by script. The script that cut them was not kept |
| Shoes `chelsea`, `court`, `hightop` and `runner` | Built round the foot and painted by script |
| Seams, stitches, pockets, creases and prints | Drawn by script, on top of the cloth scans above |
| Cloth solver | `source/cloth.c` |
| Hair and beards | Grown strand by strand in the browser, `site/groom.js`. Flat strips stand in where that is not possible. The script that drew the strips was not kept |
| Eyes and fine skin detail | Drawn by script. The skin under it starts from MakeHuman's |

**humanforge.** MIT License, Copyright (c) 2026 humanforge contributors. The full text is in `licenses/humanforge-MIT.txt`.

**CMU motion data.** The data used in this project was obtained from mocap.cs.cmu.edu. The database was created with funding from NSF EIA-0196217. The BVH version is by Bruce Hahne, whose readme quotes CMU: the data "is free for use in research and commercial projects worldwide". It may be used in commercial products such as games, but the motion data must not be resold on its own, in any format. Do not sell the animation files here as an animation pack.

**HOLD.** The moves marked `HOLD` in `site/moves.json` (ids that start with `hd-`) are adapted from "HOLD: Humanoid Omniskill Loco-manipulation Dataset", RAI Institute and Boston Dynamics, October 2026, https://github.com/rai-opensource/hold, licensed under the [Creative Commons Attribution 4.0 International licence](https://creativecommons.org/licenses/by/4.0/). Changes: cut into single moves, fitted to this project's skeleton, made to repeat where the name of a move says walk, jog, run or sprint, and renamed. The authors do not endorse this project. Keep this credit with every copy, also in a game that uses these moves. The readme in each download carries it.

**Microsoft Rocketbox.** The moves marked `Rocketbox` in `site/moves.json` and `site/clips.json` come from this library. Keep this notice with every copy:

```
MIT License

Copyright (c) 2020 Microsoft

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```

## Reading a body from a video or picture

`site/see/` holds MediaPipe Tasks Vision 1.5.0 (`vision.js`, `see.js`, `see.wasm`) and the models of the Pose Landmarker (`body.json` "full", `quick.json` "lite"), the Face Landmarker (`face.json`) and the Hand Landmarker (`hand.json`), each the model file as base64. Copyright The MediaPipe Authors, Apache License 2.0, full text in `site/see/LICENSE.txt`. Source: https://github.com/google-ai-edge/mediapipe. The notices of the libraries inside it are in `site/see/NOTICE.txt`, as Google ships them. The files are unchanged apart from their names, the base64 wrapping, usage reports that `vision.js` would send to Google once a minute and that are switched off (`flush()`), and a removed source map line.
