import type * as THREE from 'three';
import type { FxSettings } from './fxTypes';
export function createFxRuntime(renderer: THREE.WebGLRenderer, scene: THREE.Scene, camera: THREE.Camera, onError?: (error: string) => void): {
  setSettings(settings: FxSettings): void;
  setSize(width: number, height: number): void;
  render(delta?: number): void;
  dispose(): void;
};
