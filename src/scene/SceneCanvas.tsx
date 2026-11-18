import { Bounds, Grid, Html, OrbitControls, TransformControls, useEnvironment } from "@react-three/drei";
import { Canvas, ThreeEvent, useFrame, useThree } from "@react-three/fiber";
import type React from "react";
import { Suspense, useEffect, useMemo, useRef, useState } from "react";
import * as THREE from "three";
import { KTX2Loader } from "three/examples/jsm/loaders/KTX2Loader.js";
import { DRACOLoader } from "three/examples/jsm/loaders/DRACOLoader.js";
import { EXRLoader } from "three/examples/jsm/loaders/EXRLoader.js";
import { GLTF, GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { MeshoptDecoder } from "three/examples/jsm/libs/meshopt_decoder.module.js";
import { RGBELoader } from "three/examples/jsm/loaders/RGBELoader.js";
import { useLoader } from "@react-three/fiber";
import { useSceneStore } from "../state/sceneStore";
import type { HoverInteractionTag, ModelUpdateSnapshot, ObjectRegistry, SceneNode } from "../types";

let transformGizmoPointerActive = false;
const VIEWPORT_BACKGROUND = new THREE.Color("#17191f");

export function SceneCanvas() {
  return (
    <div className="stage3-canvas">
      <Canvas
        shadows
        camera={{ position: [4.5, 3.2, 6], fov: 45, near: 0.01, far: 1000 }}
        gl={{ antialias: true, preserveDrawingBuffer: true }}
      >
        <color attach="background" args={["#17191f"]} />
        <SceneContents />
        <WebXrPreviewRuntime />
      </Canvas>
      <MindArImageTargetPreview />
    </div>
  );
}

type BrowserXrSession = {
  addEventListener: (type: string, listener: () => void) => void;
  removeEventListener: (type: string, listener: () => void) => void;
  end: () => Promise<void>;
};

function WebXrPreviewRuntime() {
  const gl = useThree((state) => state.gl);
  const settings = useSceneStore((state) => state.xrSettings);
  const preview = useSceneStore((state) => state.xrPreview);
  const setPreview = useSceneStore((state) => state.setXrPreview);
  const setStopper = useSceneStore((state) => state.setXrPreviewStopper);

  useEffect(() => {
    if (!preview.active || settings.mode === "image-target") return;
    let session: BrowserXrSession | null = null;
    let cancelled = false;
    const start = async () => {
      const xr = (navigator as Navigator & { xr?: { requestSession: (mode: string, options?: Record<string, unknown>) => Promise<BrowserXrSession> } }).xr;
      if (!xr) {
        setPreview({ active: false, status: "error", error: "WebXR is not available in this browser or device." });
        return;
      }
      try {
        const isSurfaceMode = settings.mode === "ar-surface";
        session = await xr.requestSession(isSurfaceMode ? "immersive-ar" : "immersive-vr", isSurfaceMode
          ? { requiredFeatures: ["hit-test"], optionalFeatures: ["anchors", "light-estimation", "dom-overlay"] }
          : { optionalFeatures: ["local-floor", "hand-tracking"] });
        if (cancelled) {
          await session.end();
          return;
        }
        const onEnd = () => {
          setStopper(null);
          setPreview({ active: false, status: "idle", error: null });
        };
        session.addEventListener("end", onEnd);
        gl.xr.enabled = true;
        await gl.xr.setSession(session as never);
        setStopper(async () => {
          if (session) await session.end();
        });
        setPreview({ status: "active", error: null });
      } catch (error) {
        if (!cancelled) setPreview({ active: false, status: "error", error: error instanceof Error ? error.message : "Could not start the XR session." });
      }
    };
    void start();
    return () => {
      cancelled = true;
      setStopper(null);
      if (session) void session.end();
    };
  }, [gl, preview.active, setPreview, setStopper, settings.mode]);

  return null;
}

function MindArImageTargetPreview() {
  const settings = useSceneStore((state) => state.xrSettings);
  const preview = useSceneStore((state) => state.xrPreview);
  const models = useSceneStore((state) => state.models);
  const setPreview = useSceneStore((state) => state.setXrPreview);
  const setStopper = useSceneStore((state) => state.setXrPreviewStopper);
  const hostRef = useRef<HTMLDivElement>(null);
  const imageTarget = settings.imageTarget;

  useEffect(() => {
    if (!preview.active || settings.mode !== "image-target" || !imageTarget || !hostRef.current) return;
    const host = hostRef.current;
    let disposed = false;
    let mindar: {
      start: () => Promise<void>;
      stop: () => Promise<void>;
      renderer: THREE.WebGLRenderer;
      scene: THREE.Scene;
      camera: THREE.Camera;
      addAnchor: (index: number) => { group: THREE.Group };
    } | null = null;
    const start = async () => {
      const model = models[models.length - 1];
      if (!model) throw new Error("Import a GLB before starting Image Target preview.");
      const { MindARThree } = await import("mind-ar/dist/mindar-image-three.prod.js");
      if (disposed) return;
      mindar = new MindARThree({ container: host, imageTargetSrc: imageTarget.url });
      const anchor = mindar.addAnchor(0);
      const gltf = await new GLTFLoader().loadAsync(model.url);
      if (disposed) return;
      gltf.scene.scale.setScalar(settings.imageScale);
      anchor.group.add(gltf.scene);
      await mindar.start();
      if (disposed) return;
      mindar.renderer.setAnimationLoop(() => mindar?.renderer.render(mindar.scene, mindar.camera));
      setStopper(async () => {
        mindar?.renderer.setAnimationLoop(null);
        if (mindar) await mindar.stop();
      });
      setPreview({ status: "active", error: null });
    };
    void start().catch((error) => {
      if (!disposed) setPreview({ active: false, status: "error", error: error instanceof Error ? error.message : "Could not start MindAR preview." });
    });
    return () => {
      disposed = true;
      setStopper(null);
      if (mindar) {
        mindar.renderer.setAnimationLoop(null);
        void mindar.stop();
      }
      host.replaceChildren();
    };
  }, [imageTarget, models, preview.active, setPreview, setStopper, settings.imageScale, settings.mode]);

  return <div ref={hostRef} className={`mindar-preview ${preview.active && settings.mode === "image-target" ? "active" : ""}`} />;
}

function SceneContents() {
  const models = useSceneStore((state) => state.models);
  const hdri = useSceneStore((state) => state.hdri);
  const preset = useSceneStore((state) => state.environmentPreset);
  const environmentEnabled = useSceneStore((state) => state.environmentEnabled);
  const backgroundEnabled = useSceneStore((state) => state.backgroundEnabled);
  const environmentIntensity = useSceneStore((state) => state.environmentIntensity);
  const backgroundIntensity = useSceneStore((state) => state.backgroundIntensity);
  const environmentRotation = useSceneStore((state) => state.environmentRotation);
  const helpers = useSceneStore((state) => state.helpers);
  const selectedUuid = useSceneStore((state) => state.selectedUuid);
  const previewMode = useSceneStore((state) => state.previewMode);
  const transformMode = useSceneStore((state) => state.transformMode);
  const transformSpace = useSceneStore((state) => state.transformSpace);
  const objects = useSceneStore((state) => state.objects);
  const lockedObjects = useSceneStore((state) => state.lockedObjects);
  const lights = useSceneStore((state) => state.lights);
  const [orbitEnabled, setOrbitEnabled] = useState(true);
  const selected = selectedUuid ? objects.get(selectedUuid) ?? null : null;
  const transformTarget = selected && !lockedObjects[selected.uuid] ? getTransformTarget(selected) : null;

  return (
    <>
      <ViewportCameraBridge />
      <ViewportSizeSync />
      <ViewportInteractionController />
      <CameraControlsRig selected={selected} enabled={orbitEnabled} />
      {helpers.grid && <Grid args={[20, 20]} cellColor="#3f4555" sectionColor="#6d7486" fadeDistance={26} fadeStrength={0} infiniteGrid />}
      {helpers.axes && <axesHelper args={[2.5]} />}
      <Suspense fallback={<EnvironmentLoadFallback />}>
        {(environmentEnabled || backgroundEnabled) &&
          (hdri ? (
            <HdriEnvironment asset={hdri} environmentEnabled={environmentEnabled} backgroundEnabled={backgroundEnabled} intensity={environmentIntensity} backgroundIntensity={backgroundIntensity} rotation={environmentRotation} />
          ) : (
            <PresetEnvironment preset={preset} environmentEnabled={environmentEnabled} backgroundEnabled={backgroundEnabled} intensity={environmentIntensity} backgroundIntensity={backgroundIntensity} rotation={environmentRotation} />
          ))}
      </Suspense>
      <EnvironmentState enabled={environmentEnabled} background={backgroundEnabled} />
      <EditableLights />
      <MaterialEffectsRuntime />
      {lights.map((light) => (
        <ConfiguredLight key={light.id} config={light} showHelper={helpers.lights} />
      ))}
      {helpers.lights && <ImportedLightHelpers />}
      <Suspense fallback={<ModelLoadFallback />}>
        {models.length ? models.map((model) => <LoadedModel key={model.id} asset={model} />) : <EmptyStage />}
      </Suspense>
      <HoverInteractionRuntime />
      {!previewMode && transformTarget && (
        <>
          <EditableTransformControls object={transformTarget} mode={transformMode} space={transformSpace} onDraggingChange={setOrbitEnabled} />
          {helpers.bounds && selected instanceof THREE.Mesh && <SelectionBox object={selected} />}
        </>
      )}
      <ShadowCatcherObject />
      <mesh rotation={[-Math.PI / 2, 0, 0]}>
        <planeGeometry args={[40, 40]} />
        <meshBasicMaterial transparent opacity={0} depthWrite={false} />
      </mesh>
    </>
  );
}

function ViewportCameraBridge() {
  const camera = useThree((state) => state.camera);
  const setViewportCamera = useSceneStore((state) => state.setViewportCamera);

  useEffect(() => {
    if (!(camera instanceof THREE.PerspectiveCamera || camera instanceof THREE.OrthographicCamera)) return;
    setViewportCamera(camera);
    return () => setViewportCamera(null);
  }, [camera, setViewportCamera]);

  return null;
}

function ViewportInteractionController() {
  const gl = useThree((state) => state.gl);
  const camera = useThree((state) => state.camera);
  const objects = useSceneStore((state) => state.objects);
  const previewMode = useSceneStore((state) => state.previewMode);
  const selectObject = useSceneStore((state) => state.selectObject);
  const setHoveredInteractionTagIds = useSceneStore((state) => state.setHoveredInteractionTagIds);
  const roots = useMemo(() => Array.from(objects.values()).filter((object) => {
    const assetId = object.userData.glbStudioAssetId;
    return typeof assetId === "string" && object.parent?.userData.glbStudioAssetId !== assetId;
  }), [objects]);

  useEffect(() => {
    const element = gl.domElement;
    const raycaster = new THREE.Raycaster();
    const pointer = new THREE.Vector2();
    let pointerDown: { x: number; y: number; overGizmo: boolean } | null = null;

    const getModelHit = (event: PointerEvent) => {
      const bounds = element.getBoundingClientRect();
      pointer.set(((event.clientX - bounds.left) / bounds.width) * 2 - 1, -((event.clientY - bounds.top) / bounds.height) * 2 + 1);
      raycaster.setFromCamera(pointer, camera);
      const hit = raycaster.intersectObjects(roots, true).find((intersection) => isPickableModelMesh(intersection.object));
      if (!hit) return null;
      return { object: hit.object, root: getModelRoot(hit.object) };
    };

    const handlePointerDown = (event: PointerEvent) => {
      if (event.button !== 0) return;
      pointerDown = { x: event.clientX, y: event.clientY, overGizmo: transformGizmoPointerActive };
    };
    const handlePointerUp = (event: PointerEvent) => {
      if (event.button !== 0 || !pointerDown) return;
      const started = pointerDown;
      pointerDown = null;
      if (started.overGizmo || transformGizmoPointerActive || previewMode) return;
      if (Math.hypot(event.clientX - started.x, event.clientY - started.y) > 4) return;
      const hit = getModelHit(event);
      if (!hit) {
        selectObject(null);
        return;
      }
      const target = getEditableSelectionTarget(hit.object, hit.root);
      if (!useSceneStore.getState().lockedObjects[target.uuid]) selectObject(target.uuid);
    };
    const handlePointerMove = (event: PointerEvent) => {
      if (!previewMode) return;
      const hit = getModelHit(event);
      if (!hit) {
        setHoveredInteractionTagIds([]);
        return;
      }
      setHoveredInteractionTagIds(getHoverTagIdsForObject(hit.object, hit.root, useSceneStore.getState().interactionTags));
    };
    const handlePointerLeave = () => setHoveredInteractionTagIds([]);

    element.addEventListener("pointerdown", handlePointerDown, { capture: true });
    element.addEventListener("pointerup", handlePointerUp, { capture: true });
    element.addEventListener("pointermove", handlePointerMove, { capture: true });
    element.addEventListener("pointerleave", handlePointerLeave);
    return () => {
      element.removeEventListener("pointerdown", handlePointerDown, { capture: true });
      element.removeEventListener("pointerup", handlePointerUp, { capture: true });
      element.removeEventListener("pointermove", handlePointerMove, { capture: true });
      element.removeEventListener("pointerleave", handlePointerLeave);
    };
  }, [camera, gl, previewMode, roots, selectObject, setHoveredInteractionTagIds]);

  return null;
}

function isPickableModelMesh(object: THREE.Object3D) {
  if (!(object instanceof THREE.Mesh) || !isObjectVisible(object)) return false;
  let current: THREE.Object3D | null = object;
  while (current) {
    if (current.userData.stage3HoverOutline || current.userData.stage3HoverWireframe || current.userData.stage3SelectionHelper) return false;
    current = current.parent;
  }
  return true;
}

function isObjectVisible(object: THREE.Object3D) {
  let current: THREE.Object3D | null = object;
  while (current) {
    if (!current.visible) return false;
    current = current.parent;
  }
  return true;
}

function getModelRoot(object: THREE.Object3D) {
  const assetId = object.userData.glbStudioAssetId;
  let root = object;
  while (root.parent?.userData.glbStudioAssetId === assetId) root = root.parent as THREE.Object3D;
  return root;
}

function ViewportSizeSync() {
  const camera = useThree((state) => state.camera);
  const size = useThree((state) => state.size);
  const invalidate = useThree((state) => state.invalidate);

  useEffect(() => {
    if (size.height <= 0) return;
    if (camera instanceof THREE.PerspectiveCamera) {
      camera.aspect = size.width / size.height;
      camera.updateProjectionMatrix();
    }
    if (camera instanceof THREE.OrthographicCamera) {
      const halfHeight = (camera.top - camera.bottom) / 2;
      const halfWidth = halfHeight * (size.width / size.height);
      camera.left = -halfWidth;
      camera.right = halfWidth;
      camera.updateProjectionMatrix();
    }
    invalidate();
  }, [camera, invalidate, size.height, size.width]);

  return null;
}

function CameraControlsRig({ selected, enabled }: { selected: THREE.Object3D | null; enabled: boolean }) {
  const controlsRef = useRef<any>(null);
  const camera = useThree((state) => state.camera);
  const gl = useThree((state) => state.gl);
  const size = useThree((state) => state.size);
  const setTransformMode = useSceneStore((state) => state.setTransformMode);
  const setEnvironmentRotation = useSceneStore((state) => state.setEnvironmentRotation);
  const commitHistory = useSceneStore((state) => state.commitHistory);
  const activeViewportView = useSceneStore((state) => state.activeViewportView);
  const objects = useSceneStore((state) => state.objects);

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      const target = event.target;
      if (target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement || target instanceof HTMLSelectElement) return;

      const key = event.key.toLowerCase();
      if (key === "w") {
        setTransformMode("translate");
        return;
      }
      if (key === "e") {
        setTransformMode("scale");
        return;
      }
      if (key === "r" || key === "t") {
        setTransformMode("rotate");
        return;
      }
      if (key === "f") {
        event.preventDefault();
        frameObject(camera, controlsRef.current, selected);
      }
    };

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [camera, selected, setTransformMode]);

  useEffect(() => {
    applyViewportView(activeViewportView, camera, controlsRef.current, objects, size);
  }, [activeViewportView, camera, objects, size]);

  useFrame(() => {
    if (controlsRef.current) controlsRef.current.autoRotate = Boolean(camera.userData.stage3AutoRotate);
    if (!activeViewportView.startsWith("camera:")) return;
    const source = objects.get(activeViewportView.replace("camera:", ""));
    if (!(source instanceof THREE.Camera)) return;
    syncViewportCameraToSceneCamera(camera, source, controlsRef.current, size);
  });

  useEffect(() => {
    const element = gl.domElement;
    let rightZooming = false;
    let rotatingEnvironment = false;

    const stopOrbitGesture = (event: PointerEvent | WheelEvent) => {
      event.preventDefault();
      event.stopPropagation();
      if ("stopImmediatePropagation" in event) event.stopImmediatePropagation();
    };

    const dollyByPixels = (deltaX: number) => {
      if (!(camera instanceof THREE.PerspectiveCamera)) return;
      const controls = controlsRef.current;
      const target = controls?.target ?? new THREE.Vector3();
      const direction = camera.position.clone().sub(target);
      const scale = Math.exp(-deltaX * 0.006);
      const minDistance = 0.05;
      const maxDistance = 10000;
      const nextDistance = THREE.MathUtils.clamp(direction.length() * scale, minDistance, maxDistance);

      camera.position.copy(target).add(direction.normalize().multiplyScalar(nextDistance));
      camera.updateProjectionMatrix();
      controls?.update();
    };

    const handleContextMenu = (event: MouseEvent) => event.preventDefault();

    const handleWheel = (event: WheelEvent) => {
      stopOrbitGesture(event);
      dollyByPixels(-event.deltaY);
    };

    const handlePointerDown = (event: PointerEvent) => {
      if (event.shiftKey) {
        commitHistory();
        rotatingEnvironment = true;
        stopOrbitGesture(event);
        element.setPointerCapture(event.pointerId);
        return;
      }

      if (event.button === 2) {
        rightZooming = true;
        stopOrbitGesture(event);
        element.setPointerCapture(event.pointerId);
      }
    };

    const handlePointerMove = (event: PointerEvent) => {
      if (rotatingEnvironment) {
        stopOrbitGesture(event);
        setEnvironmentRotation(useSceneStore.getState().environmentRotation + event.movementX * 0.008);
        return;
      }

      if (rightZooming) {
        stopOrbitGesture(event);
        dollyByPixels(event.movementX);
      }
    };

    const handlePointerUp = (event: PointerEvent) => {
      if (rightZooming || rotatingEnvironment) {
        stopOrbitGesture(event);
        if (element.hasPointerCapture(event.pointerId)) element.releasePointerCapture(event.pointerId);
      }
      rightZooming = false;
      rotatingEnvironment = false;
    };

    element.addEventListener("contextmenu", handleContextMenu);
    element.addEventListener("wheel", handleWheel, { capture: true, passive: false });
    element.addEventListener("pointerdown", handlePointerDown, { capture: true });
    element.addEventListener("pointermove", handlePointerMove, { capture: true });
    element.addEventListener("pointerup", handlePointerUp, { capture: true });
    element.addEventListener("pointercancel", handlePointerUp, { capture: true });

    return () => {
      element.removeEventListener("contextmenu", handleContextMenu);
      element.removeEventListener("wheel", handleWheel, { capture: true });
      element.removeEventListener("pointerdown", handlePointerDown, { capture: true });
      element.removeEventListener("pointermove", handlePointerMove, { capture: true });
      element.removeEventListener("pointerup", handlePointerUp, { capture: true });
      element.removeEventListener("pointercancel", handlePointerUp, { capture: true });
    };
  }, [camera, commitHistory, gl, setEnvironmentRotation]);

  return (
    <OrbitControls
      ref={controlsRef}
      makeDefault
      enabled={enabled && !activeViewportView.startsWith("camera:")}
      enableDamping
      dampingFactor={0.08}
      rotateSpeed={0.72}
      panSpeed={0.82}
      zoomSpeed={0.9}
      screenSpacePanning
      mouseButtons={{
        LEFT: THREE.MOUSE.ROTATE,
        MIDDLE: THREE.MOUSE.PAN,
        RIGHT: THREE.MOUSE.PAN,
      }}
      touches={{
        ONE: THREE.TOUCH.ROTATE,
        TWO: THREE.TOUCH.DOLLY_PAN,
      }}
    />
  );
}

