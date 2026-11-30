import * as THREE from "three";
import { serializeCreatedObject } from "../scene/createdObjects";
import { captureShadowCatcher } from "../scene/shadowCatcher";
import { getImageTarget, resolveImageTargetContent } from "../scene/imageTargets";
import webXRRuntimeSource from "../scene/webXRRuntime.js?raw";
import directionalShadowSource from "../scene/directionalShadows.js?raw";
import renderQualitySource from '../scene/renderQuality.js?raw';
import { defaultRenderSettings, type RenderSettings } from '../scene/renderQuality.js';
import fxCatalogSource from "../scene/fxCatalog.js?raw";
import fxRuntimeSource from "../scene/fxRuntime.js?raw";
import type { FxSettings } from "../scene/fxTypes";
import type { HoverInteractionTag, LightConfig, MaterialEffectConfig } from "../types";

type AssetRef = { id: string; name: string };
type StoreSnapshot = {
  renderSettings?: RenderSettings;
  fx?: FxSettings; environmentDirectionalId?: string | null;
  model: AssetRef | null; models: AssetRef[]; hdri: { name: string } | null;
  objects: Map<string, THREE.Object3D>; lights: LightConfig[];
  materialEffects: Record<string, MaterialEffectConfig>; interactionTags: HoverInteractionTag[];
  animation: { clips: string[]; activeClip: string | null; autoplay: boolean; loop: boolean; speed: number };
  environmentPreset: string; environmentEnabled: boolean; backgroundEnabled: boolean;
  environmentIntensity: number; backgroundIntensity: number; environmentRotation: number;
};
export type ExportIncludeOptions = { sceneScript: boolean; config: boolean; model: boolean; lights: boolean; cameras: boolean; hdri: boolean; textures: boolean; videos: boolean; animations: boolean };
const DEFAULTS: ExportIncludeOptions = { sceneScript: true, config: true, model: true, lights: true, cameras: true, hdri: true, textures: true, videos: true, animations: true };
export const ENVIRONMENT_PRESET_FILES: Record<string, string> = { apartment: "lebombo_1k.hdr", city: "potsdamer_platz_1k.hdr", forest: "forest_slope_1k.hdr", studio: "studio_small_03_1k.hdr", sunset: "venice_sunset_1k.hdr", warehouse: "empty_warehouse_01_1k.hdr" };
export const ENVIRONMENT_PRESET_ROOT = "https://raw.githack.com/pmndrs/drei-assets/456060a26bbeb8fdf79326f224b6d99b8bcce736/hdri/";

function relativePath(object: THREE.Object3D) { const id = object.userData.glbStudioAssetId; if (typeof id !== "string") return object.uuid; const out: string[] = []; let item: THREE.Object3D | null = object; while (item && item.userData.glbStudioAssetId === id) { out.unshift(item.name || item.type); item = item.parent; } return out.join("/"); }
function locate(object: THREE.Object3D) { return { assetId: typeof object.userData.glbStudioAssetId === "string" ? object.userData.glbStudioAssetId : null, path: relativePath(object), name: object.name || object.type, type: object.type }; }
function materialData(material: THREE.Material, index: number, textures: boolean) { if (!(material instanceof THREE.MeshStandardMaterial)) return null; return { index, name: material.name, color: `#${material.color.getHexString()}`, roughness: material.roughness, metalness: material.metalness, emissive: `#${material.emissive.getHexString()}`, emissiveIntensity: material.emissiveIntensity, normalScale: material.normalScale.toArray(), opacity: material.opacity, transparent: material.transparent, envMapIntensity: material.envMapIntensity, wireframe: material.wireframe, depthOffset: material.polygonOffset ? material.polygonOffsetUnits : 0, textures: textures ? textureData(material) : null }; }

