import type { Object3D } from "three";

export type TransformMode = "translate" | "rotate" | "scale";

export type SceneNode = {
  uuid: string;
  parentUuid?: string;
  assetId?: string;
  assetName?: string;
  name: string;
  displayName?: string;
  type: string;
  depth: number;
  visible: boolean;
  isMesh: boolean;
  isCamera: boolean;
  isLight: boolean;
  isMaterialPart?: boolean;
  runtimeKind?: "shadowCatcher";
};

export type UploadedAsset = {
  id: string;
  file: File;
  url: string;
  name: string;
};

export type ProjectWorkspace = {
  rootName: string | null;
  rootPath: string | null;
  sceneName: string | null;
  ready: boolean;
};

export type LightConfig = {
  id: string;
  type: "ambient" | "directional" | "point" | "spot" | "rect" | "hemisphere";
  name: string;
  color: string;
  intensity: number;
  position: [number, number, number];
  rotation?: [number, number, number];
  target?: [number, number, number];
  width?: number;
  height?: number;
  visible: boolean;
  castShadow: boolean;
};

export type AnimationState = {
  clips: string[];
  activeClip: string | null;
  playing: boolean;
  autoplay: boolean;
  loop: boolean;
  speed: number;
  duration: number;
  time: number;
};

export type ExportPreferences = {
  sceneScriptPath: string;
  publicAssetsFolder: string;
  runtimeBaseUrl: string;
};

export type XrMode = "vr" | "ar-surface" | "image-target";

export type XrSettings = {
  mode: XrMode;
  imageTarget: UploadedAsset | null;
  activeImageTargetId?: string;
  imageScale: number;
};

export type XrPreviewState = {
  active: boolean;
  status: "idle" | "starting" | "active" | "error";
  error: string | null;
};

export type ModelUpdateSnapshot = {
  objects: Array<{
    name: string;
    path: string;
    sourceName: string;
    sourcePath: string;
    type: string;
    locked: boolean;
    visible: boolean;
    position: [number, number, number];
    rotation: [number, number, number];
    scale: [number, number, number];
    castShadow: boolean;
    receiveShadow: boolean;
  }>;
  materials: Array<{
    name: string;
    meshName: string;
    meshPath: string;
    index: number;
    color: string;
    roughness: number;
    metalness: number;
    emissive: string;
    emissiveIntensity: number;
    normalScale: [number, number];
    opacity: number;
    transparent: boolean;
    envMapIntensity: number;
    wireframe: boolean;
    depthOffset?: number;
    textureSlots?: unknown;
    uvTiling?: [number, number];
  }>;
  animation: {
    activeClip: string | null;
    autoplay: boolean;
    loop: boolean;
    speed: number;
  };
};

export type MaterialEffectConfig = {
  video: {
    enabled: boolean;
    url: string;
    name: string;
    muted: boolean;
    loop: boolean;
  };
  panner: {
    enabled: boolean;
    speedU: number;
    speedV: number;
  };
  pulse: {
    enabled: boolean;
    color: string;
    intensity: number;
    speed: number;
  };
};

export type SavedMaterialEffect = {
  sourcePath: string;
  config: MaterialEffectConfig;
};

export type HoverInteractionTag = {
  id: string;
  name: string;
  trigger: "hover" | "click";
  objectUuids: string[];
  materialTargets?: Record<string, string[]>;
  effects: {
    pulse: { enabled: boolean; color: string; intensity: number; speed: number };
    lighting: { enabled: boolean; color: string; intensity: number };
    scale: { enabled: boolean; amount: number };
    outline: { enabled: boolean; color: string; thickness: number; style: "solid" | "dashed" };
    wireframe: { enabled: boolean; color: string; thickness: number; style: "solid" | "dashed" };
  };
};

export type ObjectRegistry = Map<string, Object3D>;