function EnvironmentState({ enabled, background }: { enabled: boolean; background: boolean }) {
  const scene = useThree((state) => state.scene);

  useFrame(() => {
    if (!enabled && scene.environment) scene.environment = null;
  });

  useEffect(() => {
    if (!enabled) scene.environment = null;
    if (!background) scene.background = VIEWPORT_BACKGROUND;
  });

  return null;
}

function HdriEnvironment({
  asset,
  environmentEnabled,
  backgroundEnabled,
  intensity,
  backgroundIntensity,
  rotation,
}: {
  asset: { name: string; url: string };
  environmentEnabled: boolean;
  backgroundEnabled: boolean;
  intensity: number;
  backgroundIntensity: number;
  rotation: number;
}) {
  const gl = useThree((state) => state.gl);
  const scene = useThree((state) => state.scene);
  const texture = useLoader(asset.name.toLowerCase().endsWith(".exr") ? EXRLoader : RGBELoader, asset.url);

  useEffect(() => {
    texture.mapping = THREE.EquirectangularReflectionMapping;

    const pmrem = new THREE.PMREMGenerator(gl);
    const environmentMap = pmrem.fromEquirectangular(texture).texture;

    scene.environment = environmentEnabled ? environmentMap : null;
    scene.background = backgroundEnabled ? texture : null;
    scene.environmentIntensity = intensity;
    scene.backgroundIntensity = backgroundIntensity;

    return () => {
      if (scene.environment === environmentMap) scene.environment = null;
      if (scene.background === texture) scene.background = null;
      environmentMap.dispose();
      pmrem.dispose();
    };
  }, [backgroundEnabled, backgroundIntensity, environmentEnabled, gl, intensity, scene, texture]);

  useEffect(() => {
    scene.environmentRotation.set(0, rotation, 0);
    scene.backgroundRotation.set(0, rotation, 0);
  }, [rotation, scene]);

  return null;
}

