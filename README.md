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
  prepared.update(clock.getDelta());
  renderer.render(scene, camera);
}
```
