import type * as THREE from "three";
import type { RenderSettings } from './renderQuality';
export function createDirectionalShadowFitter(three: typeof THREE, scene: THREE.Scene): {
  update(delta?: number, settings?: RenderSettings): void;
  dispose(): void;
};