function PresetEnvironment({
  preset,
  environmentEnabled,
  backgroundEnabled,
  intensity,
  backgroundIntensity,
  rotation,
}: {
  preset: "studio" | "city" | "warehouse" | "sunset" | "forest" | "apartment";
  environmentEnabled: boolean;
  backgroundEnabled: boolean;
  intensity: number;
  backgroundIntensity: number;
  rotation: number;
}) {
  const scene = useThree((state) => state.scene);
  const texture = useEnvironment({ preset });

  useEffect(() => {
    scene.environment = environmentEnabled ? texture : null;
    scene.background = backgroundEnabled ? texture : null;
    scene.environmentIntensity = intensity;
    scene.backgroundIntensity = backgroundIntensity;
    return () => {
      if (scene.environment === texture) scene.environment = null;
      if (scene.background === texture) scene.background = null;
    };
  }, [backgroundEnabled, backgroundIntensity, environmentEnabled, intensity, scene, texture]);

  useEffect(() => {
    scene.environmentRotation.set(0, rotation, 0);
    scene.backgroundRotation.set(0, rotation, 0);
  }, [rotation, scene]);

  return null;
}

function MaterialEffectsRuntime() {
  const objects = useSceneStore((state) => state.objects);
  const effects = useSceneStore((state) => state.materialEffects);

  return (
    <>
      {Object.entries(effects).map(([uuid, config]) => {
        const object = objects.get(uuid);
        if (!(object instanceof THREE.Mesh)) return null;
        return <MeshMaterialEffects key={uuid} mesh={object} config={config} />;
      })}
    </>
  );
}

