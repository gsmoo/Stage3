import { create } from "zustand";
import * as THREE from "three";
import type { AnimationState, ExportPreferences, HoverInteractionTag, LightConfig, MaterialEffectConfig, ModelUpdateSnapshot, ObjectRegistry, ProjectWorkspace, SavedMaterialEffect, SceneNode, TransformMode, UploadedAsset, XrPreviewState, XrSettings } from "../types";

type ObjectSnapshot = {
  uuid: string;
  name: string;
  visible: boolean;
  position: [number, number, number];
  rotation: [number, number, number];
  scale: [number, number, number];
  castShadow: boolean;
  receiveShadow: boolean;
  material: {
    color: string;
    roughness: number;
    metalness: number;
    opacity: number;
    transparent: boolean;
    envMapIntensity: number;
    wireframe: boolean;
  } | null;
};

type SceneSnapshot = {
  objects: ObjectSnapshot[];
  lights: LightConfig[];
  environmentPreset: SceneStore["environmentPreset"];
  environmentEnabled: boolean;
  backgroundEnabled: boolean;
  environmentIntensity: number;
  backgroundIntensity: number;
  environmentRotation: number;
};

type SceneStore = {
  model: UploadedAsset | null;
  models: UploadedAsset[];
  project: ProjectWorkspace;
  hdri: UploadedAsset | null;
  nodes: SceneNode[];
  objects: ObjectRegistry;
  selectedUuid: string | null;
  previewMode: boolean;
  viewportCamera: THREE.PerspectiveCamera | THREE.OrthographicCamera | null;
  xrSettings: XrSettings;
  xrPreview: XrPreviewState;
  xrPreviewStopper: (() => Promise<void> | void) | null;
  hoveredInteractionTagIds: string[];
  lockedObjects: Record<string, boolean>;
  transformMode: TransformMode;
  transformSpace: "world" | "local";
  helpers: {
    grid: boolean;
    axes: boolean;
    lights: boolean;
    bounds: boolean;
  };
  environmentPreset: "studio" | "city" | "warehouse" | "sunset" | "forest" | "apartment";
  environmentEnabled: boolean;
  backgroundEnabled: boolean;
  environmentIntensity: number;
  backgroundIntensity: number;
  environmentRotation: number;
  sceneCameras: Array<{ uuid: string; name: string }>;
  activeViewportView: string;
  lights: LightConfig[];
  materialEffects: Record<string, MaterialEffectConfig>;
  interactionTags: HoverInteractionTag[];
  animation: AnimationState;
  exportPreferences: ExportPreferences;
  modelUpdateSnapshot: ModelUpdateSnapshot | null;
  modelRestoreSnapshots: Record<string, ModelUpdateSnapshot>;
  pendingMaterialEffects: Record<string, SavedMaterialEffect[]>;
  history: {
    past: SceneSnapshot[];
    future: SceneSnapshot[];
    version: number;
  };
  setModel: (asset: UploadedAsset | null) => void;
  updateModel: (asset: UploadedAsset) => void;
  openSavedScene: (payload: { models: UploadedAsset[]; hdri: UploadedAsset | null; lights: LightConfig[]; environmentPreset: SceneStore["environmentPreset"]; environmentEnabled: boolean; backgroundEnabled: boolean; environmentIntensity: number; backgroundIntensity: number; environmentRotation: number; project?: ProjectWorkspace; helpers?: SceneStore["helpers"]; transformMode?: TransformMode; transformSpace?: "world" | "local"; activeViewportView?: string; animation?: AnimationState; exportPreferences?: ExportPreferences; xrSettings?: XrSettings; modelRestoreSnapshots?: Record<string, ModelUpdateSnapshot>; pendingMaterialEffects?: Record<string, SavedMaterialEffect[]>; interactionTags?: HoverInteractionTag[] }) => void;
  clearModelUpdateSnapshot: () => void;
  setHdri: (asset: UploadedAsset | null) => void;
  setSceneObjects: (assetId: string, nodes: SceneNode[], objects: ObjectRegistry) => void;
  setProjectWorkspace: (project: ProjectWorkspace) => void;
  registerRuntimeObject: (node: SceneNode, object: THREE.Object3D) => void;
  unregisterRuntimeObject: (uuid: string) => void;
  deleteObject: (uuid: string) => void;
  selectObject: (uuid: string | null) => void;
  setPreviewMode: (enabled: boolean) => void;
  setViewportCamera: (camera: SceneStore["viewportCamera"]) => void;
  updateXrSettings: (patch: Partial<XrSettings>) => void;
  setXrPreview: (patch: Partial<XrPreviewState>) => void;
  setXrPreviewStopper: (stopper: SceneStore["xrPreviewStopper"]) => void;
  setHoveredInteractionTagIds: (ids: string[]) => void;
  toggleObjectLock: (uuid: string) => void;
  renameObject: (uuid: string, name: string) => void;
  setTransformMode: (mode: TransformMode) => void;
  setTransformSpace: (space: "world" | "local") => void;
  toggleHelper: (key: keyof SceneStore["helpers"]) => void;
  setEnvironmentPreset: (preset: SceneStore["environmentPreset"]) => void;
  setEnvironmentEnabled: (enabled: boolean) => void;
  setBackgroundEnabled: (enabled: boolean) => void;
  setEnvironmentIntensity: (intensity: number) => void;
  setBackgroundIntensity: (intensity: number) => void;
  setEnvironmentRotation: (rotation: number) => void;
  setSceneCameras: (cameras: Array<{ uuid: string; name: string }>) => void;
  setActiveViewportView: (view: string) => void;
  addLight: (type: LightConfig["type"]) => void;
  updateLight: (id: string, patch: Partial<LightConfig>) => void;
  removeLight: (id: string) => void;
  updateMaterialEffect: (uuid: string, patch: Partial<MaterialEffectConfig>) => void;
  createHoverInteractionTag: () => void;
  updateInteractionTag: (id: string, patch: Partial<HoverInteractionTag>) => void;
  deleteInteractionTag: (id: string) => void;
  assignObjectToInteractionTag: (id: string, uuid: string) => void;
  removeObjectFromInteractionTag: (id: string, uuid: string) => void;
  updateExportPreferences: (patch: Partial<ExportPreferences>) => void;
  setAnimationClips: (clips: string[]) => void;
  setActiveClip: (clip: string | null, duration?: number, time?: number) => void;
  setAnimationPlaying: (playing: boolean) => void;
  setAnimationLoop: (loop: boolean) => void;
  setAnimationSpeed: (speed: number) => void;
  setAnimationTime: (time: number) => void;
  commitHistory: () => void;
  undo: () => void;
  redo: () => void;
};

