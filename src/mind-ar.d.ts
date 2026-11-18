declare module "mind-ar/dist/mindar-image-three.prod.js" {
  import type * as THREE from "three";

  export class MindARThree {
    constructor(options: { container: HTMLElement; imageTargetSrc: string });
    renderer: THREE.WebGLRenderer;
    scene: THREE.Scene;
    camera: THREE.Camera;
    addAnchor(index: number): { group: THREE.Group };
    start(): Promise<void>;
    stop(): Promise<void>;
  }
}
