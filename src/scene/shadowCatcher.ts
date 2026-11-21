import * as THREE from "three";

export type ShadowCatcherSettings = ReturnType<typeof captureShadowCatcher>;

export function captureShadowCatcher(object: THREE.Object3D | undefined) {
  if (!(object instanceof THREE.Mesh) || !(object.material instanceof THREE.ShadowMaterial)) return undefined;
  return {
    visible: object.visible,
    position: object.position.toArray(),
    quaternion: object.quaternion.toArray(),
    scale: object.scale.toArray(),
    opacity: object.material.opacity,
    color: object.material.color.getHexString(),
    receiveShadow: object.receiveShadow,
  };
}

export function restoreShadowCatcher(object: THREE.Object3D | undefined, settings: ShadowCatcherSettings) {
  if (!(object instanceof THREE.Mesh) || !(object.material instanceof THREE.ShadowMaterial)) return;
  object.visible = settings?.visible ?? true;
  object.position.fromArray(settings?.position ?? [0, -0.012, 0]);
  if (settings) object.quaternion.fromArray(settings.quaternion);
  else object.rotation.set(-Math.PI / 2, 0, 0);
  object.scale.fromArray(settings?.scale ?? [1, 1, 1]);
  object.receiveShadow = settings?.receiveShadow ?? true;
  object.material.opacity = settings?.opacity ?? 0.18;
  object.material.color.set(`#${settings?.color ?? "000000"}`);
}
