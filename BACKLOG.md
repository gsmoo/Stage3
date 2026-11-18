# Stage3 Backlog

## Multi-runtime export

- Define a runtime-agnostic scene document as the canonical Stage3 output: assets, logical objects, transforms, materials, lights, cameras, HDRI, animation, and editor metadata.
- Keep the existing Three.js exporter and offer script format selection:
  - TypeScript: `createPreparedScene.ts`
  - JavaScript: `createPreparedScene.js`
- Add a Babylon.js exporter with the equivalent runtime setup:
  - Load GLB assets through `SceneLoader.ImportMeshAsync` or `SceneLoader.ImportAssetContainerAsync`.
  - Recreate Stage3 light, HDRI/background, camera, material, texture, video, and animation settings.
  - Export a reusable Babylon scene module alongside the selected asset files.
- Let export preferences choose the target runtime, output script format, module path, and public assets folder.

## Collaboration

- Shared projects with roles and permissions.
- Asset publishing, scene version history, comments, and review states.
- Object locking and presence before adding real-time multi-user transforms.
