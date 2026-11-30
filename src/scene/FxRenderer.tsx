import { useEffect, useMemo } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import { createFxRuntime } from './fxRuntime.js';
import { useSceneStore } from '../state/sceneStore';
import * as THREE from 'three';
import { applyRendererQuality, withContactOcclusion } from './renderQuality.js';

export function FxRenderer() {
  const { gl, scene, camera, size } = useThree();
  const fx = useSceneStore(state => state.fx);
  const objects = useSceneStore(state => state.objects);
  const quality = useSceneStore(state => state.renderSettings);
  const effectiveFx = useMemo(() => withContactOcclusion(fx, quality), [fx, quality]);
  const runtime = useMemo(() => createFxRuntime(gl, scene, camera, error => useSceneStore.getState().setFxError(error)), [gl, scene, camera]);
  useEffect(() => () => runtime.dispose(), [runtime]);
  useEffect(() => runtime.setSize(size.width, size.height), [runtime, size.width, size.height]);
  useEffect(() => { applyRendererQuality(THREE, gl, quality); runtime.setSettings(effectiveFx); }, [runtime, effectiveFx, quality, gl, objects]);
  useFrame((_, delta) => runtime.render(delta), 1);
  return null;
}
