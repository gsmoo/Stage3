import * as THREE from "three";
import type { LightConfig } from "../types";

type StoreSnapshot = {
  model: { name: string } | null;
  hdri: { name: string } | null;
  objects: Map<string, THREE.Object3D>;
  lights: LightConfig[];
  animation: {
    clips: string[];
    activeClip: string | null;
    loop: boolean;
    speed: number;
  };
  environmentPreset: string;
  environmentEnabled: boolean;
  backgroundEnabled: boolean;
  environmentIntensity: number;
  backgroundIntensity: number;
};

export type SceneConfig = ReturnType<typeof buildSceneConfig>;

export type ExportIncludeOptions = {
  sceneScript: boolean;
  config: boolean;
  model: boolean;
  lights: boolean;
  cameras: boolean;
  hdri: boolean;
  textures: boolean;
  videos: boolean;
  animations: boolean;
};

const DEFAULT_INCLUDE_OPTIONS: ExportIncludeOptions = {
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

export function buildSceneConfig(state: StoreSnapshot, include: Partial<ExportIncludeOptions> = {}) {
  const options = { ...DEFAULT_INCLUDE_OPTIONS, ...include };
  const objects = Array.from(state.objects.values()).map((object) => {
    const material = object instanceof THREE.Mesh ? object.material : null;
    const primaryMaterial = Array.isArray(material) ? material[0] : material;
    const standardMaterial = primaryMaterial instanceof THREE.MeshStandardMaterial ? primaryMaterial : null;

    return {
      uuid: object.uuid,
      name: object.name || object.type,
      type: object.type,
      visible: object.visible,
      position: object.position.toArray(),
      rotation: [object.rotation.x, object.rotation.y, object.rotation.z],
      scale: object.scale.toArray(),
      castShadow: object instanceof THREE.Mesh ? object.castShadow : false,
      receiveShadow: object instanceof THREE.Mesh ? object.receiveShadow : false,
      material: standardMaterial
        ? {
            color: `#${standardMaterial.color.getHexString()}`,
            roughness: standardMaterial.roughness,
            metalness: standardMaterial.metalness,
            emissive: `#${standardMaterial.emissive.getHexString()}`,
            emissiveIntensity: standardMaterial.emissiveIntensity,
            normalScale: standardMaterial.normalScale.toArray(),
            opacity: standardMaterial.opacity,
            transparent: standardMaterial.transparent,
            envMapIntensity: standardMaterial.envMapIntensity,
            wireframe: standardMaterial.wireframe,
            textures: options.textures ? getMaterialTextureConfig(standardMaterial) : null,
          }
        : null,
    };
  });

  return {
    version: 1,
    generatedBy: "Stage3",
    assets: {
      model: state.model ? `models/${state.model.name}` : null,
      hdri: options.hdri && state.hdri ? `hdri/${state.hdri.name}` : null,
    },
    environment: {
      preset: state.environmentPreset,
      enabled: state.environmentEnabled,
      background: state.backgroundEnabled,
      intensity: state.environmentIntensity,
      backgroundIntensity: state.backgroundIntensity,
    },
    lights: options.lights ? state.lights : [],
    cameras: options.cameras ? getCameraConfig(state.objects) : [],
    objects,
    animation: options.animations
      ? {
          clips: state.animation.clips,
          defaultClip: state.animation.activeClip,
          loop: state.animation.loop,
          speed: state.animation.speed,
        }
      : {
          clips: [],
          defaultClip: null,
          loop: false,
          speed: 1,
        },
  };
}

export function buildSceneModule(config: SceneConfig, defaultBaseUrl = "./") {
  return `import * as THREE from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { RGBELoader } from "three/examples/jsm/loaders/RGBELoader.js";

const sceneConfig = ${JSON.stringify(config, null, 2)};

export async function createPreparedScene({ scene, renderer, camera, baseUrl = ${JSON.stringify(defaultBaseUrl)} }) {
  const loader = new GLTFLoader();
  const textureLoader = new THREE.TextureLoader();
  const gltf = await loader.loadAsync(baseUrl + sceneConfig.assets.model);
  const root = gltf.scene;
  const materialTextureTasks = [];
  scene.add(root);

  root.traverse((object) => {
    const override = sceneConfig.objects.find((item) => item.uuid === object.uuid || item.name === object.name);
    if (!override) return;

    object.visible = override.visible;
    object.position.fromArray(override.position);
    object.rotation.set(override.rotation[0], override.rotation[1], override.rotation[2]);
    object.scale.fromArray(override.scale);

    if (object.isMesh) {
      object.castShadow = override.castShadow;
      object.receiveShadow = override.receiveShadow;
      if (override.material && object.material) {
        const materials = Array.isArray(object.material) ? object.material : [object.material];
        materials.forEach((material) => {
          if (!material.isMeshStandardMaterial) return;
          material.color.set(override.material.color);
          material.roughness = override.material.roughness;
          material.metalness = override.material.metalness;
          material.emissive.set(override.material.emissive);
          material.emissiveIntensity = override.material.emissiveIntensity;
          if (override.material.normalScale) material.normalScale.fromArray(override.material.normalScale);
          material.opacity = override.material.opacity;
          material.transparent = override.material.transparent;
          material.envMapIntensity = override.material.envMapIntensity;
          material.wireframe = override.material.wireframe;
          materialTextureTasks.push(applyMaterialTextures(material, override.material.textures, baseUrl, textureLoader));
          material.needsUpdate = true;
        });
      }
    }
  });

  await Promise.all(materialTextureTasks);

  const cameras = [];
  root.traverse((object) => {
    if (!object.isCamera) return;
    const cameraConfig = sceneConfig.cameras.find((item) => item.uuid === object.uuid || item.name === object.name);
    if (!cameraConfig) return;
    object.name = cameraConfig.name;
    object.visible = cameraConfig.visible;
    object.position.fromArray(cameraConfig.position);
    object.rotation.set(cameraConfig.rotation[0], cameraConfig.rotation[1], cameraConfig.rotation[2]);
    if (object.isPerspectiveCamera) {
      object.fov = cameraConfig.fov;
      object.near = cameraConfig.near;
      object.far = cameraConfig.far;
      object.updateProjectionMatrix();
    }
    cameras.push(object);
  });

  if (camera && sceneConfig.cameras.length > 0) {
    const source = cameras[0];
    if (source) {
      camera.position.copy(source.position);
      camera.rotation.copy(source.rotation);
      if (camera.isPerspectiveCamera && source.isPerspectiveCamera) {
        camera.fov = source.fov;
        camera.near = source.near;
        camera.far = source.far;
        camera.updateProjectionMatrix();
      }
    }
  }

  for (const lightConfig of sceneConfig.lights) {
    if (!lightConfig.visible) continue;
    const light = createLight(lightConfig);
    if (light) scene.add(light);
  }

  if (sceneConfig.assets.hdri && renderer) {
    const texture = await new RGBELoader().loadAsync(baseUrl + sceneConfig.assets.hdri);
    texture.mapping = THREE.EquirectangularReflectionMapping;
    if (sceneConfig.environment.enabled) scene.environment = texture;
    scene.environmentIntensity = sceneConfig.environment.intensity ?? 1;
    scene.backgroundIntensity = sceneConfig.environment.backgroundIntensity ?? 1;
    if (sceneConfig.environment.background) scene.background = texture;
  }

  const mixer = gltf.animations.length ? new THREE.AnimationMixer(root) : null;
  const actions = Object.fromEntries(gltf.animations.map((clip) => [clip.name, mixer?.clipAction(clip)]));

  const api = {
    root,
    gltf,
    mixer,
    animations: Object.keys(actions),
    cameras,
    activeAction: null,
    playAnimation(name = sceneConfig.animation.defaultClip, options = {}) {
      if (!name || !actions[name]) return null;
      if (api.activeAction) api.activeAction.stop();
      const action = actions[name];
      action.reset();
      action.timeScale = options.speed ?? sceneConfig.animation.speed ?? 1;
      action.setLoop(options.loop ?? sceneConfig.animation.loop ? THREE.LoopRepeat : THREE.LoopOnce, Infinity);
      action.play();
      api.activeAction = action;
      return action;
    },
    pauseAnimation() {
      if (api.activeAction) api.activeAction.paused = true;
    },
    resumeAnimation() {
      if (api.activeAction) api.activeAction.paused = false;
    },
    stopAnimation() {
      if (api.activeAction) api.activeAction.stop();
      api.activeAction = null;
    },
    update(delta) {
      if (mixer) mixer.update(delta);
    },
  };

  if (sceneConfig.animation.defaultClip) api.playAnimation(sceneConfig.animation.defaultClip);
  return api;
}

function createLight(config) {
  let light = null;
  if (config.type === "ambient") light = new THREE.AmbientLight(config.color, config.intensity);
  if (config.type === "hemisphere") light = new THREE.HemisphereLight(config.color, "#2a2f3a", config.intensity);
  if (config.type === "directional") light = new THREE.DirectionalLight(config.color, config.intensity);
  if (config.type === "point") light = new THREE.PointLight(config.color, config.intensity);
  if (config.type === "spot") light = new THREE.SpotLight(config.color, config.intensity);
  if (!light) return null;
  light.name = config.name;
  light.position.fromArray(config.position);
  light.castShadow = config.castShadow;
  return light;
}

async function applyMaterialTextures(material, textures, baseUrl, textureLoader) {
  if (!textures) return;
  const textureSlots = [
    ["map", textures.map, true],
    ["normalMap", textures.normalMap, false],
    ["roughnessMap", textures.roughnessMap, false],
    ["metalnessMap", textures.metalnessMap, false],
    ["aoMap", textures.aoMap, false],
    ["emissiveMap", textures.emissiveMap, true],
  ];

  await Promise.all(textureSlots.map(async ([slot, fileName, useSrgb]) => {
    if (!fileName) {
      material[slot] = null;
      return;
    }
    const texture = await textureLoader.loadAsync(baseUrl + fileName);
    texture.name = fileName;
    texture.flipY = false;
    texture.wrapS = THREE.RepeatWrapping;
    texture.wrapT = THREE.RepeatWrapping;
    texture.colorSpace = useSrgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
    material[slot] = texture;
  }));

  if (typeof textures.aoMapIntensity === "number") material.aoMapIntensity = textures.aoMapIntensity;
  material.needsUpdate = true;
}
`;
}

function getMaterialTextureConfig(material: THREE.MeshStandardMaterial) {
  const slots = material.userData.glbStudioTextureSlots as
    | Partial<Record<"map" | "normalMap" | "roughnessMap" | "metalnessMap" | "aoMap" | "emissiveMap", { enabled: boolean; name: string }>>
    | undefined;

  return {
    map: getExportTexturePath(getTextureName(material.map, slots?.map)),
    normalMap: getExportTexturePath(getTextureName(material.normalMap, slots?.normalMap)),
    roughnessMap: getExportTexturePath(getTextureName(material.roughnessMap, slots?.roughnessMap)),
    metalnessMap: getExportTexturePath(getTextureName(material.metalnessMap, slots?.metalnessMap)),
    aoMap: getExportTexturePath(getTextureName(material.aoMap, slots?.aoMap)),
    emissiveMap: getExportTexturePath(getTextureName(material.emissiveMap, slots?.emissiveMap)),
    aoMapIntensity: material.aoMapIntensity,
  };
}

function getTextureName(texture: THREE.Texture | null, meta?: { enabled: boolean; name: string }) {
  if (meta && meta.enabled && meta.name) return meta.name;
  return texture?.name || null;
}

function getExportTexturePath(name: string | null) {
  return name ? `textures/${name}` : null;
}

function getCameraConfig(objects: Map<string, THREE.Object3D>) {
  return Array.from(objects.values())
    .filter((object): object is THREE.Camera => object instanceof THREE.Camera)
    .map((camera) => ({
      uuid: camera.uuid,
      name: camera.name || camera.type,
      type: camera.type,
      visible: camera.visible,
      position: camera.position.toArray(),
      rotation: [camera.rotation.x, camera.rotation.y, camera.rotation.z],
      fov: camera instanceof THREE.PerspectiveCamera ? camera.fov : null,
      near: camera instanceof THREE.PerspectiveCamera || camera instanceof THREE.OrthographicCamera ? camera.near : null,
      far: camera instanceof THREE.PerspectiveCamera || camera instanceof THREE.OrthographicCamera ? camera.far : null,
    }));
}
