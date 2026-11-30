export type FxEffect = {
  id: string;
  kind: string;
  enabled: boolean;
  params: Record<string, number | boolean | string | number[]>;
  asset?: { name: string; content: string };
  selectedObjects?: string[];
  objectBindings?: Record<string, { assetId: string; sourcePath: string }>;
};
export type FxSettings = { enabled: boolean; effects: FxEffect[] };
export const emptyFx = (): FxSettings => ({ enabled: false, effects: [] });