const HISTORY_LIMIT = 30;

const makeLight = (type: LightConfig["type"], index: number): LightConfig => ({
  id: `${type}-${crypto.randomUUID()}`,
  type,
  name: `${type.charAt(0).toUpperCase()}${type.slice(1)} light ${index}`,
  color: type === "hemisphere" ? "#dce8ff" : "#ffffff",
  intensity: type === "ambient" ? 0.45 : 1.4,
  position: type === "ambient" || type === "hemisphere" ? [0, 0, 0] : [3, 4, 3],
  rotation: [0, 0, 0],
  target: [0, 0, 0],
  width: type === "rect" ? 2 : undefined,
  height: type === "rect" ? 2 : undefined,
  visible: true,
  castShadow: type === "directional" || type === "spot",
});

export const useSceneStore = create<SceneStore>((set, get) => ({
  model: null,
  models: [],
  project: { rootName: null, rootPath: null, sceneName: null, ready: false },
  hdri: null,
  nodes: [],
  objects: new Map(),
  selectedUuid: null,
  previewMode: false,
  viewportCamera: null,
  xrSettings: { mode: "vr", imageTarget: null, imageScale: 0.2 },
  xrPreview: { active: false, status: "idle", error: null },
  xrPreviewStopper: null,
  hoveredInteractionTagIds: [],
  lockedObjects: {},
  transformMode: "translate",
  transformSpace: "world",
  helpers: {
    grid: true,
    axes: false,
    lights: true,
    bounds: true,
  },
  environmentPreset: "studio",
  environmentEnabled: true,
  backgroundEnabled: true,
  environmentIntensity: 1,
  backgroundIntensity: 1,
  environmentRotation: 0,
  sceneCameras: [],
  activeViewportView: "perspective",
  lights: [
    {
      id: "ambient-default",
      type: "ambient",
      name: "Ambient fill",
      color: "#ffffff",
      intensity: 0.35,
      position: [0, 0, 0],
      rotation: [0, 0, 0],
      target: [0, 0, 0],
      visible: true,
      castShadow: false,
    },
    {
      id: "directional-default",
      type: "directional",
      name: "Directional light",
      color: "#ffffff",
      intensity: 2.2,
      position: [4, 6, 3],
      rotation: [0, 0, 0],
      target: [0, 0, 0],
      visible: true,
      castShadow: true,
    },
  ],
  materialEffects: {},
  interactionTags: [],
  exportPreferences: {
    sceneScriptPath: "src/scenes/preparedScene.ts",
    publicAssetsFolder: "public/assets/prepared-scene",
    runtimeBaseUrl: "/assets/prepared-scene/",
  },
  modelUpdateSnapshot: null,
  modelRestoreSnapshots: {},
  pendingMaterialEffects: {},
  animation: {
    clips: [],
    activeClip: null,
    playing: false,
    loop: true,
    speed: 1,
    duration: 0,
    time: 0,
  },
  history: {
    past: [],
    future: [],
    version: 0,
  },
  setModel: (asset) =>
    set((state) => {
      if (!asset) return { model: null, models: [] };
      return {
        model: asset,
        models: [...state.models, asset],
        modelUpdateSnapshot: null,
      };
    }),
  updateModel: (asset) =>
    set((state) => {
      const selectedAssetId = state.selectedUuid ? state.objects.get(state.selectedUuid)?.userData.glbStudioAssetId : null;
      const targetId = typeof selectedAssetId === "string" ? selectedAssetId : state.model?.id;
      const target = state.models.find((model) => model.id === targetId);
      if (!target) return state;
      const replacement = { ...asset, id: target.id };
      const modelRestoreSnapshots = { ...state.modelRestoreSnapshots };
      delete modelRestoreSnapshots[target.id];
      return {
        model: replacement,
        models: state.models.map((model) => (model.id === target.id ? replacement : model)),
        modelUpdateSnapshot: captureModelUpdateSnapshot(state, target.id),
        modelRestoreSnapshots,
        selectedUuid: null,
      };
    }),
  openSavedScene: (payload) =>
    set((state) => {
      const runtimeNodes = state.nodes.filter((node) => isRuntimeNode(node));
      const runtimeObjects = new Map<string, THREE.Object3D>();
      runtimeNodes.forEach((node) => {
        const object = state.objects.get(node.uuid);
        if (object) runtimeObjects.set(node.uuid, object);
      });
      return {
        model: payload.models[payload.models.length - 1] ?? null,
        models: payload.models,
        hdri: payload.hdri,
        lights: payload.lights,
        environmentPreset: payload.environmentPreset,
        environmentEnabled: payload.environmentEnabled,
        backgroundEnabled: payload.backgroundEnabled,
        environmentIntensity: payload.environmentIntensity,
        backgroundIntensity: payload.backgroundIntensity,
        environmentRotation: payload.environmentRotation,
        nodes: runtimeNodes,
        objects: runtimeObjects,
        selectedUuid: null,
        lockedObjects: {},
        modelUpdateSnapshot: null,
        modelRestoreSnapshots: payload.modelRestoreSnapshots ?? {},
        pendingMaterialEffects: payload.pendingMaterialEffects ?? {},
        materialEffects: {},
        interactionTags: payload.interactionTags ?? [],
        project: payload.project ?? state.project,
        helpers: payload.helpers ?? state.helpers,
        transformMode: payload.transformMode ?? state.transformMode,
        transformSpace: payload.transformSpace ?? state.transformSpace,
        activeViewportView: payload.activeViewportView ?? "perspective",
        animation: payload.animation ?? state.animation,
        exportPreferences: payload.exportPreferences ?? state.exportPreferences,
        xrSettings: payload.xrSettings ?? state.xrSettings,
        xrPreview: { active: false, status: "idle", error: null },
        xrPreviewStopper: null,
      };
    }),
  clearModelUpdateSnapshot: () => set({ modelUpdateSnapshot: null }),
  setHdri: (asset) => set({ hdri: asset }),
  setSceneObjects: (assetId, nodes, objects) =>
    set((state) => {
      const runtimeNodes = state.nodes.filter((node) => isRuntimeNode(node));
      const retainedEntries = Array.from(state.objects.entries()).filter(([, object]) => object.userData.glbStudioAssetId !== assetId);
      const nextObjects = new Map<string, THREE.Object3D>(retainedEntries);
      objects.forEach((object, uuid) => nextObjects.set(uuid, object));
      const lockedObjects: Record<string, boolean> = {};
      runtimeNodes.forEach((node) => {
        const object = state.objects.get(node.uuid);
        if (object) nextObjects.set(node.uuid, object);
        if (state.lockedObjects[node.uuid]) lockedObjects[node.uuid] = true;
      });
      nextObjects.forEach((object, uuid) => {
        if (object.userData.glbStudioLocked) lockedObjects[uuid] = true;
      });
      const retainedNodes = state.nodes.filter((node) => {
        if (isRuntimeNode(node)) return false;
        return state.objects.get(node.uuid)?.userData.glbStudioAssetId !== assetId;
      });
      const sceneNodes = [...retainedNodes, ...nodes, ...sortSceneNodes(runtimeNodes)];
      const materialEffects = { ...state.materialEffects };
      const pendingEffects = state.pendingMaterialEffects[assetId] ?? [];
      pendingEffects.forEach((effect) => {
        const object = Array.from(objects.values()).find((candidate) => candidate.userData.glbStudioSourcePath === effect.sourcePath);
        if (object) materialEffects[object.uuid] = effect.config;
      });
      const pendingMaterialEffects = { ...state.pendingMaterialEffects };
      delete pendingMaterialEffects[assetId];
      const modelRestoreSnapshots = { ...state.modelRestoreSnapshots };
      delete modelRestoreSnapshots[assetId];
      return {
        nodes: sceneNodes,
        objects: nextObjects,
        lockedObjects,
        materialEffects,
        pendingMaterialEffects,
        modelRestoreSnapshots,
        sceneCameras: sceneNodes.filter((node) => node.isCamera).map((node) => ({ uuid: node.uuid, name: node.name || node.type })),
      };
    }),
  setProjectWorkspace: (project) => set({ project }),
  registerRuntimeObject: (node, object) =>
    set((state) => {
      const nodes = sortSceneNodes([...state.nodes.filter((item) => item.uuid !== node.uuid), node]);
      const objects = new Map(state.objects);
      objects.set(node.uuid, object);
      return { nodes, objects };
    }),
  unregisterRuntimeObject: (uuid) =>
    set((state) => {
      const objects = new Map(state.objects);
      objects.delete(uuid);
      return {
        nodes: state.nodes.filter((node) => node.uuid !== uuid),
        objects,
        selectedUuid: state.selectedUuid === uuid ? null : state.selectedUuid,
      };
    }),
  deleteObject: (uuid) =>
    set((state) => {
      const object = state.objects.get(uuid);
      if (!object || state.lockedObjects[uuid] || object.userData.runtimeKind === "shadowCatcher") return state;
      const assetId = object.userData.glbStudioAssetId;
      const isModelRoot = typeof assetId === "string" && object.parent instanceof THREE.Scene;
      const removed = new Set<string>();
      object.traverse((child) => removed.add(child.uuid));
      object.removeFromParent();
      const objects = new Map(state.objects);
      const lockedObjects = { ...state.lockedObjects };
      const materialEffects = { ...state.materialEffects };
      removed.forEach((id) => {
        objects.delete(id);
        delete lockedObjects[id];
        delete materialEffects[id];
      });
      const models = isModelRoot ? state.models.filter((model) => model.id !== assetId) : state.models;
      return {
        model: models[models.length - 1] ?? null,
        models,
        nodes: state.nodes.filter((node) => !removed.has(node.uuid)),
        objects,
        lockedObjects,
        materialEffects,
        lights: state.lights.filter((light) => light.id !== uuid),
        selectedUuid: null,
      };
    }),
  selectObject: (uuid) => set({ selectedUuid: uuid }),
  setPreviewMode: (enabled) => set({ previewMode: enabled, selectedUuid: enabled ? null : get().selectedUuid, hoveredInteractionTagIds: [] }),
  setViewportCamera: (camera) => set({ viewportCamera: camera }),
  updateXrSettings: (patch) => set((state) => ({ xrSettings: { ...state.xrSettings, ...patch } })),
  setXrPreview: (patch) => set((state) => ({ xrPreview: { ...state.xrPreview, ...patch } })),
  setXrPreviewStopper: (stopper) => set({ xrPreviewStopper: stopper }),
  setHoveredInteractionTagIds: (ids) => set({ hoveredInteractionTagIds: ids }),
  toggleObjectLock: (uuid) =>
    set((state) => ({
      lockedObjects: {
        ...state.lockedObjects,
        [uuid]: !state.lockedObjects[uuid],
      },
    })),
  renameObject: (uuid, name) =>
    set((state) => {
      const object = state.objects.get(uuid);
      if (object) object.name = name;
      return {
        nodes: state.nodes.map((node) => (node.uuid === uuid ? { ...node, name } : node)),
        sceneCameras: state.sceneCameras.map((camera) => (camera.uuid === uuid ? { ...camera, name } : camera)),
        lights: state.lights.map((light) => (light.id === uuid ? { ...light, name } : light)),
      };
    }),
  setTransformMode: (mode) => set({ transformMode: mode }),
  setTransformSpace: (space) => set({ transformSpace: space }),
  toggleHelper: (key) =>
    set((state) => ({ helpers: { ...state.helpers, [key]: !state.helpers[key] } })),
  setEnvironmentPreset: (preset) => set({ environmentPreset: preset }),
  setEnvironmentEnabled: (enabled) => set({ environmentEnabled: enabled }),
  setBackgroundEnabled: (enabled) => set({ backgroundEnabled: enabled }),
  setEnvironmentIntensity: (intensity) => set({ environmentIntensity: Math.max(0, intensity) }),
  setBackgroundIntensity: (intensity) => set({ backgroundIntensity: Math.max(0, intensity) }),
  setEnvironmentRotation: (rotation) => set({ environmentRotation: rotation }),
  setSceneCameras: (cameras) => set({ sceneCameras: cameras }),
  setActiveViewportView: (view) => set({ activeViewportView: view }),
  addLight: (type) =>
    set((state) => ({
      lights: [...state.lights, makeLight(type, state.lights.length + 1)],
    })),
  updateLight: (id, patch) =>
    set((state) => ({ lights: state.lights.map((light) => (light.id === id ? { ...light, ...patch } : light)) })),
  removeLight: (id) => set((state) => ({ lights: state.lights.filter((light) => light.id !== id) })),
  updateMaterialEffect: (uuid, patch) =>
    set((state) => ({
      materialEffects: {
        ...state.materialEffects,
        [uuid]: mergeMaterialEffect(state.materialEffects[uuid] ?? defaultMaterialEffect(), patch),
      },
    })),
  createHoverInteractionTag: () =>
    set((state) => ({
      interactionTags: [...state.interactionTags, defaultHoverInteractionTag(state.interactionTags.length + 1)],
    })),
  updateInteractionTag: (id, patch) =>
    set((state) => ({
      interactionTags: state.interactionTags.map((tag) => (tag.id === id ? { ...tag, ...patch } : tag)),
    })),
  deleteInteractionTag: (id) => set((state) => ({ interactionTags: state.interactionTags.filter((tag) => tag.id !== id) })),
  assignObjectToInteractionTag: (id, uuid) =>
    set((state) => ({
      interactionTags: state.interactionTags.map((tag) => tag.id === id && !tag.objectUuids.includes(uuid)
        ? { ...tag, objectUuids: [...tag.objectUuids, uuid] }
        : tag),
    })),
  removeObjectFromInteractionTag: (id, uuid) =>
    set((state) => ({
      interactionTags: state.interactionTags.map((tag) => tag.id === id
        ? { ...tag, objectUuids: tag.objectUuids.filter((assigned) => assigned !== uuid) }
        : tag),
    })),
  updateExportPreferences: (patch) =>
    set((state) => ({
      exportPreferences: {
        ...state.exportPreferences,
        ...patch,
      },
    })),
  setAnimationClips: (clips) =>
    set((state) => ({
      animation: {
        ...state.animation,
        clips,
        activeClip:
          state.modelUpdateSnapshot?.animation.activeClip && clips.includes(state.modelUpdateSnapshot.animation.activeClip)
            ? state.modelUpdateSnapshot.animation.activeClip
            : state.animation.activeClip && clips.includes(state.animation.activeClip)
              ? state.animation.activeClip
              : clips[0] ?? null,
        playing: false,
        duration: 0,
        time: 0,
      },
    })),
  setActiveClip: (clip, duration = 0, time = 0) =>
    set((state) => ({
      animation: { ...state.animation, activeClip: clip, duration, time, playing: false },
    })),
  setAnimationPlaying: (playing) => set((state) => ({ animation: { ...state.animation, playing } })),
  setAnimationLoop: (loop) => set((state) => ({ animation: { ...state.animation, loop } })),
  setAnimationSpeed: (speed) => set((state) => ({ animation: { ...state.animation, speed } })),
  setAnimationTime: (time) => set((state) => ({ animation: { ...state.animation, time } })),
  commitHistory: () =>
    set((state) => {
      const snapshot = captureSnapshot(state);
      const previous = state.history.past[state.history.past.length - 1];
      if (previous && snapshotsEqual(previous, snapshot)) return state;

      return {
        history: {
          past: [...state.history.past, snapshot].slice(-HISTORY_LIMIT),
          future: [],
          version: state.history.version + 1,
        },
      };
    }),
  undo: () =>
    set((state) => {
      const previous = state.history.past[state.history.past.length - 1];
      if (!previous) return state;

      const current = captureSnapshot(state);
      applySnapshot(previous, state.objects);
      return {
        lights: previous.lights.map(cloneLight),
        environmentPreset: previous.environmentPreset,
        environmentEnabled: previous.environmentEnabled,
        backgroundEnabled: previous.backgroundEnabled,
        environmentIntensity: previous.environmentIntensity,
        backgroundIntensity: previous.backgroundIntensity,
        environmentRotation: previous.environmentRotation,
        history: {
          past: state.history.past.slice(0, -1),
          future: [current, ...state.history.future].slice(0, HISTORY_LIMIT),
          version: state.history.version + 1,
        },
      };
    }),
  redo: () =>
    set((state) => {
      const next = state.history.future[0];
      if (!next) return state;

      const current = captureSnapshot(state);
      applySnapshot(next, state.objects);
      return {
        lights: next.lights.map(cloneLight),
        environmentPreset: next.environmentPreset,
        environmentEnabled: next.environmentEnabled,
        backgroundEnabled: next.backgroundEnabled,
        environmentIntensity: next.environmentIntensity,
        backgroundIntensity: next.backgroundIntensity,
        environmentRotation: next.environmentRotation,
        history: {
          past: [...state.history.past, current].slice(-HISTORY_LIMIT),
          future: state.history.future.slice(1),
          version: state.history.version + 1,
        },
      };
    }),
}));