function MeshMaterialEffects({ mesh, config }: { mesh: THREE.Mesh; config: ReturnType<typeof useSceneStore.getState>["materialEffects"][string] }) {
  const material = Array.isArray(mesh.material) ? mesh.material[0] : mesh.material;
  const standardMaterial = material instanceof THREE.MeshStandardMaterial ? material : null;
  const videoTextureRef = useRef<THREE.VideoTexture | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);

  useEffect(() => {
    if (!standardMaterial || !standardMaterial.userData.glbStudioOriginals) {
      if (standardMaterial) {
        standardMaterial.userData.glbStudioOriginals = {
          map: standardMaterial.map,
          emissive: standardMaterial.emissive.clone(),
          emissiveIntensity: standardMaterial.emissiveIntensity,
        };
      }
    }
  }, [standardMaterial]);

  useEffect(() => {
    if (!standardMaterial) return;
    const originals = standardMaterial.userData.glbStudioOriginals;

    if (!config.video.enabled || !config.video.url) {
      if (videoTextureRef.current && standardMaterial.map === videoTextureRef.current) {
        standardMaterial.map = originals?.map ?? null;
        standardMaterial.needsUpdate = true;
      }
      videoTextureRef.current?.dispose();
      videoTextureRef.current = null;
      videoRef.current?.pause();
      videoRef.current = null;
      return;
    }

    const video = document.createElement("video");
    video.src = config.video.url;
    video.muted = config.video.muted;
    video.loop = config.video.loop;
    video.playsInline = true;
    video.crossOrigin = "anonymous";
    video.autoplay = true;

    const texture = new THREE.VideoTexture(video);
    texture.colorSpace = THREE.SRGBColorSpace;
    texture.wrapS = THREE.RepeatWrapping;
    texture.wrapT = THREE.RepeatWrapping;

    standardMaterial.map = texture;
    standardMaterial.needsUpdate = true;
    videoTextureRef.current = texture;
    videoRef.current = video;
    video.play().catch(() => undefined);

    return () => {
      if (standardMaterial.map === texture) {
        standardMaterial.map = originals?.map ?? null;
        standardMaterial.needsUpdate = true;
      }
      video.pause();
      texture.dispose();
    };
  }, [config.video.enabled, config.video.loop, config.video.muted, config.video.url, standardMaterial]);

  useFrame((state, delta) => {
    if (!standardMaterial) return;
    const originals = standardMaterial.userData.glbStudioOriginals;
    const map = standardMaterial.map;

    if (config.panner.enabled && map) {
      map.wrapS = THREE.RepeatWrapping;
      map.wrapT = THREE.RepeatWrapping;
      map.offset.x = (map.offset.x + config.panner.speedU * delta) % 1;
      map.offset.y = (map.offset.y + config.panner.speedV * delta) % 1;
    }

    if (config.pulse.enabled) {
      const wave = (Math.sin(state.clock.elapsedTime * Math.PI * 2 * config.pulse.speed) + 1) * 0.5;
      standardMaterial.emissive.set(config.pulse.color);
      standardMaterial.emissiveIntensity = wave * config.pulse.intensity;
    } else if (originals) {
      standardMaterial.emissive.copy(originals.emissive);
      standardMaterial.emissiveIntensity = originals.emissiveIntensity;
    }
  });

  return null;
}

function EditableTransformControls({
  object,
  mode,
  space,
  onDraggingChange,
}: {
  object: THREE.Object3D;
  mode: "translate" | "rotate" | "scale";
  space: "world" | "local";
  onDraggingChange: (enabled: boolean) => void;
}) {
  const transformRef = useRef<any>(null);
  const gl = useThree((state) => state.gl);
  const commitHistory = useSceneStore((state) => state.commitHistory);
  const animationPlayingRef = useRef(false);
  const setAnimationPlaying = useSceneStore((state) => state.setAnimationPlaying);

  useEffect(() => {
    const controls = transformRef.current;
    if (!controls) return;

    const handleDragChange = (event: { value: boolean }) => {
      if (event.value) {
        commitHistory();
        animationPlayingRef.current = useSceneStore.getState().animation.playing;
        if (animationPlayingRef.current) setAnimationPlaying(false);
      } else if (animationPlayingRef.current) {
        setAnimationPlaying(true);
      }
      onDraggingChange(!event.value);
    };
    controls.addEventListener("dragging-changed", handleDragChange);
    return () => controls.removeEventListener("dragging-changed", handleDragChange);
  }, [commitHistory, onDraggingChange, setAnimationPlaying]);

  useEffect(() => {
    const element = gl.domElement;
    const markGizmoPointer = () => {
      if (!transformRef.current?.axis) return;
      transformGizmoPointerActive = true;
      requestAnimationFrame(() => {
        transformGizmoPointerActive = false;
      });
    };
    element.addEventListener("pointerdown", markGizmoPointer, { capture: true });
    return () => element.removeEventListener("pointerdown", markGizmoPointer, { capture: true });
  }, [gl]);

  return <TransformControls ref={transformRef} object={object} mode={mode} space={space} size={0.85} onMouseDown={() => { transformGizmoPointerActive = true; }} onMouseUp={() => { transformGizmoPointerActive = false; }} />;
}

function EmptyStage() {
  return (
    <group>
      <mesh castShadow position={[0, 0.55, 0]}>
        <boxGeometry args={[1.1, 1.1, 1.1]} />
        <meshStandardMaterial color="#5f7dff" metalness={0.1} roughness={0.45} />
      </mesh>
    </group>
  );
}

