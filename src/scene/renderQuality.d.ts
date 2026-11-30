import type * as THREE from 'three';
import type { FxSettings } from './fxTypes';
export type RenderSettings = {
  exposure: number; toneMapping: 'aces' | 'agx' | 'neutral' | 'linear';
  shadowResolution: number; shadowSoftness: number; shadowNormalBias: number;
  ambientOcclusion: boolean; aoIntensity: number; aoRadius: number;
};
export function defaultRenderSettings(): RenderSettings;
export function visibleModelBounds(three: typeof THREE, scene: THREE.Scene, bounds?: THREE.Box3): THREE.Box3;
export function applyRendererQuality(three: typeof THREE, renderer: THREE.WebGLRenderer, settings: RenderSettings): void;
export function withContactOcclusion(fx: FxSettings, settings: RenderSettings): FxSettings;
