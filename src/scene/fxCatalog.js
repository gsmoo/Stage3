import { BleachBypassShader } from 'three/examples/jsm/shaders/BleachBypassShader.js';
import { BrightnessContrastShader } from 'three/examples/jsm/shaders/BrightnessContrastShader.js';
import { ColorCorrectionShader } from 'three/examples/jsm/shaders/ColorCorrectionShader.js';
import { ColorifyShader } from 'three/examples/jsm/shaders/ColorifyShader.js';
import { ExposureShader } from 'three/examples/jsm/shaders/ExposureShader.js';
import { FocusShader } from 'three/examples/jsm/shaders/FocusShader.js';
import { FreiChenShader } from 'three/examples/jsm/shaders/FreiChenShader.js';
import { FXAAShader } from 'three/examples/jsm/shaders/FXAAShader.js';
import { GammaCorrectionShader } from 'three/examples/jsm/shaders/GammaCorrectionShader.js';
import { HorizontalBlurShader } from 'three/examples/jsm/shaders/HorizontalBlurShader.js';
import { VerticalBlurShader } from 'three/examples/jsm/shaders/VerticalBlurShader.js';
import { HorizontalTiltShiftShader } from 'three/examples/jsm/shaders/HorizontalTiltShiftShader.js';
import { VerticalTiltShiftShader } from 'three/examples/jsm/shaders/VerticalTiltShiftShader.js';
import { HueSaturationShader } from 'three/examples/jsm/shaders/HueSaturationShader.js';
import { KaleidoShader } from 'three/examples/jsm/shaders/KaleidoShader.js';
import { LuminosityShader } from 'three/examples/jsm/shaders/LuminosityShader.js';
import { LuminosityHighPassShader } from 'three/examples/jsm/shaders/LuminosityHighPassShader.js';
import { MirrorShader } from 'three/examples/jsm/shaders/MirrorShader.js';
import { RGBShiftShader } from 'three/examples/jsm/shaders/RGBShiftShader.js';
import { SepiaShader } from 'three/examples/jsm/shaders/SepiaShader.js';
import { SobelOperatorShader } from 'three/examples/jsm/shaders/SobelOperatorShader.js';
import { TechnicolorShader } from 'three/examples/jsm/shaders/TechnicolorShader.js';
import { TriangleBlurShader } from 'three/examples/jsm/shaders/TriangleBlurShader.js';
import { VignetteShader } from 'three/examples/jsm/shaders/VignetteShader.js';
import { ACESFilmicToneMappingShader } from 'three/examples/jsm/shaders/ACESFilmicToneMappingShader.js';

export const fxShaders = { BleachBypassShader, BrightnessContrastShader, ColorCorrectionShader, ColorifyShader,
  ExposureShader, FocusShader, FreiChenShader, FXAAShader, GammaCorrectionShader, HorizontalBlurShader,
  VerticalBlurShader, HorizontalTiltShiftShader, VerticalTiltShiftShader, HueSaturationShader,
  KaleidoShader, LuminosityShader, LuminosityHighPassShader, MirrorShader, RGBShiftShader, SepiaShader,
  SobelOperatorShader, TechnicolorShader, TriangleBlurShader, VignetteShader, ACESFilmicToneMappingShader };

// Compatibility fixes for legacy example shaders under WebGL 2 / GLSL 3.
fxShaders.FreiChenShader = { ...FreiChenShader, fragmentShader: FreiChenShader.fragmentShader
  .replace('vec2 texel = vec2( 1.0 / aspect.x, 1.0 / aspect.y );', '')
  .replace('mat3 I;', 'vec2 texel = 1.0 / aspect; mat3 I;')
  .replace(/\bsample\b/g, 'pixelSample').replace('sqrt(M/S)', 'sqrt(M/max(S,0.000001))') };
fxShaders.TriangleBlurShader = { ...TriangleBlurShader,
  uniforms: { tDiffuse: { value: null }, delta: { value: TriangleBlurShader.uniforms.delta.value.clone().set(.005,.005) } },
  fragmentShader: TriangleBlurShader.fragmentShader.replace(/\btexture\b/g, 'tDiffuse') };