export function buildSceneConfig(state: StoreSnapshot, include: Partial<ExportIncludeOptions> = {}) {
  const options = { ...DEFAULTS, ...include };
  const imported = [...state.objects.values()].filter((o) => typeof o.userData.glbStudioAssetId === "string");
  const created = [...state.objects.values()].filter((object) => object.userData.stage3Created && !getImageTarget(object) && (options.cameras || !(object instanceof THREE.Camera)));
  const imageTargets = [...state.objects.values()].flatMap((object) => {
    const data = getImageTarget(object);
    if (!data) return [];
    object.updateWorldMatrix(true, false);
    return [{
      id: object.uuid,
      name: object.name,
      imageName: data.imageName,
      database: `xr/${object.uuid}.mind`,
      targetIndex: 0,
      width: data.width,
      height: data.height,
      scale: data.scale,
      matrix: object.matrixWorld.toArray(),
      content: resolveImageTargetContent(data, state.objects).map(locate),
    }];
  });
  const preset = ENVIRONMENT_PRESET_FILES[state.environmentPreset];
  const hdri = options.hdri && state.hdri ? `hdri/${state.hdri.name}` : options.hdri && state.environmentEnabled && preset ? `hdri/${preset}` : null;
  const shadow = [...state.objects.values()].find((o) => o.userData.runtimeKind === "shadowCatcher" && !o.userData.stage3Created);
  const materialEffects = Object.entries(state.materialEffects).flatMap(([uuid, config]) => { const object = state.objects.get(uuid); const exportedConfig = options.videos ? config : { ...config, video: { ...config.video, enabled: false } }; return object ? [{ target: locate(object), config: exportedConfig }] : []; });
  const interactions = state.interactionTags.map((tag) => ({ id: tag.id, name: tag.name, trigger: tag.trigger, effects: tag.effects, targets: tag.objectUuids.flatMap((uuid) => {
    const target = state.objects.get(uuid); if (!target) return [];
    const chosen = tag.materialTargets?.[uuid] ?? null; const materials: Array<{ path: string; index: number }> = [];
    target.traverse((child) => { if (!(child instanceof THREE.Mesh)) return; const list = Array.isArray(child.material) ? child.material : [child.material]; list.forEach((_, index) => { if (!chosen || chosen.includes(`${child.uuid}:${index}`)) materials.push({ path: relativePath(child), index }); }); });
    return [{ target: locate(target), materials }];
  }) }));
  return {
    version: 2, generatedBy: "Stage3",
    createdObjects: created.map(serializeCreatedObject),
    imageTargets,
    assets: { models: state.models.map((a) => ({ id: a.id, path: `models/${a.name}` })), hdri, presetHdri: !state.hdri && Boolean(hdri) },
    environment: { preset: state.environmentPreset, enabled: state.environmentEnabled, background: state.backgroundEnabled, intensity: state.environmentIntensity, backgroundIntensity: state.backgroundIntensity, rotation: state.environmentRotation },
    lights: options.lights ? state.lights : [], cameras: options.cameras ? imported.filter((o): o is THREE.Camera => o instanceof THREE.Camera).map((o) => ({ ...locate(o), visible: o.visible, fov: o instanceof THREE.PerspectiveCamera ? o.fov : null, near: o instanceof THREE.PerspectiveCamera || o instanceof THREE.OrthographicCamera ? o.near : 0.1, far: o instanceof THREE.PerspectiveCamera || o instanceof THREE.OrthographicCamera ? o.far : 2000, zoom: o instanceof THREE.PerspectiveCamera || o instanceof THREE.OrthographicCamera ? o.zoom : 1 })) : [],
    objects: imported.map((o) => ({ ...locate(o), visible: o.visible, position: o.position.toArray(), rotation: [o.rotation.x, o.rotation.y, o.rotation.z], scale: o.scale.toArray(), castShadow: o instanceof THREE.Mesh ? o.castShadow : false, receiveShadow: o instanceof THREE.Mesh ? o.receiveShadow : false, materials: o instanceof THREE.Mesh ? (Array.isArray(o.material) ? o.material : [o.material]).map((m, i) => materialData(m, i, options.textures)) : [] })),
    shadowCatcher: captureShadowCatcher(shadow) ?? null,
    fx: state.fx ?? { enabled: false, effects: [] },
    renderSettings: state.renderSettings ?? defaultRenderSettings(),
    environmentDirectionalId: state.environmentDirectionalId ?? null,
    materialEffects, interactions,
    animation: options.animations ? { clips: state.animation.clips, defaultClip: state.animation.activeClip, autoplay: state.animation.autoplay, loop: state.animation.loop, speed: state.animation.speed } : { clips: [], defaultClip: null, autoplay: false, loop: false, speed: 1 },
  };
}
export type SceneConfig = ReturnType<typeof buildSceneConfig>;

