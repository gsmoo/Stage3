import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { BloomPass } from 'three/examples/jsm/postprocessing/BloomPass.js';
import { BokehPass } from 'three/examples/jsm/postprocessing/BokehPass.js';
import { FilmPass } from 'three/examples/jsm/postprocessing/FilmPass.js';
import { GlitchPass } from 'three/examples/jsm/postprocessing/GlitchPass.js';
import { AfterimagePass } from 'three/examples/jsm/postprocessing/AfterimagePass.js';
import { DotScreenPass } from 'three/examples/jsm/postprocessing/DotScreenPass.js';
import { HalftonePass } from 'three/examples/jsm/postprocessing/HalftonePass.js';
import { OutlinePass } from 'three/examples/jsm/postprocessing/OutlinePass.js';
import { SSAOPass } from 'three/examples/jsm/postprocessing/SSAOPass.js';
import { SAOPass } from 'three/examples/jsm/postprocessing/SAOPass.js';
import { GTAOPass } from 'three/examples/jsm/postprocessing/GTAOPass.js';
import { SSRPass } from 'three/examples/jsm/postprocessing/SSRPass.js';
import { SMAAPass } from 'three/examples/jsm/postprocessing/SMAAPass.js';
import { SSAARenderPass } from 'three/examples/jsm/postprocessing/SSAARenderPass.js';
import { TAARenderPass } from 'three/examples/jsm/postprocessing/TAARenderPass.js';
import { RenderPixelatedPass } from 'three/examples/jsm/postprocessing/RenderPixelatedPass.js';
import { RenderTransitionPass } from 'three/examples/jsm/postprocessing/RenderTransitionPass.js';
import { LUTPass } from 'three/examples/jsm/postprocessing/LUTPass.js';
import { TexturePass } from 'three/examples/jsm/postprocessing/TexturePass.js';
import { CubeTexturePass } from 'three/examples/jsm/postprocessing/CubeTexturePass.js';
import { LUTCubeLoader } from 'three/examples/jsm/loaders/LUTCubeLoader.js';
import { LUT3dlLoader } from 'three/examples/jsm/loaders/LUT3dlLoader.js';
import { fxCatalog, fxShaders } from './fxCatalog.js';
import { visibleModelBounds } from './renderQuality.js';

