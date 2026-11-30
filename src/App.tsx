import { BookOpen, Box, Camera, Check, ChevronDown, ChevronRight, Download, Eye, EyeOff, FilePlus2, FileText, FileUp, FolderOpen, Globe2, Grid3X3, ImagePlus, Lightbulb, Link2, Lock, Move3D, Palette, Pause, Play, Plus, Redo2, RefreshCw, Rotate3D, RotateCcw, Scale3D, ScanLine, Settings2, Square, Trash2, Undo2, Unlink, Unlock, X, Zap } from "lucide-react";
import { ChangeEvent, Component, ReactNode, useCallback, useEffect, useMemo, useRef, useState } from "react";
import * as THREE from "three";
import { SceneCanvas } from "./scene/SceneCanvas";
import { FxPanel } from "./scene/FxPanel";
import type { FxSettings } from "./scene/fxTypes";
import type { RenderSettings } from './scene/renderQuality.js';
import { captureInteractionBindings, type InteractionBindings } from "./scene/interactionBindings";
import { compileImageTarget, getImageTarget, imageTargetContentRef, resolveImageTargetContent, type ImageTargetData } from "./scene/imageTargets";
import type { ShadowCatcherSettings } from "./scene/shadowCatcher";
import { captureCreatedObjects, createSceneObject, describeCreatedObject, restoreCreatedObjects, type CreatedObjectDocument } from "./scene/createdObjects";
import { captureModelUpdateSnapshot, DEFAULT_MATERIAL_EFFECT, useSceneStore } from "./state/sceneStore";
import type { HoverInteractionTag, MaterialEffectConfig, ModelUpdateSnapshot, SavedMaterialEffect, XrSettings } from "./types";
import { downloadFileAsset, downloadText, downloadUrlAsset, fileToAsset } from "./utils/assets";
import { buildSceneConfig, buildSceneModule, ENVIRONMENT_PRESET_FILES, ENVIRONMENT_PRESET_ROOT, type ExportIncludeOptions } from "./utils/exportScene";
import { chooseDesktopSceneOpenPath, chooseDesktopSceneSavePath, chooseProjectDirectory, isDesktopApp, openDesktopScene, prepareDesktopProject, saveDesktopScene, type ProjectExportFile, writeDesktopProjectExport } from "./utils/platform";
import { listen } from "@tauri-apps/api/event";
import stage3Icon from "../src-tauri/icons/icon.png";

export function App() {
  const setModel = useSceneStore((state) => state.setModel);
  const setHdri = useSceneStore((state) => state.setHdri);
  const openSavedScene = useSceneStore((state) => state.openSavedScene);
  const [startupView, setStartupView] = useState<"welcome" | "project" | "documentation" | null>("welcome");
  const openingProjectRef = useRef(false);
  const closeStartup = useCallback(() => setStartupView(null), []);

  useEffect(() => {
    if (!isDesktopApp()) return;
    let unlisten: (() => void) | undefined;
    void listen("menu-new-project", () => setStartupView("project")).then((dispose) => { unlisten = dispose; });
    return () => unlisten?.();
  }, []);

  const importDroppedFiles = useCallback((files: FileList) => {
    const dropped = Array.from(files);
    for (const file of dropped.filter((item) => /\.(glb|gltf)$/i.test(item.name))) setModel(fileToAsset(file));
    const hdri = dropped.find((item) => /\.(hdr|exr)$/i.test(item.name));
    if (hdri) setHdri(fileToAsset(hdri));
  }, [setHdri, setModel]);

  const openProjectScene = async () => {
    if (openingProjectRef.current) return;
    if (!isDesktopApp()) {
      document.getElementById("open-scene-document")?.click();
      return;
    }
    openingProjectRef.current = true;
    try {
      const documentPath = await chooseDesktopSceneOpenPath();
      if (!documentPath) return;
      openSavedScene(await parseSceneDocument(await openDesktopScene(documentPath)));
      setStartupView(null);
    } catch {
      window.alert("This is not a valid Stage3 document.");
    } finally {
      openingProjectRef.current = false;
    }
  };

  useEffect(() => {
    const preventBrowserDrop = (event: globalThis.DragEvent) => event.preventDefault();
    const handleWindowDrop = (event: globalThis.DragEvent) => {
      event.preventDefault();
      importDroppedFiles(event.dataTransfer?.files ?? new DataTransfer().files);
    };
    window.addEventListener("dragover", preventBrowserDrop, true);
    window.addEventListener("drop", handleWindowDrop, true);
    return () => {
      window.removeEventListener("dragover", preventBrowserDrop, true);
      window.removeEventListener("drop", handleWindowDrop, true);
    };
  }, [importDroppedFiles]);

  return (
    <div className="app-shell">
      <UndoRedoKeyboard />
      <DeleteSelectionKeyboard />
      {startupView === "welcome" && <WelcomeScreen onNewProject={() => setStartupView("project")} onOpenProject={() => void openProjectScene()} onDocumentation={() => setStartupView("documentation")} />}
      {startupView === "project" && <ProjectSetupModal onComplete={() => setStartupView(null)} onBack={() => setStartupView("welcome")} />}
      {startupView === "documentation" && <DocumentationModal onClose={() => setStartupView("welcome")} />}
      <header className="topbar">
        <div className="brand">
          <img className="brand-icon" src={stage3Icon} alt="" />
          <div>
            <strong>Stage<span className="stage3-mark">3</span></strong>
            <span>Three.js scene prep</span>
          </div>
        </div>
        <Toolbar onSceneOpened={closeStartup} />
      </header>
      <main className="workspace">
        <SceneTree />
        <section className="viewport-shell">
          <ViewportCreate />
          <ViewportTools />
          <ViewportCameraMenu />
          <SceneCanvas />
          <AnimationBar />
        </section>
        <Inspector />
      </main>
    </div>
  );
}

function Toolbar({ onSceneOpened }: { onSceneOpened: () => void }) {
  const setModel = useSceneStore((state) => state.setModel);
  const updateModel = useSceneStore((state) => state.updateModel);
  const setHdri = useSceneStore((state) => state.setHdri);
  const model = useSceneStore((state) => state.model);
  const [preferencesOpen, setPreferencesOpen] = useState(false);

  const upload = (event: ChangeEvent<HTMLInputElement>, type: "model" | "update" | "hdri") => {
    const file = event.target.files?.[0];
    if (!file) return;
    if (type === "model") setModel(fileToAsset(file));
    if (type === "update") updateModel(fileToAsset(file));
    if (type === "hdri") setHdri(fileToAsset(file));
    event.target.value = "";
  };

  return (
    <div className="toolbar">
      <PreviewButton />
      <HistoryButtons />
      <FileMenu hidden={isDesktopApp()} onSceneOpened={onSceneOpened} />
      <label className="tool-button">
        <FileUp size={16} />
        <span>Import GLB</span>
        <input type="file" accept=".glb,.gltf" onChange={(event) => upload(event, "model")} />
      </label>
      <label className={`tool-button ${!model ? "disabled-control" : ""}`} title={model ? "Update current GLB and preserve overrides" : "Import a GLB first"}>
        <RefreshCw size={16} />
        <span>Update GLB</span>
        <input type="file" accept=".glb,.gltf" disabled={!model} onChange={(event) => upload(event, "update")} />
      </label>
      <label className="tool-button">
        <ImagePlus size={16} />
        <span>HDRI</span>
        <input type="file" accept=".hdr,.exr" onChange={(event) => upload(event, "hdri")} />
      </label>
      <button className="icon-tool-button" title="Preferences" onClick={() => setPreferencesOpen(true)}>
        <Settings2 size={16} />
      </button>
      {preferencesOpen && <PreferencesModal onClose={() => setPreferencesOpen(false)} />}
      <ExportButton />
    </div>
  );
}

function PreviewButton() {
  const previewMode = useSceneStore((state) => state.previewMode);
  const animation = useSceneStore((state) => state.animation);
  const setPreviewMode = useSceneStore((state) => state.setPreviewMode);
  const setAnimationPlaying = useSceneStore((state) => state.setAnimationPlaying);

  const togglePreview = () => {
    const enabled = !previewMode;
    setPreviewMode(enabled);
    setAnimationPlaying(Boolean(enabled && animation.autoplay && animation.activeClip));
  };

  return (
    <button className={`icon-tool-button preview-button ${previewMode ? "active" : ""}`} title={previewMode ? "Stop preview" : "Play preview"} onClick={togglePreview}>
      {previewMode ? <Square size={15} fill="currentColor" /> : <Play size={16} fill="currentColor" />}
    </button>
  );
}

type SavedAsset = { id?: string; name: string; type: string; data: string };
type SceneDocument = {
  version: 1 | 2;
  sceneName: string;
  models: SavedAsset[];
  hdri: SavedAsset | null;
  xrImageTarget?: SavedAsset | null;
  lights: ReturnType<typeof useSceneStore.getState>["lights"];
  environment: { preset: ReturnType<typeof useSceneStore.getState>["environmentPreset"]; enabled: boolean; background: boolean; intensity: number; backgroundIntensity: number; rotation: number };
  editor?: {
    project: ReturnType<typeof useSceneStore.getState>["project"];
    helpers: ReturnType<typeof useSceneStore.getState>["helpers"];
    transformMode: ReturnType<typeof useSceneStore.getState>["transformMode"];
    transformSpace: ReturnType<typeof useSceneStore.getState>["transformSpace"];
    activeViewportView: string;
    animation: ReturnType<typeof useSceneStore.getState>["animation"];
    exportPreferences: ReturnType<typeof useSceneStore.getState>["exportPreferences"];
    xrSettings?: Omit<XrSettings, "imageTarget">;
  };
  modelOverrides?: Record<string, ModelUpdateSnapshot>;
  materialEffects?: Record<string, SavedMaterialEffect[]>;
  interactionTags?: HoverInteractionTag[];
  interactionBindings?: InteractionBindings;
  createdObjects?: CreatedObjectDocument[];
  shadowCatcher?: ShadowCatcherSettings;
  fx?: FxSettings;
  renderSettings?: RenderSettings;
  environmentDirectionalId?: string | null;
};

async function parseSceneDocument(content: string) {
  const document = JSON.parse(content) as SceneDocument;
  if ((document.version !== 1 && document.version !== 2) || !Array.isArray(document.models) || !document.environment) throw new Error("Unsupported document");
  return {
    createdObjects: await restoreCreatedObjects(document.createdObjects ?? []),
    shadowCatcher: document.shadowCatcher,
    fx: document.fx,
    renderSettings: document.renderSettings,
    environmentDirectionalId: document.environmentDirectionalId,
    models: document.models.map(savedAssetToAsset),
    hdri: document.hdri ? savedAssetToAsset(document.hdri) : null,
    lights: document.lights,
    environmentPreset: document.environment.preset,
    environmentEnabled: document.environment.enabled,
    backgroundEnabled: document.environment.background,
    environmentIntensity: document.environment.intensity ?? 1,
    backgroundIntensity: document.environment.backgroundIntensity ?? 1,
    environmentRotation: document.environment.rotation,
    project: document.editor?.project,
    helpers: document.editor?.helpers,
    transformMode: document.editor?.transformMode,
    transformSpace: document.editor?.transformSpace,
    activeViewportView: document.editor?.activeViewportView,
    animation: document.editor?.animation,
    exportPreferences: document.editor?.exportPreferences,
    xrSettings: document.editor?.xrSettings ? { ...document.editor.xrSettings, imageTarget: document.xrImageTarget ? savedAssetToAsset(document.xrImageTarget) : null } : undefined,
    modelRestoreSnapshots: document.modelOverrides,
    pendingMaterialEffects: document.materialEffects,
    interactionTags: document.interactionTags,
    interactionBindings: document.interactionBindings,
  };
}

function FileMenu({ hidden = false, onSceneOpened }: { hidden?: boolean; onSceneOpened: () => void }) {
  const state = useSceneStore();
  const openSavedScene = useSceneStore((store) => store.openSavedScene);
  const [open, setOpen] = useState(false);
  const savingRef = useRef(false);

  const saveScene = async () => {
    if (savingRef.current) return;
    savingRef.current = true;
    try {
    const state = useSceneStore.getState();
    const modelOverrides = await embedModelOverrides(Object.fromEntries(state.models.map((asset) => [asset.id, captureModelUpdateSnapshot(state, asset.id)])));
    const materialEffects = await embedMaterialEffects(buildSavedMaterialEffects(state));
    const document: SceneDocument = {
      version: 2,
      fx: state.fx,
      renderSettings: state.renderSettings,
      environmentDirectionalId: state.environmentDirectionalId,
      createdObjects: captureCreatedObjects(state.objects, state.lockedObjects),
      sceneName: state.project.sceneName ?? "main-scene",
      models: await Promise.all(state.models.map(assetToSavedAsset)),
      hdri: state.hdri ? await assetToSavedAsset(state.hdri) : null,
      xrImageTarget: state.xrSettings.imageTarget ? await assetToSavedAsset(state.xrSettings.imageTarget) : null,
      lights: state.lights,
      environment: {
        preset: state.environmentPreset,
        enabled: state.environmentEnabled,
        background: state.backgroundEnabled,
        intensity: state.environmentIntensity,
        backgroundIntensity: state.backgroundIntensity,
        rotation: state.environmentRotation,
      },
      editor: {
        project: state.project,
        helpers: state.helpers,
        transformMode: state.transformMode,
        transformSpace: state.transformSpace,
        activeViewportView: state.activeViewportView,
        animation: state.animation,
        exportPreferences: state.exportPreferences,
        xrSettings: { mode: state.xrSettings.mode, imageScale: state.xrSettings.imageScale, activeImageTargetId: state.xrSettings.activeImageTargetId },
      },
      modelOverrides,
      materialEffects,
      interactionTags: state.interactionTags,
      interactionBindings: { ...state.interactionBindings, ...captureInteractionBindings(state.objects, state.interactionTags) },
    };
    const sceneSlug = toSceneSlug(document.sceneName) || "scene";
    const content = JSON.stringify(document, null, 2);
    if (isDesktopApp()) {
      const defaultPath = state.project.rootPath
        ? `${state.project.rootPath}/.stage3/scenes/${sceneSlug}.glbscene`
        : `${sceneSlug}.glbscene`;
      const documentPath = await chooseDesktopSceneSavePath(defaultPath);
      if (!documentPath) return;
      const savedPath = await saveDesktopScene(documentPath, content);
      window.alert(`Scene saved to:\n${savedPath}`);
    } else {
      downloadText(`${sceneSlug}.glbscene`, content);
    }
    setOpen(false);
    } catch (error) {
      window.alert(error instanceof Error ? error.message : "Could not save the scene.");
    } finally {
      savingRef.current = false;
    }
  };

  const loadSceneContent = async (content: string) => {
    try {
      openSavedScene(await parseSceneDocument(content));
      setOpen(false);
      onSceneOpened();
    } catch {
      window.alert("This is not a valid Stage3 document.");
    }
  };

  const loadScene = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
    loadSceneContent(await file.text());
  };

  const openScene = async () => {
    if (!isDesktopApp()) {
      document.getElementById("open-scene-document")?.click();
      return;
    }
    const documentPath = await chooseDesktopSceneOpenPath();
    if (!documentPath) return;
    try {
      await loadSceneContent(await openDesktopScene(documentPath));
    } catch {
      window.alert("This is not a valid Stage3 document.");
    }
  };

  useEffect(() => {
    const runSave = () => void saveScene();
    const runOpen = () => void openScene();
    window.addEventListener("glb-studio:save", runSave);
    window.addEventListener("glb-studio:open", runOpen);

    let active = true;
    let unlistenSave: (() => void) | undefined;
    let unlistenOpen: (() => void) | undefined;
    if (isDesktopApp()) {
      void listen("menu-save-scene", runSave).then((dispose) => {
        if (active) unlistenSave = dispose;
        else dispose();
      });
      void listen("menu-open-scene", runOpen).then((dispose) => {
        if (active) unlistenOpen = dispose;
        else dispose();
      });
    }
    return () => {
      active = false;
      window.removeEventListener("glb-studio:save", runSave);
      window.removeEventListener("glb-studio:open", runOpen);
      unlistenSave?.();
      unlistenOpen?.();
    };
  }, [openSavedScene, onSceneOpened]);

  const sceneInput = <input id="open-scene-document" className="scene-document-input" type="file" accept=".glbscene,application/json" onChange={(event) => void loadScene(event)} />;

  if (hidden) return sceneInput;

  return (
    <div className="file-menu">
      {sceneInput}
      <button className="tool-button" onClick={() => setOpen((value) => !value)}>
        <FileText size={16} />
        <span>File</span>
      </button>
      {open && (
        <div className="file-menu-popover">
          <button onClick={() => void saveScene()}>Save scene</button>
          <button onClick={() => void openScene()}>Open scene...</button>
        </div>
      )}
    </div>
  );
}

