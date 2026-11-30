import * as THREE from "three";
import type { SceneNode } from "../types";

export type CreatedObjectDocument = { object: ReturnType<THREE.Object3D["toJSON"]>; locked: boolean };

const geometryFactories = {
  plane: () => new THREE.PlaneGeometry(),
  box: () => new THREE.BoxGeometry(),
  sphere: () => new THREE.SphereGeometry(0.5, 32, 20),
  cylinder: () => new THREE.CylinderGeometry(0.5, 0.5, 1, 32),
  capsule: () => new THREE.CapsuleGeometry(0.35, 0.7, 8, 16),
  circle: () => new THREE.CircleGeometry(0.6, 32),
  ground: () => new THREE.PlaneGeometry(10, 10),
};

export function createSceneObject(kind: string): THREE.Object3D | null {
  switch (kind) {
    case "shadow-catcher": {
      const mesh = new THREE.Mesh(new THREE.PlaneGeometry(40, 40),
        new THREE.ShadowMaterial({ color: "#000000", transparent: true, opacity: 0.18 }));
      mesh.position.set(0, -0.012, 0);
      mesh.rotation.x = -Math.PI / 2;
      mesh.receiveShadow = true;
      mesh.userData.runtimeKind = "shadowCatcher";
      return mesh;
    }
    case "empty": return new THREE.Object3D();
    case "group":
    case "anchor":
    case "xr-origin":
    case "xr-image": return new THREE.Group();
    case "camera-perspective": return new THREE.PerspectiveCamera(45, 1, 0.01, 1000);
    case "camera-orthographic": return new THREE.OrthographicCamera(-2, 2, 2, -2, 0.01, 1000);
    default: {
      if (!Object.prototype.hasOwnProperty.call(geometryFactories, kind)) return null;
      const geometry = geometryFactories[kind as keyof typeof geometryFactories]();
      const mesh = new THREE.Mesh(geometry, new THREE.MeshStandardMaterial({ color: "#b8beca", roughness: 0.55 }));
      mesh.castShadow = mesh.receiveShadow = true;
      if (kind === "ground") mesh.rotation.x = -Math.PI / 2;
      return mesh;
    }
  }
}

export function describeCreatedObject(object: THREE.Object3D): SceneNode {
  return {
    uuid: object.uuid,
    name: object.name,
    type: object.type,
    depth: 0,
    visible: object.visible,
    isMesh: object instanceof THREE.Mesh,
    isCamera: object instanceof THREE.Camera,
    isLight: false,
    runtimeKind: object.userData.runtimeKind,
  };
}

export function serializeCreatedObject(object: THREE.Object3D) {
  const snapshot = object.clone(false);
  snapshot.uuid = object.uuid;
  snapshot.updateMatrix();
  if (snapshot instanceof THREE.Mesh && snapshot.geometry instanceof THREE.CapsuleGeometry) {
    snapshot.geometry = new THREE.BufferGeometry().copy(snapshot.geometry);
  }
  return snapshot.toJSON();
}

export function captureCreatedObjects(objects: Map<string, THREE.Object3D>, locks: Record<string, boolean>): CreatedObjectDocument[] {
  return [...objects.values()].filter((object) => object.userData.stage3Created).map((object) => ({
    object: serializeCreatedObject(object),
    locked: Boolean(locks[object.uuid]),
  }));
}

export async function restoreCreatedObjects(entries: CreatedObjectDocument[]) {
  const loader = new THREE.ObjectLoader();
  return Promise.all(entries.map(async ({ object, locked }) => ({
    object: await loader.parseAsync(object),
    locked,
  })));
}