export function createFxRuntime(renderer, scene, camera, onError = () => {}) {
  let composer = null;
  let settings = { enabled: false, effects: [] };
  let records = [];
  let signature = '';
  let generation = 0;
  let width = 1, height = 1;
  const textures = [];
  const clock = new THREE.Clock();
  const lastCamera = new THREE.Matrix4();
  const aoBounds = new THREE.Box3(), aoSize = new THREE.Vector3();
  let aoElapsed = Infinity;
  let lastProjection = '';
  function resolveObject(effect, id) {
    let result = scene.getObjectByProperty('uuid',id);
    const binding = effect.objectBindings?.[id];
    if (!result && binding) scene.traverse(object => {
      if (object.userData.glbStudioAssetId === binding.assetId && object.userData.glbStudioSourcePath === binding.sourcePath) result = object;
    });
    return result;
  }
  function release() {
    generation++;
    if (composer) {
      composer.passes.forEach(pass => pass.dispose?.());
      composer.dispose();
    }
    textures.splice(0).forEach(texture => texture.dispose());
    composer = null; records = [];
    signature = '';
  }
  function create(effect) {
    const p = effect.params;
    const resolution = new THREE.Vector2(width, height);
    switch (effect.kind) {
      case 'unreal-bloom': return new UnrealBloomPass(resolution, p.strength, p.radius, p.threshold);
      case 'bloom': return new BloomPass(p.strength);
      case 'bokeh': return new BokehPass(scene, camera, p);
      case 'film': return new FilmPass(p.intensity, p.grayscale);
      case 'glitch': return new GlitchPass();
      case 'afterimage': return new AfterimagePass(p.damp);
      case 'dots': return new DotScreenPass(new THREE.Vector2(.5,.5), p.angle, p.scale);
      case 'halftone': return new HalftonePass(width, height, p);
      case 'outline': return new OutlinePass(resolution, scene, camera, []);
      case 'ssao': return new SSAOPass(scene, camera, width, height);
      case 'sao': return new SAOPass(scene, camera, resolution);
      case 'gtao': return new GTAOPass(scene, camera, width, height);
      case 'ssr': return new SSRPass({ renderer, scene, camera, width, height });
      case 'smaa': return new SMAAPass(width, height);
      case 'ssaa': return new SSAARenderPass(scene, camera);
      case 'taa': return new TAARenderPass(scene, camera);
      case 'pixelated': return new RenderPixelatedPass(p.pixelSize, scene, camera, p);
      case 'transition': {
        const second = resolveObject(effect, p.cameraId);
        if (!second?.isCamera) throw new Error('Choose the second camera for Camera transition.');
        const pass = new RenderTransitionPass(scene, camera, scene, second);
        pass.useTexture(false); return pass;
      }
      case 'lut': return new LUTPass();
      case 'texture': return new TexturePass(null, p.opacity);
      case 'cube': return new CubeTexturePass(camera, null, p.opacity);
      default: {
        if (!fxShaders[effect.kind]) throw new Error('Unknown effect: ' + effect.kind);
        return new ShaderPass(fxShaders[effect.kind]);
      }
    }
  }
  function apply(record, effect) {
    const pass = record.pass;
    for (const [key, value] of Object.entries(effect.params)) {
      if (key === 'cameraId') continue;
      const uniform = pass.uniforms?.[key];
      if (uniform) {
        if (uniform.value?.isColor) uniform.value.set(value);
        else if (Array.isArray(value) && uniform.value?.fromArray) uniform.value.fromArray(value);
        else uniform.value = value;
      } else if (pass.params && key in pass.params) pass.params[key] = value;
      else if (key in pass) {
        if (pass[key]?.isColor) pass[key].set(value);
        else pass[key] = value;
      }
    }
    if (effect.kind === 'bloom') pass.combineUniforms.strength.value = effect.params.strength;
    if (effect.kind === 'gtao') pass.updateGtaoMaterial(effect.params);
    if (effect.kind === 'pixelated') pass.setPixelSize(effect.params.pixelSize);
    if (effect.kind === 'transition') pass.setTransition(effect.params.mix);
    if (effect.kind === 'outline') pass.selectedObjects = (effect.selectedObjects ?? [])
      .map(id => resolveObject(effect, id)).filter(Boolean);
  }
  function loadAsset(record, effect) {
    if (!['lut','texture','cube'].includes(effect.kind)) return;
    record.pass.enabled = false;
    if (!effect.asset) return;
    if (effect.kind === 'lut') {
      const loader = /\.3dl$/i.test(effect.asset.name) ? new LUT3dlLoader() : new LUTCubeLoader();
      const result = loader.parse(effect.asset.content);
      record.pass.lut = result.texture3D; textures.push(result.texture3D);
      if (result.texture && result.texture !== result.texture3D) textures.push(result.texture);
      record.pass.enabled = true;
    } else {
      const current = generation;
      new THREE.TextureLoader().load(effect.asset.content, texture => {
        if (current !== generation) { texture.dispose(); return; }
        texture.colorSpace = THREE.SRGBColorSpace; textures.push(texture);
        if (effect.kind === 'cube') {
          const target = new THREE.WebGLCubeRenderTarget(256).fromEquirectangularTexture(renderer, texture);
          textures.push(target); record.pass.tCube = target.texture;
        } else record.pass.map = texture;
        record.pass.enabled = true;
      }, undefined, () => onError('Could not load FX image: ' + effect.asset.name));
    }
  }
  function setSettings(next) {
    aoElapsed = Infinity;
    settings = next;
    const enabled = next.enabled ? next.effects.filter(effect => effect.enabled) : [];
    const key = JSON.stringify(enabled.map(e => [e.id,e.kind,e.asset,e.params.cameraId, e.kind === 'transition' ? resolveObject(e,e.params.cameraId)?.uuid : null]));
    if (key !== signature) {
      release(); signature = key;
      if (enabled.length) {
        const target = new THREE.WebGLRenderTarget(1,1,{
          type: THREE.HalfFloatType, samples: Math.min(4,renderer.capabilities.maxSamples ?? 0),
        });
        composer = new EffectComposer(renderer,target);
        composer.setPixelRatio(renderer.getPixelRatio());
        composer.setSize(width, height);
        const renderEffect = enabled.find(e => fxCatalog.find(d => d.kind === e.kind)?.render);
        const ordered = renderEffect ? [renderEffect, ...enabled.filter(e => e !== renderEffect && !fxCatalog.find(d => d.kind === e.kind)?.render)] : enabled;
        if (!renderEffect) composer.addPass(new RenderPass(scene, camera));
        let sceneRendered = !renderEffect;
        const errors = [];
        for (const effect of ordered) {
          let record;
          try {
            record = { id: effect.id, pass: create(effect) };
            apply(record, effect); loadAsset(record, effect);
            composer.addPass(record.pass); records.push(record);
            if (effect === renderEffect) sceneRendered = true;
          } catch (error) { record?.pass.dispose?.(); errors.push(String(error.message ?? error)); }
        }
        if (!sceneRendered) composer.insertPass(new RenderPass(scene, camera),0);
        composer.addPass(new OutputPass());
        onError(errors.join('\n'));
      } else onError('');
    }
    for (const record of records) {
      const effect = enabled.find(e => e.id === record.id);
      if (effect) apply(record, effect);
    }
  }
  function setSize(w, h) {
    width = Math.max(1,w); height = Math.max(1,h);
    composer?.setPixelRatio(renderer.getPixelRatio());
    composer?.setSize(width, height);
  }
  function render(delta = clock.getDelta()) {
    if (!composer || !settings.enabled || renderer.xr.isPresenting) { renderer.render(scene, camera); return; }
    const moving = !lastCamera.equals(camera.matrixWorld) || lastProjection !== camera.projectionMatrix.elements.join(',');
    lastCamera.copy(camera.matrixWorld); lastProjection = camera.projectionMatrix.elements.join(',');
    const w = composer.readBuffer.width, h = composer.readBuffer.height;
    aoElapsed += delta;
    if (aoElapsed >= .2) {
      aoElapsed=0;
      for (const record of records) {
        const effect=settings.effects.find(e=>e.id===record.id);
        if (effect?.params.autoRadius && record.pass instanceof GTAOPass) {
          visibleModelBounds(THREE,scene,aoBounds);
          const extent=aoBounds.isEmpty()?1:aoBounds.getSize(aoSize).length();
          const radius=Math.max(extent*effect.params.radius,.0001);
          record.pass.updateGtaoMaterial({radius,thickness:Math.max(radius*.3,.0001)});
        }
      }
    }
    for (const record of records) {
      const pass = record.pass, uniforms = pass.uniforms;
      if (pass instanceof TAARenderPass && moving) pass.accumulateIndex = -1;
      if (uniforms?.resolution) {
        if (pass instanceof ShaderPass && pass.material.name === 'FXAAShader') uniforms.resolution.value.set(1/w,1/h);
        else if (settings.effects.find(e => e.id === record.id)?.kind === 'FXAAShader') uniforms.resolution.value.set(1/w,1/h);
        else uniforms.resolution.value.set(w,h);
      }
      if (uniforms?.size?.value?.isVector2) uniforms.size.value.set(w,h);
      if (uniforms?.aspect?.value?.isVector2) uniforms.aspect.value.set(w,h);
      if (uniforms?.screenWidth) uniforms.screenWidth.value = w;
      if (uniforms?.screenHeight) uniforms.screenHeight.value = h;
      if (uniforms?.time) uniforms.time.value += delta;
    }
    const autoClear = renderer.autoClear;
    try { composer.render(delta); }
    finally { renderer.autoClear = autoClear; renderer.setRenderTarget(null); }
  }
  return { setSettings, setSize, render, dispose: release };
}