function LoadedModel({ asset }: { asset: { id: string; name: string; url: string } }) {
  const gl = useThree((state) => state.gl);
  const gltf = useLoader(GLTFLoader, asset.url, (loader) => {
    const dracoLoader = new DRACOLoader();
    dracoLoader.setDecoderPath("/draco/");
    loader.setDRACOLoader(dracoLoader);

    const ktx2Loader = new KTX2Loader();
    ktx2Loader.setTranscoderPath("/basis/");
    ktx2Loader.detectSupport(gl);
    loader.setKTX2Loader(ktx2Loader);
    loader.setMeshoptDecoder(MeshoptDecoder);
  }) as GLTF;
  const setSceneObjects = useSceneStore((state) => state.setSceneObjects);
  const setAnimationClips = useSceneStore((state) => state.setAnimationClips);
  const clearModelUpdateSnapshot = useSceneStore((state) => state.clearModelUpdateSnapshot);
  const animation = useSceneStore((state) => state.animation);
  const setAnimationTime = useSceneStore((state) => state.setAnimationTime);
  const setActiveClip = useSceneStore((state) => state.setActiveClip);
  const mixerRef = useRef<THREE.AnimationMixer | null>(null);
  const actionsRef = useRef<Map<string, THREE.AnimationAction>>(new Map());
  const activeActionRef = useRef<THREE.AnimationAction | null>(null);
  const group = useMemo(() => gltf.scene, [gltf.scene]);

  useEffect(() => {
    assignSourceIdentity(group);
    group.traverse((object) => {
      object.userData.glbStudioAssetId = asset.id;
    });
    const state = useSceneStore.getState();
    const updateSnapshot = state.modelRestoreSnapshots[asset.id] ?? state.modelUpdateSnapshot;
    if (updateSnapshot) applyModelUpdateSnapshot(group, updateSnapshot);

    const registry: ObjectRegistry = new Map();
    const nodes: SceneNode[] = [];
    group.traverse((object) => {
      const isMaterialPart = isLikelyBlenderMaterialPart(object, group);
      const isMeshPayload = isLikelyBlenderMeshPayload(object, group);
      registry.set(object.uuid, object);
      if (isMaterialPart || isMeshPayload) {
        if (object instanceof THREE.Mesh) {
          object.castShadow = true;
          object.receiveShadow = true;
        }
        return;
      }
      nodes.push({
        uuid: object.uuid,
        parentUuid: getOutlineParentUuid(object, group),
        assetId: asset.id,
        assetName: asset.name,
        name: object === group ? asset.name.replace(/\.(glb|gltf)$/i, "") : object.name || object.type,
        type: object.type,
        depth: getDepth(object, group),
        visible: object.visible,
        isMesh: object instanceof THREE.Mesh,
        isCamera: object instanceof THREE.Camera,
        isLight: object instanceof THREE.Light,
      });
      if (object instanceof THREE.Mesh) {
        object.castShadow = true;
        object.receiveShadow = true;
      }
    });
    setSceneObjects(asset.id, nodes, registry);
    setAnimationClips(gltf.animations.map((clip) => clip.name || `Clip ${clip.uuid}`));
    if (updateSnapshot) clearModelUpdateSnapshot();
    mixerRef.current = new THREE.AnimationMixer(group);
    actionsRef.current.clear();
    gltf.animations.forEach((clip) => {
      const name = clip.name || `Clip ${clip.uuid}`;
      actionsRef.current.set(name, mixerRef.current!.clipAction(clip));
    });
    return () => {
      mixerRef.current?.stopAllAction();
      mixerRef.current = null;
      actionsRef.current.clear();
    };
  }, [asset.id, clearModelUpdateSnapshot, gltf.animations, group, setAnimationClips, setSceneObjects]);

  useEffect(() => {
    if (!animation.activeClip) return;
    const action = actionsRef.current.get(animation.activeClip);
    if (!action) return;
    activeActionRef.current?.stop();
    action.reset();
    action.paused = !animation.playing;
    action.timeScale = animation.speed;
    action.setLoop(animation.loop ? THREE.LoopRepeat : THREE.LoopOnce, Infinity);
    activeActionRef.current = action;
    setActiveClip(animation.activeClip, action.getClip().duration, animation.time);
    if (animation.playing) action.play();
  }, [animation.activeClip]);

  useEffect(() => {
    const action = activeActionRef.current;
    if (!action) return;
    action.paused = !animation.playing;
    if (animation.playing && !action.isRunning()) action.play();
  }, [animation.playing]);

  useEffect(() => {
    const action = activeActionRef.current;
    if (!action) return;
    action.setLoop(animation.loop ? THREE.LoopRepeat : THREE.LoopOnce, Infinity);
  }, [animation.loop]);

  useEffect(() => {
    if (activeActionRef.current) activeActionRef.current.timeScale = animation.speed;
  }, [animation.speed]);

  useEffect(() => {
    if (!activeActionRef.current || animation.playing) return;
    activeActionRef.current.time = animation.time;
    mixerRef.current?.update(0);
  }, [animation.playing, animation.time]);

  useFrame((_, delta) => {
    if (!mixerRef.current || !activeActionRef.current || !animation.playing) return;
    mixerRef.current.update(delta * animation.speed);
    setAnimationTime(activeActionRef.current.time % Math.max(activeActionRef.current.getClip().duration, 0.001));
  });

  return <primitive object={group} />;
}

function getHoverTagIdsForObject(object: THREE.Object3D, root: THREE.Object3D, tags: HoverInteractionTag[]) {
  const ancestorIds = new Set<string>();
  let current: THREE.Object3D | null = object;
  while (current) {
    ancestorIds.add(current.uuid);
    if (current === root) break;
    current = current.parent;
  }
  return tags.filter((tag) => tag.trigger === "hover" && tag.objectUuids.some((uuid) => ancestorIds.has(uuid))).map((tag) => tag.id);
}

type HoverMaterialRecord = {
  material: THREE.MeshStandardMaterial;
  emissive: THREE.Color;
  emissiveIntensity: number;
  effects: HoverInteractionTag["effects"][];
};

function HoverInteractionRuntime() {
  const previewMode = useSceneStore((state) => state.previewMode);
  const hoveredIds = useSceneStore((state) => state.hoveredInteractionTagIds);
  const tags = useSceneStore((state) => state.interactionTags);
  const objects = useSceneStore((state) => state.objects);
  const materialsRef = useRef<HoverMaterialRecord[]>([]);
  const transformsRef = useRef<Array<{ object: THREE.Object3D; scale: THREE.Vector3 }>>([]);
  const outlinesRef = useRef<THREE.Object3D[]>([]);
  const activeTags = useMemo(() => tags.filter((tag) => previewMode && hoveredIds.includes(tag.id)), [hoveredIds, previewMode, tags]);

  useEffect(() => {
    materialsRef.current.forEach(({ material, emissive, emissiveIntensity }) => {
      material.emissive.copy(emissive);
      material.emissiveIntensity = emissiveIntensity;
    });
    transformsRef.current.forEach(({ object, scale }) => object.scale.copy(scale));
    outlinesRef.current.forEach(disposeHoverVisual);
    materialsRef.current = [];
    transformsRef.current = [];
    outlinesRef.current = [];

    const meshEffects = new Map<THREE.MeshStandardMaterial, HoverMaterialRecord>();
    const transformed = new Set<THREE.Object3D>();
    activeTags.forEach((tag) => {
      tag.objectUuids.forEach((uuid) => {
        const target = objects.get(uuid);
        if (!target) return;
        if (tag.effects.scale.enabled && !transformed.has(target)) {
          transformsRef.current.push({ object: target, scale: target.scale.clone() });
          target.scale.multiplyScalar(tag.effects.scale.amount);
          transformed.add(target);
        }
        target.traverse((child) => {
          if (child.userData.stage3HoverOutline || child.userData.stage3HoverWireframe) return;
          if (!(child instanceof THREE.Mesh)) return;
          const sourceMaterials = Array.isArray(child.material) ? child.material : [child.material];
          sourceMaterials.forEach((material) => {
            if (!(material instanceof THREE.MeshStandardMaterial)) return;
            const record = meshEffects.get(material) ?? {
              material,
              emissive: material.emissive.clone(),
              emissiveIntensity: material.emissiveIntensity,
              effects: [],
            };
            record.effects.push(tag.effects);
            meshEffects.set(material, record);
          });
          const wireframe = tag.effects.wireframe ?? { enabled: false, color: "#7dff93", thickness: 1, style: "solid" as const };
          if (wireframe.enabled) {
            const geometry = new THREE.EdgesGeometry(child.geometry);
            const material = wireframe.style === "dashed"
              ? new THREE.LineDashedMaterial({ color: wireframe.color, dashSize: 0.12, gapSize: 0.08, linewidth: wireframe.thickness })
              : new THREE.LineBasicMaterial({ color: wireframe.color, linewidth: wireframe.thickness });
            const outline = new THREE.LineSegments(geometry, material);
            outline.userData.stage3HoverWireframe = true;
            outline.renderOrder = 1;
            if (outline instanceof THREE.LineSegments && material instanceof THREE.LineDashedMaterial) outline.computeLineDistances();
            child.add(outline);
            outlinesRef.current.push(outline);
          }
          if (tag.effects.outline.enabled) {
            const outlineMaterial = tag.effects.outline.style === "dashed"
              ? new THREE.ShaderMaterial({
                uniforms: { color: { value: new THREE.Color(tag.effects.outline.color) } },
                vertexShader: "void main() { gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }",
                fragmentShader: "uniform vec3 color; void main() { if (mod(gl_FragCoord.x + gl_FragCoord.y, 12.0) > 6.0) discard; gl_FragColor = vec4(color, 1.0); }",
                side: THREE.BackSide,
                depthWrite: false,
              })
              : new THREE.MeshBasicMaterial({ color: tag.effects.outline.color, side: THREE.BackSide, depthWrite: false });
            const outline = new THREE.Mesh(child.geometry, outlineMaterial);
            const expansion = 1 + tag.effects.outline.thickness * 0.008;
            outline.scale.setScalar(expansion);
            outline.userData.stage3HoverOutline = true;
            outline.renderOrder = 2;
            child.add(outline);
            outlinesRef.current.push(outline);
          }
        });
      });
    });
    materialsRef.current = [...meshEffects.values()];

    return () => {
      materialsRef.current.forEach(({ material, emissive, emissiveIntensity }) => {
        material.emissive.copy(emissive);
        material.emissiveIntensity = emissiveIntensity;
      });
      transformsRef.current.forEach(({ object, scale }) => object.scale.copy(scale));
      outlinesRef.current.forEach(disposeHoverVisual);
      materialsRef.current = [];
      transformsRef.current = [];
      outlinesRef.current = [];
    };
  }, [activeTags, objects]);

  useFrame(({ clock }) => {
    materialsRef.current.forEach(({ material, emissive, emissiveIntensity, effects }) => {
      const nextColor = emissive.clone();
      let nextIntensity = emissiveIntensity;
      effects.forEach((effect) => {
        if (effect.lighting.enabled) {
          const amount = compressHoverIntensity(effect.lighting.intensity);
          nextColor.lerp(new THREE.Color(effect.lighting.color), amount);
          nextIntensity = Math.max(nextIntensity, amount);
        }
        if (effect.pulse.enabled) {
          const pulse = effect.pulse.intensity * (0.5 + 0.5 * Math.sin(clock.elapsedTime * effect.pulse.speed * Math.PI * 2));
          const amount = compressHoverIntensity(pulse);
          nextColor.lerp(new THREE.Color(effect.pulse.color), amount);
          nextIntensity = Math.max(nextIntensity, amount);
        }
      });
      material.emissive.copy(nextColor);
      material.emissiveIntensity = nextIntensity;
    });
  });

  return null;
}