export function buildSceneModule(config: SceneConfig, base = "./") { return `// @ts-nocheck
import * as THREE from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { RGBELoader } from "three/examples/jsm/loaders/RGBELoader.js";
import { EXRLoader } from "three/examples/jsm/loaders/EXRLoader.js";
import { DRACOLoader } from "three/examples/jsm/loaders/DRACOLoader.js";
import { KTX2Loader } from "three/examples/jsm/loaders/KTX2Loader.js";
import { MeshoptDecoder } from "three/examples/jsm/libs/meshopt_decoder.module.js";
import { RectAreaLightUniformsLib } from "three/examples/jsm/lights/RectAreaLightUniformsLib.js";
export const sceneConfig=${JSON.stringify(config, null, 2)};
${webXRRuntimeSource}
${renderQualitySource}
${directionalShadowSource.replace(/^import \{[^\n]*from '\.\/renderQuality\.js';\r?\n/m,'')}
${fxCatalogSource}
${fxRuntimeSource.replace(/^import \* as THREE[^\n]*\n/m, '').replace(/^import \{ fxCatalog, fxShaders \}[^\n]*\n/m, '').replace(/^import \{ visibleModelBounds \}[^\n]*\n/m,'')}
const SPEC="KHR_materials_pbrSpecularGlossiness";
export async function createPreparedScene({scene,renderer,camera,baseUrl=${JSON.stringify(base)},interactionElement=renderer?.domElement}){
 const loader=new GLTFLoader();loader.register(parser=>new SpecGloss(parser));const texLoader=new THREE.TextureLoader();const draco=new DRACOLoader();draco.setDecoderPath(baseUrl+"decoders/draco/");loader.setDRACOLoader(draco);loader.setMeshoptDecoder(MeshoptDecoder);let ktx2=null;if(renderer){ktx2=new KTX2Loader();ktx2.setTranscoderPath(baseUrl+"decoders/basis/");ktx2.detectSupport(renderer);loader.setKTX2Loader(ktx2)}
 const roots=[],gltfs=[],index=new Map(),mixers=[],actions={},videos=[],effects=[],hover={records:[],visuals:[],scales:[],key:""},owned=[];
 const objectLoader = new THREE.ObjectLoader();
 const createdCameras = [];
 let vrOrigin;
 for (const document of sceneConfig.createdObjects) {
   const object = await objectLoader.parseAsync(document);
   scene.add(object);
   index.set("null|" + object.uuid, object);
   if (object.isCamera) createdCameras.push(object);
   else if (object.userData.stage3CreateKind === "xr-origin") {
     vrOrigin ??= object;
     owned.push(object);
   } else roots.push(object);
   object.traverse(child => {
     if (child.geometry) owned.push(child.geometry);
     if (child.material) owned.push(...(Array.isArray(child.material) ? child.material : [child.material]));
   });
   if (object.isCamera) owned.push(object);
 }
 for(const asset of sceneConfig.assets.models){const gltf=await loader.loadAsync(baseUrl+asset.path),root=gltf.scene;roots.push(root);gltfs.push(gltf);scene.add(root);indexRoot(root,asset.id,index);const mixer=gltf.animations.length?new THREE.AnimationMixer(root):null;if(mixer)mixers.push(mixer);gltf.animations.forEach(clip=>actions[clip.name]=mixer?.clipAction(clip));}
 const tasks=[];for(const cfg of sceneConfig.objects){const object=find(cfg,index);if(!object)continue;object.visible=cfg.visible;object.position.fromArray(cfg.position);object.rotation.set(...cfg.rotation);object.scale.fromArray(cfg.scale);if(object.isMesh){object.castShadow=cfg.castShadow;object.receiveShadow=cfg.receiveShadow;const mats=Array.isArray(object.material)?object.material:[object.material];for(const mc of cfg.materials){const m=mats[mc?.index];if(!mc||!m?.isMeshStandardMaterial)continue;applyMat(m,mc);tasks.push(applyTextures(m,mc.textures,baseUrl,texLoader));}}}await Promise.all(tasks);
 if (sceneConfig.lights.some(light => light.type === "rect")) RectAreaLightUniformsLib.init();
 const lights=sceneConfig.lights.filter(x=>x.visible).map(makeLight).filter(Boolean);lights.forEach(x=>{scene.add(x);if(x.target)scene.add(x.target)});
 if(sceneConfig.shadowCatcher){const c=sceneConfig.shadowCatcher,m=new THREE.ShadowMaterial({color:"#"+c.color,transparent:true,opacity:c.opacity}),s=new THREE.Mesh(new THREE.PlaneGeometry(40,40),m);s.name="Shadow catcher";s.visible=c.visible;s.position.fromArray(c.position);s.quaternion.fromArray(c.quaternion);s.scale.fromArray(c.scale);s.receiveShadow=c.receiveShadow;scene.add(s);owned.push(s,s.geometry,m);}
 if(sceneConfig.assets.hdri&&renderer){const env=await (/\\.exr$/i.test(sceneConfig.assets.hdri) ? new EXRLoader() : new RGBELoader()).loadAsync(baseUrl+sceneConfig.assets.hdri);env.mapping=THREE.EquirectangularReflectionMapping;if(sceneConfig.environment.enabled)scene.environment=env;if(sceneConfig.environment.background)scene.background=env;scene.environmentIntensity=sceneConfig.environment.intensity;scene.backgroundIntensity=sceneConfig.environment.backgroundIntensity;scene.environmentRotation?.set(0,sceneConfig.environment.rotation,0);scene.backgroundRotation?.set(0,sceneConfig.environment.rotation,0);owned.push(env);}
 const cameras=createdCameras.concat(sceneConfig.cameras.map(c=>{const x=find(c,index);if(!x?.isCamera)return null;x.visible=c.visible;x.near=c.near;x.far=c.far;x.zoom=c.zoom;if(x.isPerspectiveCamera&&c.fov!=null)x.fov=c.fov;x.updateProjectionMatrix();return x}).filter(Boolean));if(camera&&cameras[0])copyCamera(camera,cameras[0]);
 setupEffects(sceneConfig.materialEffects,index,baseUrl,effects,videos);
 const interactions = setupInteractions(interactionElement, camera, roots, resolveTags(sceneConfig.interactions, index), hover, renderer);
 const xr = renderer ? createWebXRRuntime(THREE, renderer, {
   scene,
   pick: (ray) => interactions.pick(ray),
   onHover: interactions.hover,
   onSelect: (ray) => interactions.select(interactions.pick(ray)?.object),
   onEnd: interactions.reset,
 }) : null;
 const directionalShadows = createDirectionalShadowFitter(THREE, scene);
 directionalShadows.update(Infinity,sceneConfig.renderSettings);
 if(renderer) applyRendererQuality(THREE,renderer,sceneConfig.renderSettings);
 const fx = renderer && camera ? createFxRuntime(renderer, scene, camera) : null;
 let currentFx = sceneConfig.fx, currentQuality = sceneConfig.renderSettings;
 if (fx) { const size = renderer.getSize(new THREE.Vector2()); fx.setSize(size.x, size.y); fx.setSettings(withContactOcclusion(currentFx,currentQuality)); }
 let environmentRotation = sceneConfig.environment.rotation;
 let active = null;
 const api = {
   roots, root: roots[0] ?? null, gltfs, gltf: gltfs[0] ?? null, mixers, actions, cameras,
   // Call update(delta), then render(delta), instead of renderer.render, to include FX.
   render(delta) { if (fx) fx.render(delta); else if (renderer && camera) renderer.render(scene,camera); },
   resize(width,height) { fx?.setSize(width,height); },
   setFx(settings) { currentFx=settings; fx?.setSettings(withContactOcclusion(currentFx,currentQuality)); },
   setRenderSettings(patch) { currentQuality={...currentQuality,...patch};if(renderer)applyRendererQuality(THREE,renderer,currentQuality);directionalShadows.update(Infinity,currentQuality);fx?.setSettings(withContactOcclusion(currentFx,currentQuality)); },
   setEnvironmentRotation(rotation) {
     const delta=rotation-environmentRotation; environmentRotation=rotation;
     scene.environmentRotation?.set(0,rotation,0); scene.backgroundRotation?.set(0,rotation,0);
     const linked=lights.find(light=>light.userData.stage3LightId===sceneConfig.environmentDirectionalId);
     if(linked?.isDirectionalLight){const axis=new THREE.Vector3(0,1,0);linked.position.applyAxisAngle(axis,delta);linked.target.position.applyAxisAngle(axis,delta);linked.updateMatrixWorld();linked.target.updateMatrixWorld();directionalShadows.update(Infinity,currentQuality);}
   },
   xr: xr ? { start: () => xr.start("immersive-vr", vrOrigin), stop: xr.stop, isPresenting: xr.isPresenting } : null,
   playAnimation(name = sceneConfig.animation.defaultClip, options = {}) {
     const action = name ? actions[name] : null;
     if (!action) return null;
     active?.stop();
     action.reset();
     action.timeScale = options.speed ?? sceneConfig.animation.speed ?? 1;
     action.setLoop((options.loop ?? sceneConfig.animation.loop) ? THREE.LoopRepeat : THREE.LoopOnce, Infinity);
     action.play();
     active = action;
     return action;
   },
   pauseAnimation() { if (active) active.paused = true; },
   resumeAnimation() { if (active) active.paused = false; },
   stopAnimation() { active?.stop(); active = null; },
   update(delta, frame) {
     mixers.forEach(mixer => mixer.update(delta));
     directionalShadows.update(delta,currentQuality);
     updateEffects(effects, delta);
     if (xr?.isPresenting()) xr.update(frame ?? renderer.xr.getFrame());
     updateHover(hover);
   },
   dispose() {
     fx?.dispose();
     directionalShadows.dispose();
     xr?.dispose();
     interactions.dispose();
     videos.forEach(video => { video.pause(); video.removeAttribute("src"); });
     roots.forEach(object => object.removeFromParent());
     lights.forEach(light => { light.target?.removeFromParent(); light.removeFromParent(); });
     owned.forEach(item => item.dispose?.() ?? item.removeFromParent?.());
     draco.dispose();
     ktx2?.dispose();
   },
 };
 if (sceneConfig.animation.autoplay && sceneConfig.animation.defaultClip) api.playAnimation();
 return api;
}
function pathOf(o,root){const a=[];let x=o;while(x){a.unshift(x.name||x.type);if(x===root)break;x=x.parent}return a.join("/")}function indexRoot(root,id,map){root.traverse(o=>{o.userData.glbStudioAssetId=id;o.userData.glbStudioSourcePath??=pathOf(o,root);map.set(id+"|"+pathOf(o,root),o)})}function find(l,map){return map.get(l.assetId+"|"+l.path)??[...map.values()].find(o=>o.name===l.name&&o.type===l.type)}
function applyMat(m,c){m.color.set(c.color);m.roughness=c.roughness;m.metalness=c.metalness;m.emissive.set(c.emissive);m.emissiveIntensity=c.emissiveIntensity;m.normalScale.fromArray(c.normalScale);m.opacity=c.opacity;m.transparent=c.transparent;m.envMapIntensity=c.envMapIntensity;m.wireframe=c.wireframe;m.polygonOffsetUnits=c.depthOffset??0;m.polygonOffset=m.polygonOffsetUnits!==0;m.needsUpdate=true}async function applyTextures(m,t,b,l){if(!t)return;for(const[s,f,c]of[["map",t.map,1],["normalMap",t.normalMap,0],["roughnessMap",t.roughnessMap,0],["metalnessMap",t.metalnessMap,0],["aoMap",t.aoMap,0],["emissiveMap",t.emissiveMap,1]]){if(f===null){m[s]=null;continue}if(!f)continue;const x=await l.loadAsync(b+f);x.flipY=false;x.wrapS=x.wrapT=THREE.RepeatWrapping;x.colorSpace=c?THREE.SRGBColorSpace:THREE.NoColorSpace;m[s]=x}m.aoMapIntensity=t.aoMapIntensity??m.aoMapIntensity;m.needsUpdate=true}
function makeLight(c){let l=null;if(c.type==="ambient")l=new THREE.AmbientLight(c.color,c.intensity);if(c.type==="hemisphere")l=new THREE.HemisphereLight(c.color,0x2a2f3a,c.intensity);if(c.type==="directional")l=new THREE.DirectionalLight(c.color,c.intensity);if(c.type==="point")l=new THREE.PointLight(c.color,c.intensity);if(c.type==="spot")l=new THREE.SpotLight(c.color,c.intensity,0,0.45,0.4);if(c.type==="rect")l=new THREE.RectAreaLight(c.color,c.intensity,c.width??2,c.height??2);if(!l)return null;l.name=c.name;l.userData.stage3LightId=c.id;l.position.fromArray(c.position);if(c.rotation)l.rotation.set(...c.rotation);l.castShadow=["directional","point","spot"].includes(c.type)&&c.castShadow;if(c.type==="directional")l.shadow.mapSize.set(2048,2048);if(l.target&&c.target)l.target.position.fromArray(c.target);return l}
function copyCamera(target,source){source.updateWorldMatrix(true,false);source.getWorldPosition(target.position);source.getWorldQuaternion(target.quaternion);if(target.isPerspectiveCamera&&source.isPerspectiveCamera){target.fov=source.fov;target.near=source.near;target.far=source.far;target.zoom=source.zoom;target.updateProjectionMatrix()}}
function setupEffects(list,index,base,out,videos){for(const e of list){const mesh=find(e.target,index),m=Array.isArray(mesh?.material)?mesh.material[0]:mesh?.material;if(!m?.isMeshStandardMaterial)continue;const original={map:m.map,color:m.emissive.clone(),intensity:m.emissiveIntensity};if(e.config.video.enabled&&e.config.video.name){const v=document.createElement("video");v.src=base+"videos/"+e.config.video.name;v.muted=e.config.video.muted;v.loop=e.config.video.loop;v.playsInline=true;v.autoplay=true;const t=new THREE.VideoTexture(v);t.colorSpace=THREE.SRGBColorSpace;m.map=t;m.needsUpdate=true;v.play().catch(()=>{});videos.push(v)}out.push({m,c:e.config,o:original,time:0})}}function updateEffects(list,dt){for(const e of list){e.time+=dt;if(e.c.panner.enabled&&e.m.map){e.m.map.wrapS=e.m.map.wrapT=THREE.RepeatWrapping;e.m.map.offset.x=(e.m.map.offset.x+e.c.panner.speedU*dt)%1;e.m.map.offset.y=(e.m.map.offset.y+e.c.panner.speedV*dt)%1}if(e.c.pulse.enabled){e.m.emissive.set(e.c.pulse.color);e.m.emissiveIntensity=(Math.sin(e.time*Math.PI*2*e.c.pulse.speed)+1)*.5*e.c.pulse.intensity}else{e.m.emissive.copy(e.o.color);e.m.emissiveIntensity=e.o.intensity}}}
function resolveTags(tags, index) {
  return tags.map(tag => ({
    ...tag,
    targets: tag.targets.map(entry => ({
      object: find(entry.target, index),
      materials: entry.materials.map(material => ({
        object: index.get(entry.target.assetId + "|" + material.path),
        index: material.index,
      })),
    })).filter(entry => entry.object),
  }));
}

function descendant(object, parent) {
  while (object) {
    if (object === parent) return true;
    object = object.parent;
  }
  return false;
}

function setupInteractions(element, camera, roots, tags, state, renderer) {
  const mouseRay = new THREE.Raycaster();
  const pointer = new THREE.Vector2();
  const cameraSpace = new THREE.Vector3();
  const clicked = new Set();
  let pointed = new Set();
  let pressed = null;

  function pick(ray, refreshSkin = false, clipCamera) {
    for (const root of roots) {
      root.updateMatrixWorld(true);
      if (refreshSkin) root.traverseVisible(object => {
        if (object.isSkinnedMesh && !object.userData.stage3HoverVisual) {
          object.computeBoundingSphere();
          if (object.boundingBox) object.computeBoundingBox();
        }
      });
    }
    return ray.intersectObjects(roots, true).find(({ object, point, face }) => {
      if (!object.isMesh || object.userData.stage3HoverVisual) return false;
      for (let parent = object; parent; parent = parent.parent) if (!parent.visible) return false;
      const material = Array.isArray(object.material) ? object.material[face?.materialIndex ?? 0] : object.material;
      if (!material?.visible || (material.transparent && material.opacity === 0)) return false;
      if (!clipCamera) return true;
      const depth = -cameraSpace.copy(point).applyMatrix4(clipCamera.matrixWorldInverse).z;
      return depth >= clipCamera.near && depth <= clipCamera.far;
    });
  }

  function mouseHit(event) {
    if (!camera || renderer?.xr.isPresenting) return;
    const bounds = element.getBoundingClientRect();
    if (!bounds.width || !bounds.height) return;
    pointer.set((event.clientX - bounds.left) / bounds.width * 2 - 1, 1 - (event.clientY - bounds.top) / bounds.height * 2);
    camera.updateWorldMatrix(true, false);
    mouseRay.setFromCamera(pointer, camera);
    return pick(mouseRay, true, camera)?.object;
  }

  function matches(tag, hit) { return hit && tag.targets.some(entry => descendant(hit, entry.object)); }
  function refresh() {
    const active = tags.filter(tag => tag.trigger === "click" ? clicked.has(tag.id) : pointed.has(tag.id));
    const key = active.map(tag => tag.id).join("|");
    if (key === state.key) return;
    clearHover(state);
    applyHover(active, state);
    state.key = key;
  }

  function hover(hits) {
    pointed = new Set(tags.filter(tag => tag.trigger === "hover" && hits.some(hit => matches(tag, hit))).map(tag => tag.id));
    refresh();
  }
  function select(hit) {
    for (const tag of tags) {
      if (tag.trigger !== "click" || !matches(tag, hit)) continue;
      if (clicked.has(tag.id)) clicked.delete(tag.id);
      else clicked.add(tag.id);
    }
    refresh();
  }
  function reset() { pressed = null; clicked.clear(); hover([]); }
  const moved = event => {
    if (renderer?.xr.isPresenting) return;
    if (pressed && Math.hypot(event.clientX - pressed.x, event.clientY - pressed.y) > 5) pressed = null;
    hover([mouseHit(event)]);
  };
  const down = event => {
    if (!renderer?.xr.isPresenting && event.button === 0 && event.isPrimary !== false) pressed = { id: event.pointerId, x: event.clientX, y: event.clientY };
  };
  const up = event => {
    if (pressed && pressed.id === event.pointerId && event.button === 0 && Math.hypot(event.clientX - pressed.x, event.clientY - pressed.y) <= 5) select(mouseHit(event));
    pressed = null;
  };
  const leave = () => { pressed = null; if (!renderer?.xr.isPresenting) hover([]); };
  const listeners = { pointermove: moved, pointerdown: down, pointerup: up, pointerleave: leave, pointercancel: leave };
  if (element && tags.length) Object.entries(listeners).forEach(([event, callback]) => element.addEventListener(event, callback));
  return {
    pick, hover, select, reset,
    dispose() {
      if (element) Object.entries(listeners).forEach(([event, callback]) => element.removeEventListener(event, callback));
      reset();
    },
  };
}
function applyHover(tags,s){const scaled=new Set();for(const t of tags)for(const e of t.targets){if(t.effects.scale.enabled&&!scaled.has(e.object)){scaled.add(e.object);s.scales.push({o:e.object,v:e.object.scale.clone()});e.object.scale.multiplyScalar(t.effects.scale.amount)}for(const r of e.materials){const mesh=r.object,mats=Array.isArray(mesh?.material)?mesh.material:[mesh?.material],m=mats[r.index];if(m?.isMeshStandardMaterial)s.records.push({m,color:m.emissive.clone(),intensity:m.emissiveIntensity,e:t.effects});if(mesh&&t.effects.wireframe?.enabled)addVisual(mesh,r.index,new THREE.MeshBasicMaterial({color:t.effects.wireframe.color,wireframe:true,depthWrite:false}),s);if(mesh&&t.effects.outline.enabled){const v=addVisual(mesh,r.index,new THREE.MeshBasicMaterial({color:t.effects.outline.color,side:THREE.BackSide,depthWrite:false}),s);v.scale.setScalar(1+t.effects.outline.thickness*.008)}}}}function addVisual(mesh,i,mat,s){const n=Array.isArray(mesh.material)?mesh.material.length:1,a=Array.from({length:n},(_,j)=>j===i?mat:Object.assign(new THREE.MeshBasicMaterial(),{visible:false})),v=mesh.isSkinnedMesh?new THREE.SkinnedMesh(mesh.geometry,Array.isArray(mesh.material)?a:a[0]):new THREE.Mesh(mesh.geometry,Array.isArray(mesh.material)?a:a[0]);if(mesh.isSkinnedMesh){v.bindMode=mesh.bindMode;v.bind(mesh.skeleton,mesh.bindMatrix)}v.morphTargetDictionary=mesh.morphTargetDictionary;v.morphTargetInfluences=mesh.morphTargetInfluences;v.frustumCulled=false;v.userData.stage3HoverVisual=true;v.raycast=()=>{};mesh.add(v);s.visuals.push(v);return v}function updateHover(s){const time=performance.now()/1000;for(const r of s.records){let c=r.color.clone(),v=r.intensity;if(r.e.lighting.enabled){const a=Math.min(.9,Math.log1p(r.e.lighting.intensity)/Math.log(9));c.lerp(new THREE.Color(r.e.lighting.color),a);v=Math.max(v,a)}if(r.e.pulse.enabled){const p=r.e.pulse.intensity*(.5+.5*Math.sin(time*r.e.pulse.speed*Math.PI*2)),a=Math.min(.9,Math.log1p(p)/Math.log(9));c.lerp(new THREE.Color(r.e.pulse.color),a);v=Math.max(v,a)}r.m.emissive.copy(c);r.m.emissiveIntensity=v}}function clearHover(s){s.records.forEach(r=>{r.m.emissive.copy(r.color);r.m.emissiveIntensity=r.intensity});s.scales.forEach(r=>r.o.scale.copy(r.v));s.visuals.forEach(v=>{v.removeFromParent();(Array.isArray(v.material)?v.material:[v.material]).forEach(m=>m.dispose())});s.records=[];s.scales=[];s.visuals=[]}
class SpecGloss{constructor(parser){this.parser=parser;this.name=SPEC}async afterRoot(result){const set=new Set();result.scenes.forEach(s=>s.traverse(o=>{if(o.isMesh)(Array.isArray(o.material)?o.material:[o.material]).forEach(m=>set.add(m))}));await Promise.all([...set].map(async m=>{if(!m.isMeshStandardMaterial)return;const i=this.parser.associations.get(m)?.materials,e=this.parser.json.materials?.[i]?.extensions?.[SPEC];if(!e)return;const d=e.diffuseFactor??[1,1,1,1];m.color.fromArray(d);m.opacity=d[3];m.transparent||=d[3]<1;m.metalness=0;m.roughness=1-(e.glossinessFactor??1);if(e.diffuseTexture){const p={};await this.parser.assignTexture(p,"map",e.diffuseTexture,THREE.SRGBColorSpace);m.map=p.map}m.needsUpdate=true}))}}
`; }

const textureSlots = ["map", "normalMap", "roughnessMap", "metalnessMap", "aoMap", "emissiveMap"] as const;

function textureData(material: THREE.MeshStandardMaterial) {
  type Slot = typeof textureSlots[number];
  const overrides = material.userData.glbStudioTextureSlots as Partial<Record<Slot, { enabled: boolean; name: string; url: string }>> | undefined;
  return {
    ...Object.fromEntries(textureSlots.flatMap<[Slot, string | null]>((slot) => {
      const override = overrides?.[slot];
      if (!override) return [];
      if (!override.enabled) return [[slot, null]];
      return override.name && override.url ? [[slot, `textures/${override.name}`]] : [];
    })),
    aoMapIntensity: material.aoMapIntensity,
  };
}
