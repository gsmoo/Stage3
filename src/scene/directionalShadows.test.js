import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { createDirectionalShadowFitter } from './directionalShadows.js';

test('directional shadows cover large, offset scenes, including behind the light marker', () => {
  const scene = new THREE.Scene();
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(200, 80, 150), new THREE.MeshStandardMaterial());
  mesh.position.set(120, 40, -60); mesh.castShadow = mesh.receiveShadow = true;
  scene.add(mesh);
  const light = new THREE.DirectionalLight(); light.castShadow = true;
  light.position.set(2, 3, 1); scene.add(light, light.target);
  const fitter = createDirectionalShadowFitter(THREE, scene);
  const position = light.position.clone();
  const target = light.target.position.clone();
  function checkCoverage() {
    fitter.update();
    assert.ok(light.shadow.camera.near > 0);
    // The renderer calls this again; it must retain the fitted virtual camera.
    light.shadow.updateMatrices(light);
    const bounds = new THREE.Box3().setFromObject(mesh);
    for (let i = 0; i < 8; i++) {
      const point = new THREE.Vector3(i & 1 ? bounds.max.x : bounds.min.x,
        i & 2 ? bounds.max.y : bounds.min.y, i & 4 ? bounds.max.z : bounds.min.z).project(light.shadow.camera);
      assert.ok(Math.abs(point.x) < 1 && Math.abs(point.y) < 1 && Math.abs(point.z) < 1);
    }
  }
  checkCoverage();
  assert.ok(light.position.equals(position) && light.target.position.equals(target));
  const width = light.shadow.camera.right - light.shadow.camera.left;
  const catcher = new THREE.Mesh(new THREE.PlaneGeometry(100000, 100000), new THREE.ShadowMaterial());
  catcher.receiveShadow = true; scene.add(catcher);
  const helper = new THREE.Mesh(new THREE.BoxGeometry(100000, 100000, 100000));
  helper.castShadow = true; helper.userData.stage3EditorMarker = 'helper'; scene.add(helper);
  checkCoverage();
  assert.equal(light.shadow.camera.right - light.shadow.camera.left, width);
  mesh.position.x += 400; light.position.set(-3, 8, -2);
  checkCoverage();
  mesh.visible = false;
  assert.doesNotThrow(() => fitter.update());
  mesh.visible = true;
  fitter.update(Infinity, {shadowResolution:2048,shadowNormalBias:.3,shadowSoftness:3});
  assert.equal(light.shadow.mapSize.x,2048);
  assert.equal(light.shadow.radius,3);
  assert.ok(light.shadow.normalBias>0);
  const originalPosition=light.position.clone();
  fitter.dispose();
  light.shadow.updateMatrices(light);
  assert.ok(light.shadow.camera.position.distanceTo(originalPosition)<1e-6);
});
