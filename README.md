# Stage3

Stage3 is a local visual editor for preparing and exporting Three.js scenes.

## Current MVP

- Import multiple `.glb` / `.gltf` files by button or drag and drop.
- Organize a scene hierarchy, lights, cameras and a shadow catcher.
- Edit transforms, materials, PBR textures, HDRI environments and animation clips.
- Create interactive hover tags, texture panning, video materials and pulses.
- Export scene code and selected assets into an existing Three.js project.
- Preview VR, AR Surface and Image Target setups experimentally.

## Run

```bash
npm install
npm run dev
```

For the native macOS application during development:

```bash
npm run tauri:dev
```

## Export Usage

Choose a project root in Stage3, configure export paths in Preferences, then use Export to write the generated scene script and assets into that project.

```js
import { createPreparedScene } from "./exported-scene/createPreparedScene.js";

const prepared = await createPreparedScene({
  scene,
  renderer,
  camera,
  baseUrl: "./exported-scene/",
});

function animate() {
  requestAnimationFrame(animate);
  const delta = clock.getDelta();
  prepared.update(delta);
  prepared.render(delta);
}
```

Call `prepared.resize(width, height)` after resizing the renderer. The exported
`render` method applies the FX stack; rendering directly with `renderer.render`
bypasses it. `prepared.setFx(settings)` updates effects and
`prepared.setEnvironmentRotation(radians)` rotates the environment and linked sun.

## HDRI and directional light

Under Lighting > Environment, enable **Rotate with directional light** and choose
a directional light. Changing HDRI rotation rotates that light around the world Y
axis while preserving its initial offset. Changing the linked light's direction
also updates the environment yaw. Unlinking leaves both at their current rotation.
The assignment is saved with the scene and participates in undo/redo.

## Lighting quality

Lighting > Rendering controls exposure, ACES/AgX/Neutral color response, directional
shadow resolution/softness, scale-aware shadow offset and contact shading (GTAO).
The default quality uses 4096 px sun shadows, scene-relative AO and multisampled
offscreen rendering. The sun's shadow camera is fitted independently of its editor
marker, with positive depth limits. Moving that marker inside a large city does
not truncate shadows. Editor helpers do not enlarge the fitted area.

**Apply balanced lighting** switches to HDRI + one sun and disables additional
lights and custom FX without deleting them. Undo restores the setup. Saved scenes
keep their existing intensities until this button is used. Rendering settings are
saved and exported; `prepared.setRenderSettings(patch)` adjusts them at runtime.
AO is not duplicated when an AO effect is already enabled in the FX stack.

## FX stack

The FX tab provides 46 configurable effects from the installed Three.js examples:
bloom, Bokeh depth of field, film, glitch, afterimage, dots, halftone, outlines,
SSAO/SAO/GTAO, screen-space reflections, SMAA/SSAA/TAA/FXAA, pixelated rendering,
camera transitions, LUT grading, image/panorama overlays and color/lens shaders.
Enable, reorder, reset or remove effects individually. Render styles (SSAA, TAA,
pixelation and camera transition) share one active scene-rendering mode.

LUT grading accepts `.cube` and `.3dl`; image overlays accept uploaded images.
Files are embedded in scene documents and exports. Outlines require adding an
object selection; transitions require a second camera. All FX start disabled in
new/older scenes. The final output pass handles color conversion automatically.
Infrastructure passes such as masks, render buffers and save/copy operations are
not exposed as visual filters. Immersive VR bypasses FX to retain stereo rendering;
the separate MindAR image-target preview also uses its own renderer without FX.

Checks: `node tests/check-editor.mjs`, `node --test src/scene/directionalShadows.test.js`
and `npm run build`. For WebGL smoke tests, run the dev server and open
`/tests/fx-smoke.html` after the editor-state check generates its export fixture.
