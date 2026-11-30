import { Bounds, Grid, Html, OrbitControls, Outlines, TransformControls, useEnvironment } from "@react-three/drei";
import { Canvas, createPortal, useFrame, useThree } from "@react-three/fiber";
import type React from "react";
import { Suspense, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import * as THREE from "three";
import { cameraStateKey, readCameraPose, writeCameraPose, type SceneCamera } from "./cameraNavigation";
import { createLightHelper, lightHelperOwner } from "./lightHelpers";
import { createWebXRRuntime } from "./webXRRuntime.js";
import { FxRenderer } from "./FxRenderer";
import { createDirectionalShadowFitter } from "./directionalShadows.js";
import { visibleModelBounds } from "./renderQuality.js";
import { getImageTarget } from "./imageTargets";
import { buildImageTargetPreview, imagePreviewClips } from "./imageTargetPreview";
import { RectAreaLightUniformsLib } from "three/examples/jsm/lights/RectAreaLightUniformsLib.js";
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
        <DirectionalShadowCoverage />
        <FxRenderer />
        <WebXrPreviewRuntime />
      </Canvas>
      <MindArImageTargetPreview />
    </div>
  );
}

function WebXrPreviewRuntime() {
  const gl = useThree((state) => state.gl);
  const scene = useThree((state) => state.scene);
  const runtime = useRef<ReturnType<typeof createWebXRRuntime> | null>(null);
  const active = useSceneStore((state) => state.xrPreview.active);

  useEffect(() => {
    const store = useSceneStore.getState();
    let alive = true;
    const controller = createWebXRRuntime(THREE, gl, {
      scene,
      pick: (ray) => {
        const roots = getInteractionRoots(useSceneStore.getState().objects);
        return ray.intersectObjects(roots, true).find(({ object }) => isPickableModelMesh(object) && !object.userData.stage3EditorMarker);
      },
      onHover: (hits) => {
        const state = useSceneStore.getState();
        const matched = new Set(hits.flatMap((object) => getInteractionTagIds(object, getModelRoot(object), state.interactionTags, "hover")));
        state.setHoveredInteractionTagIds([...matched].sort());
      },
      onSelect: (ray) => {
        const state = useSceneStore.getState();
        const hit = ray.intersectObjects(getInteractionRoots(state.objects), true).find(({ object }) => isPickableModelMesh(object) && !object.userData.stage3EditorMarker);
        if (hit) state.toggleClickedInteractionTags(getInteractionTagIds(hit.object, getModelRoot(hit.object), state.interactionTags, "click"));
      },
      onEnd: () => {
        store.resetInteractionPreview();
        if (!alive) return;
        store.setXrPreviewStopper(null);
        store.setXrPreview({ active: false, status: "idle", error: null });
      },
    });
    runtime.current = controller;
    const start = async () => {
      const current = useSceneStore.getState();
      if (current.xrPreview.active || current.xrSettings.mode === "image-target") return;
      store.resetInteractionPreview();
      store.setXrPreview({ active: true, status: "starting", error: null });
      try {
        const origin = [...current.objects.values()].find((object) => object.userData.stage3CreateKind === "xr-origin");
        await controller.start(current.xrSettings.mode === "ar-surface" ? "immersive-ar" : "immersive-vr", origin);
        if (!alive || !controller.isPresenting()) return;
        store.setXrPreviewStopper(controller.stop);
        store.setXrPreview({ status: "active" });
      } catch (error) {
        if (alive) store.setXrPreview({ active: false, status: "error", error: error instanceof Error ? error.message : "Could not start WebXR." });
      }
    };
    window.addEventListener("stage3:start-webxr", start);
    return () => {
      alive = false;
      window.removeEventListener("stage3:start-webxr", start);
      controller.dispose();
      runtime.current = null;
    };
  }, [gl, scene]);

  useEffect(() => {
    if (!active) runtime.current?.dispose();
  }, [active]);
  useFrame((_, __, frame) => runtime.current?.update(frame));
  return null;
}

