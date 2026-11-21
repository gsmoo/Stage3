declare module "mind-ar/dist/mindar-image-three.prod.js" {
  import type * as THREE from "three";

  export class MindARThree {
    constructor(options: { container: HTMLElement; imageTargetSrc: string; uiLoading?: string; uiScanning?: string; uiError?: string });
    renderer: THREE.WebGLRenderer;
    scene: THREE.Scene;
    camera: THREE.Camera;
    addAnchor(index: number): { group: THREE.Group };
    start(): Promise<void>;
    stop(): Promise<void>;
  }
}

declare module "mind-ar/dist/mindar-image.prod.js" {
  export class Compiler {
    compileImageTargets(images: HTMLImageElement[], onProgress: (percent: number) => void): Promise<unknown>;
    exportData(): Uint8Array | ArrayBuffer;
  }
}