function compressHoverIntensity(value: number) {
  return Math.min(0.9, Math.log1p(Math.max(0, value)) / Math.log(9));
}

function disposeHoverVisual(visual: THREE.Object3D) {
  visual.removeFromParent();
  if (visual instanceof THREE.Mesh || visual instanceof THREE.LineSegments) {
    if (visual.userData.stage3HoverWireframe) visual.geometry.dispose();
    const materials = Array.isArray(visual.material) ? visual.material : [visual.material];
    materials.forEach((material) => material.dispose());
  }
}

function getEditableSelectionTarget(
  object: THREE.Object3D,
  root: THREE.Object3D,
): THREE.Object3D {
  if ((object.userData.stage3HoverOutline || object.userData.stage3HoverWireframe) && object.parent) return object.parent;

  let current: THREE.Object3D | null = object;
  while (current && current !== root) {
    if (
      current instanceof THREE.Bone ||
      current.parent instanceof THREE.Bone
    ) {
      return root;
    }
    current = current.parent;
  }
  return object;
}

function getTransformTarget(object: THREE.Object3D): THREE.Object3D {
  return object;
}

function isLikelyBlenderMaterialPart(object: THREE.Object3D, root: THREE.Object3D): boolean {
  return Boolean(getBlenderMaterialPartParent(object, root));
}

function isLikelyBlenderMeshPayload(object: THREE.Object3D, root: THREE.Object3D): boolean {
  return Boolean(getBlenderMeshPayloadParent(object, root));
}

function getBlenderMeshPayloadParent(object: THREE.Object3D, root?: THREE.Object3D): THREE.Object3D | null {
  if (!(object instanceof THREE.Mesh) || !object.parent || object.parent === root) return null;
  const parent = object.parent;
  if (parent instanceof THREE.Bone) return null;
  if (!parent.name) return null;
  const meshChildren = parent.children.filter((child): child is THREE.Mesh => child instanceof THREE.Mesh);
  const hasOnlyMeshPayloadChildren = parent.children.every((child) => child instanceof THREE.Mesh);
  if (meshChildren.length === 1 && parent.children[0] === object) return parent;
  if (meshChildren.length > 1 && hasOnlyMeshPayloadChildren) return parent;
  return null;
}

function getBlenderMaterialPartParent(object: THREE.Object3D, root?: THREE.Object3D): THREE.Object3D | null {
  if (!(object instanceof THREE.Mesh) || !object.parent || object.parent === root) return null;
  const parent = object.parent;
  if (!parent.name) return null;

  const meshChildren = parent.children.filter((child): child is THREE.Mesh => child instanceof THREE.Mesh);
  if (meshChildren.length < 2) return null;

  const parentBase = normalizeGeneratedPrimitiveName(parent.name);
  const childrenLookGenerated = meshChildren.every((child) => {
    const childBase = normalizeGeneratedPrimitiveName(child.name);
    return childBase === parentBase || childBase.startsWith(`${parentBase}_`) || childBase.startsWith(`${parentBase}.`);
  });

  return childrenLookGenerated ? parent : null;
}

function normalizeGeneratedPrimitiveName(name: string) {
  return name
    .trim()
    .replace(/\.\d{3}$/i, "")
    .replace(/_\d+$/i, "")
    .toLowerCase();
}

function assignSourceIdentity(root: THREE.Object3D) {
  root.traverse((object) => {
    object.userData.glbStudioSourceName = object.name || object.type;
    object.userData.glbStudioSourcePath = getObjectPath(object);
  });
}

function applyModelUpdateSnapshot(root: THREE.Object3D, snapshot: ModelUpdateSnapshot) {
  const objectBySourcePath = new Map(snapshot.objects.map((object) => [object.sourcePath || object.path, object]));
  const objectBySourceNameAndType = new Map(snapshot.objects.map((object) => [`${object.sourceName || object.name}:${object.type}`, object]));
  const objectByPath = new Map(snapshot.objects.map((object) => [object.path, object]));
  const objectByNameAndType = new Map(snapshot.objects.map((object) => [`${object.name}:${object.type}`, object]));
  const materialByName = new Map(snapshot.materials.filter((material) => material.name).map((material) => [material.name, material]));
  const materialByMeshAndIndex = new Map(snapshot.materials.map((material) => [`${material.meshPath}:${material.index}`, material]));

  root.traverse((object) => {
    const sourcePath = getSourcePath(object);
    const sourceName = getSourceName(object);
    const objectSnapshot =
      objectBySourcePath.get(sourcePath) ??
      objectBySourceNameAndType.get(`${sourceName}:${object.type}`) ??
      objectByPath.get(getObjectPath(object)) ??
      objectByNameAndType.get(`${object.name}:${object.type}`);
    if (objectSnapshot) {
      object.name = objectSnapshot.name;
      object.userData.glbStudioLocked = objectSnapshot.locked;
      object.visible = objectSnapshot.visible;
      object.position.fromArray(objectSnapshot.position);
      object.rotation.set(objectSnapshot.rotation[0], objectSnapshot.rotation[1], objectSnapshot.rotation[2]);
      object.scale.fromArray(objectSnapshot.scale);
      if (object instanceof THREE.Mesh) {
        object.castShadow = objectSnapshot.castShadow;
        object.receiveShadow = objectSnapshot.receiveShadow;
      }
    }

    if (!(object instanceof THREE.Mesh)) return;
    const materials = Array.isArray(object.material) ? object.material : [object.material];
    materials.forEach((material, index) => {
      if (!(material instanceof THREE.MeshStandardMaterial)) return;
      const materialSnapshot =
        (material.name ? materialByName.get(material.name) : null) ?? materialByMeshAndIndex.get(`${getSourcePath(object)}:${index}`);
      if (!materialSnapshot) return;
      if (materialSnapshot.textureSlots) {
        material.userData.glbStudioTextureSlots = materialSnapshot.textureSlots;
        restoreMaterialTextures(material, materialSnapshot.textureSlots);
      }
      material.color.set(materialSnapshot.color);
      material.roughness = materialSnapshot.roughness;
      material.metalness = materialSnapshot.metalness;
      material.emissive.set(materialSnapshot.emissive);
      material.emissiveIntensity = materialSnapshot.emissiveIntensity;
      material.normalScale.fromArray(materialSnapshot.normalScale);
      material.opacity = materialSnapshot.opacity;
      material.transparent = materialSnapshot.transparent;
      material.envMapIntensity = materialSnapshot.envMapIntensity;
      material.wireframe = materialSnapshot.wireframe;
      if (materialSnapshot.uvTiling) {
        material.userData.glbStudioUvTiling = materialSnapshot.uvTiling;
        [material.map, material.roughnessMap, material.metalnessMap, material.normalMap, material.aoMap, material.emissiveMap]
          .filter((texture): texture is THREE.Texture => Boolean(texture))
          .forEach((texture) => {
            texture.wrapS = THREE.RepeatWrapping;
            texture.wrapT = THREE.RepeatWrapping;
            texture.repeat.set(materialSnapshot.uvTiling![0], materialSnapshot.uvTiling![1]);
          });
      }
      material.needsUpdate = true;
    });
  });
}