export const DEFAULT_MATERIAL_EFFECT: MaterialEffectConfig = {
  video: {
    enabled: false,
    url: "",
    name: "",
    muted: true,
    loop: true,
  },
  panner: {
    enabled: false,
    speedU: 0.08,
    speedV: 0,
  },
  pulse: {
    enabled: false,
    color: "#ffffff",
    intensity: 0.6,
    speed: 1,
  },
};

function defaultHoverInteractionTag(index: number): HoverInteractionTag {
  return {
    id: `hover-${crypto.randomUUID()}`,
    name: `Hover ${index}`,
    trigger: "hover",
    objectUuids: [],
    effects: {
      pulse: { enabled: true, color: "#7dff93", intensity: 1, speed: 1 },
      lighting: { enabled: false, color: "#ffffff", intensity: 1 },
      scale: { enabled: false, amount: 1.08 },
      outline: { enabled: false, color: "#7dff93", thickness: 2, style: "solid" },
      wireframe: { enabled: false, color: "#7dff93", thickness: 1, style: "solid" },
    },
  };
}

export function defaultMaterialEffect(): MaterialEffectConfig {
  return mergeMaterialEffect(DEFAULT_MATERIAL_EFFECT, {});
}

function mergeMaterialEffect(current: MaterialEffectConfig, patch: Partial<MaterialEffectConfig>): MaterialEffectConfig {
  return {
    video: { ...current.video, ...patch.video },
    panner: { ...current.panner, ...patch.panner },
    pulse: { ...current.pulse, ...patch.pulse },
  };
}

