import { visibleModelBounds, defaultRenderSettings } from './renderQuality.js';

// Fit a virtual shadow camera, without moving the artist's directional light.
export function createDirectionalShadowFitter(THREE, scene) {
  const bounds = new THREE.Box3(), lightBounds = new THREE.Box3();
  const corner = new THREE.Vector3(), center = new THREE.Vector3(), size = new THREE.Vector3();
  const source = new THREE.Vector3(), destination = new THREE.Vector3();
  const fitted = new Map();
  let elapsed = Infinity;
  let lights = [];
  function restore(light, entry) {
    if (light.shadow.updateMatrices === entry.wrapper) light.shadow.updateMatrices = entry.original;
    fitted.delete(light);
  }
  function update(delta = Infinity, settings = defaultRenderSettings()) {
    elapsed += delta;
    const refreshBounds = elapsed >= .2;
    if (refreshBounds) {
      elapsed = 0;
      lights = [];
      visibleModelBounds(THREE, scene, bounds);
      scene.traverseVisible(o => { if (o.isDirectionalLight && o.castShadow) lights.push(o); });
    }
    for (const [light, entry] of fitted) if (!lights.includes(light) || bounds.isEmpty()) restore(light, entry);
    if (bounds.isEmpty()) return;
    bounds.getCenter(center); bounds.getSize(size);
    const radius = Math.max(size.length() * .5, .01);
    const margin = Math.max(radius * .04, .001);
    for (const light of lights) {
      light.updateWorldMatrix(true,false); light.target.updateWorldMatrix(true,false);
      light.getWorldPosition(source); light.target.getWorldPosition(destination);
      const direction = destination.sub(source);
      if (direction.lengthSq() < 1e-12) direction.set(0,-1,0);
      direction.normalize();
      let entry = fitted.get(light);
      if (!entry) {
        const proxy = new THREE.Object3D(); proxy.target = new THREE.Object3D();
        const original = light.shadow.updateMatrices;
        const wrapper = function() { original.call(this, proxy); };
        entry = { proxy, original, wrapper, direction: new THREE.Vector3() }; fitted.set(light,entry);
        light.shadow.updateMatrices = wrapper;
      }
      if (!refreshBounds && entry.direction.distanceToSquared(direction) < 1e-16) continue;
      entry.direction.copy(direction);
      entry.proxy.position.copy(center).addScaledVector(direction,-radius-margin*2);
      entry.proxy.target.position.copy(center);
      entry.proxy.updateMatrixWorld(true); entry.proxy.target.updateMatrixWorld(true);
      const shadow = light.shadow;
      const resolution = [1024,2048,4096].includes(settings.shadowResolution) ? settings.shadowResolution : 4096;
      if (shadow.mapSize.x !== resolution || shadow.mapSize.y !== resolution) {
        shadow.mapSize.set(resolution,resolution);
        shadow.map?.dispose(); shadow.map = null;
      }
      shadow.updateMatrices(light);
      lightBounds.makeEmpty();
      for (let i=0;i<8;i++) {
        corner.set(i&1?bounds.max.x:bounds.min.x,i&2?bounds.max.y:bounds.min.y,i&4?bounds.max.z:bounds.min.z);
        lightBounds.expandByPoint(corner.applyMatrix4(shadow.camera.matrixWorldInverse));
      }
      const width = lightBounds.max.x-lightBounds.min.x+2*margin;
      const height = lightBounds.max.y-lightBounds.min.y+2*margin;
      const tx = width/resolution, ty = height/resolution;
      const cx = Math.round((lightBounds.min.x+lightBounds.max.x)*.5/tx)*tx;
      const cy = Math.round((lightBounds.min.y+lightBounds.max.y)*.5/ty)*ty;
      const camera = shadow.camera;
      camera.left=cx-width*.5; camera.right=cx+width*.5;
      camera.bottom=cy-height*.5; camera.top=cy+height*.5;
      camera.near=Math.max(.0001,-lightBounds.max.z-margin);
      camera.far=Math.max(camera.near+.01,-lightBounds.min.z+margin);
      const texelSize = Math.max(tx, ty);
      const filterFootprint = Math.max(1, settings.shadowSoftness);
      // Keep the depth tolerance proportional to the sampled shadow texels.
      // A fixed normalized bias is too small on oblique walls with wide PCF.
      shadow.bias = -Math.min(.003, .5 * texelSize * filterFootprint / (camera.far - camera.near));
      shadow.normalBias = texelSize * filterFootprint * settings.shadowNormalBias;
      shadow.radius=settings.shadowSoftness;
      camera.updateProjectionMatrix(); shadow.updateMatrices(light); shadow.needsUpdate=true;
    }
  }
  function dispose() { for (const [light,entry] of fitted) restore(light,entry); }
  return { update, dispose };
}