function restoreMaterialTextures(material: THREE.MeshStandardMaterial, rawSlots: unknown) {
  const slots = rawSlots as Partial<
    Record<"map" | "normalMap" | "roughnessMap" | "metalnessMap" | "aoMap" | "emissiveMap", { enabled: boolean; name: string; url: string }>
  >;
  const colorSlots = new Set(["map", "emissiveMap"]);
  Object.entries(slots).forEach(([slot, meta]) => {
    if (!meta?.enabled || !meta.url) return;
    const texture = new THREE.TextureLoader().load(meta.url, () => {
      material.needsUpdate = true;
    });
    texture.name = meta.name;
    texture.flipY = false;
    texture.wrapS = THREE.RepeatWrapping;
    texture.wrapT = THREE.RepeatWrapping;
    texture.colorSpace = colorSlots.has(slot) ? THREE.SRGBColorSpace : THREE.NoColorSpace;
    (material as unknown as Record<string, THREE.Texture>)[slot] = texture;
  });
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

function frameObject(camera: THREE.Camera, controls: any, object: THREE.Object3D | null) {
  if (!object || !(camera instanceof THREE.PerspectiveCamera)) return;

  const box = new THREE.Box3().setFromObject(object);
  if (box.isEmpty()) return;

  const center = box.getCenter(new THREE.Vector3());
  const size = box.getSize(new THREE.Vector3());
  const maxSize = Math.max(size.x, size.y, size.z, 0.1);
  const fitHeightDistance = maxSize / (2 * Math.atan((Math.PI * camera.fov) / 360));
  const fitWidthDistance = fitHeightDistance / camera.aspect;
  const distance = Math.max(fitHeightDistance, fitWidthDistance) * 1.45;
  const direction = camera.position.clone().sub(controls?.target ?? center).normalize();

  camera.position.copy(center).add(direction.multiplyScalar(distance));
  camera.near = Math.max(distance / 100, 0.01);
  camera.far = Math.max(distance * 100, 1000);
  camera.updateProjectionMatrix();

  if (controls) {
    controls.target.copy(center);
    controls.update();
  } else {
    camera.lookAt(center);
  }
}

function applyViewportView(view: string, camera: THREE.Camera, controls: any, objects: ObjectRegistry, size: { width: number; height: number }) {
  if (!view || view === "perspective" || !(camera instanceof THREE.PerspectiveCamera)) return;

  if (view.startsWith("camera:")) {
    const source = objects.get(view.replace("camera:", ""));
    if (source instanceof THREE.Camera) syncViewportCameraToSceneCamera(camera, source, controls, size);
    return;
  }

  const target = controls?.target?.clone() ?? new THREE.Vector3();
  const distance = Math.max(camera.position.distanceTo(target), 4);
  const directionByView: Record<string, THREE.Vector3> = {
    front: new THREE.Vector3(0, 0, 1),
    back: new THREE.Vector3(0, 0, -1),
    top: new THREE.Vector3(0, 1, 0),
    bottom: new THREE.Vector3(0, -1, 0),
    right: new THREE.Vector3(1, 0, 0),
    left: new THREE.Vector3(-1, 0, 0),
  };
  const direction = directionByView[view];
  if (!direction) return;

  camera.position.copy(target).add(direction.multiplyScalar(distance));
  camera.up.set(0, 1, 0);
  if (view === "top" || view === "bottom") camera.up.set(0, 0, view === "top" ? -1 : 1);
  camera.lookAt(target);
  camera.updateProjectionMatrix();
  controls?.target.copy(target);
  controls?.update();
}

function syncViewportCameraToSceneCamera(
  viewportCamera: THREE.Camera,
  sourceCamera: THREE.Camera,
  controls: any,
  size: { width: number; height: number },
) {
  sourceCamera.updateWorldMatrix(true, false);
  viewportCamera.position.copy(sourceCamera.getWorldPosition(new THREE.Vector3()));
  viewportCamera.quaternion.copy(sourceCamera.getWorldQuaternion(new THREE.Quaternion()));

  if (viewportCamera instanceof THREE.PerspectiveCamera && sourceCamera instanceof THREE.PerspectiveCamera) {
    viewportCamera.fov = sourceCamera.fov;
    viewportCamera.near = sourceCamera.near;
    viewportCamera.far = sourceCamera.far;
    viewportCamera.zoom = sourceCamera.zoom;
    viewportCamera.aspect = size.width / Math.max(size.height, 1);
    viewportCamera.updateProjectionMatrix();
  }

  const target = viewportCamera.position
    .clone()
    .add(new THREE.Vector3(0, 0, -1).applyQuaternion(viewportCamera.quaternion).multiplyScalar(10));
  controls?.target.copy(target);
  controls?.update();
}

function ModelLoadFallback() {
  return (
    <Html center>
      <div className="canvas-status">
        <strong>Loading model</strong>
        <span>Decoding GLB assets...</span>
      </div>
    </Html>
  );
}

function EnvironmentLoadFallback() {
  return (
    <Html center position={[0, 1.8, 0]}>
      <div className="canvas-status">
        <strong>Loading HDRI</strong>
        <span>Preparing environment map...</span>
      </div>
    </Html>
  );
}

function EditableLights() {
  return null;
}

function ImportedLightHelpers() {
  const objects = useSceneStore((state) => state.objects);
  const lights = Array.from(objects.values()).filter(
    (object): object is THREE.Light => object instanceof THREE.Light && typeof object.userData.glbStudioAssetId === "string",
  );

  return <>{lights.map((light) => <ImportedLightHelper key={light.uuid} light={light} />)}</>;
}

function ImportedLightHelper({ light }: { light: THREE.Light }) {
  const lightRef = useMemo(() => ({ current: light }), [light]);
  const type = light instanceof THREE.DirectionalLight
    ? "directional"
    : light instanceof THREE.SpotLight
      ? "spot"
      : light instanceof THREE.HemisphereLight
        ? "hemisphere"
        : "point";

  return <LightHelper light={lightRef} type={type} />;
}

function ShadowCatcherObject() {
  const mesh = useMemo(() => {
    const geometry = new THREE.PlaneGeometry(40, 40);
    const material = new THREE.ShadowMaterial({ color: "#000000", transparent: true, opacity: 0.18 });
    const object = new THREE.Mesh(geometry, material);
    object.uuid = "shadow-catcher-default";
    object.name = "Shadow catcher";
    object.position.set(0, -0.012, 0);
    object.rotation.set(-Math.PI / 2, 0, 0);
    object.receiveShadow = true;
    object.userData.runtimeKind = "shadowCatcher";
    return object;
  }, []);
  const selectObject = useSceneStore((state) => state.selectObject);
  const registerRuntimeObject = useSceneStore((state) => state.registerRuntimeObject);
  const unregisterRuntimeObject = useSceneStore((state) => state.unregisterRuntimeObject);

  useEffect(() => {
    registerRuntimeObject(
      {
        uuid: mesh.uuid,
        name: mesh.name,
        type: "ShadowCatcher",
        depth: 0,
        visible: mesh.visible,
        isMesh: true,
        isCamera: false,
        isLight: false,
        runtimeKind: "shadowCatcher",
      },
      mesh,
    );
    return () => {
      unregisterRuntimeObject(mesh.uuid);
      mesh.geometry.dispose();
      if (Array.isArray(mesh.material)) mesh.material.forEach((material) => material.dispose());
      else mesh.material.dispose();
    };
  }, [mesh, registerRuntimeObject, unregisterRuntimeObject]);

  return (
    <primitive
      object={mesh}
      onPointerDown={(event: ThreeEvent<PointerEvent>) => {
        event.stopPropagation();
        if (transformGizmoPointerActive) return;
        if (useSceneStore.getState().lockedObjects[mesh.uuid]) return;
        selectObject(mesh.uuid);
      }}
    />
  );
}

function ConfiguredLight({ config, showHelper }: { config: ReturnType<typeof useSceneStore.getState>["lights"][number]; showHelper: boolean }) {
  const lightObject = useMemo(() => createEditableLight(config), [config.id, config.type]);
  const selectObject = useSceneStore((state) => state.selectObject);
  const registerRuntimeObject = useSceneStore((state) => state.registerRuntimeObject);
  const unregisterRuntimeObject = useSceneStore((state) => state.unregisterRuntimeObject);
  const updateLight = useSceneStore((state) => state.updateLight);
  const lastPosition = useRef(config.position.join(","));
  const lastRotation = useRef((config.rotation ?? [0, 0, 0]).join(","));

  useEffect(() => {
    registerRuntimeObject(
      {
        uuid: config.id,
        name: config.name,
        type: lightObject.type,
        depth: 0,
        visible: config.visible,
        isMesh: false,
        isCamera: false,
        isLight: true,
      },
      lightObject,
    );
    return () => unregisterRuntimeObject(config.id);
  }, [config.id, config.name, lightObject, registerRuntimeObject, unregisterRuntimeObject]);

  useEffect(() => {
    lightObject.name = config.name;
    lightObject.visible = config.visible;
    lightObject.color.set(config.color);
    lightObject.intensity = config.intensity;
    lightObject.castShadow = config.castShadow;
    if (lightObject instanceof THREE.RectAreaLight) {
      lightObject.width = config.width ?? 2;
      lightObject.height = config.height ?? 2;
    }
    lightObject.position.fromArray(config.position);
    lightObject.rotation.fromArray(config.rotation ?? [0, 0, 0]);
    applyLightTarget(lightObject, config.target ?? [0, 0, 0]);
    lastPosition.current = config.position.join(",");
    lastRotation.current = (config.rotation ?? [0, 0, 0]).join(",");
  }, [config, lightObject]);

  useFrame(() => {
    if (config.type === "ambient" || config.type === "hemisphere") return;
    const position = lightObject.position.toArray() as [number, number, number];
    const rotation = [lightObject.rotation.x, lightObject.rotation.y, lightObject.rotation.z] as [number, number, number];
    const key = position.map((value) => value.toFixed(4)).join(",");
    const rotationKey = rotation.map((value) => value.toFixed(4)).join(",");
    if (key !== lastPosition.current) {
      lastPosition.current = key;
      updateLight(config.id, { position });
    }
    if (rotationKey !== lastRotation.current) {
      lastRotation.current = rotationKey;
      const target = updateDirectionalTargetFromRotation(lightObject);
      updateLight(config.id, { rotation, target });
    }
  });

  const lightRef = useMemo(() => ({ current: lightObject }), [lightObject]);

  return (
    <group>
      <primitive object={lightObject} onPointerDown={(event: ThreeEvent<PointerEvent>) => {
        event.stopPropagation();
        if (transformGizmoPointerActive) return;
        if (useSceneStore.getState().lockedObjects[config.id]) return;
        selectObject(config.id);
      }} />
      {config.type !== "ambient" && config.type !== "hemisphere" && (
        <mesh position={lightObject.position} onPointerDown={(event) => {
          event.stopPropagation();
          if (transformGizmoPointerActive) return;
          selectObject(config.id);
        }}>
          <sphereGeometry args={[0.12, 16, 16]} />
          <meshBasicMaterial color={config.color} toneMapped={false} />
        </mesh>
      )}
      {showHelper && config.type !== "ambient" && config.type !== "hemisphere" && config.type !== "rect" && <LightHelper light={lightRef} type={config.type} />}
      {"target" in lightObject && <primitive object={(lightObject as THREE.DirectionalLight | THREE.SpotLight).target} />}
    </group>
  );
}

function applyLightTarget(light: THREE.Light, target: [number, number, number]) {
  if (!(light instanceof THREE.DirectionalLight) && !(light instanceof THREE.SpotLight)) return;
  light.target.position.fromArray(target);
  light.target.updateMatrixWorld();
  light.lookAt(light.target.position);
}

function updateDirectionalTargetFromRotation(light: THREE.Light): [number, number, number] | undefined {
  if (!(light instanceof THREE.DirectionalLight) && !(light instanceof THREE.SpotLight)) return;
  const direction = new THREE.Vector3(0, 0, -1).applyQuaternion(light.quaternion).normalize();
  light.target.position.copy(light.position).add(direction.multiplyScalar(10));
  light.target.updateMatrixWorld();
  return light.target.position.toArray() as [number, number, number];
}

function createEditableLight(config: ReturnType<typeof useSceneStore.getState>["lights"][number]) {
  if (config.type === "ambient") return new THREE.AmbientLight(config.color, config.intensity);
  if (config.type === "hemisphere") return new THREE.HemisphereLight(config.color, "#2a2f3a", config.intensity);
  if (config.type === "point") return new THREE.PointLight(config.color, config.intensity);
  if (config.type === "spot") {
    const light = new THREE.SpotLight(config.color, config.intensity);
    light.angle = 0.45;
    light.penumbra = 0.4;
    return light;
  }
  if (config.type === "rect") return new THREE.RectAreaLight(config.color, config.intensity, config.width ?? 2, config.height ?? 2);

  const light = new THREE.DirectionalLight(config.color, config.intensity);
  light.shadow.mapSize.set(2048, 2048);
  return light;
}

function LightHelper({ light, type }: { light: React.RefObject<THREE.Light>; type: string }) {
  const scene = useThree((state) => state.scene);
  useEffect(() => {
    if (!light.current) return;
    const helper =
      type === "directional"
        ? new THREE.DirectionalLightHelper(light.current as THREE.DirectionalLight, 0.8)
      : type === "spot"
        ? new THREE.SpotLightHelper(light.current as THREE.SpotLight)
        : type === "hemisphere"
          ? new THREE.HemisphereLightHelper(light.current as THREE.HemisphereLight, 0.45)
        : new THREE.PointLightHelper(light.current as THREE.PointLight, 0.35);
    scene.add(helper);
    return () => {
      scene.remove(helper);
      helper.dispose?.();
    };
  }, [light, scene, type]);
  useFrame(() => {
    const helpers = scene.children.filter((child) => child.type.endsWith("Helper"));
    helpers.forEach((helper) => (helper as THREE.Object3D & { update?: () => void }).update?.());
  });
  return null;
}

function SelectionBox({ object }: { object: THREE.Object3D }) {
  const boxRef = useRef<THREE.BoxHelper | null>(null);
  const scene = useThree((state) => state.scene);
  useEffect(() => {
    const helper = new THREE.BoxHelper(object, "#7df9c2");
    helper.userData.stage3SelectionHelper = true;
    helper.raycast = () => undefined;
    boxRef.current = helper;
    scene.add(helper);
    return () => {
      scene.remove(helper);
      helper.dispose();
      boxRef.current = null;
    };
  }, [object, scene]);
  useFrame(() => boxRef.current?.update());
  return null;
}

function getOutlineParentUuid(object: THREE.Object3D, root: THREE.Object3D) {
  let current = object.parent;
  while (current) {
    if (current === root) return current.uuid;
    if (!isLikelyBlenderMaterialPart(current, root) && !isLikelyBlenderMeshPayload(current, root)) return current.uuid;
    current = current.parent;
  }
  return undefined;
}

function getDepth(object: THREE.Object3D, root: THREE.Object3D) {
  let depth = 0;
  let current = object.parent;
  while (current && current !== root) {
    depth += 1;
    current = current.parent;
  }
  return depth;
}