function MindArImageTargetPreview() {
  const settings = useSceneStore((state) => state.xrSettings);
  const active = useSceneStore((state) => state.xrPreview.active);
  const hostRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!active || settings.mode !== "image-target" || !hostRef.current) return;
    const host = hostRef.current;
    const store = useSceneStore.getState();
    const targets = [...store.objects.values()].filter((object) => getImageTarget(object));
    const target = targets.find((object) => object.uuid === settings.activeImageTargetId) ?? targets[0];
    const data = getImageTarget(target);
    const database = data?.mindData ?? settings.imageTarget?.url;
    let disposed = false;
    let ready = false;
    let mindar: InstanceType<typeof import("mind-ar/dist/mindar-image-three.prod.js")["MindARThree"]> | null = null;
    const previewHost = document.createElement("div");
    previewHost.className = "mindar-preview-content";
    host.append(previewHost);

    const cleanUp = () => {
      const preview = mindar;
      if (!preview) return;
      mindar = null;
      preview.renderer.setAnimationLoop(null);
      if (ready) {
        try { void Promise.resolve(preview.stop()).catch(() => undefined); } catch { /* Release tracks below. */ }
      }
      previewHost.querySelectorAll("video").forEach((video) => {
        if (video.srcObject instanceof MediaStream) video.srcObject.getTracks().forEach((track) => track.stop());
      });
      preview.renderer.dispose();
    };

    const start = async () => {
      if (!database) throw new Error("Choose an image target before starting preview.");
      if (!navigator.mediaDevices?.getUserMedia) throw new Error("A camera and a secure browser context are required for Image Target.");
      const { MindARThree } = await import("mind-ar/dist/mindar-image-three.prod.js");
      if (disposed) return;
      let content: THREE.Object3D;
      const mixers: THREE.AnimationMixer[] = [];
      if (target && data) {
        const prepared = buildImageTargetPreview(target, data, store.objects);
        content = prepared.group;
        mixers.push(...prepared.mixers);
      } else {
        const model = store.models[store.models.length - 1];
        if (!model) throw new Error("Import a GLB before starting Image Target preview.");
        const gltf = await new GLTFLoader().loadAsync(model.url);
        content = gltf.scene;
        content.scale.setScalar(settings.imageScale);
      }
      if (disposed) return;
      const preview = new MindARThree({ container: previewHost, imageTargetSrc: database, uiLoading: "no", uiScanning: "no", uiError: "no" });
      mindar = preview;
      preview.scene.add(new THREE.HemisphereLight("#ffffff", "#637087", 2));
      const light = new THREE.DirectionalLight("#ffffff", 2);
      light.position.set(2, 3, 4);
      preview.scene.add(light);
      const anchor = preview.addAnchor(0);
      anchor.group.add(content);
      await preview.start();
      ready = true;
      if (disposed) { cleanUp(); return; }
      const animation = store.animation;
      if (animation.autoplay && animation.activeClip) {
        mixers.forEach((mixer) => {
          const root = mixer.getRoot();
          const actions = root instanceof THREE.Object3D ? root.animations : [];
          const clip = THREE.AnimationClip.findByName(actions, animation.activeClip!);
          if (clip) mixer.clipAction(clip).setLoop(animation.loop ? THREE.LoopRepeat : THREE.LoopOnce, Infinity).setEffectiveTimeScale(animation.speed).play();
        });
      }
      const clock = new THREE.Clock();
      preview.renderer.setAnimationLoop(() => {
        const delta = Math.min(clock.getDelta(), 0.1);
        mixers.forEach((mixer) => mixer.update(delta));
        preview.renderer.render(preview.scene, preview.camera);
      });
      store.setXrPreviewStopper(cleanUp);
      store.setXrPreview({ status: "active", error: null });
    };
    void start().catch((error) => {
      cleanUp();
      if (!disposed) store.setXrPreview({ active: false, status: "error", error: error instanceof Error ? error.message : "Could not start the camera." });
    });
    return () => {
      disposed = true;
      store.setXrPreviewStopper(null);
      if (ready) cleanUp();
      previewHost.remove();
    };
  }, [active, settings.activeImageTargetId, settings.imageScale, settings.imageTarget, settings.mode]);

  return <div ref={hostRef} className={`mindar-preview ${active && settings.mode === "image-target" ? "active" : ""}`} />;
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
  const previewMode = useSceneStore((state) => state.previewMode || (state.xrPreview.active && state.xrSettings.mode !== "image-target"));
  const transformMode = useSceneStore((state) => state.transformMode);
  const transformSpace = useSceneStore((state) => state.transformSpace);
  const objects = useSceneStore((state) => state.objects);
  const lockedObjects = useSceneStore((state) => state.lockedObjects);
  const lights = useSceneStore((state) => state.lights);
  const [orbitEnabled, setOrbitEnabled] = useState(true);
  const selected = selectedUuid ? objects.get(selectedUuid) ?? null : null;
  const activeView = useSceneStore((state) => state.activeViewportView);
  const transformTarget = selected && !lockedObjects[selected.uuid] && activeView !== `camera:${selected.uuid}` ? selected : null;

  return (
    <>
      <ViewportCameraBridge />
      <ViewportSizeSync />
      <ViewportInteractionController />
      <CameraControlsRig selected={selected} enabled={orbitEnabled} />
      {helpers.grid && !previewMode && <Grid userData={{ stage3EditorMarker: 'grid' }} args={[40, 40]} cellColor="#3f4555" sectionColor="#6d7486" fadeDistance={1000} fadeStrength={0} />}
      {helpers.axes && !previewMode && <axesHelper args={[2.5]} />}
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
      <CreatedRuntimeObjects />
      {!previewMode && <EditorObjectMarkers />}
      <MaterialEffectsRuntime />
      {lights.map((light) => (
        <ConfiguredLight key={light.id} config={light} showHelper={!previewMode && helpers.lights} />
      ))}
      {!previewMode && helpers.lights && <ImportedLightHelpers />}
      <Suspense fallback={<ModelLoadFallback />}>
        {models.map((model) => <LoadedModel key={model.id} asset={model} />)}
      </Suspense>
      <HoverInteractionRuntime />
      {!previewMode && transformTarget && (
        <>
          <EditableTransformControls object={transformTarget} mode={transformMode} space={transformSpace} onDraggingChange={setOrbitEnabled} />
          {helpers.bounds && selected && <SelectionOutline object={selected} />}
        </>
      )}
    </>
  );
}