function assetToSavedAsset(asset: { id?: string; file: File; name: string }) {
  return new Promise<SavedAsset>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve({ id: asset.id, name: asset.name, type: asset.file.type, data: String(reader.result) });
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(asset.file);
  });
}

function savedAssetToAsset(asset: SavedAsset) {
  const [header, data] = asset.data.split(",", 2);
  const mime = header.match(/^data:([^;]+)/)?.[1] || asset.type || "application/octet-stream";
  const bytes = Uint8Array.from(atob(data), (character) => character.charCodeAt(0));
  const restored = fileToAsset(new File([bytes], asset.name, { type: mime }));
  return asset.id ? { ...restored, id: asset.id } : restored;
}

function buildSavedMaterialEffects(state: ReturnType<typeof useSceneStore.getState>) {
  const effects: Record<string, SavedMaterialEffect[]> = {};
  Object.entries(state.materialEffects).forEach(([uuid, config]) => {
    const object = state.objects.get(uuid);
    const assetId = object?.userData.glbStudioAssetId;
    const sourcePath = object?.userData.glbStudioSourcePath;
    if (typeof assetId !== "string" || typeof sourcePath !== "string") return;
    (effects[assetId] ??= []).push({ sourcePath, config });
  });
  return effects;
}

async function embedModelOverrides(overrides: Record<string, ModelUpdateSnapshot>) {
  const embedded: Record<string, ModelUpdateSnapshot> = {};
  for (const [assetId, snapshot] of Object.entries(overrides)) {
    embedded[assetId] = {
      ...snapshot,
      materials: await Promise.all(snapshot.materials.map(async (material) => ({
        ...material,
        textureSlots: await embedTextureSlots(material.textureSlots),
      }))),
    };
  }
  return embedded;
}

async function embedMaterialEffects(effects: Record<string, SavedMaterialEffect[]>) {
  const embedded: Record<string, SavedMaterialEffect[]> = {};
  for (const [assetId, entries] of Object.entries(effects)) {
    embedded[assetId] = await Promise.all(entries.map(async ({ sourcePath, config }) => ({
      sourcePath,
      config: {
        ...config,
        video: { ...config.video, url: await embedAssetUrl(config.video.url) },
      },
    })));
  }
  return embedded;
}

async function embedTextureSlots(rawSlots: unknown) {
  if (!rawSlots || typeof rawSlots !== "object") return rawSlots;
  const entries = await Promise.all(Object.entries(rawSlots as Record<string, { url?: string }>).map(async ([slot, meta]) => [
    slot,
    { ...meta, url: await embedAssetUrl(meta.url ?? "") },
  ]));
  return Object.fromEntries(entries);
}

async function embedAssetUrl(url: string) {
  if (!url.startsWith("blob:")) return url;
  const response = await fetch(url);
  if (!response.ok) throw new Error("Unable to embed local asset");
  const blob = await response.blob();
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(blob);
  });
}

function WelcomeScreen({ onNewProject, onOpenProject, onDocumentation }: { onNewProject: () => void; onOpenProject: () => void; onDocumentation: () => void }) {
  return (
    <div className="startup-screen">
      <div aria-hidden="true" />
      <main className="startup-content">
        <div className="startup-mark"><Box size={42} strokeWidth={1.25} /></div>
        <p className="startup-kicker">SCENE WORKSPACE</p>
        <h1>Stage<span className="stage3-mark">3</span></h1>
        <p className="startup-subtitle">Prepare, compose and export Three.js scenes.</p>
        <div className="startup-actions">
          <button className="startup-action primary" onClick={onNewProject}>
            <FilePlus2 size={20} />
            <span>New project</span>
          </button>
          <button className="startup-action" onClick={onOpenProject}>
            <FolderOpen size={20} />
            <span>Open project</span>
          </button>
          <button className="startup-action" onClick={onDocumentation}>
            <BookOpen size={20} />
            <span>Documentation</span>
          </button>
        </div>
      </main>
      <footer className="startup-footer">v0.1.0</footer>
    </div>
  );
}

function ProjectSetupModal({ onComplete, onBack, mode = "new" }: { onComplete: () => void; onBack: () => void; mode?: "new" | "open" }) {
  const setProjectWorkspace = useSceneStore((state) => state.setProjectWorkspace);
  const updatePreferences = useSceneStore((state) => state.updateExportPreferences);
  const [sceneName, setSceneName] = useState("mainScene");
  const [error, setError] = useState("");

  const createProject = async () => {
    const slug = toSceneSlug(sceneName);
    if (!slug) {
      setError("Indica un nombre de escena.");
      return;
    }
    if (!window.showDirectoryPicker && !isDesktopApp()) {
      setError("Este navegador no permite elegir una carpeta de proyecto. Usa Chrome, Edge o una versión reciente de Safari.");
      return;
    }
    try {
      const root = await chooseProjectDirectory();
      if (!root) return;
      if (mode === "new") {
        if (typeof root === "string") {
          await prepareDesktopProject(root, slug);
        } else {
          await ensureProjectFolders(root, slug);
        }
      }
      const rootName = typeof root === "string" ? root.split(/[\\/]/).filter(Boolean).pop() ?? root : root.name;
      setProjectWorkspace({ rootName, rootPath: typeof root === "string" ? root : null, sceneName: sceneName.trim(), ready: true });
      updatePreferences({
        sceneScriptPath: `src/scenes/${slug}.ts`,
        publicAssetsFolder: `public/assets/${slug}`,
        runtimeBaseUrl: `/assets/${slug}/`,
      });
      onComplete();
    } catch (caught) {
      if ((caught as DOMException).name !== "AbortError") setError("No se pudo preparar la carpeta del proyecto.");
    }
  };

  useEffect(() => {
    if (mode === "open") void createProject();
    // Opening an existing project should immediately invoke the native folder picker.
    // The panel remains available only when that picker is dismissed or fails.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mode]);

  return (
    <div className="modal-backdrop" role="presentation">
      <section className="modal-panel project-setup-modal" role="dialog" aria-modal="true" aria-labelledby="project-setup-title">
        <div className="modal-header">
          <div>
            <h2 id="project-setup-title">{mode === "new" ? "Create scene" : "Open project"}</h2>
            <span>{mode === "new" ? "Choose the project root and a scene name before importing assets." : "Choose an existing project root and the scene you want to work on."}</span>
          </div>
          <FolderOpen size={18} />
        </div>
        <div className="modal-body">
          <label className="field">
            <span>Scene name</span>
            <input autoFocus value={sceneName} onChange={(event) => setSceneName(event.target.value)} onKeyDown={(event) => { if (event.key === "Enter") void createProject(); }} placeholder="mainScene" />
          </label>
          <p className="project-path-hint">{mode === "new" ? `Creates src/scenes/${toSceneSlug(sceneName) || "scene"}.ts and keeps assets in public/assets/${toSceneSlug(sceneName) || "scene"}.` : "No files are created or modified when opening a project."}</p>
          {error && <p className="form-error">{error}</p>}
        </div>
        <div className="modal-actions">
          <button className="secondary-button" onClick={onBack}>Back</button>
          <button className="tool-button" onClick={() => void createProject()}>
            <FolderOpen size={16} />
            <span>{mode === "new" ? "Choose project folder" : "Open project folder"}</span>
          </button>
        </div>
      </section>
    </div>
  );
}

function DocumentationModal({ onClose }: { onClose: () => void }) {
  return (
    <div className="modal-backdrop" role="presentation">
      <section className="modal-panel documentation-modal" role="dialog" aria-modal="true" aria-labelledby="documentation-title">
        <div className="modal-header">
          <div>
            <h2 id="documentation-title">Documentation</h2>
            <span>Scene workflow</span>
          </div>
          <button className="icon-tool-button" title="Close documentation" onClick={onClose}><X size={16} /></button>
        </div>
        <div className="modal-body documentation-body">
          <section><strong>1. Create a project</strong><p>Choose the repository root and name the scene. The studio only creates folders that do not already exist.</p></section>
          <section><strong>2. Import assets</strong><p>Each GLB is added to the current scene. Use Update GLB for the last imported asset while keeping scene edits.</p></section>
          <section><strong>3. Prepare and export</strong><p>Adjust objects, lights, materials, cameras and environment, then choose the scene data to export.</p></section>
        </div>
        <div className="modal-actions"><button className="secondary-button" onClick={onClose}>Back</button></div>
      </section>
    </div>
  );
}

async function ensureProjectFolders(root: FileSystemDirectoryHandle, sceneSlug: string) {
  const source = await root.getDirectoryHandle("src", { create: true });
  await source.getDirectoryHandle("scenes", { create: true });
  const publicFolder = await root.getDirectoryHandle("public", { create: true });
  const assets = await publicFolder.getDirectoryHandle("assets", { create: true });
  const studio = await assets.getDirectoryHandle(sceneSlug, { create: true });
  await Promise.all(["models", "textures", "hdri", "videos"].map((name) => studio.getDirectoryHandle(name, { create: true })));
}

function toSceneSlug(value: string) {
  return value.trim().replace(/([a-z])([A-Z])/g, "$1-$2").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
}

function PreferencesModal({ onClose }: { onClose: () => void }) {
  const preferences = useSceneStore((state) => state.exportPreferences);
  const updatePreferences = useSceneStore((state) => state.updateExportPreferences);

  return (
    <div className="modal-backdrop" role="presentation" onMouseDown={onClose}>
      <section className="modal-panel" role="dialog" aria-modal="true" aria-labelledby="preferences-title" onMouseDown={(event) => event.stopPropagation()}>
        <div className="modal-header">
          <div>
            <h2 id="preferences-title">Preferences</h2>
            <span>Default export paths</span>
          </div>
          <button className="icon-tool-button" title="Close preferences" onClick={onClose}>
            <X size={16} />
          </button>
        </div>
        <div className="modal-body">
          <label className="field">
            <span>Scene script path</span>
            <input
              value={preferences.sceneScriptPath}
              onChange={(event) => updatePreferences({ sceneScriptPath: event.target.value })}
              placeholder="src/scenes/preparedScene.ts"
            />
          </label>
          <label className="field">
            <span>Public assets folder</span>
            <input
              value={preferences.publicAssetsFolder}
              onChange={(event) => updatePreferences({ publicAssetsFolder: event.target.value })}
              placeholder="public/assets/prepared-scene"
            />
          </label>
          <label className="field">
            <span>Runtime base URL</span>
            <input
              value={preferences.runtimeBaseUrl}
              onChange={(event) => updatePreferences({ runtimeBaseUrl: event.target.value })}
              placeholder="/assets/prepared-scene/"
            />
          </label>
        </div>
        <div className="modal-actions">
          <button className="secondary-button" onClick={onClose}>Done</button>
        </div>
      </section>
    </div>
  );
}

function UndoRedoKeyboard() {
  const undo = useSceneStore((state) => state.undo);
  const redo = useSceneStore((state) => state.redo);

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      const target = event.target;
      if (target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement || target instanceof HTMLSelectElement) return;
      if (!event.metaKey && !event.ctrlKey) return;

      const key = event.key.toLowerCase();
      if (key === "z" && event.shiftKey) {
        event.preventDefault();
        redo();
        return;
      }
      if (key === "z") {
        event.preventDefault();
        undo();
        return;
      }
      if (key === "y") {
        event.preventDefault();
        redo();
      }
    };

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [redo, undo]);

  return null;
}

function DeleteSelectionKeyboard() {
  const selectedUuid = useSceneStore((state) => state.selectedUuid);
  const deleteObject = useSceneStore((state) => state.deleteObject);

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      const target = event.target;
      if (target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement || target instanceof HTMLSelectElement) return;
      if (event.key !== "Delete" && event.key !== "Backspace") return;
      if (!selectedUuid) return;
      event.preventDefault();
      useSceneStore.getState().commitHistory();
      deleteObject(selectedUuid);
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [deleteObject, selectedUuid]);

  return null;
}

function HistoryButtons() {
  const past = useSceneStore((state) => state.history.past.length);
  const future = useSceneStore((state) => state.history.future.length);
  const undo = useSceneStore((state) => state.undo);
  const redo = useSceneStore((state) => state.redo);

  return (
    <div className="history-buttons">
      <button className="icon-tool-button" title="Undo" disabled={past === 0} onClick={undo}>
        <Undo2 size={16} />
      </button>
      <button className="icon-tool-button" title="Redo" disabled={future === 0} onClick={redo}>
        <Redo2 size={16} />
      </button>
    </div>
  );
}

