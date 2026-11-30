import { useState } from 'react';
import { fxCatalog, newFxEffect } from './fxCatalog.js';
import type { FxEffect } from './fxTypes';
import { useSceneStore } from '../state/sceneStore';

export function FxPanel() {
  const fx = useSceneStore(state => state.fx);
  const error = useSceneStore(state => state.fxError);
  const cameras = useSceneStore(state => state.sceneCameras);
  const selectedUuid = useSceneStore(state => state.selectedUuid);
  const [kind, setKind] = useState('unreal-bloom');
  const [fileError, setFileError] = useState('');
  const groups = [...new Set(fxCatalog.map(entry => entry.group))];
  function bindings(effect: FxEffect, id: string) {
    const data = useSceneStore.getState().objects.get(id)?.userData;
    return typeof data?.glbStudioAssetId === 'string' && typeof data.glbStudioSourcePath === 'string'
      ? { ...effect.objectBindings, [id]: { assetId: data.glbStudioAssetId, sourcePath: data.glbStudioSourcePath } } : effect.objectBindings;
  }
  function update(change: (effects: FxEffect[]) => FxEffect[], history = true) {
    const state = useSceneStore.getState();
    if (history) state.commitHistory();
    state.setFx({ ...state.fx, effects: change(state.fx.effects) });
  }
  function patch(id: string, change: Partial<FxEffect>, history = true) {
    update(effects => effects.map(effect => {
      if (effect.id === id) return { ...effect, ...change };
      if (change.enabled && fxCatalog.find(d => d.kind === effects.find(e => e.id === id)?.kind)?.render && fxCatalog.find(d => d.kind === effect.kind)?.render)
        return { ...effect, enabled: false };
      return effect;
    }), history);
  }
  async function load(effect: FxEffect, file: File) {
    try {
      const lut = effect.kind === 'lut';
      if (lut && !/\.(cube|3dl)$/i.test(file.name)) throw new Error('Choose a .cube or .3dl LUT.');
      if (file.size > 20 * 1024 * 1024) throw new Error('Use an FX file smaller than 20 MB.');
      const content = lut ? await file.text() : await new Promise<string>((resolve, reject) => {
        const reader = new FileReader(); reader.onload = () => resolve(String(reader.result)); reader.onerror = reject; reader.readAsDataURL(file);
      });
      patch(effect.id, { asset: { name: file.name, content } }); setFileError('');
    } catch (e) { setFileError(e instanceof Error ? e.message : 'Could not read file.'); }
  }
  return <div className="global-panel">
    <div className="panel-header"><span>FX</span><small>{fxCatalog.length} effects</small></div>
    <div className="global-scroll inspector-content">
      <label className="toggle-row"><input type="checkbox" checked={fx.enabled} onChange={event => {
        const state = useSceneStore.getState(); state.commitHistory(); state.setFx({ ...state.fx, enabled: event.target.checked });
      }} /><span>Enable post-processing</span></label>
      <label className="field"><span>Add effect</span><select value={kind} onChange={e => setKind(e.target.value)}>
        {groups.map(group => <optgroup label={group} key={group}>{fxCatalog.filter(e => e.group === group).map(e => <option key={e.kind} value={e.kind}>{e.label}</option>)}</optgroup>)}
      </select></label>
      <button className="tool-button" onClick={() => {
        const state = useSceneStore.getState(); state.commitHistory();
        const effect = newFxEffect(kind);
        if (kind === 'outline' && selectedUuid) { effect.selectedObjects = [selectedUuid]; effect.objectBindings = bindings(effect,selectedUuid); }
        const isRender = fxCatalog.find(e => e.kind === kind)?.render;
        state.setFx({ enabled: true, effects: [...state.fx.effects.map(e => isRender && fxCatalog.find(d => d.kind === e.kind)?.render ? { ...e, enabled: false } : e), effect] });
      }}>+ Add effect</button>
      {!fx.effects.length && <p className="fx-note">Add effects, then arrange them in the order you want.</p>}
      {(error || fileError) && <p className="fx-error" role="alert">{fileError || error}</p>}
      {fx.effects.map((effect, index) => {
        const definition = fxCatalog.find(entry => entry.kind === effect.kind);
        if (!definition) return null;
        return <details className="fx-card" key={effect.id} open>
          <summary><label className="toggle-row" onClick={e => e.stopPropagation()}><input type="checkbox" checked={effect.enabled} onChange={e => patch(effect.id, { enabled: e.target.checked })} /><span>{definition.label}</span></label></summary>
          <div className="fx-actions">
            <button disabled={index === 0} title="Move effect up" onClick={() => update(items => { const result = [...items]; [result[index-1],result[index]] = [result[index],result[index-1]]; return result; })}>↑</button>
            <button disabled={index === fx.effects.length - 1} title="Move effect down" onClick={() => update(items => { const result = [...items]; [result[index+1],result[index]] = [result[index],result[index+1]]; return result; })}>↓</button>
            <button onClick={() => patch(effect.id, { params: newFxEffect(effect.kind).params })}>Reset</button>
            <button onClick={() => update(items => items.filter(e => e.id !== effect.id))}>Remove</button>
          </div>
          {definition.asset && <label className="field"><span>{effect.asset?.name ?? (definition.asset === 'lut' ? 'Choose LUT (.cube / .3dl)' : 'Choose image')}</span><input type="file" accept={definition.asset === 'lut' ? '.cube,.3dl' : 'image/*'} onChange={e => { if (e.target.files?.[0]) void load(effect,e.target.files[0]); e.target.value = ''; }} /></label>}
          {definition.camera && <label className="field"><span>Second camera</span><select value={String(effect.params.cameraId ?? '')} onChange={e => patch(effect.id,{ params: { ...effect.params, cameraId: e.target.value }, objectBindings: bindings(effect,e.target.value) })}><option value="">Choose camera</option>{cameras.map(c => <option key={c.uuid} value={c.uuid}>{c.name}</option>)}</select></label>}
          {definition.selection && <div className="fx-actions"><button disabled={!selectedUuid} onClick={() => patch(effect.id, { selectedObjects: [...new Set([...(effect.selectedObjects ?? []), selectedUuid!])], objectBindings: bindings(effect,selectedUuid!) })}>Add selected object</button><button onClick={() => patch(effect.id, { selectedObjects: [] })}>Clear ({effect.selectedObjects?.length ?? 0})</button></div>}
          {definition.controls.map(control => {
            const value = effect.params[control.key] ?? control.value;
            const set = (next: typeof value) => patch(effect.id, { params: { ...effect.params, [control.key]: next } }, false);
            const history = () => useSceneStore.getState().commitHistory();
            if (typeof value === 'boolean') return <label key={control.key} className="toggle-row"><input type="checkbox" checked={value} onChange={e => { history(); set(e.target.checked); }} /><span>{control.label}</span></label>;
            if (Array.isArray(value)) return <label key={control.key} className="field"><span>{control.label}</span><div className="fx-vector">{value.map((v,i) => <input aria-label={`${control.label} ${i+1}`} key={i} type="number" step="0.01" value={v} onFocus={history} onChange={e => { if (!Number.isFinite(e.target.valueAsNumber)) return; const values = [...value]; values[i] = e.target.valueAsNumber; set(values); }} />)}</div></label>;
            if (typeof value === 'string') return <label key={control.key} className="field"><span>{control.label}</span><input type="color" value={value} onFocus={history} onChange={e => set(e.target.value)} /></label>;
            const span = Math.max(Math.abs(Number(control.value)), (control.step ?? .01) * 20);
            return <label key={control.key} className="number-slider-field"><span>{control.label}</span><input type="range" aria-label={control.label} value={value} min={control.min ?? -span * 2} max={control.max ?? span * 3} step={control.step ?? .01} onFocus={history} onChange={e => set(e.target.valueAsNumber)} /><input type="number" aria-label={control.label + ' (exact)'} value={value} min={control.min} max={control.max} step={control.step ?? .01} onFocus={history} onChange={e => {
              const v = e.target.valueAsNumber; if (!Number.isFinite(v)) return;
              const clamped = Math.min(control.max ?? Infinity, Math.max(control.min ?? -Infinity, v));
              set(control.step === 1 ? Math.round(clamped) : clamped);
            }} /></label>;
          })}
        </details>;
      })}
      <p className="fx-note">Render styles use one active mode. FX are bypassed during immersive VR.</p>
    </div>
  </div>;
}
