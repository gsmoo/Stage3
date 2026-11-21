import * as THREE from "three";
import { clone } from "three/examples/jsm/utils/SkeletonUtils.js";
import type { ObjectRegistry } from "../types";
import { resolveImageTargetContent, type ImageTargetData } from "./imageTargets";

export const imagePreviewClips = new WeakMap<THREE.Object3D, THREE.AnimationClip[]>();

export function buildImageTargetPreview(target: THREE.Object3D, data: ImageTargetData, objects: ObjectRegistry) {
  const group = new THREE.Group();
  group.scale.setScalar(data.scale);
  const wanted = new Set<THREE.Object3D>();
  const roots = new Set<THREE.Object3D>();
  const mixers: THREE.AnimationMixer[] = [];
  for (const assigned of resolveImageTargetContent(data, objects)) {
    assigned.traverseVisible((object) => {
      if (object instanceof THREE.Mesh && !object.userData.stage3EditorMarker
        && !object.userData.stage3SelectionHelper && !object.userData.stage3HoverOutline && !object.userData.stage3HoverWireframe) wanted.add(object);
    });
    let root = assigned;
    const assetId = assigned.userData.glbStudioAssetId;
    while (typeof assetId === "string" && root.parent?.userData.glbStudioAssetId === assetId) root = root.parent;
    roots.add(root);
  }
  target.updateWorldMatrix(true, false);
  const toTarget = target.matrixWorld.clone().invert();
  for (const root of roots) {
    root.updateWorldMatrix(true, false);
    const copy = clone(root);
    const originals: THREE.Object3D[] = [];
    root.traverse((object) => originals.push(object));
    let i = 0;
    copy.traverse((object) => {
      const original = originals[i++];
      if (object instanceof THREE.Camera || object instanceof THREE.Light || object instanceof THREE.Line || object instanceof THREE.Points) {
        object.visible = false;
      } else if (object instanceof THREE.Mesh && !wanted.has(original)) {
        // Keep descendants and bones available to the skeleton and the animation mixer.
        object.layers.disableAll();
      }
    });
    const placement = new THREE.Group();
    placement.matrixAutoUpdate = false;
    placement.matrix.multiplyMatrices(toTarget, root.matrixWorld);
    copy.position.set(0, 0, 0);
    copy.quaternion.identity();
    copy.scale.setScalar(1);
    copy.updateMatrix();
    placement.add(copy);
    group.add(placement);
    const clips = imagePreviewClips.get(root);
    if (clips?.length) {
      copy.animations = clips;
      const mixer = new THREE.AnimationMixer(copy);
      mixers.push(mixer);
    }
  }
  return { group, mixers };
}