function ViewportCreate() {
  const registerRuntimeObject = useSceneStore((state) => state.registerRuntimeObject);
  const selectObject = useSceneStore((state) => state.selectObject);
  const addLight = useSceneStore((state) => state.addLight);
  const createHoverTag = useSceneStore((state) => state.createHoverInteractionTag);
  const objects = useSceneStore((state) => state.objects);
  const [createOpen, setCreateOpen] = useState(false);
  const imageInput = useRef<HTMLInputElement>(null);
  const compilingImage = useRef(false);
  const [imageStatus, setImageStatus] = useState("");
  const menuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const keyboard = (event: KeyboardEvent) => {
      if (event.key === "Escape") setCreateOpen(false);
      const editing = event.target instanceof HTMLElement && (event.target.isContentEditable || Boolean(event.target.closest("input, textarea, select")));
      if (event.shiftKey && !event.ctrlKey && !event.metaKey && !event.altKey && !event.repeat && event.key.toLowerCase() === "a" && !editing) {
        event.preventDefault(); setCreateOpen((value) => !value);
      }
    };
    window.addEventListener("keydown", keyboard);
    return () => window.removeEventListener("keydown", keyboard);
  }, []);

  useEffect(() => {
    if (!createOpen) return;
    const dismiss = (event: PointerEvent) => {
      if (event.target instanceof Node && !menuRef.current?.contains(event.target)) setCreateOpen(false);
    };
    window.addEventListener("pointerdown", dismiss);
    return () => window.removeEventListener("pointerdown", dismiss);
  }, [createOpen]);

  useEffect(() => {
    if (!isDesktopApp()) return;
    let disposed = false;
    let unlisten: (() => void) | undefined;
    void listen("menu-create", () => setCreateOpen(true)).then((stop) => {
      if (disposed) stop();
      else unlisten = stop;
    });
    return () => { disposed = true; unlisten?.(); };
  }, []);

  const createObject = (kind: string, label: string) => {
    const state = useSceneStore.getState();
    if (kind === "xr-origin") {
      const existing = [...state.objects.values()].find((object) => object.userData.stage3CreateKind === kind);
      if (existing) {
        selectObject(existing.uuid);
        setCreateOpen(false);
        return;
      }
    }
    const object = createSceneObject(kind);
    if (!object) return;
    state.commitHistory();
    const camera = state.viewportCamera;
    object.name = label;
    object.userData.stage3Created = true;
    object.userData.stage3CreateKind = kind;
    if (object instanceof THREE.Camera) {
      const usedNames = new Set([...state.objects.values()].map((item) => item.name.toLowerCase()));
      let index = 1;
      while (usedNames.has(`camera_${index}`)) index++;
      object.name = `camera_${index}`;
      if (camera) {
        camera.getWorldPosition(object.position);
        camera.getWorldQuaternion(object.quaternion);
        object.up.copy(camera.up);
      }
      if (camera instanceof THREE.PerspectiveCamera && object instanceof THREE.PerspectiveCamera) {
        object.fov = camera.fov;
        object.aspect = camera.aspect;
        object.zoom = camera.zoom;
        object.updateProjectionMatrix();
      }
    } else if (kind === "shadow-catcher") {
      // Keep the receiving plane on the ground, rather than in front of the camera.
    } else if (kind === "xr-origin") {
      object.position.set(0, 0, 3);
    } else if (camera) {
      object.position.copy(camera.getWorldPosition(new THREE.Vector3())).addScaledVector(camera.getWorldDirection(new THREE.Vector3()), 3);
    }
    registerRuntimeObject(describeCreatedObject(object), object);
    selectObject(object.uuid);
    setCreateOpen(false);
  };

  const createImageTarget = async (file: File) => {
    if (compilingImage.current) return;
    compilingImage.current = true;
    setCreateOpen(false);
    setImageStatus("Compiling image target…");
    const sceneAtStart = useSceneStore.getState().project;
    try {
      const data = await compileImageTarget(file, (percent) => setImageStatus(`Compiling image target… ${percent}%`));
      const state = useSceneStore.getState();
      if (sceneAtStart !== state.project || state.xrPreview.active) return;
      const object = createSceneObject("xr-image")!;
      object.name = file.name.replace(/\.[^.]+$/, "");
      object.userData = { stage3Created: true, stage3CreateKind: "xr-image", stage3ImageTarget: data };
      state.commitHistory();
      state.registerRuntimeObject(describeCreatedObject(object), object);
      state.updateXrSettings({ mode: "image-target", activeImageTargetId: object.uuid });
      state.selectObject(object.uuid);
    } catch (error) {
      window.alert(error instanceof Error ? error.message : "Could not compile image target.");
    } finally {
      compilingImage.current = false;
      setImageStatus("");
    }
  };
  const section = (title: string, entries: Array<[string, string]>, implemented = true) => (
    <div className="create-section">
      <strong>{title}</strong>
      {entries.map(([kind, label]) => <button key={kind} disabled={!implemented} onClick={() => createObject(kind, label)}>{label}</button>)}
    </div>
  );

  return (
      <div className="viewport-create" ref={menuRef}>
        <input hidden ref={imageInput} type="file" accept=".png,.jpg,.jpeg,.webp,image/png,image/jpeg,image/webp" onChange={(event) => {
          const file = event.currentTarget.files?.[0];
          event.currentTarget.value = "";
          if (file) void createImageTarget(file);
        }} />
        <button className={createOpen ? "tool-button active create-trigger" : "tool-button create-trigger"} title="Create (Shift+A)" aria-expanded={createOpen} onClick={() => setCreateOpen((value) => !value)}><Plus size={16} /><span>Create</span></button>
        {imageStatus && <span className="image-target-progress" role="status">{imageStatus}</span>}
        {createOpen && <div className="viewport-create-menu">
          {section("Empty", [["empty", "Empty Object"], ["group", "Group"], ["anchor", "Transform Anchor"]])}
          {section("Geometry", [["plane", "Plane"], ["box", "Box"], ["sphere", "Sphere"], ["cylinder", "Cylinder"], ["capsule", "Capsule"], ["circle", "Circle"]])}
          {section("Camera", [["camera-perspective", "Perspective Camera"], ["camera-orthographic", "Orthographic Camera"]])}
          <div className="create-section"><strong>Light</strong>{(["ambient", "hemisphere", "directional", "point", "spot", "rect"] as const).map((type) => <button key={type} onClick={() => { addLight(type); setCreateOpen(false); }}>{type}</button>)}</div>
          <div className="create-section"><strong>Environment</strong><button onClick={() => createObject("shadow-catcher", "Shadow catcher")}>Shadow Catcher</button><button onClick={() => createObject("ground", "Ground Plane")}>Ground Plane</button><button disabled>Reflection Probe</button></div>
          <div className="create-section"><strong>Interaction</strong><button onClick={() => { createHoverTag(); setCreateOpen(false); }}>Hover Tag</button><button onClick={() => { createHoverTag("click"); setCreateOpen(false); }}>Click Tag</button><button disabled>Proximity</button><button disabled>Hotspot</button></div>
          <div className="create-section"><strong>XR</strong><button onClick={() => createObject("xr-origin", "VR Origin")}>VR Origin</button><button disabled={Boolean(imageStatus)} onClick={() => imageInput.current?.click()}>Image Target…</button><button disabled>Surface Anchor</button><button disabled>Placement Reticle</button></div>
          {section("Media", [["media-text", "Text"], ["media-image", "Image Plane"], ["media-video", "Video Plane"], ["media-audio", "Positional Audio"]], false)}
        </div>}
      </div>
  );
}

function ViewportTools() {
  const mode = useSceneStore((state) => state.transformMode);
  const space = useSceneStore((state) => state.transformSpace);
  const helpers = useSceneStore((state) => state.helpers);
  const setMode = useSceneStore((state) => state.setTransformMode);
  const setSpace = useSceneStore((state) => state.setTransformSpace);
  const toggleHelper = useSceneStore((state) => state.toggleHelper);
  return (
    <div className="viewport-tools">
      <button className={mode === "translate" ? "active" : ""} title="Move" onClick={() => setMode("translate")}>
        <Move3D size={17} />
      </button>
      <button className={mode === "rotate" ? "active" : ""} title="Rotate" onClick={() => setMode("rotate")}>
        <Rotate3D size={17} />
      </button>
      <button className={mode === "scale" ? "active" : ""} title="Scale" onClick={() => setMode("scale")}>
        <Scale3D size={17} />
      </button>
      <button title="Toggle transform space" onClick={() => setSpace(space === "world" ? "local" : "world")}>
        {space}
      </button>
      <button className={helpers.grid ? "active" : ""} title="Grid" onClick={() => toggleHelper("grid")}>
        <Grid3X3 size={17} />
      </button>
      <button className={helpers.axes ? "active" : ""} title="Axes" onClick={() => toggleHelper("axes")}>
        XYZ
      </button>
      <button className={helpers.lights ? "active" : ""} title="Light helpers" onClick={() => toggleHelper("lights")}>
        <Lightbulb size={17} />
      </button>
    </div>
  );
}

function ViewportCameraMenu() {
  const activeView = useSceneStore((state) => state.activeViewportView);
  const cameras = useSceneStore((state) => state.sceneCameras);
  const setActiveView = useSceneStore((state) => state.setActiveViewportView);
  const [open, setOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);
  const standardViews = [
    ["perspective", "Perspective"],
    ["front", "Front"],
    ["back", "Back"],
    ["top", "Top"],
    ["bottom", "Bottom"],
    ["right", "Right"],
    ["left", "Left"],
  ] as const;
  const activeLabel = activeView.startsWith("camera:")
    ? cameras.find((camera) => `camera:${camera.uuid}` === activeView)?.name ?? "Scene camera"
    : standardViews.find(([value]) => value === activeView)?.[1] ?? "Perspective";

  useEffect(() => {
    if (!open) return;
    const closeOnOutsidePointer = (event: PointerEvent) => {
      if (!menuRef.current?.contains(event.target as Node)) setOpen(false);
    };
    window.addEventListener("pointerdown", closeOnOutsidePointer);
    return () => window.removeEventListener("pointerdown", closeOnOutsidePointer);
  }, [open]);

  const selectView = (view: string) => {
    setActiveView(view);
    setOpen(false);
  };

  return (
    <div className="viewport-camera-menu" ref={menuRef}>
      <button className="viewport-camera-trigger" onClick={() => setOpen((value) => !value)} aria-expanded={open}>
        <span>{activeLabel}</span>
        <ChevronDown size={15} />
      </button>
      {open && (
        <div className="viewport-camera-options" role="menu">
          {standardViews.map(([value, label]) => (
            <button key={value} className={activeView === value ? "active" : ""} role="menuitem" onClick={() => selectView(value)}>{label}</button>
          ))}
          {cameras.length > 0 && <div className="viewport-camera-section">Scene cameras</div>}
          {cameras.map((camera) => {
            const value = `camera:${camera.uuid}`;
            return <button key={camera.uuid} className={activeView === value ? "active" : ""} role="menuitem" onClick={() => selectView(value)}>{camera.name}</button>;
          })}
        </div>
      )}
    </div>
  );
}

function SceneTree() {
  const nodes = useSceneStore((state) => state.nodes);
  const models = useSceneStore((state) => state.models);
  const selectedUuid = useSceneStore((state) => state.selectedUuid);
  const objects = useSceneStore((state) => state.objects);
  const lights = useSceneStore((state) => state.lights);
  const lockedObjects = useSceneStore((state) => state.lockedObjects);
  const selectObject = useSceneStore((state) => state.selectObject);
  const toggleObjectLock = useSceneStore((state) => state.toggleObjectLock);
  const updateLight = useSceneStore((state) => state.updateLight);
  const commitHistory = useSceneStore((state) => state.commitHistory);
  const interactionTags = useSceneStore((state) => state.interactionTags);
  const assignObjectToInteractionTag = useSceneStore((state) => state.assignObjectToInteractionTag);
  const removeObjectFromInteractionTag = useSceneStore((state) => state.removeObjectFromInteractionTag);
  const historyVersion = useSceneStore((state) => state.history.version);
  const [contextMenu, setContextMenu] = useState<{ uuid: string; x: number; y: number } | null>(null);
  const [expandedNodeIds, setExpandedNodeIds] = useState<Set<string>>(() => new Set());
  useEffect(() => {
    if (!selectedUuid) return;
    const nodesByUuid = new Map(nodes.map((node) => [node.uuid, node]));
    const ancestors: string[] = [];
    let current = nodesByUuid.get(selectedUuid);
    while (current?.parentUuid) {
      ancestors.push(current.parentUuid);
      current = nodesByUuid.get(current.parentUuid);
    }
    if (ancestors.length) {
      setExpandedNodeIds((expanded) => new Set([...expanded, ...ancestors]));
    }
    const revealSelection = window.requestAnimationFrame(() => {
      window.requestAnimationFrame(() => {
        document.getElementById(`scene-node-${selectedUuid}`)?.scrollIntoView({ block: "nearest" });
      });
    });
    return () => window.cancelAnimationFrame(revealSelection);
  }, [nodes, selectedUuid]);
  const sceneStats = useMemo(() => {
    const meshes = Array.from(objects.values()).filter((object): object is THREE.Mesh => object instanceof THREE.Mesh && !object.userData.stage3HoverOutline && !object.userData.stage3HoverWireframe);
    const triangles = meshes.reduce((total, mesh) => {
      const position = mesh.geometry.getAttribute("position");
      const count = mesh.geometry.index?.count ?? position?.count ?? 0;
      return total + Math.floor(count / 3);
    }, 0);
    return { meshes: meshes.length, triangles };
  }, [objects, nodes]);
  useEffect(() => {
    if (!contextMenu) return;
    const closeMenu = () => setContextMenu(null);
    window.addEventListener("pointerdown", closeMenu);
    window.addEventListener("blur", closeMenu);
    return () => {
      window.removeEventListener("pointerdown", closeMenu);
      window.removeEventListener("blur", closeMenu);
    };
  }, [contextMenu]);
  const runtimeNodes = nodes.filter((node) => !node.assetId);
  const runtimeLights = runtimeNodes.filter((node) => node.isLight);
  const shadowCatchers = runtimeNodes.filter((node) => node.runtimeKind === "shadowCatcher");
  const otherRuntimeNodes = runtimeNodes.filter((node) => !node.isLight && node.runtimeKind !== "shadowCatcher");
  const childrenByParent = useMemo(() => {
    const knownUuids = new Set(nodes.map((node) => node.uuid));
    const children = new Map<string, typeof nodes>();
    nodes.forEach((node) => {
      if (!node.parentUuid || !knownUuids.has(node.parentUuid)) return;
      children.set(node.parentUuid, [...(children.get(node.parentUuid) ?? []), node]);
    });
    return children;
  }, [nodes]);
  const toggleExpanded = (uuid: string) => {
    setExpandedNodeIds((current) => {
      const next = new Set(current);
      if (next.has(uuid)) next.delete(uuid);
      else next.add(uuid);
      return next;
    });
  };
  const renderNode = (node: typeof nodes[number], level = 0) => {
    const children = childrenByParent.get(node.uuid) ?? [];
    const hasChildren = children.length > 0;
    const expanded = expandedNodeIds.has(node.uuid);
    return <div key={node.uuid}>
      <div
        id={`scene-node-${node.uuid}`}
        className={`tree-row ${selectedUuid === node.uuid ? "active" : ""} ${lockedObjects[node.uuid] ? "locked" : ""}`}
        style={{ paddingLeft: 8 + level * 14 }}
        role="treeitem"
        aria-expanded={hasChildren ? expanded : undefined}
      >
        <button
          className="tree-disclosure"
          disabled={!hasChildren}
          title={hasChildren ? (expanded ? "Collapse object" : "Expand object") : undefined}
          onClick={() => toggleExpanded(node.uuid)}
        >
          {hasChildren && (expanded ? <ChevronDown size={14} /> : <ChevronRight size={14} />)}
        </button>
        <button
          className="tree-label"
          onClick={() => selectObject(node.uuid)}
          onContextMenu={(event) => {
            event.preventDefault();
            selectObject(node.uuid);
            setContextMenu({ uuid: node.uuid, x: event.clientX, y: event.clientY });
          }}
        >
          <span className={node.isLight ? "light-dot" : node.runtimeKind === "shadowCatcher" ? "shadow-dot" : node.isMesh ? "mesh-dot" : "node-dot"} />
          <span title={node.name}>{node.name}</span>
        </button>
      <button
        title={lockedObjects[node.uuid] ? "Unlock object" : "Lock object"}
        className={`icon-plain lock-button ${lockedObjects[node.uuid] ? "locked" : ""}`}
        onClick={(event) => {
          event.stopPropagation();
          toggleObjectLock(node.uuid);
        }}
      >
        {lockedObjects[node.uuid] ? <Lock size={14} /> : <Unlock size={14} />}
      </button>
      <button
        title="Toggle visibility"
        className="icon-plain"
        onClick={(event) => {
          event.stopPropagation();
          const object = objects.get(node.uuid);
          if (object) {
            commitHistory();
            object.visible = !object.visible;
            if (node.isLight && lights.some((light) => light.id === node.uuid)) updateLight(node.uuid, { visible: object.visible });
          }
        }}
      >
        {objects.get(node.uuid)?.visible === false || historyVersion < 0 ? <EyeOff size={14} /> : <Eye size={14} />}
      </button>
      </div>
      {hasChildren && expanded && children.map((child) => renderNode(child, level + 1))}
    </div>;
  };

  return (
    <aside className="panel scene-tree">
      <div className="panel-header">
        <span>Scene</span>
        <small>{sceneStats.meshes} meshes · {formatCount(sceneStats.triangles)} tris</small>
      </div>
      <div className="tree-list">
        {nodes.length === 0 && <div className="empty-note">Drop a GLB file into the viewport.</div>}
        {models.map((model) => {
          const assetNodes = nodes.filter((node) => node.assetId === model.id);
          if (!assetNodes.length) return null;
          const assetNodeUuids = new Set(assetNodes.map((node) => node.uuid));
          const roots = assetNodes.filter((node) => !node.parentUuid || !assetNodeUuids.has(node.parentUuid));
          return <div className="tree-asset" key={model.id}><div className="tree-asset-name">{model.name}</div>{roots.map((node) => renderNode(node))}</div>;
        })}
        {otherRuntimeNodes.map((node) => renderNode(node))}
        {runtimeLights.length > 0 && (
          <div className="tree-asset tree-runtime-group">
            <div className="tree-asset-name">Lights</div>
            {runtimeLights.map((node) => renderNode(node))}
          </div>
        )}
        {shadowCatchers.length > 0 && (
          <div className="tree-asset tree-runtime-group">
            <div className="tree-asset-name">Shadow catcher</div>
            {shadowCatchers.map((node) => renderNode(node))}
          </div>
        )}
      </div>
      {contextMenu && (
        <div className="tree-context-menu" style={{ left: contextMenu.x, top: contextMenu.y }} role="menu" onPointerDown={(event) => event.stopPropagation()}>
          <div className="tree-context-title">Tags</div>
          {interactionTags.length === 0 && <div className="tree-context-empty">No tags</div>}
          {interactionTags.map((tag) => {
            const assigned = tag.objectUuids.includes(contextMenu.uuid);
            return <button key={tag.id} role="menuitem" onClick={() => {
              commitHistory();
              if (assigned) removeObjectFromInteractionTag(tag.id, contextMenu.uuid);
              else assignObjectToInteractionTag(tag.id, contextMenu.uuid);
              setContextMenu(null);
            }}>
              <Zap size={13} />
              <span>{tag.name}</span>
              {assigned && <Check size={14} />}
            </button>;
          })}
        </div>
      )}
    </aside>
  );
}