function CreatedRuntimeObjects() {
  const objects = useSceneStore((state) => state.objects);
  const created = useMemo(() => Array.from(objects.values()).filter((object) => object.userData.stage3Created), [objects]);
  return <>{created.map((object) => <primitive key={object.uuid} object={object} />)}</>;
}

function EditorObjectMarkers() {
  const cameras = useSceneStore((state) => state.sceneCameras);
  const objects = useSceneStore((state) => state.objects);
  const activeView = useSceneStore((state) => state.activeViewportView);
  const selectedUuid = useSceneStore((state) => state.selectedUuid);
  return <>
  {cameras.map(({ uuid }) => {
    const source = objects.get(uuid);
    if (!(source instanceof THREE.Camera) || activeView === `camera:${uuid}`) return null;
    return createPortal(
      <mesh position={[0, 0, -0.15]} rotation={[Math.PI / 2, 0, 0]} userData={{ stage3EditorMarker: uuid }}>
        <coneGeometry args={[0.22, 0.4, 4]} />
        <meshBasicMaterial color={selectedUuid === uuid ? "#ff9d2e" : "#a4b6cf"} wireframe />
      </mesh>,
      source,
    );
  })}
  {[...objects.values()].filter((object) => object.userData.stage3Created && !(object instanceof THREE.Mesh) && !(object instanceof THREE.Camera)).map((object) => {
    const target = getImageTarget(object);
    const color = selectedUuid === object.uuid ? "#ff9d2e" : "#a4b6cf";
    return createPortal(
      <mesh userData={{ stage3EditorMarker: object.uuid }}>
        {target ? <planeGeometry args={[1, target.height / target.width]} /> : <octahedronGeometry args={[0.16]} />}
        <meshBasicMaterial color={color} side={THREE.DoubleSide} wireframe toneMapped={false} />
      </mesh>,
      object,
    );
  })}
  </>;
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
  const scene = useThree((state) => state.scene);
  const camera = useThree((state) => state.camera);
  const objects = useSceneStore((state) => state.objects);
  const previewMode = useSceneStore((state) => state.previewMode);
  const selectObject = useSceneStore((state) => state.selectObject);
  const setHoveredInteractionTagIds = useSceneStore((state) => state.setHoveredInteractionTagIds);
  const roots = useMemo(() => getInteractionRoots(objects), [objects]);

  useEffect(() => {
    const element = gl.domElement;
    const raycaster = new THREE.Raycaster();
    raycaster.params.Line.threshold = 0.09;
    const pointer = new THREE.Vector2();
    let pointerDown: { x: number; y: number; id: number; moved: boolean } | null = null;

    const getSceneHit = (event: PointerEvent) => {
      const bounds = element.getBoundingClientRect();
      if (!bounds.width || !bounds.height) return null;
      pointer.set(((event.clientX - bounds.left) / bounds.width) * 2 - 1, -((event.clientY - bounds.top) / bounds.height) * 2 + 1);
      camera.updateWorldMatrix(true, false);
      raycaster.setFromCamera(pointer, camera);
      for (const root of roots) {
        root.updateWorldMatrix(true, false);
        root.updateMatrixWorld(true);
        root.traverseVisible((object) => {
          if (object instanceof THREE.SkinnedMesh) {
            object.computeBoundingSphere();
            if (object.boundingBox) object.computeBoundingBox();
          }
        });
      }
      const candidates = previewMode ? roots : [...roots, ...scene.children.filter((child) => child.visible && child.userData.stage3LightHelper)];
      const hit = raycaster.intersectObjects(candidates, true).find(({ object, point, face }) => {
        const depth = -point.clone().applyMatrix4(camera.matrixWorldInverse).z;
        if (depth < camera.near || depth > camera.far) return false;
        if (lightHelperOwner(object)) return isObjectVisible(object);
        if (!isPickableModelMesh(object)) return false;
        const material = Array.isArray(object.material) ? object.material[face?.materialIndex ?? 0] : object.material;
        if (!material?.visible || (material.transparent && material.opacity === 0)) return false;
        return true;
      });
      if (!hit) return null;
      return { object: hit.object, root: getModelRoot(hit.object) };
    };

    const handlePointerDown = (event: PointerEvent) => {
      if (event.button !== 0 || !event.isPrimary || event.shiftKey) return;
      pointerDown = { x: event.clientX, y: event.clientY, id: event.pointerId, moved: false };
    };
    const handlePointerUp = (event: PointerEvent) => {
      if (event.button !== 0 || pointerDown?.id !== event.pointerId) return;
      const started = pointerDown;
      pointerDown = null;
      if (transformGizmoPointerActive || gl.xr.isPresenting || started.moved) return;
      if (Math.hypot(event.clientX - started.x, event.clientY - started.y) > 5) return;
      const hit = getSceneHit(event);
      if (previewMode) {
        const state = useSceneStore.getState();
        if (hit) state.toggleClickedInteractionTags(getInteractionTagIds(hit.object, hit.root, state.interactionTags, "click"));
        return;
      }
      if (!hit) {
        selectObject(null);
        return;
      }
      const state = useSceneStore.getState();
      const marker = lightHelperOwner(hit.object) ?? hit.object.userData.stage3EditorMarker;
      const target = typeof marker === "string" ? state.objects.get(marker) : getOutlinerSelectionTarget(hit.object, hit.root, new Set(state.nodes.map((node) => node.uuid)));
      if (target) selectObject(target.uuid);
    };
    const handlePointerMove = (event: PointerEvent) => {
      if (pointerDown?.id === event.pointerId && Math.hypot(event.clientX - pointerDown.x, event.clientY - pointerDown.y) > 5) pointerDown.moved = true;
      if (!previewMode || gl.xr.isPresenting || !useSceneStore.getState().interactionTags.length) return;
      const hit = getSceneHit(event);
      if (!hit) {
        setHoveredInteractionTagIds([]);
        return;
      }
      setHoveredInteractionTagIds(getInteractionTagIds(hit.object, hit.root, useSceneStore.getState().interactionTags, "hover"));
    };
    const cancelPointer = () => { pointerDown = null; };
    const handlePointerLeave = () => { cancelPointer(); setHoveredInteractionTagIds([]); };

    element.addEventListener("pointerdown", handlePointerDown, { capture: true });
    element.addEventListener("pointerup", handlePointerUp, { capture: true });
    element.addEventListener("pointermove", handlePointerMove, { capture: true });
    element.addEventListener("pointerleave", handlePointerLeave);
    element.addEventListener("pointercancel", cancelPointer);
    return () => {
      element.removeEventListener("pointerdown", handlePointerDown, { capture: true });
      element.removeEventListener("pointerup", handlePointerUp, { capture: true });
      element.removeEventListener("pointermove", handlePointerMove, { capture: true });
      element.removeEventListener("pointerleave", handlePointerLeave);
      element.removeEventListener("pointercancel", cancelPointer);
    };
  }, [camera, gl, previewMode, roots, scene, selectObject, setHoveredInteractionTagIds]);

  return null;
}

