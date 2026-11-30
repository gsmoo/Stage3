export const defaultRenderSettings = () => ({
  exposure: 1, toneMapping: 'aces', shadowResolution: 4096, shadowSoftness: 2,
  shadowNormalBias: .35, ambientOcclusion: true, aoIntensity: .65, aoRadius: .003,
});

export function visibleModelBounds(THREE, scene, bounds = new THREE.Box3()) {
  bounds.makeEmpty();
  const box = new THREE.Box3();
  scene.updateMatrixWorld(true);
  scene.traverseVisible(object => {
    if (!object.isMesh) return;
    for (let parent = object; parent; parent = parent.parent) {
      const d = parent.userData;
      if (d.stage3EditorMarker || d.stage3LightHelper || d.stage3SelectionHelper ||
          d.stage3HoverOutline || d.stage3HoverWireframe || parent.isTransformControlsRoot) return;
    }
    const materials = Array.isArray(object.material) ? object.material : [object.material];
    if (materials.every(m => !m || !m.visible || m.isShadowMaterial || (m.transparent && m.opacity === 0))) return;
    if (object.isSkinnedMesh || object.isInstancedMesh) {
      object.computeBoundingBox(); box.copy(object.boundingBox);
    } else {
      const geometry = object.geometry;
      if (!geometry) return;
      if (!geometry.boundingBox) geometry.computeBoundingBox();
      if (!geometry.boundingBox) return;
      box.copy(geometry.boundingBox);
    }
    box.applyMatrix4(object.matrixWorld);
    if (!box.isEmpty() && Number.isFinite(box.min.lengthSq() + box.max.lengthSq())) bounds.union(box);
  });
  return bounds;
}

export function applyRendererQuality(THREE, renderer, settings) {
  const modes = { aces: THREE.ACESFilmicToneMapping, agx: THREE.AgXToneMapping, neutral: THREE.NeutralToneMapping, linear: THREE.LinearToneMapping };
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = modes[settings.toneMapping] ?? THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = settings.exposure;
  if (renderer.shadowMap.type !== THREE.PCFShadowMap) {
    renderer.shadowMap.type = THREE.PCFShadowMap;
    renderer.shadowMap.needsUpdate = true;
  }
  renderer.shadowMap.enabled = true;
}

export function withContactOcclusion(fx, settings) {
  const active = fx.enabled ? fx.effects : [];
  if (!settings.ambientOcclusion || active.some(e => e.enabled && ['gtao','ssao','sao'].includes(e.kind)))
    return { enabled: fx.enabled, effects: active };
  return { enabled: true, effects: [{ id: '__stage3_contact_ao', kind: 'gtao', enabled: true,
    params: { radius: settings.aoRadius, autoRadius: true, thickness: 1, distanceExponent: 2,
      scale: 1, blendIntensity: settings.aoIntensity } }, ...active] };
}