function Inspector() {
  const selectedUuid = useSceneStore((state) => state.selectedUuid);
  const objects = useSceneStore((state) => state.objects);
  const object = selectedUuid ? objects.get(selectedUuid) ?? null : null;
  const [activePanel, setActivePanel] = useState<"scene" | "lighting" | "material" | "camera" | "interaction" | "xr" | "fx">("scene");
  useEffect(() => {
    if (!object || !getImageTarget(object)) return;
    const state = useSceneStore.getState();
    if (state.xrPreview.active) return;
    state.updateXrSettings({ mode: "image-target", activeImageTargetId: object.uuid });
    setActivePanel("xr");
  }, [object]);
  const tabs = [
    { id: "scene", label: "Scene", icon: Box },
    { id: "lighting", label: "Lighting", icon: Globe2 },
    { id: "material", label: "Material", icon: Palette },
    { id: "camera", label: "Camera", icon: Camera },
    { id: "interaction", label: "Interaction", icon: Zap },
    { id: "xr", label: "XR", icon: ScanLine },
    { id: "fx", label: "FX", icon: Zap },
  ] as const;

  return (
    <aside className="panel inspector">
      <div className="panel-tabs" role="tablist" aria-label="Right panel">
        {tabs.map((tab) => {
          const Icon = tab.icon;
          return <button key={tab.id} className={`panel-tab ${activePanel === tab.id ? "active" : ""}`} onClick={() => setActivePanel(tab.id)} role="tab" aria-selected={activePanel === tab.id}><Icon size={14} /><span>{tab.label}</span></button>;
        })}
      </div>
      {activePanel === "scene" && <>
        <div className="panel-header">
          <span>Scene</span>
          <small>{object?.type ?? "Nothing selected"}</small>
        </div>
        {object ? <ObjectInspector object={object} mode="scene" /> : <SceneEmptyPanel />}
      </>}
      {activePanel === "lighting" && <LightingPanel />}
      {activePanel === "material" && <MaterialPanel object={object} />}
      {activePanel === "camera" && <CameraPanel />}
      {activePanel === "interaction" && <InteractionPanel />}
      {activePanel === "xr" && <XrPanel />}
      {activePanel === "fx" && <FxPanel />}
    </aside>
  );
}

function SceneEmptyPanel() {
  return <div className="global-panel-empty"><Box size={22} strokeWidth={1.5} /><strong>Select an object</strong></div>;
}

function LightingPanel() {
  return <div className="global-panel"><div className="panel-header"><span>Lighting</span></div><div className="global-scroll"><RenderQualityPanel /><EnvironmentPanel /><LightsPanel /></div></div>;
}

function RenderQualityPanel() {
  const quality = useSceneStore(state => state.renderSettings);
  const setQuality = useSceneStore(state => state.setRenderSettings);
  const commitHistory = useSceneStore(state => state.commitHistory);
  return <section className="inspector-content">
    <div className="section-title"><span>Rendering</span></div>
    <button className="tool-button" onClick={() => { commitHistory(); useSceneStore.getState().applyBalancedLighting(); }}>Apply balanced lighting</button>
    <small>Uses HDRI + one sun. Other lights and FX are kept, but switched off. Undo restores your setup.</small>
    <NumberSliderField label="Exposure" value={quality.exposure} min={.05} sliderMax={3} step={.05} onChange={exposure => setQuality({ exposure })} />
    <label className="field"><span>Color response</span><select value={quality.toneMapping} onFocus={commitHistory} onChange={e => setQuality({ toneMapping: e.target.value as RenderSettings['toneMapping'] })}><option value="aces">ACES · cinematic</option><option value="agx">AgX · soft highlights</option><option value="neutral">Neutral · faithful colors</option><option value="linear">Linear</option></select></label>
    <label className="field"><span>Shadow quality</span><select value={quality.shadowResolution} onFocus={commitHistory} onChange={e=>setQuality({shadowResolution:Number(e.target.value)})}><option value="1024">Performance</option><option value="2048">Balanced</option><option value="4096">High</option></select></label>
    <NumberSliderField label="Shadow softness" value={quality.shadowSoftness} min={0} sliderMax={5} step={.1} onChange={shadowSoftness=>setQuality({shadowSoftness})} />
    <label className="toggle-row"><input type="checkbox" checked={quality.ambientOcclusion} onChange={e=>{commitHistory();setQuality({ambientOcclusion:e.target.checked});}} /><span>Contact shading (AO)</span></label>
    {quality.ambientOcclusion && <>
      <NumberSliderField label="AO strength" value={quality.aoIntensity} min={0} sliderMax={1} step={.05} onChange={aoIntensity=>setQuality({aoIntensity})} />
      <NumberSliderField label="AO radius (% scene)" value={quality.aoRadius*100} min={.01} sliderMax={2} step={.01} onChange={radius=>setQuality({aoRadius:radius/100})} />
    </>}
    <details><summary>Shadow correction</summary><NumberSliderField label="Surface offset" value={quality.shadowNormalBias} min={0} sliderMax={2} step={.05} onChange={shadowNormalBias=>setQuality({shadowNormalBias})} /></details>
  </section>;
}

function MaterialPanel({ object }: { object: THREE.Object3D | null }) {
  return <div className="global-panel"><div className="panel-header"><span>Material</span><small>{object?.name || "Nothing selected"}</small></div>{object ? <ObjectInspector object={object} mode="material" /> : <div className="global-panel-empty"><Palette size={22} strokeWidth={1.5} /><strong>Select a mesh</strong></div>}</div>;
}

function XrPanel() {
  const settings = useSceneStore((state) => state.xrSettings);
  const preview = useSceneStore((state) => state.xrPreview);
  const stopPreview = useSceneStore((state) => state.xrPreviewStopper);
  const updateSettings = useSceneStore((state) => state.updateXrSettings);
  const setPreview = useSceneStore((state) => state.setXrPreview);
  const objects = useSceneStore((state) => state.objects);
  const targets = [...objects.values()].filter((object) => getImageTarget(object));
  const target = targets.find((object) => object.uuid === settings.activeImageTargetId) ?? targets[0];
  const targetData = getImageTarget(target);
  const needsTarget = settings.mode === "image-target";
  const canStart = needsTarget ? (targetData ? resolveImageTargetContent(targetData, objects).length > 0 : Boolean(settings.imageTarget)) : Boolean(navigator.xr);

  return <div className="global-panel">
    <div className="panel-header"><span>XR</span><small>{preview.status === "active" ? "Preview active" : "Runtime setup"}</small></div>
    <div className="global-scroll inspector-content">
      <fieldset className="material-fields xr-mode-panel">
        <legend>Experience</legend>
        <label className="field">
          <span>Runtime mode</span>
          <select value={settings.mode} disabled={preview.active} onChange={(event) => updateSettings({ mode: event.target.value as XrSettings["mode"] })}>
            <option value="vr">VR</option>
            <option value="ar-surface">AR Surface</option>
            <option value="image-target">Image Target</option>
          </select>
        </label>
        <p className="xr-description">
          {settings.mode === "vr" && "Point a controller at a tagged object and press the trigger. Set the starting position with Create → VR Origin."}
          {settings.mode === "ar-surface" && "Experimental immersive AR preview. Surface placement is pending."}
          {settings.mode === "image-target" && "Create a target from an image, assign content and point the camera at the image."}
        </p>
      </fieldset>
      {needsTarget && targets.length > 0 && target && targetData && <>
        <label className="field"><span>Image target</span>
          <select value={target.uuid} disabled={preview.active} onChange={(event) => updateSettings({ activeImageTargetId: event.target.value })}>
            {targets.map((object) => <option key={object.uuid} value={object.uuid}>{object.name}</option>)}
          </select>
        </label>
        <ImageTargetEditor key={target.uuid} target={target} data={targetData} disabled={preview.active} />
      </>}
      {needsTarget && !targets.length && <fieldset className="material-fields xr-target-panel">
        <legend>Image target</legend>
        <label className="field">
          <span>MindAR target database</span>
          <input type="file" accept=".mind,application/octet-stream" disabled={preview.active} onChange={(event) => {
            const file = event.target.files?.[0];
            if (file) updateSettings({ imageTarget: fileToAsset(file) });
            event.target.value = "";
          }} />
        </label>
        {settings.imageTarget && <div className="asset-chip">{settings.imageTarget.name}</div>}
        <NumberSliderField label="Content scale" value={settings.imageScale} min={0.01} sliderMax={2} step={0.01} onChange={(imageScale) => updateSettings({ imageScale })} />
      </fieldset>}
      {preview.error && <div className="panel-error">{preview.error}</div>}
      {!needsTarget && !canStart && <div className="panel-error">WebXR is unavailable here. Use a compatible browser on HTTPS or localhost.</div>}
      <button className="tool-button xr-preview-button" disabled={!canStart || preview.status === "starting"} onClick={() => {
        if (!preview.active) {
          if (needsTarget) setPreview({ active: true, status: "starting", error: null });
          else window.dispatchEvent(new Event("stage3:start-webxr"));
          return;
        }
        void Promise.resolve(stopPreview?.()).finally(() => setPreview({ active: false, status: "idle", error: null }));
      }}>
        {preview.active ? <Square size={15} fill="currentColor" /> : <Play size={16} fill="currentColor" />}
        <span>{preview.active ? "Stop XR preview" : "Start XR preview"}</span>
      </button>
    </div>
  </div>;
}

function ImageTargetEditor({ target, data, disabled }: { target: THREE.Object3D; data: ImageTargetData; disabled: boolean }) {
  const objects = useSceneStore((state) => state.objects);
  const nodes = useSceneStore((state) => state.nodes);
  const updateTarget = useSceneStore((state) => state.updateImageTarget);
  const assigned = resolveImageTargetContent(data, objects);
  const options = nodes.flatMap((node) => {
    const object = objects.get(node.uuid);
    if (!object || getImageTarget(object) || node.isCamera || node.isLight || node.runtimeKind || object instanceof THREE.Bone) return [];
    let hasMesh = false;
    object.traverse((child) => { if (child instanceof THREE.Mesh && !child.userData.stage3EditorMarker) hasMesh = true; });
    return hasMesh && !assigned.includes(object) ? [{ uuid: node.uuid, name: node.name }] : [];
  });
  return <fieldset className="material-fields xr-target-panel" disabled={disabled}>
    <legend>Target image</legend>
    <img className="image-target-thumbnail" src={data.thumbnail} alt={data.imageName} />
    <div className="asset-chip">{data.imageName}</div>
    <label className="field"><span>Add scene content</span>
      <select value="" onChange={(event) => {
        const object = objects.get(event.currentTarget.value);
        if (object) updateTarget(target.uuid, { ...data, content: [...data.content, imageTargetContentRef(object)] });
      }}>
        <option value="">Choose an object…</option>
        {options.map((option) => <option key={option.uuid} value={option.uuid}>{option.name}</option>)}
      </select>
    </label>
    {data.content.map((ref, index) => {
      const [object] = resolveImageTargetContent({ ...data, content: [ref] }, objects);
      return <div className="interaction-object" key={ref.uuid}>
        <span>{object?.name || (object ? object.type : "Missing object")}</span>
        <button className="icon-tool-button" title="Remove content" onClick={() => updateTarget(target.uuid, { ...data, content: data.content.filter((_, i) => i !== index) })}><X size={14} /></button>
      </div>;
    })}
    <NumberSliderField label="Content scale" value={data.scale} min={0.01} sliderMax={2} step={0.01} onChange={(scale) => updateTarget(target.uuid, { ...data, scale })} />
    <button className="secondary-button" onClick={() => downloadUrlAsset(`${toSceneSlug(target.name) || "image-target"}.mind`, data.mindData)}><Download size={15} /> Download .mind</button>
  </fieldset>;
}