function isRuntimeNode(node: SceneNode) {
  return node.isLight || Boolean(node.runtimeKind);
}

function sortSceneNodes(nodes: SceneNode[]) {
  return [...nodes].sort((a, b) => {
    const typeDelta = getSceneNodeSortGroup(a) - getSceneNodeSortGroup(b);
    if (typeDelta !== 0) return typeDelta;
    return a.name.localeCompare(b.name, undefined, { sensitivity: "base", numeric: true });
  });
}

function getSceneNodeSortGroup(node: SceneNode) {
  if (node.runtimeKind === "shadowCatcher") return 3;
  if (node.isLight) return 2;
  if (node.isCamera) return 1;
  return 0;
}

export function captureModelUpdateSnapshot(state: Pick<SceneStore, "objects" | "animation" | "lockedObjects">, assetId: string): ModelUpdateSnapshot {
  const objects = Array.from(state.objects.values()).filter(
    (object) => !isRuntimeObject(object) && !(object instanceof THREE.Light) && object.userData.glbStudioAssetId === assetId,
  );
  return {
    objects: objects.map((object) => ({
      name: object.name,
      path: getObjectPath(object),
      sourceName: getSourceName(object),
      sourcePath: getSourcePath(object),
      type: object.type,
      locked: Boolean(state.lockedObjects[object.uuid]),
      visible: object.visible,
      position: object.position.toArray() as [number, number, number],
      rotation: [object.rotation.x, object.rotation.y, object.rotation.z],
      scale: object.scale.toArray() as [number, number, number],
      castShadow: object instanceof THREE.Mesh ? object.castShadow : false,
      receiveShadow: object instanceof THREE.Mesh ? object.receiveShadow : false,
    })),
    materials: objects.flatMap((object) => {
      if (!(object instanceof THREE.Mesh)) return [];
      const materials = Array.isArray(object.material) ? object.material : [object.material];
      return materials.flatMap((material, index) => {
        if (!(material instanceof THREE.MeshStandardMaterial)) return [];
        return [
          {
            name: material.name,
            meshName: object.name,
            meshPath: getSourcePath(object),
            index,
            color: `#${material.color.getHexString()}`,
            roughness: material.roughness,
            metalness: material.metalness,
            emissive: `#${material.emissive.getHexString()}`,
            emissiveIntensity: material.emissiveIntensity,
            normalScale: material.normalScale.toArray() as [number, number],
            opacity: material.opacity,
            transparent: material.transparent,
            envMapIntensity: material.envMapIntensity,
            wireframe: material.wireframe,
            textureSlots: material.userData.glbStudioTextureSlots,
            uvTiling: material.userData.glbStudioUvTiling ?? [material.map?.repeat.x ?? 1, material.map?.repeat.y ?? 1],
          },
        ];
      });
    }),
    animation: {
      activeClip: state.animation.activeClip,
      loop: state.animation.loop,
      speed: state.animation.speed,
    },
  };
}

