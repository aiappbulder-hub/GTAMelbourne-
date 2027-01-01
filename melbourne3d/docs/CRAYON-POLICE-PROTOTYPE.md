# Crayon police character pilot — not a release

Trent asked to start with the police. This branch has an **unintegrated** officer-model experiment only. The player branch remains untouched. No story, dialogue, voices or existing actors changed.

- Source: [Crayon Humans](https://github.com/hyp3rclaw/crayon-humans), source revision 981ae1af7c30320dabbd6199372987884667cacc. Survivor male, ageing slider and grey hair, clean-shaven, navy shirt and cargo trousers, dark shoes.
- Preview: serve `melbourne3d/` over HTTP and open `police-prototype-preview.html`. It loads the current sergeant and the new model via the game's Three.js WebGL renderer. Preview-only police cap, vest/patch and belt are attached to the Crayon skeleton.
- `assets/ara/crayon-police-prototype.glb` is an exported LOD 3 mesh with no clips. 13,302 triangles, 256 joints, 925,488 bytes (vs current Low sergeant 35,754 triangles, 69 joints, 2,022,816 bytes). Six colour maps only; estimated decoded RGBA texture memory with mipmaps 2.83 MiB compared to 8.75 MiB for the old asset, not a full-game memory measurement. Removed normal/metallic/roughness maps, downscaled colours except the head, darkened shoes.
- Rendered dual-model comparison in the game's Three.js with no page errors. The model loads but the Low-detail trousers have visible small clipping holes. The existing outfit is cleaner. DO NOT ship yet.
- Existing Ara and Crayon skeletons differ: preserve story/game animations, lip sync, hand/prop attachments, masks and uniform attachment points by retargeting to the new rig before ever replacing `ara:sgt`. Generic police can be a lower-risk first integration. Compare moving poses and test the memory limit on Low after selecting a polished model. No actual gameplay or physical phone test has been performed.

Made with Crayon Humans by Crayon. Original art licensed [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/), with underlying MakeHuman/MPFB and cloth sources CC0. Changes described above. [Upstream credits and third-party notices](https://github.com/hyp3rclaw/crayon-humans/blob/981ae1af7c30320dabbd6199372987884667cacc/CREDITS.md). No Crayon mocap clips included in this export.