function CameraPanel() {
  const activeView = useSceneStore((state) => state.activeViewportView);
  const cameras = useSceneStore((state) => state.sceneCameras);
  const camera = useSceneStore((state) => {
    const viewCamera = state.objects.get(state.activeViewportView.slice("camera:".length));
    const selected = state.selectedUuid ? state.objects.get(state.selectedUuid) : undefined;
    if (viewCamera instanceof THREE.PerspectiveCamera || viewCamera instanceof THREE.OrthographicCamera) return viewCamera;
    if (selected instanceof THREE.PerspectiveCamera || selected instanceof THREE.OrthographicCamera) return selected;
    return state.viewportCamera;
  });
  const setActiveView = useSceneStore((state) => state.setActiveViewportView);
  const commitHistory = useSceneStore((state) => state.commitHistory);
  const [, refresh] = useState(0);
  const options = [
    ["perspective", "Perspective"], ["front", "Front"], ["back", "Back"], ["top", "Top"], ["bottom", "Bottom"], ["right", "Right"], ["left", "Left"],
  ];
  const perspective = camera instanceof THREE.PerspectiveCamera;
  const orthographic = camera instanceof THREE.OrthographicCamera;
  const updatePerspectiveFov = (fov: number) => {
    if (!perspective) return;
    camera.fov = fov;
    camera.updateProjectionMatrix();
    refresh((value) => value + 1);
  };
  const updateOrthoZoom = (zoom: number) => {
    if (!orthographic) return;
    camera.zoom = zoom;
    camera.updateProjectionMatrix();
    refresh((value) => value + 1);
  };

  return (
    <div className="global-panel">
      <div className="panel-header"><span>Camera</span></div>
      <div className="inspector-content">
        <section className="fx-section">
          <label className="field">
            <span>View</span>
            <select value={activeView} onChange={(event) => setActiveView(event.target.value)}>
              {options.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
              {cameras.map(({ uuid, name }) => <option key={uuid} value={`camera:${uuid}`}>{name}</option>)}
            </select>
          </label>
          {camera?.name && <div className="section-title"><span>{camera.name}</span></div>}
          {perspective && <NumberSliderField label="Field of view" value={camera.fov} min={10} sliderMax={100} step={1} onChange={updatePerspectiveFov} />}
          {orthographic && <NumberSliderField label="Zoom" value={camera.zoom} min={0.1} sliderMax={10} step={0.05} onChange={updateOrthoZoom} />}
          {camera && <fieldset className="field-grid" key={camera.uuid}>
            <legend>Clipping</legend>
            <label><span>Near</span><input type="number" min="0.001" step="0.01" defaultValue={camera.near} onFocus={commitHistory} onBlur={(event) => {
              const value = event.currentTarget.valueAsNumber;
              if (Number.isFinite(value) && value > 0 && value < camera.far) camera.near = value;
              event.currentTarget.value = String(camera.near);
              camera.updateProjectionMatrix();
            }} /></label>
            <label><span>Far</span><input type="number" step="1" defaultValue={camera.far} onFocus={commitHistory} onBlur={(event) => {
              const value = event.currentTarget.valueAsNumber;
              if (Number.isFinite(value) && value > camera.near) camera.far = value;
              event.currentTarget.value = String(camera.far);
              camera.updateProjectionMatrix();
            }} /></label>
          </fieldset>}
        </section>
      </div>
    </div>
  );
}

function InteractionPanel() {
  const tags = useSceneStore((state) => state.interactionTags);
  const selectedUuid = useSceneStore((state) => state.selectedUuid);
  const objects = useSceneStore((state) => state.objects);
  const createHoverTag = useSceneStore((state) => state.createHoverInteractionTag);
  const updateTag = useSceneStore((state) => state.updateInteractionTag);
  const deleteTag = useSceneStore((state) => state.deleteInteractionTag);
  const assignObject = useSceneStore((state) => state.assignObjectToInteractionTag);
  const removeObject = useSceneStore((state) => state.removeObjectFromInteractionTag);
  const commitHistory = useSceneStore((state) => state.commitHistory);
  const [createOpen, setCreateOpen] = useState(false);
  const selectedObject = selectedUuid ? objects.get(selectedUuid) : null;

  return (
    <div className="global-panel">
      <div className="panel-header interaction-header">
        <span>Interaction</span>
        <div className="interaction-create">
          <button className="icon-tool-button" title="Create interaction tag" onClick={() => setCreateOpen((open) => !open)}><Plus size={16} /></button>
          {createOpen && <div className="interaction-create-menu">
            <button onClick={() => { commitHistory(); createHoverTag(); setCreateOpen(false); }}><Zap size={14} />Hover</button>
            <button onClick={() => { commitHistory(); createHoverTag("click"); setCreateOpen(false); }}><Zap size={14} />Click / XR Select</button>
          </div>}
        </div>
      </div>
      <div className="interaction-content">
        {tags.length === 0 && <div className="global-panel-empty"><Zap size={22} strokeWidth={1.5} /><strong>No interaction tags</strong></div>}
        {tags.map((tag) => {
          const assignedObjects = tag.objectUuids.map((uuid) => objects.get(uuid)).filter((object): object is THREE.Object3D => Boolean(object));
          const selectedAssigned = Boolean(selectedObject && tag.objectUuids.includes(selectedObject.uuid));
          const wireframe = tag.effects.wireframe ?? { enabled: false, color: "#7dff93", thickness: 1, style: "solid" as const };
          const updateEffects = (patch: Partial<HoverInteractionTag["effects"]>) => updateTag(tag.id, { effects: { ...tag.effects, ...patch } });
          return <section className="interaction-tag" key={tag.id}>
            <div className="interaction-tag-heading">
              <Zap size={15} />
              <input value={tag.name} onFocus={commitHistory} onChange={(event) => updateTag(tag.id, { name: event.target.value })} aria-label="Tag name" />
              <button className="icon-tool-button" title="Delete tag" onClick={() => { commitHistory(); deleteTag(tag.id); }}><Trash2 size={14} /></button>
            </div>
            <div className="interaction-trigger">{tag.trigger === "click" ? "Click / XR Select · Toggle" : "Hover"}</div>
            <label className="toggle-row"><input type="checkbox" checked={tag.effects.pulse.enabled} onChange={(event) => { commitHistory(); updateEffects({ pulse: { ...tag.effects.pulse, enabled: event.target.checked } }); }} /><span>Pulse</span></label>
            {tag.effects.pulse.enabled && <>
              <label className="field"><span>Colour</span><input type="color" value={tag.effects.pulse.color} onFocus={commitHistory} onChange={(event) => updateEffects({ pulse: { ...tag.effects.pulse, color: event.target.value } })} /></label>
              <NumberSliderField label="Amount" value={tag.effects.pulse.intensity} min={0} sliderMax={8} step={0.05} onChange={(intensity) => updateEffects({ pulse: { ...tag.effects.pulse, intensity } })} />
              <NumberSliderField label="Speed" value={tag.effects.pulse.speed} min={0} sliderMax={6} step={0.05} onChange={(speed) => updateEffects({ pulse: { ...tag.effects.pulse, speed } })} />
            </>}
            <label className="toggle-row"><input type="checkbox" checked={tag.effects.lighting.enabled} onChange={(event) => { commitHistory(); updateEffects({ lighting: { ...tag.effects.lighting, enabled: event.target.checked } }); }} /><span>Lighting</span></label>
            {tag.effects.lighting.enabled && <><label className="field"><span>Colour</span><input type="color" value={tag.effects.lighting.color} onFocus={commitHistory} onChange={(event) => updateEffects({ lighting: { ...tag.effects.lighting, color: event.target.value } })} /></label><NumberSliderField label="Intensity" value={tag.effects.lighting.intensity} min={0} sliderMax={8} step={0.05} onChange={(intensity) => updateEffects({ lighting: { ...tag.effects.lighting, intensity } })} /></>}
            <label className="toggle-row"><input type="checkbox" checked={tag.effects.scale.enabled} onChange={(event) => { commitHistory(); updateEffects({ scale: { ...tag.effects.scale, enabled: event.target.checked } }); }} /><span>Scale</span></label>
            {tag.effects.scale.enabled && <NumberSliderField label="Scale" value={tag.effects.scale.amount} min={0.1} sliderMax={3} step={0.01} onChange={(amount) => updateEffects({ scale: { ...tag.effects.scale, amount } })} />}
            <label className="toggle-row"><input type="checkbox" checked={tag.effects.outline.enabled} onChange={(event) => { commitHistory(); updateEffects({ outline: { ...tag.effects.outline, enabled: event.target.checked } }); }} /><span>Outline</span></label>
            {tag.effects.outline.enabled && <><label className="field"><span>Colour</span><input type="color" value={tag.effects.outline.color} onFocus={commitHistory} onChange={(event) => updateEffects({ outline: { ...tag.effects.outline, color: event.target.value } })} /></label><NumberSliderField label="Thickness" value={tag.effects.outline.thickness} min={1} sliderMax={12} step={1} onChange={(thickness) => updateEffects({ outline: { ...tag.effects.outline, thickness } })} /><label className="field"><span>Style</span><select value={tag.effects.outline.style} onFocus={commitHistory} onChange={(event) => updateEffects({ outline: { ...tag.effects.outline, style: event.target.value as "solid" | "dashed" } })}><option value="solid">Solid</option><option value="dashed">Dashed</option></select></label></>}
            <label className="toggle-row"><input type="checkbox" checked={wireframe.enabled} onChange={(event) => { commitHistory(); updateEffects({ wireframe: { ...wireframe, enabled: event.target.checked } }); }} /><span>Wireframe</span></label>
            {wireframe.enabled && <><label className="field"><span>Colour</span><input type="color" value={wireframe.color} onFocus={commitHistory} onChange={(event) => updateEffects({ wireframe: { ...wireframe, color: event.target.value } })} /></label><NumberSliderField label="Thickness" value={wireframe.thickness} min={1} sliderMax={12} step={1} onChange={(thickness) => updateEffects({ wireframe: { ...wireframe, thickness } })} /><label className="field"><span>Style</span><select value={wireframe.style} onFocus={commitHistory} onChange={(event) => updateEffects({ wireframe: { ...wireframe, style: event.target.value as "solid" | "dashed" } })}><option value="solid">Solid</option><option value="dashed">Dashed</option></select></label></>}
            <div className="interaction-assignment">
              <div className="section-title"><span>Objects ({assignedObjects.length})</span>{selectedObject && <button className="icon-tool-button" title={selectedAssigned ? "Remove selected object" : "Add selected object"} onClick={() => { commitHistory(); selectedAssigned ? removeObject(tag.id, selectedObject.uuid) : assignObject(tag.id, selectedObject.uuid); }}>{selectedAssigned ? <X size={14} /> : <Plus size={14} />}</button>}</div>
              {assignedObjects.map((object) => {
                const materials = getHoverMaterialOptions(object);
                const selectedMaterials = tag.materialTargets?.[object.uuid] ?? materials.map((material) => material.id);
                return <div className="interaction-object-group" key={object.uuid}>
                  <div className="interaction-object"><span>{object.name || object.type}</span><button className="icon-tool-button" title="Remove object" onClick={() => { commitHistory(); removeObject(tag.id, object.uuid); }}><X size={13} /></button></div>
                  {materials.length > 0 && <div className="interaction-materials">
                    <span className="fx-muted">Affected materials</span>
                    {materials.map((material) => <label className="toggle-row compact" key={material.id}>
                      <input
                        type="checkbox"
                        checked={selectedMaterials.includes(material.id)}
                        onChange={(event) => {
                          commitHistory();
                          const next = event.target.checked
                            ? [...new Set([...selectedMaterials, material.id])]
                            : selectedMaterials.filter((id) => id !== material.id);
                          updateTag(tag.id, { materialTargets: { ...(tag.materialTargets ?? {}), [object.uuid]: next } });
                        }}
                      />
                      <span>{material.label}</span>
                    </label>)}
                  </div>}
                </div>;
              })}
            </div>
          </section>;
        })}
      </div>
    </div>
  );
}

function getHoverMaterialOptions(object: THREE.Object3D) {
  const options: Array<{ id: string; label: string }> = [];
  object.traverse((child) => {
    if (!(child instanceof THREE.Mesh) || child.userData.stage3HoverOutline || child.userData.stage3HoverWireframe) return;
    const materials = Array.isArray(child.material) ? child.material : [child.material];
    materials.forEach((material, index) => {
      options.push({
        id: `${child.uuid}:${index}`,
        label: material.name || (materials.length > 1 ? `${child.name || "Mesh"} · Material ${index + 1}` : child.name || "Material"),
      });
    });
  });
  return options;
}

function ObjectInspector({ object, mode = "scene" }: { object: THREE.Object3D; mode?: "scene" | "material" }) {
  const selectedUuid = useSceneStore((state) => state.selectedUuid);
  const commitHistory = useSceneStore((state) => state.commitHistory);
  const renameObject = useSceneStore((state) => state.renameObject);
  const deleteObject = useSceneStore((state) => state.deleteObject);
  const isShadowCatcher = object.userData.runtimeKind === "shadowCatcher";
  const [materialVersion, setMaterialVersion] = useState(0);
  const materialEntries = useMemo(() => (isShadowCatcher ? [] : getEditableMaterialEntries(object)), [isShadowCatcher, materialVersion, object]);
  const [objectName, setObjectName] = useState(object.name);
  const [selectedMaterialId, setSelectedMaterialId] = useState(materialEntries[0]?.id ?? "");
  const selectedMaterialEntry = materialEntries.find((entry) => entry.id === selectedMaterialId) ?? materialEntries[0] ?? null;
  const materialMode = mode === "material";

  useEffect(() => {
    setObjectName(object.name);
  }, [object]);

  useEffect(() => {
    if (!materialEntries.length) {
      setSelectedMaterialId("");
      return;
    }
    if (!materialEntries.some((entry) => entry.id === selectedMaterialId)) {
      setSelectedMaterialId(materialEntries[0].id);
    }
  }, [materialEntries, selectedMaterialId]);

  return (
    <div className="inspector-content" key={selectedUuid}>
      {!materialMode && <>
        <label className="field">
          <span>Name</span>
          <input
            value={objectName}
            onFocus={commitHistory}
            onChange={(event) => {
              setObjectName(event.target.value);
              renameObject(object.uuid, event.target.value);
            }}
          />
        </label>
          <button className="icon-tool-button inspector-delete" title="Delete selected object" onClick={() => { commitHistory(); deleteObject(object.uuid); }}>
            <Trash2 size={15} />
          </button>
        <VectorFields title="Position" object={object.position} step={0.05} />
        <EulerFields object={object.rotation} />
        <VectorFields title="Scale" object={object.scale} step={0.05} />
        {isShadowCatcher && <ShadowCatcherFields object={object} />}
      </>}
      {!isShadowCatcher && materialEntries.length > 0 && (
        <MaterialPicker
          entries={materialEntries}
          selectedId={selectedMaterialEntry?.id ?? ""}
          onSelect={setSelectedMaterialId}
        />
      )}
      {!isShadowCatcher && object instanceof THREE.Mesh && !materialEntries.length && (
        <button
          className="tool-button"
          onClick={() => {
            commitHistory();
            object.material = new THREE.MeshStandardMaterial({ color: "#ffffff", roughness: 0.7, metalness: 0 });
            object.material.name = `${object.name || "Mesh"} material`;
            setMaterialVersion((value) => value + 1);
          }}
        >
          <span>Create material</span>
        </button>
      )}
      {selectedMaterialEntry && <TextureTilingControl material={selectedMaterialEntry.material} />}
      {selectedMaterialEntry && (
        <MaterialFields
          key={`${selectedMaterialEntry.mesh.uuid}-${selectedMaterialEntry.material.uuid}`}
          material={selectedMaterialEntry.material}
        />
      )}
      {selectedMaterialEntry && (
        <InspectorErrorBoundary key={`effects-${selectedMaterialEntry.mesh.uuid}-${selectedMaterialEntry.material.uuid}`}>
          <MaterialEffectsPanel objectUuid={selectedMaterialEntry.mesh.uuid} />
        </InspectorErrorBoundary>
      )}
      {!materialMode && <label className="toggle-row">
        <input type="checkbox" defaultChecked={object.visible} onChange={(event) => {
          commitHistory();
          object.visible = event.target.checked;
          if (object instanceof THREE.Light) useSceneStore.getState().updateLight(object.uuid, { visible: object.visible });
        }} />
        <span>Visible</span>
      </label>}
      {!materialMode && object instanceof THREE.Mesh && (
        <>
          <label className="toggle-row">
            <input type="checkbox" defaultChecked={object.castShadow} onChange={(event) => {
              commitHistory();
              object.castShadow = event.target.checked;
            }} />
            <span>Cast shadow</span>
          </label>
          <label className="toggle-row">
            <input type="checkbox" defaultChecked={object.receiveShadow} onChange={(event) => {
              commitHistory();
              object.receiveShadow = event.target.checked;
            }} />
            <span>Receive shadow</span>
          </label>
        </>
      )}
    </div>
  );
}

type EditableMaterialEntry = {
  id: string;
  label: string;
  mesh: THREE.Mesh;
  material: THREE.MeshStandardMaterial;
};

function ShadowCatcherFields({ object }: { object: THREE.Object3D }) {
  const material = object instanceof THREE.Mesh && object.material instanceof THREE.ShadowMaterial ? object.material : null;
  const commitHistory = useSceneStore((state) => state.commitHistory);
  if (!material) return null;

  return (
    <fieldset className="material-fields">
      <legend>Shadow catcher</legend>
      <label className="field">
        <span>Shadow color</span>
        <input
          type="color"
          defaultValue={`#${material.color.getHexString()}`}
          onFocus={commitHistory}
          onChange={(event) => material.color.set(event.target.value)}
        />
      </label>
      <RangeField label="Opacity" value={material.opacity} max={1} onChange={(value) => {
        material.opacity = value;
        material.transparent = value < 1;
      }} />
    </fieldset>
  );
}

function MaterialPicker({
  entries,
  selectedId,
  onSelect,
}: {
  entries: EditableMaterialEntry[];
  selectedId: string;
  onSelect: (id: string) => void;
}) {
  if (entries.length <= 1) return null;

  return (
    <label className="field">
      <span>Material slot</span>
      <select value={selectedId} onChange={(event) => onSelect(event.target.value)}>
        {entries.map((entry) => (
          <option key={entry.id} value={entry.id}>
            {entry.label}
          </option>
        ))}
      </select>
    </label>
  );
}

function TextureTilingControl({ material }: { material: THREE.MeshStandardMaterial }) {
  const commitHistory = useSceneStore((state) => state.commitHistory);
  const stored = material.userData.glbStudioUvTiling as [number, number] | undefined;
  const initial = stored ?? [material.map?.repeat.x ?? 1, material.map?.repeat.y ?? 1];
  const [tileU, setTileU] = useState(initial[0]);
  const [tileV, setTileV] = useState(initial[1]);
  const [linked, setLinked] = useState(true);

  const applyTiling = (u: number, v: number) => {
    const textures = [material.map, material.roughnessMap, material.metalnessMap, material.normalMap, material.aoMap, material.emissiveMap]
      .filter((texture): texture is THREE.Texture => Boolean(texture));
    textures.forEach((texture) => {
      texture.wrapS = THREE.RepeatWrapping;
      texture.wrapT = THREE.RepeatWrapping;
      texture.repeat.set(u, v);
      texture.needsUpdate = true;
    });
    material.userData.glbStudioUvTiling = [u, v];
  };

  const updateU = (value: number) => {
    commitHistory();
    const nextV = linked ? value : tileV;
    setTileU(value);
    setTileV(nextV);
    applyTiling(value, nextV);
  };

  const updateV = (value: number) => {
    commitHistory();
    const nextU = linked ? value : tileU;
    setTileU(nextU);
    setTileV(value);
    applyTiling(nextU, value);
  };

  return (
    <fieldset className="uv-tiling">
      <legend>Texture tiling</legend>
      <label>
        <span>U</span>
        <input type="number" min="0.01" step="0.1" value={tileU} onChange={(event) => updateU(Math.max(0.01, Number(event.target.value)))} />
      </label>
      <button
        type="button"
        className="icon-tool-button"
        title={linked ? "Unlink U and V tiling" : "Link U and V tiling"}
        onClick={() => setLinked((value) => !value)}
      >
        {linked ? <Link2 size={15} /> : <Unlink size={15} />}
      </button>
      <label>
        <span>V</span>
        <input type="number" min="0.01" step="0.1" value={tileV} onChange={(event) => updateV(Math.max(0.01, Number(event.target.value)))} />
      </label>
    </fieldset>
  );
}

function getEditableMaterialEntries(object: THREE.Object3D): EditableMaterialEntry[] {
  const entries: EditableMaterialEntry[] = [];
  object.traverse((child) => {
    if (!(child instanceof THREE.Mesh)) return;
    const materials = Array.isArray(child.material) ? child.material : [child.material];
    materials.forEach((material, index) => {
      if (!(material instanceof THREE.MeshStandardMaterial)) return;
      const materialName = material.name || `Material ${entries.length + 1}`;
      const meshName = child.name || child.parent?.name || child.type;
      entries.push({
        id: `${child.uuid}:${material.uuid}:${index}`,
        label: entries.some((entry) => entry.material === material) ? `${materialName} (${meshName})` : materialName,
        mesh: child,
        material,
      });
    });
  });
  return entries;
}

function VectorFields({ title, object, step }: { title: string; object: THREE.Vector3; step: number }) {
  const commitHistory = useSceneStore((state) => state.commitHistory);
  return (
    <fieldset className="field-grid">
      <legend>{title}</legend>
      {(["x", "y", "z"] as const).map((axis) => (
        <label key={axis}>
          <span>{axis.toUpperCase()}</span>
          <input type="number" step={step} defaultValue={round(object[axis])} onFocus={commitHistory} onChange={(event) => (object[axis] = Number(event.target.value))} />
        </label>
      ))}
    </fieldset>
  );
}

function EulerFields({ object }: { object: THREE.Euler }) {
  const commitHistory = useSceneStore((state) => state.commitHistory);
  return (
    <fieldset className="field-grid">
      <legend>Rotation</legend>
      {(["x", "y", "z"] as const).map((axis) => (
        <label key={axis}>
          <span>{axis.toUpperCase()}</span>
          <input
            type="number"
            step={1}
            defaultValue={round(THREE.MathUtils.radToDeg(object[axis]))}
            onFocus={commitHistory}
            onChange={(event) => (object[axis] = THREE.MathUtils.degToRad(Number(event.target.value)))}
          />
        </label>
      ))}
    </fieldset>
  );
}

class InspectorErrorBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  componentDidCatch(error: unknown) {
    console.error("Inspector section failed", error);
  }

  render() {
    if (this.state.failed) {
      return <div className="panel-error">This inspector section failed and was isolated.</div>;
    }
    return this.props.children;
  }
}

