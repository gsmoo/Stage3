import type { FxEffect } from './fxTypes';
export type FxControl = { key: string; label: string; value: number | boolean | string | number[]; min?: number; max?: number; step?: number };
export type FxDefinition = { kind: string; label: string; group: string; controls: FxControl[]; render?: boolean; asset?: string; selection?: boolean; camera?: boolean };
export const fxCatalog: FxDefinition[];
export const fxShaders: Record<string, unknown>;
export function newFxEffect(kind: string): FxEffect;