const p = (key, label, value, min, max, step = .01) => ({ key, label, value, min, max, step });
export const fxCatalog = [
  { kind: 'unreal-bloom', label: 'Unreal Bloom', group: 'Light', controls: [p('strength','Strength',.8,0,5),p('radius','Radius',.4,0,1),p('threshold','Threshold',.85,0,3)] },
  { kind: 'bloom', label: 'Bloom', group: 'Light', controls: [p('strength','Strength',1,0,5)] },
  { kind: 'bokeh', label: 'Depth of field · Bokeh', group: 'Lens', controls: [p('focus','Focus distance',10,.01,1000),p('aperture','Aperture',.0002,0,.01,.00001),p('maxblur','Maximum blur',.01,0,.1,.001)] },
  { kind: 'film', label: 'Film grain', group: 'Style', controls: [p('intensity','Intensity',.35,0,1),p('grayscale','Grayscale',false)] },
  { kind: 'glitch', label: 'Digital glitch', group: 'Style', controls: [p('goWild','Continuous',false)] },
  { kind: 'afterimage', label: 'Afterimage', group: 'Motion', controls: [p('damp','Persistence',.9,0,.99)] },
  { kind: 'dots', label: 'Dot screen', group: 'Style', controls: [p('scale','Scale',1,.1,10),p('angle','Angle',1.57,0,6.283)] },
  { kind: 'halftone', label: 'RGB halftone', group: 'Style', controls: [p('radius','Dot radius',4,1,20),p('scatter','Scatter',0,0,1),p('blending','Blend',1,0,1),p('greyscale','Grayscale',false)] },
  { kind: 'outline', label: 'Outline', group: 'Edges', selection: true, controls: [p('edgeStrength','Strength',3,0,10),p('edgeGlow','Glow',0,0,2),p('edgeThickness','Thickness',1,1,4),p('pulsePeriod','Pulse period',0,0,10),p('visibleEdgeColor','Visible edge','#ffffff'),p('hiddenEdgeColor','Hidden edge','#190a05')] },
  { kind: 'ssao', label: 'SSAO', group: 'Ambient occlusion', controls: [p('kernelRadius','Radius',8,.01,64),p('minDistance','Minimum distance',.005,0,1,.001),p('maxDistance','Maximum distance',.1,.001,1,.001)] },
  { kind: 'sao', label: 'SAO', group: 'Ambient occlusion', controls: [p('saoIntensity','Intensity',.18,0,1),p('saoScale','Scale',1,.01,100),p('saoKernelRadius','Radius',50,1,100),p('saoBias','Bias',.5,0,1),p('saoBlur','Blur',true)] },
  { kind: 'gtao', label: 'GTAO', group: 'Ambient occlusion', controls: [p('radius','Radius',.5,.01,10),p('thickness','Thickness',1,.01,10),p('distanceExponent','Distance exponent',1,.01,4),p('scale','Intensity',1,0,4)] },
  { kind: 'ssr', label: 'Screen-space reflections', group: 'Light', controls: [p('opacity','Opacity',.5,0,1),p('maxDistance','Maximum distance',10,.01,1000),p('thickness','Thickness',.018,.001,1,.001),p('bouncing','Bouncing',false)] },
  { kind: 'smaa', label: 'SMAA antialiasing', group: 'Antialiasing', controls: [] },
  { kind: 'ssaa', label: 'SSAA antialiasing', group: 'Antialiasing', render: true, controls: [p('sampleLevel','Sample level',2,0,5,1),p('unbiased','Unbiased',true)] },
  { kind: 'taa', label: 'Temporal antialiasing', group: 'Antialiasing', render: true, controls: [p('sampleLevel','Sample level',0,0,5,1),p('accumulate','Accumulate (static scenes)',false)] },
  { kind: 'pixelated', label: 'Pixelated render', group: 'Style', render: true, controls: [p('pixelSize','Pixel size',6,1,32,1),p('normalEdgeStrength','Normal edges',.3,0,2),p('depthEdgeStrength','Depth edges',.4,0,2)] },
  { kind: 'transition', label: 'Camera transition', group: 'Composition', render: true, camera: true, controls: [p('mix','Transition',.5,0,1)] },
  { kind: 'lut', label: 'LUT color grading', group: 'Color', asset: 'lut', controls: [p('intensity','Intensity',1,0,1)] },
  { kind: 'texture', label: 'Image overlay', group: 'Composition', asset: 'image', controls: [p('opacity','Opacity',.3,0,1)] },
  { kind: 'cube', label: 'Panorama overlay', group: 'Composition', asset: 'image', controls: [p('opacity','Opacity',.3,0,1)] },
];
const labels = { BrightnessContrastShader: 'Brightness / contrast', ColorCorrectionShader: 'Color correction',
  ColorifyShader: 'Color tint', FreiChenShader: 'Frei-Chen edges', FXAAShader: 'FXAA antialiasing',
  LuminosityShader: 'Grayscale', LuminosityHighPassShader: 'Luminance high-pass',
  SobelOperatorShader: 'Sobel edges', RGBShiftShader: 'RGB shift', ACESFilmicToneMappingShader: 'ACES filmic tone mapping' };
const reserved = new Set(['tDiffuse','resolution','size','aspect','screenWidth','screenHeight','time']);
for (const [kind, shader] of Object.entries(fxShaders)) {
  const controls = [];
  for (const [key, uniform] of Object.entries(shader.uniforms)) {
    if (reserved.has(key)) continue;
    const value = uniform.value;
    const label = key.replace(/([a-z])([A-Z])/g, '$1 $2').replace(/^./, c => c.toUpperCase());
    if (typeof value === 'number' || typeof value === 'boolean') controls.push(p(key, label, value, undefined, undefined, Math.abs(value) > 0 && Math.abs(value) < .01 ? .0001 : .01));
    else if (value?.isColor) controls.push(p(key, label, '#' + value.getHexString()));
    else if (value?.isVector2 || value?.isVector3) controls.push(p(key, label, value.toArray()));
  }
  fxCatalog.push({ kind, label: labels[kind] ?? kind.replace('Shader','').replace(/([a-z])([A-Z])/g,'$1 $2'),
    group: /Blur|Focus|TiltShift/.test(kind) ? 'Lens' : /Sobel|FreiChen/.test(kind) ? 'Edges' : /FXAA/.test(kind) ? 'Antialiasing' : 'Color & style', controls });
}

export function newFxEffect(kind) {
  const definition = fxCatalog.find(entry => entry.kind === kind);
  if (!definition) throw new Error('Unknown FX: ' + kind);
  return { id: crypto.randomUUID(), kind, enabled: true,
    params: Object.fromEntries(definition.controls.map(control => [control.key, Array.isArray(control.value) ? [...control.value] : control.value])) };
}