function MaterialFields({ material }: { material: THREE.MeshStandardMaterial }) {
  const commitHistory = useSceneStore((state) => state.commitHistory);
  const [, forceRender] = useState(0);
  const refresh = () => forceRender((value) => value + 1);

  return (
    <fieldset className="material-fields">
      <legend>Material</legend>
      <MaterialChannel title="Base color">
        <label className="field"><span>{material.map ? "Tint" : "Color"}</span><input type="color" defaultValue={`#${material.color.getHexString()}`} onFocus={commitHistory} onChange={(event) => material.color.set(event.target.value)} /></label>
        <TextureSlot material={material} slot="map" label="Texture" colorSpace="srgb" onCommit={commitHistory} onChange={refresh} />
      </MaterialChannel>
      <MaterialChannel title="Roughness">
        <RangeField label="Value" value={material.roughness} onChange={(value) => (material.roughness = value)} />
        <TextureSlot material={material} slot="roughnessMap" label="Texture" onCommit={commitHistory} onChange={refresh} />
      </MaterialChannel>
      <MaterialChannel title="Metallic">
        <RangeField label="Value" value={material.metalness} onChange={(value) => (material.metalness = value)} />
        <TextureSlot material={material} slot="metalnessMap" label="Texture" onCommit={commitHistory} onChange={refresh} />
      </MaterialChannel>
      <MaterialChannel title="Normal">
        <TextureSlot material={material} slot="normalMap" label="Texture" onCommit={commitHistory} onChange={refresh} />
        {material.normalMap && <NumberSliderField label="Strength" value={material.normalScale.x} min={0} sliderMax={3} step={0.01} onChange={(value) => material.normalScale.set(value, value)} />}
      </MaterialChannel>
      <MaterialChannel title="Ambient occlusion">
        <TextureSlot material={material} slot="aoMap" label="Texture" onCommit={commitHistory} onChange={refresh} />
        {material.aoMap && <RangeField label="Intensity" value={material.aoMapIntensity} onChange={(value) => (material.aoMapIntensity = value)} />}
      </MaterialChannel>
      <MaterialChannel title="Emissive">
        <label className="field"><span>Color</span><input type="color" defaultValue={`#${material.emissive.getHexString()}`} onFocus={commitHistory} onChange={(event) => material.emissive.set(event.target.value)} /></label>
        <NumberSliderField label="Intensity" value={material.emissiveIntensity} min={0} sliderMax={8} step={0.01} onChange={(value) => (material.emissiveIntensity = value)} />
        <TextureSlot material={material} slot="emissiveMap" label="Texture" colorSpace="srgb" onCommit={commitHistory} onChange={refresh} />
      </MaterialChannel>
      <MaterialChannel title="Surface">
        <RangeField label="Opacity" value={material.opacity} onChange={(value) => { material.opacity = value; material.transparent = value < 1; }} />
        <RangeField label="Environment intensity" value={material.envMapIntensity} max={3} onChange={(value) => (material.envMapIntensity = value)} />
        <label className="toggle-row"><input type="checkbox" defaultChecked={material.wireframe} onChange={(event) => { commitHistory(); material.wireframe = event.target.checked; }} /><span>Wireframe</span></label>
        <label className="field"><span>Depth offset (negative brings forward)</span>
          <input type="number" min={-64} max={64} step={1} defaultValue={material.polygonOffset ? material.polygonOffsetUnits : 0}
            onFocus={commitHistory} onChange={(event) => {
              const offset = event.target.valueAsNumber;
              if (!Number.isFinite(offset)) return;
              material.polygonOffsetUnits = THREE.MathUtils.clamp(offset, -64, 64);
              material.polygonOffset = material.polygonOffsetUnits !== 0;
            }} />
        </label>
      </MaterialChannel>
      {material instanceof THREE.MeshPhysicalMaterial && <>
        <MaterialChannel title="Clearcoat">
          <RangeField label="Amount" value={material.clearcoat} onChange={(value) => (material.clearcoat = value)} />
          <RangeField label="Roughness" value={material.clearcoatRoughness} onChange={(value) => (material.clearcoatRoughness = value)} />
        </MaterialChannel>
        <MaterialChannel title="Transmission">
          <RangeField label="Amount" value={material.transmission} onChange={(value) => (material.transmission = value)} />
          <NumberSliderField label="Thickness" value={material.thickness} min={0} sliderMax={10} step={0.01} onChange={(value) => (material.thickness = value)} />
          <NumberSliderField label="IOR" value={material.ior} min={1} sliderMax={2.5} step={0.01} onChange={(value) => (material.ior = value)} />
          <label className="field"><span>Attenuation color</span><input type="color" defaultValue={`#${material.attenuationColor.getHexString()}`} onFocus={commitHistory} onChange={(event) => material.attenuationColor.set(event.target.value)} /></label>
        </MaterialChannel>
        <MaterialChannel title="Sheen">
          <RangeField label="Amount" value={material.sheen} onChange={(value) => (material.sheen = value)} />
          <RangeField label="Roughness" value={material.sheenRoughness} onChange={(value) => (material.sheenRoughness = value)} />
          <label className="field"><span>Color</span><input type="color" defaultValue={`#${material.sheenColor.getHexString()}`} onFocus={commitHistory} onChange={(event) => material.sheenColor.set(event.target.value)} /></label>
        </MaterialChannel>
        <MaterialChannel title="Iridescence">
          <RangeField label="Amount" value={material.iridescence} onChange={(value) => (material.iridescence = value)} />
          <NumberSliderField label="IOR" value={material.iridescenceIOR} min={1} sliderMax={2.5} step={0.01} onChange={(value) => (material.iridescenceIOR = value)} />
        </MaterialChannel>
        <MaterialChannel title="Anisotropy">
          <RangeField label="Amount" value={material.anisotropy} onChange={(value) => (material.anisotropy = value)} />
          <NumberSliderField label="Rotation" value={material.anisotropyRotation ?? 0} min={-Math.PI} sliderMax={Math.PI} step={0.01} onChange={(value) => (material.anisotropyRotation = value)} />
        </MaterialChannel>
      </>}
    </fieldset>
  );
}

function MaterialChannel({ title, children }: { title: string; children: ReactNode }) {
  return <section className="material-channel"><h3>{title}</h3>{children}</section>;
}

type TextureSlotName = "map" | "normalMap" | "roughnessMap" | "metalnessMap" | "aoMap" | "emissiveMap";

type TextureSlotMeta = {
  enabled: boolean;
  name: string;
  url: string;
};

function TextureSlot({
  material,
  slot,
  label,
  colorSpace = "data",
  onCommit,
  onChange,
}: {
  material: THREE.MeshStandardMaterial;
  slot: TextureSlotName;
  label: string;
  colorSpace?: "srgb" | "data";
  onCommit: () => void;
  onChange: () => void;
}) {
  const texture = material[slot] as THREE.Texture | null;
  const meta = getTextureSlotMeta(material, slot);
  const enabled = Boolean(texture || meta?.enabled);

  const setEnabled = (nextEnabled: boolean) => {
    onCommit();
    const saved = getTextureSlotMeta(material, slot);
    if (!nextEnabled) {
      setMaterialTexture(material, slot, null);
      setTextureSlotMeta(material, slot, { ...(saved ?? { name: "", url: "" }), enabled: false });
      onChange();
      return;
    }
    if (saved?.url) {
      loadMaterialTexture(material, slot, saved.url, colorSpace);
      setTextureSlotMeta(material, slot, { ...saved, enabled: true });
    } else {
      setTextureSlotMeta(material, slot, { enabled: true, name: "", url: "" });
    }
    onChange();
  };

  const uploadTexture = (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file) return;
    onCommit();
    const url = URL.createObjectURL(file);
    loadMaterialTexture(material, slot, url, colorSpace);
    setTextureSlotMeta(material, slot, { enabled: true, name: file.name, url });
    event.target.value = "";
    onChange();
  };

  return (
    <div className="texture-slot">
      <label className="toggle-row">
        <input type="checkbox" checked={enabled} onChange={(event) => setEnabled(event.target.checked)} />
        <span>{label}</span>
      </label>
      {enabled && (
        <>
          <label className="field">
            <span>Texture</span>
            <input type="file" accept="image/*" onChange={uploadTexture} />
          </label>
          {(meta?.name || texture?.name) && <div className="asset-chip">{meta?.name || texture?.name}</div>}
        </>
      )}
    </div>
  );
}