function isRuntimeObject(object: THREE.Object3D) {
  return Boolean(object.userData.runtimeKind);
}

function getSourceName(object: THREE.Object3D) {
  return typeof object.userData.glbStudioSourceName === "string" ? object.userData.glbStudioSourceName : object.name;
}

function getSourcePath(object: THREE.Object3D) {
  return typeof object.userData.glbStudioSourcePath === "string" ? object.userData.glbStudioSourcePath : getObjectPath(object);
}

function getObjectPath(object: THREE.Object3D) {
  const parts: string[] = [];
  let current: THREE.Object3D | null = object;
  while (current) {
    parts.unshift(current.name || current.type);
    current = current.parent;
  }
  return parts.join("/");
}

function captureSnapshot(state: Pick<SceneStore, "objects" | "lights" | "environmentPreset" | "environmentEnabled" | "backgroundEnabled" | "environmentIntensity" | "backgroundIntensity" | "environmentRotation">): SceneSnapshot {
  return {
    objects: Array.from(state.objects.values()).map((object) => {
      const material = object instanceof THREE.Mesh ? object.material : null;
      const primaryMaterial = Array.isArray(material) ? material[0] : material;
      const standardMaterial = primaryMaterial instanceof THREE.MeshStandardMaterial ? primaryMaterial : null;

      return {
        uuid: object.uuid,
        name: object.name,
        visible: object.visible,
        position: object.position.toArray() as [number, number, number],
        rotation: [object.rotation.x, object.rotation.y, object.rotation.z],
        scale: object.scale.toArray() as [number, number, number],
        castShadow: object instanceof THREE.Mesh ? object.castShadow : false,
        receiveShadow: object instanceof THREE.Mesh ? object.receiveShadow : false,
        material: standardMaterial
          ? {
              color: `#${standardMaterial.color.getHexString()}`,
              roughness: standardMaterial.roughness,
              metalness: standardMaterial.metalness,
              opacity: standardMaterial.opacity,
              transparent: standardMaterial.transparent,
              envMapIntensity: standardMaterial.envMapIntensity,
              wireframe: standardMaterial.wireframe,
            }
          : null,
      };
    }),
    lights: state.lights.map(cloneLight),
    environmentPreset: state.environmentPreset,
    environmentEnabled: state.environmentEnabled,
    backgroundEnabled: state.backgroundEnabled,
    environmentIntensity: state.environmentIntensity,
    backgroundIntensity: state.backgroundIntensity,
    environmentRotation: state.environmentRotation,
  };
}