function isPickableModelMesh(object: THREE.Object3D): object is THREE.Mesh {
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
  while (typeof assetId === "string" && root.parent?.userData.glbStudioAssetId === assetId) root = root.parent;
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
  const depthFit = useMemo(() => ({
    bounds: new THREE.Box3(), corner: new THREE.Vector3(), elapsed: Infinity,
  }), []);
  const controlsRef = useRef<any>(null);
  const camera = useThree((state) => state.camera);
  const setThree = useThree((state) => state.set);
  const getThree = useThree((state) => state.get);
  const gl = useThree((state) => state.gl);
  const setTransformMode = useSceneStore((state) => state.setTransformMode);
  const setEnvironmentRotation = useSceneStore((state) => state.setEnvironmentRotation);
  const commitHistory = useSceneStore((state) => state.commitHistory);
  const activeViewportView = useSceneStore((state) => state.activeViewportView);
  const source = useSceneStore((state) => activeViewportView.startsWith("camera:")
    ? state.objects.get(activeViewportView.slice("camera:".length))
    : undefined);
  const orbitTargets = useRef(new WeakMap<THREE.Camera, THREE.Vector3>());
  const binding = useRef<{ source: SceneCamera; viewport: SceneCamera; sourceKey: string; syncing: boolean } | null>(null);
  const sourceLocked = useSceneStore((state) => source ? Boolean(state.lockedObjects[source.uuid]) : false);
  const wheelHistoryTime = useRef(-Infinity);

  const storeCameraNavigation = useCallback(() => {
    const pair = binding.current;
    const state = useSceneStore.getState();
    if (!pair || pair.syncing || getThree().camera !== pair.viewport || state.previewMode || state.lockedObjects[pair.source.uuid]) return;
    if (cameraStateKey(pair.source) !== pair.sourceKey) return;
    writeCameraPose(pair.viewport, pair.source);
    pair.sourceKey = cameraStateKey(pair.source);
    if (controlsRef.current) orbitTargets.current.set(pair.source, controlsRef.current.target.clone());
  }, [getThree]);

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
    if (!(source instanceof THREE.PerspectiveCamera || source instanceof THREE.OrthographicCamera)) return;
    const previousCamera = getThree().camera;
    if (controlsRef.current?.object === previousCamera) orbitTargets.current.set(previousCamera, controlsRef.current.target.clone());
    const navigationCamera = source.clone(false);
    Object.assign(navigationCamera, { manual: true });
    readCameraPose(source, navigationCamera);
    const distance = orbitTargets.current.get(source)?.distanceTo(navigationCamera.position)
      ?? controlsRef.current?.target.distanceTo(previousCamera.position) ?? 3;
    const target = navigationCamera.position.clone().addScaledVector(
      navigationCamera.getWorldDirection(new THREE.Vector3()), Math.max(distance, 0.1),
    );
    orbitTargets.current.set(navigationCamera, target);
    binding.current = { source, viewport: navigationCamera, sourceKey: cameraStateKey(source), syncing: true };
    setThree({ camera: navigationCamera });
    return () => {
      binding.current = null;
      setThree({ camera: previousCamera });
    };
  }, [getThree, setThree, source]);

  useEffect(() => {
    const controls = controlsRef.current;
    if (!controls || getThree().camera !== camera) return;
    const target = orbitTargets.current.get(camera);
    if (target) controls.target.copy(target);
    if (!activeViewportView.startsWith("camera:")) applyViewportView(activeViewportView, camera, controls);
    controls.update();
    if (binding.current?.viewport === camera) binding.current.syncing = false;
  }, [activeViewportView, camera, getThree]);

  useFrame(() => {
    if (controlsRef.current) controlsRef.current.autoRotate = Boolean(camera.userData.stage3AutoRotate);
    const pair = binding.current;
    if (!pair || pair.viewport !== camera || pair.syncing) return;
    const sourceKey = cameraStateKey(pair.source);
    if (sourceKey === pair.sourceKey) return;
    pair.syncing = true;
    const controls = controlsRef.current;
    const distance = controls?.target.distanceTo(pair.viewport.position) ?? 3;
    readCameraPose(pair.source, pair.viewport);
    if (controls) {
      controls.target.copy(pair.viewport.position).addScaledVector(pair.viewport.getWorldDirection(new THREE.Vector3()), Math.max(distance, 0.1));
      controls.update();
    }
    pair.sourceKey = sourceKey;
    pair.syncing = false;
  }, -2);

  useFrame(({ scene, gl }, delta) => {
    if (!(camera instanceof THREE.PerspectiveCamera) || source || gl.xr.isPresenting) return;
    depthFit.elapsed += delta;
    if (depthFit.elapsed >= .2) {
      visibleModelBounds(THREE, scene, depthFit.bounds);
      depthFit.elapsed = 0;
    }
    const { bounds, corner } = depthFit;
    if (bounds.isEmpty()) return;
    camera.updateMatrixWorld();
    let nearest = Infinity, farthest = 0;
    for (let i = 0; i < 8; i++) {
      corner.set(i & 1 ? bounds.max.x : bounds.min.x, i & 2 ? bounds.max.y : bounds.min.y,
        i & 4 ? bounds.max.z : bounds.min.z).applyMatrix4(camera.matrixWorldInverse);
      nearest = Math.min(nearest, -corner.z);
      farthest = Math.max(farthest, -corner.z);
    }
    const orbitDistance = controlsRef.current?.target.distanceTo(camera.position) ?? 0;
    const closeRange = Math.max(.001, Math.min(.05, orbitDistance / 500));
    const near = Math.max(closeRange, nearest * .5);
    const far = Math.max(50, farthest * 1.5);
    if (camera.near !== near || camera.far !== far) {
      camera.near = near;
      camera.far = far;
      camera.updateProjectionMatrix();
    }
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
      if (!enabled || sourceLocked) return;
      if (camera instanceof THREE.OrthographicCamera) {
        camera.zoom = THREE.MathUtils.clamp(camera.zoom * Math.exp(deltaX * 0.006), 0.01, 100);
        camera.updateProjectionMatrix();
        storeCameraNavigation();
        return;
      }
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
      storeCameraNavigation();
    };

    const handleContextMenu = (event: MouseEvent) => event.preventDefault();

    const handleWheel = (event: WheelEvent) => {
      stopOrbitGesture(event);
      const now = performance.now();
      if (binding.current && enabled && !sourceLocked && now - wheelHistoryTime.current > 300) commitHistory();
      wheelHistoryTime.current = now;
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
        if (binding.current && enabled && !sourceLocked) commitHistory();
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
  }, [camera, commitHistory, enabled, gl, setEnvironmentRotation, sourceLocked, storeCameraNavigation]);

  return (
    <OrbitControls
      ref={controlsRef}
      makeDefault
      enabled={enabled && !sourceLocked}
      onStart={() => { if (binding.current && !useSceneStore.getState().previewMode) commitHistory(); }}
      onChange={storeCameraNavigation}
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
  const scene = useThree((state) => state.scene);
  const texture = useLoader(asset.name.toLowerCase().endsWith(".exr") ? EXRLoader : RGBELoader, asset.url);

  useEffect(() => {
    texture.mapping = THREE.EquirectangularReflectionMapping;

    // Three.js caches the PMREM conversion for equirectangular environment maps.
    scene.environment = environmentEnabled ? texture : null;
    scene.background = backgroundEnabled ? texture : null;
    scene.environmentIntensity = intensity;
    scene.backgroundIntensity = backgroundIntensity;

    return () => {
      if (scene.environment === texture) scene.environment = null;
      if (scene.background === texture) scene.background = null;
    };
  }, [backgroundEnabled, backgroundIntensity, environmentEnabled, intensity, scene, texture]);

  useLayoutEffect(() => {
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

  useLayoutEffect(() => {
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
    const resetPointer = () => { transformGizmoPointerActive = false; onDraggingChange(true); };
    gl.domElement.addEventListener("pointercancel", resetPointer);
    window.addEventListener("blur", resetPointer);
    return () => {
      gl.domElement.removeEventListener("pointercancel", resetPointer);
      window.removeEventListener("blur", resetPointer);
      resetPointer();
    };
  }, [gl, onDraggingChange]);

  return <TransformControls ref={transformRef} object={object} mode={mode} space={space} size={0.85} onMouseDown={() => { transformGizmoPointerActive = true; }} onMouseUp={() => { transformGizmoPointerActive = false; }} />;
}

function LoadedModel({ asset }: { asset: { id: string; name: string; url: string } }) {
  const gl = useThree((state) => state.gl);
  const gltf = useLoader(GLTFLoader, asset.url, (loader) => {
    loader.register((parser) => new LegacySpecularGlossinessExtension(parser as unknown as LegacyGltfParser));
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
    imagePreviewClips.set(group, gltf.animations);
    group.traverse((object) => {
      object.userData.glbStudioAssetId = asset.id;
      if (object instanceof THREE.Mesh && !object.userData.stage3ShadowDefaultsApplied) {
        object.castShadow = true;
        object.receiveShadow = true;
        object.userData.stage3ShadowDefaultsApplied = true;
      }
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

const LEGACY_SPECULAR_GLOSSINESS = "KHR_materials_pbrSpecularGlossiness";

type LegacySpecularGlossinessMaterial = {
  diffuseFactor?: [number, number, number, number];
  diffuseTexture?: { index: number; texCoord?: number; extensions?: Record<string, unknown> };
  glossinessFactor?: number;
  specularFactor?: [number, number, number];
};

type LegacyGltfParser = {
  json: {
    materials?: Array<{
      extensions?: Record<string, LegacySpecularGlossinessMaterial>;
    }>;
  };
  associations: Map<object, { materials?: number }>;
  assignTexture: (
    materialParams: Record<string, unknown>,
    mapName: string,
    textureInfo: { index: number; texCoord?: number; extensions?: Record<string, unknown> },
    colorSpace?: string,
  ) => Promise<void>;
};

class LegacySpecularGlossinessExtension {
  readonly name = LEGACY_SPECULAR_GLOSSINESS;

  constructor(private readonly parser: LegacyGltfParser) {}

  async afterRoot(result: GLTF) {
    const materials = new Set<THREE.Material>();
    result.scenes.forEach((scene) => scene.traverse((object) => {
      if (!(object instanceof THREE.Mesh)) return;
      const meshMaterials = Array.isArray(object.material) ? object.material : [object.material];
      meshMaterials.forEach((material) => materials.add(material));
    }));

    await Promise.all(Array.from(materials).map(async (material) => {
      if (!(material instanceof THREE.MeshStandardMaterial)) return;
      const materialIndex = this.parser.associations.get(material)?.materials;
      if (materialIndex === undefined) return;
      const extension = this.parser.json.materials?.[materialIndex]?.extensions?.[LEGACY_SPECULAR_GLOSSINESS];
      if (!extension) return;

      const diffuse = extension.diffuseFactor ?? [1, 1, 1, 1];
      material.color.fromArray(diffuse);
      material.opacity = diffuse[3];
      material.transparent = material.transparent || diffuse[3] < 1;
      material.metalness = 0;
      material.roughness = 1 - (extension.glossinessFactor ?? 1);

      if (extension.diffuseTexture) {
        const params: Record<string, unknown> = {};
        await this.parser.assignTexture(params, "map", extension.diffuseTexture, THREE.SRGBColorSpace);
        material.map = params.map as THREE.Texture;
      }
      material.needsUpdate = true;
    }));
  }
}

function getInteractionRoots(objects: ObjectRegistry) {
  return [...objects.values()].filter((object) => {
    const assetId = object.userData.glbStudioAssetId;
    return object.userData.stage3Created || (typeof assetId === "string" && object.parent?.userData.glbStudioAssetId !== assetId);
  });
}

function getInteractionTagIds(object: THREE.Object3D, root: THREE.Object3D, tags: HoverInteractionTag[], trigger: HoverInteractionTag["trigger"]) {
  const ancestorIds = new Set<string>();
  let current: THREE.Object3D | null = object;
  while (current) {
    ancestorIds.add(current.uuid);
    if (current === root) break;
    current = current.parent;
  }
  return tags.filter((tag) => tag.trigger === trigger && tag.objectUuids.some((uuid) => ancestorIds.has(uuid))).map((tag) => tag.id);
}

type HoverMaterialRecord = {
  material: THREE.MeshStandardMaterial;
  emissive: THREE.Color;
  emissiveIntensity: number;
  effects: HoverInteractionTag["effects"][];
};

function HoverInteractionRuntime() {
  const previewMode = useSceneStore((state) => state.previewMode);
  const xrActive = useSceneStore((state) => state.xrPreview.status === "active" && state.xrSettings.mode === "vr");
  const hoveredIds = useSceneStore((state) => state.hoveredInteractionTagIds);
  const clickedIds = useSceneStore((state) => state.clickedInteractionTagIds);
  const tags = useSceneStore((state) => state.interactionTags);
  const objects = useSceneStore((state) => state.objects);
  const materialsRef = useRef<HoverMaterialRecord[]>([]);
  const transformsRef = useRef<Array<{ object: THREE.Object3D; scale: THREE.Vector3 }>>([]);
  const outlinesRef = useRef<THREE.Object3D[]>([]);
  const activeTags = useMemo(() => tags.filter((tag) => (previewMode || xrActive)
    && (tag.trigger === "click" ? clickedIds : hoveredIds).includes(tag.id)), [clickedIds, hoveredIds, previewMode, tags, xrActive]);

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
        const selectedMaterialIds = tag.materialTargets?.[uuid] ?? null;
        if (tag.effects.scale.enabled && !transformed.has(target)) {
          transformsRef.current.push({ object: target, scale: target.scale.clone() });
          target.scale.multiplyScalar(tag.effects.scale.amount);
          transformed.add(target);
        }
        target.traverse((child) => {
          if (child.userData.stage3HoverOutline || child.userData.stage3HoverWireframe) return;
          if (!(child instanceof THREE.Mesh)) return;
          const sourceMaterials = Array.isArray(child.material) ? child.material : [child.material];
          const affectedMaterialIndexes: number[] = [];
          sourceMaterials.forEach((material, materialIndex) => {
            if (selectedMaterialIds && !selectedMaterialIds.includes(`${child.uuid}:${materialIndex}`)) return;
            affectedMaterialIndexes.push(materialIndex);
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
          if (wireframe.enabled && affectedMaterialIndexes.length > 0) {
            const visualMaterials = buildHoverVisualMaterials(sourceMaterials.length, affectedMaterialIndexes, () => createHoverBasicMaterial({
              color: wireframe.color,
              wireframe: true,
              dashed: wireframe.style === "dashed",
            }));
            const visual = createHoverMeshVisual(child, visualMaterials);
            visual.userData.stage3HoverWireframe = true;
            visual.renderOrder = 1;
            child.add(visual);
            outlinesRef.current.push(visual);
          }
          if (tag.effects.outline.enabled && affectedMaterialIndexes.length > 0) {
            const visualMaterials = buildHoverVisualMaterials(sourceMaterials.length, affectedMaterialIndexes, () => createHoverBasicMaterial({
              color: tag.effects.outline.color,
              side: THREE.BackSide,
              dashed: tag.effects.outline.style === "dashed",
            }));
            const outline = createHoverMeshVisual(child, visualMaterials);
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
    if (visual.userData.stage3OwnsGeometry) visual.geometry.dispose();
    const materials = Array.isArray(visual.material) ? visual.material : [visual.material];
    materials.forEach((material) => material.dispose());
  }
}

function buildHoverVisualMaterials(count: number, affectedIndexes: number[], createMaterial: () => THREE.Material) {
  const affected = new Set(affectedIndexes);
  return Array.from({ length: count }, (_, index) => {
    if (affected.has(index)) return createMaterial();
    const hidden = new THREE.MeshBasicMaterial();
    hidden.visible = false;
    return hidden;
  });
}

function createHoverBasicMaterial({ color, side = THREE.FrontSide, wireframe = false, dashed = false }: { color: string; side?: THREE.Side; wireframe?: boolean; dashed?: boolean }) {
  const material = new THREE.MeshBasicMaterial({ color, side, wireframe, depthWrite: false });
  if (dashed) {
    material.onBeforeCompile = (shader) => {
      shader.fragmentShader = shader.fragmentShader.replace(
        "#include <opaque_fragment>",
        "if (mod(gl_FragCoord.x + gl_FragCoord.y, 12.0) > 6.0) discard;\n#include <opaque_fragment>",
      );
    };
    material.customProgramCacheKey = () => "stage3-hover-dashed";
  }
  return material;
}

function createHoverMeshVisual(source: THREE.Mesh, materials: THREE.Material[]) {
  const material = Array.isArray(source.material) ? materials : materials[0];
  const visual = source instanceof THREE.SkinnedMesh
    ? new THREE.SkinnedMesh(source.geometry, material)
    : new THREE.Mesh(source.geometry, material);
  if (visual instanceof THREE.SkinnedMesh && source instanceof THREE.SkinnedMesh) {
    visual.bindMode = source.bindMode;
    visual.bind(source.skeleton, source.bindMatrix);
  }
  visual.morphTargetDictionary = source.morphTargetDictionary;
  visual.morphTargetInfluences = source.morphTargetInfluences;
  visual.frustumCulled = false;
  visual.raycast = () => undefined;
  return visual;
}

function getOutlinerSelectionTarget(object: THREE.Object3D, root: THREE.Object3D, listedUuids: Set<string>) {
  let current: THREE.Object3D | null = object;
  while (current) {
    if (listedUuids.has(current.uuid)) return current;
    if (current === root) break;
    current = current.parent;
  }
  return listedUuids.has(root.uuid) ? root : object;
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
      material.polygonOffsetUnits = materialSnapshot.depthOffset ?? 0;
      material.polygonOffset = material.polygonOffsetUnits !== 0;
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

function applyViewportView(view: string, camera: THREE.Camera, controls: any) {
  if (!view || view === "perspective" || !(camera instanceof THREE.PerspectiveCamera)) return;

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

  return <>{lights.map((light) => <LightHelper key={light.uuid} light={light} />)}</>;
}

function DirectionalShadowCoverage() {
  const scene = useThree((state) => state.scene);
  const quality = useSceneStore(state => state.renderSettings);
  const fitter = useMemo(() => createDirectionalShadowFitter(THREE, scene), [scene]);
  useEffect(() => () => fitter.dispose(), [fitter]);
  useEffect(() => fitter.update(Infinity, quality), [fitter, quality]);
  useFrame((_, delta) => fitter.update(delta, quality));
  return null;
}

function ConfiguredLight({ config, showHelper }: { config: ReturnType<typeof useSceneStore.getState>["lights"][number]; showHelper: boolean }) {
  const lightObject = useMemo(() => createEditableLight(config), [config.id, config.type]);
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
  }, [config.id, lightObject, registerRuntimeObject, unregisterRuntimeObject]);

  useLayoutEffect(() => {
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
    const position = lightObject.position.toArray() as [number, number, number];
    const rotation = [lightObject.rotation.x, lightObject.rotation.y, lightObject.rotation.z] as [number, number, number];
    const key = position.join(",");
    const rotationKey = rotation.join(",");
    if (key === lastPosition.current && rotationKey === lastRotation.current) return;
    lastPosition.current = key;
    if (rotationKey !== lastRotation.current) {
      lastRotation.current = rotationKey;
      const target = updateDirectionalTargetFromRotation(lightObject);
      updateLight(config.id, { position, rotation, ...(target ? { target } : {}) });
    } else updateLight(config.id, { position });
  });

  return (
    <group>
      <primitive object={lightObject} />
      {showHelper && <LightHelper light={lightObject} />}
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
  if (config.type === "rect") {
    RectAreaLightUniformsLib.init();
    return new THREE.RectAreaLight(config.color, config.intensity, config.width ?? 2, config.height ?? 2);
  }

  const light = new THREE.DirectionalLight(config.color, config.intensity);
  light.shadow.mapSize.set(2048, 2048);
  return light;
}

function LightHelper({ light }: { light: THREE.Light }) {
  const scene = useThree((state) => state.scene);
  const selectedUuid = useSceneStore((state) => state.selectedUuid);
  const helper = useRef<ReturnType<typeof createLightHelper> | null>(null);
  useEffect(() => {
    const visual = createLightHelper(light);
    visual.userData.stage3LightHelper = light.uuid;
    helper.current = visual;
    scene.add(visual);
    return () => {
      scene.remove(visual);
      visual.dispose();
      helper.current = null;
    };
  }, [light, scene]);
  useFrame(() => {
    const visual = helper.current;
    if (!visual) return;
    visual.visible = isObjectVisible(light);
    if (!visual.visible) return;
    light.updateWorldMatrix(true, false);
    if ("color" in visual) visual.color = selectedUuid === light.uuid ? "#ff9d2e" : undefined;
    visual.update?.();
    visual.updateMatrixWorld(true);
  });
  return null;
}

function SelectionOutline({ object }: { object: THREE.Object3D }) {
  const meshes = useMemo(() => {
    const selectedMeshes: THREE.Mesh[] = [];
    object.traverse((child) => {
      if (child instanceof THREE.Mesh && !child.userData.stage3EditorMarker && !child.userData.stage3HoverOutline && !child.userData.stage3HoverWireframe) {
        selectedMeshes.push(child);
      }
    });
    return selectedMeshes;
  }, [object]);

  return (
    <>
      {meshes.map((mesh) => createPortal(
        <Outlines userData={{ stage3SelectionHelper: true }} color="#ff9d2e" thickness={2.5} angle={0} toneMapped={false} renderOrder={1000} />,
        mesh,
      ))}
    </>
  );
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