function getTextureSlotMeta(material: THREE.MeshStandardMaterial, slot: TextureSlotName): TextureSlotMeta | null {
  const slots = material.userData.glbStudioTextureSlots as Partial<Record<TextureSlotName, TextureSlotMeta>> | undefined;
  return slots?.[slot] ?? null;
}

function setTextureSlotMeta(material: THREE.MeshStandardMaterial, slot: TextureSlotName, meta: TextureSlotMeta) {
  material.userData.glbStudioTextureSlots = {
    ...(material.userData.glbStudioTextureSlots ?? {}),
    [slot]: meta,
  };
}

function loadMaterialTexture(material: THREE.MeshStandardMaterial, slot: TextureSlotName, url: string, colorSpace: "srgb" | "data") {
  const texture = new THREE.TextureLoader().load(url, () => {
    material.needsUpdate = true;
  });
  texture.name = getTextureSlotMeta(material, slot)?.name ?? "";
  texture.flipY = false;
  texture.wrapS = THREE.RepeatWrapping;
  texture.wrapT = THREE.RepeatWrapping;
  texture.colorSpace = colorSpace === "srgb" ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  setMaterialTexture(material, slot, texture);
}

function setMaterialTexture(material: THREE.MeshStandardMaterial, slot: TextureSlotName, texture: THREE.Texture | null) {
  material[slot] = texture;
  material.needsUpdate = true;
}

function MaterialEffectsPanel({ objectUuid }: { objectUuid: string }) {
  const commitHistory = useSceneStore((state) => state.commitHistory);
  const object = useSceneStore((state) => state.objects.get(objectUuid));
  const savedEffect = useSceneStore((state) => state.materialEffects[objectUuid]);
  const effect = savedEffect ?? DEFAULT_MATERIAL_EFFECT;
  const updateMaterialEffect = useSceneStore((state) => state.updateMaterialEffect);

  const updateVideo = (patch: Partial<typeof effect.video>) => {
    updateMaterialEffect(objectUuid, { video: { ...effect.video, ...patch } });
  };
  const updatePanner = (patch: Partial<typeof effect.panner>) => {
    updateMaterialEffect(objectUuid, { panner: { ...effect.panner, ...patch } });
  };
  const updatePulse = (patch: Partial<typeof effect.pulse>) => {
    updateMaterialEffect(objectUuid, { pulse: { ...effect.pulse, ...patch } });
  };

  const uploadVideo = (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file) return;
    commitHistory();
    updateVideo({
      enabled: true,
      url: URL.createObjectURL(file),
      name: file.name,
    });
    event.target.value = "";
  };

  const resetPanner = () => {
    if (!(object instanceof THREE.Mesh)) return;
    const material = Array.isArray(object.material) ? object.material[0] : object.material;
    if (!(material instanceof THREE.MeshStandardMaterial) || !material.map) return;
    commitHistory();
    material.map.offset.set(0, 0);
    material.map.needsUpdate = true;
  };

  return (
    <details className="material-effects" open>
      <summary>Material Effects</summary>
      <section className="effect-section">
        <h3>Video material</h3>
        <label className="toggle-row">
          <input type="checkbox" checked={effect.video.enabled} onChange={(event) => { commitHistory(); updateVideo({ enabled: event.target.checked }); }} />
          <span>Enabled</span>
        </label>
        <label className="field"><span>Video file</span><input type="file" accept="video/*" onChange={uploadVideo} /></label>
        {effect.video.name && <div className="asset-chip">{effect.video.name}</div>}
        <label className="toggle-row">
          <input type="checkbox" checked={effect.video.loop} onChange={(event) => { commitHistory(); updateVideo({ loop: event.target.checked }); }} />
          <span>Loop video</span>
        </label>
      </section>
      <section className="effect-section">
        <h3>Texture panner</h3>
        <label className="toggle-row">
          <input type="checkbox" checked={effect.panner.enabled} onChange={(event) => { commitHistory(); updatePanner({ enabled: event.target.checked }); }} />
          <span>Enabled</span>
        </label>
        <NumberSliderField label="Pan U" value={effect.panner.speedU} min={-4} sliderMax={4} step={0.01} onChange={(value) => updatePanner({ speedU: value })} />
        <NumberSliderField label="Pan V" value={effect.panner.speedV} min={-4} sliderMax={4} step={0.01} onChange={(value) => updatePanner({ speedV: value })} />
        <div className="panner-actions"><button className="icon-tool-button" title="Reset texture offset" onClick={resetPanner}><RotateCcw size={15} /></button></div>
      </section>
      <section className="effect-section">
        <h3>Animated pulse</h3>
        <label className="toggle-row">
          <input type="checkbox" checked={effect.pulse.enabled} onChange={(event) => { commitHistory(); updatePulse({ enabled: event.target.checked }); }} />
          <span>Enabled</span>
        </label>
        <label className="field">
          <span>Pulse color</span>
          <input type="color" value={effect.pulse.color} onFocus={commitHistory} onChange={(event) => updatePulse({ color: event.target.value })} />
        </label>
        <NumberSliderField label="Pulse amount" value={effect.pulse.intensity} min={0} sliderMax={8} step={0.01} onChange={(value) => updatePulse({ intensity: value })} />
        <NumberSliderField label="Pulse speed" value={effect.pulse.speed} min={0} sliderMax={8} step={0.01} onChange={(value) => updatePulse({ speed: value })} />
      </section>
    </details>
  );
}

function RangeField({ label, value, min = 0, max = 1, onChange }: { label: string; value: number; min?: number; max?: number; onChange: (value: number) => void }) {
  const commitHistory = useSceneStore((state) => state.commitHistory);
  return (
    <label className="range-field">
      <span>{label}</span>
      <input type="range" min={min} max={max} step={0.01} defaultValue={value} onPointerDown={commitHistory} onFocus={commitHistory} onChange={(event) => onChange(Number(event.target.value))} />
      <b>{round(value)}</b>
    </label>
  );
}

function NumberSliderField({
  label,
  value,
  min = 0,
  sliderMax,
  step = 0.01,
  onChange,
}: {
  label: string;
  value: number;
  min?: number;
  sliderMax: number;
  step?: number;
  onChange: (value: number) => void;
}) {
  const commitHistory = useSceneStore((state) => state.commitHistory);
  const nextValue = (rawValue: string) => {
    const parsed = Number(rawValue);
    if (Number.isFinite(parsed)) onChange(parsed);
  };

  return (
    <label className="number-slider-field">
      <span>{label}</span>
      <input
        type="range"
        min={min}
        max={sliderMax}
        step={step}
        value={Math.max(min, Math.min(value, sliderMax))}
        onPointerDown={commitHistory}
        onFocus={commitHistory}
        onChange={(event) => nextValue(event.target.value)}
      />
      <input
        type="number"
        min={min}
        step={step}
        value={round(value)}
        onFocus={commitHistory}
        onChange={(event) => nextValue(event.target.value)}
      />
    </label>
  );
}

function EnvironmentPanel() {
  const rotation = useSceneStore(state => state.environmentRotation);
  const setRotation = useSceneStore(state => state.setEnvironmentRotation);
  const linkedDirectional = useSceneStore(state => state.environmentDirectionalId);
  const setLinkedDirectional = useSceneStore(state => state.setEnvironmentDirectionalId);
  const lights = useSceneStore(state => state.lights);
  const directionals = lights.filter(light => light.type === 'directional');
  const preset = useSceneStore((state) => state.environmentPreset);
  const hdri = useSceneStore((state) => state.hdri);
  const environmentEnabled = useSceneStore((state) => state.environmentEnabled);
  const backgroundEnabled = useSceneStore((state) => state.backgroundEnabled);
  const environmentIntensity = useSceneStore((state) => state.environmentIntensity);
  const backgroundIntensity = useSceneStore((state) => state.backgroundIntensity);
  const setPreset = useSceneStore((state) => state.setEnvironmentPreset);
  const setHdri = useSceneStore((state) => state.setHdri);
  const setEnvironmentEnabled = useSceneStore((state) => state.setEnvironmentEnabled);
  const setBackgroundEnabled = useSceneStore((state) => state.setBackgroundEnabled);
  const setEnvironmentIntensity = useSceneStore((state) => state.setEnvironmentIntensity);
  const setBackgroundIntensity = useSceneStore((state) => state.setBackgroundIntensity);
  const commitHistory = useSceneStore((state) => state.commitHistory);

  return (
    <div className="inspector-content">
      <label className="field">
        <span>Environment</span>
        <select
          value={hdri ? "custom" : preset}
          onFocus={commitHistory}
          onChange={(event) => {
            const value = event.target.value;
            if (value === "custom") return;
            setHdri(null);
            setPreset(value as typeof preset);
          }}
        >
          {hdri && <option value="custom">Custom: {hdri.name}</option>}
          <option value="studio">Studio</option>
          <option value="city">City</option>
          <option value="warehouse">Warehouse</option>
          <option value="sunset">Sunset</option>
          <option value="forest">Forest</option>
          <option value="apartment">Apartment</option>
        </select>
      </label>
      <label className="toggle-row">
        <input type="checkbox" checked={environmentEnabled} onChange={(event) => {
          commitHistory();
          setEnvironmentEnabled(event.target.checked);
        }} />
        <span>Use for lighting</span>
      </label>
      <NumberSliderField label="HDRI light intensity" value={environmentIntensity} min={0} sliderMax={4} step={0.05} onChange={setEnvironmentIntensity} />
      <NumberSliderField label="HDRI background intensity" value={backgroundIntensity} min={0} sliderMax={4} step={0.05} onChange={setBackgroundIntensity} />
      <NumberSliderField label="HDRI rotation (degrees)" value={THREE.MathUtils.radToDeg(rotation)} min={-360} sliderMax={360} step={1} onChange={value => setRotation(THREE.MathUtils.degToRad(value))} />
      <label className="toggle-row"><input type="checkbox" checked={Boolean(linkedDirectional)} disabled={!directionals.length} onChange={event => { commitHistory(); setLinkedDirectional(event.target.checked ? directionals[0].id : null); }} /><span>Rotate with directional light</span></label>
      {linkedDirectional && <label className="field"><span>Linked directional</span><select value={linkedDirectional} onFocus={commitHistory} onChange={event => setLinkedDirectional(event.target.value)}>{directionals.map(light => <option key={light.id} value={light.id}>{light.name}</option>)}</select></label>}
      {!directionals.length && <small>Add a directional light to link its rotation.</small>}
      <label className="toggle-row">
        <input type="checkbox" checked={backgroundEnabled} onChange={(event) => {
          commitHistory();
          setBackgroundEnabled(event.target.checked);
        }} />
        <span>Use as background</span>
      </label>
    </div>
  );
}

function LightsPanel() {
  const lights = useSceneStore((state) => state.lights);
  const selectedUuid = useSceneStore((state) => state.selectedUuid);
  const addLight = useSceneStore((state) => state.addLight);
  const updateLight = useSceneStore((state) => state.updateLight);
  const removeLight = useSceneStore((state) => state.removeLight);
  const commitHistory = useSceneStore((state) => state.commitHistory);

  return (
    <section className="lights-panel">
      <div className="section-title">
        <span>Lights</span>
        <select onChange={(event) => {
          if (event.target.value) {
            commitHistory();
            addLight(event.target.value as Parameters<typeof addLight>[0]);
          }
          event.target.value = "";
        }}>
          <option value="">Add</option>
          <option value="ambient">Ambient</option>
          <option value="directional">Directional</option>
          <option value="point">Point</option>
          <option value="spot">Spot</option>
          <option value="rect">Rect area</option>
          <option value="hemisphere">Hemisphere</option>
        </select>
      </div>
      {lights.map((light) => (
        <details key={light.id} className="light-card" open={selectedUuid === light.id ? true : undefined}>
          <summary>{light.name}</summary>
          <label className="field">
            <span>Name</span>
            <input
              value={light.name}
              onFocus={commitHistory}
              onChange={(event) => updateLight(light.id, { name: event.target.value })}
            />
          </label>
          <label className="field">
            <span>Color</span>
            <input type="color" value={light.color} onFocus={commitHistory} onChange={(event) => updateLight(light.id, { color: event.target.value })} />
          </label>
          <NumberSliderField
            label="Intensity"
            value={light.intensity}
            min={0}
            sliderMax={Math.max(20, Math.ceil(light.intensity))}
            step={0.1}
            onChange={(value) => updateLight(light.id, { intensity: value })}
          />
          {(
            <fieldset className="field-grid">
              <legend>Position</legend>
              {light.position.map((value, index) => (
                <label key={index}>
                  <span>{"XYZ"[index]}</span>
                  <input
                    type="number"
                    step={0.1}
                    value={round(value)}
                    onChange={(event) => {
                      const position = [...light.position] as [number, number, number];
                      position[index] = Number(event.target.value);
                      updateLight(light.id, { position });
                    }}
                    onFocus={commitHistory}
                  />
                </label>
              ))}
            </fieldset>
          )}
          {light.type === "rect" && <fieldset className="field-grid">
            <legend>Area size</legend>
            <label><span>W</span><input type="number" min={0.01} step={0.1} value={round(light.width ?? 2)} onFocus={commitHistory} onChange={(event) => updateLight(light.id, { width: Math.max(0.01, Number(event.target.value)) })} /></label>
            <label><span>H</span><input type="number" min={0.01} step={0.1} value={round(light.height ?? 2)} onFocus={commitHistory} onChange={(event) => updateLight(light.id, { height: Math.max(0.01, Number(event.target.value)) })} /></label>
          </fieldset>}
          <label className="toggle-row">
            <input type="checkbox" checked={light.visible} onChange={(event) => {
              commitHistory();
              updateLight(light.id, { visible: event.target.checked });
            }} />
            <span>Visible</span>
          </label>
          {(["directional", "point", "spot"].includes(light.type)) && <label className="toggle-row">
            <input type="checkbox" checked={light.castShadow} onChange={(event) => {
              commitHistory();
              updateLight(light.id, { castShadow: event.target.checked });
            }} />
            <span>Cast shadow</span>
          </label>}
          <button className="secondary-button" onClick={() => {
            commitHistory();
            removeLight(light.id);
          }}>Remove light</button>
        </details>
      ))}
    </section>
  );
}