function applySnapshot(snapshot: SceneSnapshot, objects: ObjectRegistry) {
  snapshot.objects.forEach((item) => {
    const object = objects.get(item.uuid);
    if (!object) return;

    object.name = item.name;
    object.visible = item.visible;
    object.position.fromArray(item.position);
    object.rotation.set(item.rotation[0], item.rotation[1], item.rotation[2]);
    object.scale.fromArray(item.scale);

    if (object instanceof THREE.Mesh) {
      object.castShadow = item.castShadow;
      object.receiveShadow = item.receiveShadow;
      const material = Array.isArray(object.material) ? object.material[0] : object.material;
      if (item.material && material instanceof THREE.MeshStandardMaterial) {
        material.color.set(item.material.color);
        material.roughness = item.material.roughness;
        material.metalness = item.material.metalness;
        material.opacity = item.material.opacity;
        material.transparent = item.material.transparent;
        material.envMapIntensity = item.material.envMapIntensity;
        material.wireframe = item.material.wireframe;
        material.needsUpdate = true;
      }
    }
  });
}

function cloneLight(light: LightConfig): LightConfig {
  return { ...light, position: [...light.position] };
}

function snapshotsEqual(a: SceneSnapshot, b: SceneSnapshot) {
  return JSON.stringify(a) === JSON.stringify(b);
}

export const getSelectedObject = () => {
  const state = getState();
  return state.selectedUuid ? state.objects.get(state.selectedUuid) ?? null : null;
};

const getState = useSceneStore.getState;
