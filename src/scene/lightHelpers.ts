import * as THREE from "three";
import { RectAreaLightHelper } from "three/examples/jsm/helpers/RectAreaLightHelper.js";

type LightHelper = THREE.Object3D & { update?: () => void; dispose: () => void };

export function createLightHelper(light: THREE.Light): LightHelper {
  if (light instanceof THREE.RectAreaLight) {
    const helper = new RectAreaLightHelper(light);
    const panel = helper.children[0] as THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>;
    panel.material.side = THREE.DoubleSide;
    panel.material.transparent = true;
    panel.material.opacity = 0.18;
    panel.material.depthWrite = false;
    panel.material.toneMapped = false;
    return helper;
  }
  if (light instanceof THREE.DirectionalLight) return new THREE.DirectionalLightHelper(light, 0.65);
  if (light instanceof THREE.SpotLight) return new THREE.SpotLightHelper(light);
  if (light instanceof THREE.HemisphereLight) return new THREE.HemisphereLightHelper(light, 0.4);
  if (light instanceof THREE.PointLight) return new THREE.PointLightHelper(light, 0.22);

  const marker = new THREE.Mesh(
    new THREE.OctahedronGeometry(0.18),
    new THREE.MeshBasicMaterial({ color: light.color, wireframe: true, toneMapped: false }),
  );
  return Object.assign(marker, {
    update: () => { light.getWorldPosition(marker.position); marker.material.color.copy(light.color); },
    dispose: () => { marker.geometry.dispose(); marker.material.dispose(); },
  });
}

export function lightHelperOwner(object: THREE.Object3D): string | undefined {
  for (let current: THREE.Object3D | null = object; current; current = current.parent) {
    const owner = current.userData.stage3LightHelper;
    if (typeof owner === "string") return owner;
  }
}