function AnimationBar() {
  const animation = useSceneStore((state) => state.animation);
  const setActiveClip = useSceneStore((state) => state.setActiveClip);
  const setAnimationPlaying = useSceneStore((state) => state.setAnimationPlaying);
  const setAnimationAutoplay = useSceneStore((state) => state.setAnimationAutoplay);
  const setAnimationLoop = useSceneStore((state) => state.setAnimationLoop);
  const setAnimationSpeed = useSceneStore((state) => state.setAnimationSpeed);
  const setAnimationTime = useSceneStore((state) => state.setAnimationTime);

  return (
    <div className="animation-bar">
      <select value={animation.activeClip ?? ""} onChange={(event) => setActiveClip(event.target.value || null)}>
        <option value="">No animation</option>
        {animation.clips.map((clip) => (
          <option key={clip} value={clip}>{clip}</option>
        ))}
      </select>
      <button title={animation.playing ? "Pause" : "Play"} onClick={() => setAnimationPlaying(!animation.playing)} disabled={!animation.activeClip}>
        {animation.playing ? <Pause size={16} /> : <Play size={16} />}
      </button>
      <button title="Stop" onClick={() => {
        setAnimationPlaying(false);
        setAnimationTime(0);
      }} disabled={!animation.activeClip}>
        <Square size={14} />
      </button>
      <label className="toggle-row compact">
        <input type="checkbox" checked={animation.loop} onChange={(event) => setAnimationLoop(event.target.checked)} />
        <span>Loop</span>
      </label>
      <label className="toggle-row compact" title="Start this clip automatically in preview and in the exported scene">
        <input type="checkbox" checked={animation.autoplay} disabled={!animation.activeClip} onChange={(event) => setAnimationAutoplay(event.target.checked)} />
        <span>Autoplay</span>
      </label>
      <input className="timeline" type="range" min={0} max={Math.max(animation.duration, 0.01)} step={0.01} value={animation.time} onChange={(event) => setAnimationTime(Number(event.target.value))} />
      <span className="timecode">{round(animation.time)} / {round(animation.duration)}s</span>
      <label className="speed-control">
        <span>Speed</span>
        <input type="number" min={0.1} max={4} step={0.1} value={animation.speed} onChange={(event) => setAnimationSpeed(Number(event.target.value))} />
      </label>
    </div>
  );
}

function ExportButton() {
  const state = useSceneStore();
  const canExport = Boolean(state.model) || [...state.objects.values()].some((object) => object.userData.stage3Created);
  const [exportOpen, setExportOpen] = useState(false);

  useEffect(() => {
    if (!isDesktopApp()) return;
    let unlisten: (() => void) | undefined;
    void listen("menu-export-scene", () => setExportOpen(true)).then((dispose) => { unlisten = dispose; });
    return () => unlisten?.();
  }, []);

  return (
    <div className="export-menu">
      <button className="tool-button" disabled={!canExport} title={canExport ? "Export scene" : "Create or import an object first"} onClick={() => setExportOpen(true)}>
        <Download size={16} />
        <span>Export</span>
      </button>
      {exportOpen && <ExportModal onClose={() => setExportOpen(false)} />}
    </div>
  );
}

const DEFAULT_EXPORT_OPTIONS: ExportIncludeOptions = {
  sceneScript: true,
  config: true,
  model: true,
  lights: true,
  cameras: true,
  hdri: true,
  textures: true,
  videos: true,
  animations: true,
};

function ExportModal({ onClose }: { onClose: () => void }) {
  const state = useSceneStore();
  const preferences = state.exportPreferences;
  const [include, setInclude] = useState<ExportIncludeOptions>(DEFAULT_EXPORT_OPTIONS);
  const desktopExportAvailable = isDesktopApp();
  const [exportRootPath, setExportRootPath] = useState(state.project.rootPath ?? "");
  const canWriteToProject = desktopExportAvailable && Boolean(exportRootPath);
  const [mode, setMode] = useState<"download" | "project">(desktopExportAvailable ? "project" : "download");
  const [exporting, setExporting] = useState(false);
  const textureAssets = useMemo(() => collectTextureAssets(state.objects), [state.objects]);
  const videoAssets = useMemo(() => collectVideoAssets(state.materialEffects), [state.materialEffects]);
  const config = useMemo(() => buildSceneConfig(state, include), [state, include]);

  const updateInclude = (key: keyof ExportIncludeOptions, value: boolean) => {
    setInclude((current) => ({ ...current, [key]: value }));
  };

  const chooseExportRepository = async () => {
    const selected = await chooseProjectDirectory();
    if (typeof selected === "string") setExportRootPath(selected);
  };

  const runExport = async () => {
    if (mode === "download") {
      if (include.config) downloadText("scene.config.json", JSON.stringify(config, null, 2));
      if (include.sceneScript) downloadText(getFilename(preferences.sceneScriptPath, "createPreparedScene.js"), buildSceneModule(config, preferences.runtimeBaseUrl), "text/javascript");
      if (include.model) state.models.forEach((model) => downloadFileAsset(model));
      if (include.hdri && state.hdri) downloadFileAsset(state.hdri);
      if (!state.hdri && config.assets.presetHdri && config.assets.hdri) downloadUrlAsset(getFilename(config.assets.hdri, "environment.hdr"), ENVIRONMENT_PRESET_ROOT + ENVIRONMENT_PRESET_FILES[state.environmentPreset]);
      if (include.textures) textureAssets.forEach((asset) => downloadUrlAsset(asset.name, asset.url));
      if (include.videos) videoAssets.forEach((asset) => downloadUrlAsset(asset.name, asset.url));
      for (const target of config.imageTargets) {
        const data = getImageTarget(state.objects.get(target.id));
        if (data) downloadUrlAsset(getFilename(target.database, "image-target.mind"), data.mindData);
      }
      onClose();
      return;
    }
    if (!exportRootPath) return;
    setExporting(true);
    try {
      const files = await buildProjectExportFiles(state, include, config, textureAssets, videoAssets);
      const written = await writeDesktopProjectExport(exportRootPath, files);
      window.alert(`Exported ${written.length} files to the project.`);
      onClose();
    } catch (error) {
      window.alert(error instanceof Error ? error.message : "Could not write the project export.");
    } finally {
      setExporting(false);
    }
  };

  return (
    <div className="modal-backdrop" role="presentation" onMouseDown={onClose}>
      <section className="modal-panel export-modal" role="dialog" aria-modal="true" aria-labelledby="export-title" onMouseDown={(event) => event.stopPropagation()}>
        <div className="modal-header">
          <div>
            <h2 id="export-title">Export</h2>
            <span>Choose what this export writes or downloads</span>
          </div>
          <button className="icon-tool-button" title="Close export" onClick={onClose}>
            <X size={16} />
          </button>
        </div>

        <div className="modal-body">
          <fieldset className="export-section">
            <legend>Mode</legend>
            <label className="toggle-row">
              <input type="radio" checked={mode === "download"} onChange={() => setMode("download")} />
              <span>Download files</span>
            </label>
            <label className={`toggle-row ${desktopExportAvailable ? "" : "disabled"}`}>
              <input type="radio" checked={mode === "project"} disabled={!desktopExportAvailable} onChange={() => setMode("project")} />
              <span>Write to project paths</span>
            </label>
            {mode === "project" && (
              <div className="export-path-row">
                <span>Repository</span>
                <code>{exportRootPath || "No repository selected"}</code>
                <button className="secondary-button" type="button" onClick={() => void chooseExportRepository()}>
                  <FolderOpen size={15} />
                  <span>Choose…</span>
                </button>
              </div>
            )}
          </fieldset>

          <fieldset className="export-section">
            <legend>Destination preview</legend>
            <div className="export-path-row">
              <span>Script</span>
              <code>{preferences.sceneScriptPath}</code>
            </div>
            <div className="export-path-row">
              <span>Assets</span>
              <code>{preferences.publicAssetsFolder}</code>
            </div>
            <div className="export-path-row">
              <span>Base URL</span>
              <code>{preferences.runtimeBaseUrl}</code>
            </div>
          </fieldset>

          <fieldset className="export-section export-checks">
            <legend>Include</legend>
            <ExportCheckbox label="Scene script" checked={include.sceneScript} onChange={(value) => updateInclude("sceneScript", value)} />
            <ExportCheckbox label="Config JSON" checked={include.config} onChange={(value) => updateInclude("config", value)} />
            <ExportCheckbox label="Model file" checked={include.model} onChange={(value) => updateInclude("model", value)} />
            <ExportCheckbox label="Lights" checked={include.lights} onChange={(value) => updateInclude("lights", value)} />
            <ExportCheckbox label="Cameras" checked={include.cameras} onChange={(value) => updateInclude("cameras", value)} />
            <ExportCheckbox label={state.hdri ? "HDRI file" : "Environment preset HDRI"} checked={include.hdri} disabled={!state.hdri && !ENVIRONMENT_PRESET_FILES[state.environmentPreset]} onChange={(value) => updateInclude("hdri", value)} />
            <ExportCheckbox label={`Textures (${textureAssets.length})`} checked={include.textures} disabled={textureAssets.length === 0} onChange={(value) => updateInclude("textures", value)} />
            <ExportCheckbox label={`Videos (${videoAssets.length})`} checked={include.videos} disabled={videoAssets.length === 0} onChange={(value) => updateInclude("videos", value)} />
            <ExportCheckbox label="Animations" checked={include.animations} disabled={state.animation.clips.length === 0} onChange={(value) => updateInclude("animations", value)} />
          </fieldset>
        </div>

        <div className="modal-actions">
          <button className="secondary-button" onClick={onClose}>Cancel</button>
          <button className="tool-button" disabled={exporting || (mode === "project" && !canWriteToProject)} onClick={() => void runExport()}>
            <Download size={16} />
            <span>{exporting ? "Writing…" : "Export"}</span>
          </button>
        </div>
      </section>
    </div>
  );
}

function ExportCheckbox({
  label,
  checked,
  disabled = false,
  onChange,
}: {
  label: string;
  checked: boolean;
  disabled?: boolean;
  onChange: (checked: boolean) => void;
}) {
  return (
    <label className={`toggle-row ${disabled ? "disabled" : ""}`}>
      <input type="checkbox" checked={checked && !disabled} disabled={disabled} onChange={(event) => onChange(event.target.checked)} />
      <span>{label}</span>
    </label>
  );
}

function collectTextureAssets(objects: Map<string, THREE.Object3D>) {
  const assets = new Map<string, { name: string; url: string }>();
  objects.forEach((object) => {
    if (!(object instanceof THREE.Mesh)) return;
    const materials = Array.isArray(object.material) ? object.material : [object.material];
    materials.forEach((material) => {
      if (!(material instanceof THREE.MeshStandardMaterial)) return;
      const slots = material.userData.glbStudioTextureSlots as Partial<Record<TextureSlotName, TextureSlotMeta>> | undefined;
      Object.values(slots ?? {}).forEach((slot) => {
        if (slot.enabled && slot.name && slot.url) assets.set(`${slot.name}:${slot.url}`, { name: slot.name, url: slot.url });
      });
    });
  });
  return Array.from(assets.values());
}

function collectVideoAssets(effects: ReturnType<typeof useSceneStore.getState>["materialEffects"]) {
  const assets = new Map<string, { name: string; url: string }>();
  Object.values(effects).forEach((effect) => {
    if (effect.video.enabled && effect.video.name && effect.video.url) {
      assets.set(`${effect.video.name}:${effect.video.url}`, { name: effect.video.name, url: effect.video.url });
    }
  });
  return Array.from(assets.values());
}

function getFilename(path: string, fallback: string) {
  return path.split(/[\\/]/).filter(Boolean).pop() || fallback;
}

async function buildProjectExportFiles(
  state: ReturnType<typeof useSceneStore.getState>,
  include: ExportIncludeOptions,
  config: ReturnType<typeof buildSceneConfig>,
  textureAssets: Array<{ name: string; url: string }>,
  videoAssets: Array<{ name: string; url: string }>,
): Promise<ProjectExportFile[]> {
  const files: ProjectExportFile[] = [];
  const scriptPath = normalizeProjectRelativePath(state.exportPreferences.sceneScriptPath);
  const assetsFolder = normalizeProjectRelativePath(state.exportPreferences.publicAssetsFolder);
  const addText = async (relativePath: string, content: string) => {
    files.push({ relativePath, dataBase64: await blobToBase64(new Blob([content], { type: "text/plain" })) });
  };
  const addBlob = async (relativePath: string, blob: Blob) => {
    files.push({ relativePath, dataBase64: await blobToBase64(blob) });
  };

  if (include.sceneScript) await addText(scriptPath, buildSceneModule(config, state.exportPreferences.runtimeBaseUrl));
  if (include.config) await addText(scriptPath.replace(/\.[^.]+$/, ".config.json"), JSON.stringify(config, null, 2));
  if (include.model) {
    await Promise.all(state.models.map((model) => addBlob(`${assetsFolder}/models/${model.name}`, model.file)));
    const decoderAssets = [
      ["/draco/draco_decoder.js", "decoders/draco/draco_decoder.js"],
      ["/draco/draco_decoder.wasm", "decoders/draco/draco_decoder.wasm"],
      ["/draco/draco_wasm_wrapper.js", "decoders/draco/draco_wasm_wrapper.js"],
      ["/basis/basis_transcoder.js", "decoders/basis/basis_transcoder.js"],
      ["/basis/basis_transcoder.wasm", "decoders/basis/basis_transcoder.wasm"],
    ] as const;
    await Promise.all(decoderAssets.map(async ([source, destination]) => addBlob(`${assetsFolder}/${destination}`, await urlToBlob(source))));
  }
  if (include.hdri && state.hdri) await addBlob(`${assetsFolder}/hdri/${state.hdri.name}`, state.hdri.file);
  if (!state.hdri && config.assets.presetHdri && config.assets.hdri) {
    await addBlob(`${assetsFolder}/${config.assets.hdri}`, await urlToBlob(ENVIRONMENT_PRESET_ROOT + ENVIRONMENT_PRESET_FILES[state.environmentPreset]));
  }
  if (include.textures) await Promise.all(textureAssets.map(async (asset) => addBlob(`${assetsFolder}/textures/${asset.name}`, await urlToBlob(asset.url))));
  if (include.videos) await Promise.all(videoAssets.map(async (asset) => addBlob(`${assetsFolder}/videos/${asset.name}`, await urlToBlob(asset.url))));
  for (const target of config.imageTargets) {
    const data = getImageTarget(state.objects.get(target.id));
    if (data) await addBlob(`${assetsFolder}/${target.database}`, await urlToBlob(data.mindData));
  }
  return files;
}

function normalizeProjectRelativePath(path: string) {
  return path.replace(/\\/g, "/").replace(/^\/+/, "");
}

async function urlToBlob(url: string) {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`Could not read asset: ${url}`);
  return response.blob();
}

function blobToBase64(blob: Blob) {
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result).split(",", 2)[1] ?? "");
    reader.onerror = () => reject(reader.error ?? new Error("Could not encode export asset."));
    reader.readAsDataURL(blob);
  });
}

const round = (value: number) => Math.round(value * 1000) / 1000;

const formatCount = (value: number) => value >= 1_000_000
  ? `${(value / 1_000_000).toFixed(1)}m`
  : value >= 1_000
    ? `${(value / 1_000).toFixed(1)}k`
    : String(value);
