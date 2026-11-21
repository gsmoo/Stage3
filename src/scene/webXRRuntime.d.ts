import type { Intersection, Object3D, Raycaster, Scene, WebGLRenderer } from "three";

export function createWebXRRuntime(three: typeof import("three"), renderer: WebGLRenderer, callbacks: {
  scene?: Scene;
  pick?: (ray: Raycaster) => Intersection | undefined;
  onHover?: (hits: Object3D[]) => void;
  onSelect?: (ray: Raycaster) => void;
  onEnd?: () => void;
}): {
  start: (mode?: "immersive-vr" | "immersive-ar", origin?: Object3D) => Promise<void>;
  stop: () => Promise<void>;
  update: (frame?: XRFrame) => void;
  dispose: () => void;
  isPresenting: () => boolean;
};
