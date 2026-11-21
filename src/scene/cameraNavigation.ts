import * as THREE from "three";

export type SceneCamera = THREE.PerspectiveCamera | THREE.OrthographicCamera;

export function cameraStateKey(camera: SceneCamera) {
  return [...camera.position.toArray(), ...camera.quaternion.toArray(), camera.zoom, camera.near, camera.far,
    camera instanceof THREE.PerspectiveCamera ? camera.fov : camera.top - camera.bottom].join(",");
}

export function readCameraPose(source: SceneCamera, viewport: SceneCamera) {
  source.getWorldPosition(viewport.position);
  source.getWorldQuaternion(viewport.quaternion);
  viewport.zoom = source.zoom;
  viewport.near = source.near;
  viewport.far = source.far;
  if (source instanceof THREE.PerspectiveCamera && viewport instanceof THREE.PerspectiveCamera) viewport.fov = source.fov;
  viewport.updateProjectionMatrix();
}

export function writeCameraPose(viewport: SceneCamera, source: SceneCamera) {
  viewport.getWorldPosition(source.position);
  viewport.getWorldQuaternion(source.quaternion);
  if (source.parent) {
    source.parent.worldToLocal(source.position);
    const parentRotation = source.parent.getWorldQuaternion(new THREE.Quaternion());
    source.quaternion.premultiply(parentRotation.invert());
  }
  source.zoom = viewport.zoom;
  source.updateProjectionMatrix();
  source.updateMatrixWorld(true);
}
