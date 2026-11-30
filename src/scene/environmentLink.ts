import * as THREE from "three";
import type { LightConfig } from "../types";

export function rotateDirectionalWithEnvironment(light: LightConfig, delta: number): LightConfig {
  if (light.type !== "directional") return light;
  const axis = new THREE.Vector3(0, 1, 0);
  const position = new THREE.Vector3().fromArray(light.position).applyAxisAngle(axis, delta);
  const target = new THREE.Vector3().fromArray(light.target ?? [0, 0, 0]).applyAxisAngle(axis, delta);
  const rotation = new THREE.Euler().setFromRotationMatrix(new THREE.Matrix4().lookAt(position, target, axis));
  return { ...light, position: position.toArray(), target: target.toArray(), rotation: [rotation.x, rotation.y, rotation.z] };
}

export function directionalYawDelta(before: LightConfig, after: LightConfig): number {
  const a = new THREE.Vector3().fromArray(before.position).sub(new THREE.Vector3().fromArray(before.target ?? [0, 0, 0]));
  const b = new THREE.Vector3().fromArray(after.position).sub(new THREE.Vector3().fromArray(after.target ?? [0, 0, 0]));
  if (Math.hypot(a.x, a.z) < 1e-6 || Math.hypot(b.x, b.z) < 1e-6) return 0;
  const angle = Math.atan2(b.x, b.z) - Math.atan2(a.x, a.z);
  return Math.atan2(Math.sin(angle), Math.cos(angle));
}
