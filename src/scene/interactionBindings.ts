import type { HoverInteractionTag, ObjectRegistry } from "../types";

export type InteractionBindings = Record<string, { assetId: string; sourcePath: string }>;

export function captureInteractionBindings(objects: ObjectRegistry, tags: HoverInteractionTag[]) {
  const bindings: InteractionBindings = {};
  const remember = (uuid: string) => {
    const object = objects.get(uuid);
    const { glbStudioAssetId: assetId, glbStudioSourcePath: sourcePath } = object?.userData ?? {};
    if (typeof assetId === "string" && typeof sourcePath === "string") bindings[uuid] = { assetId, sourcePath };
  };
  for (const tag of tags) {
    tag.objectUuids.forEach(remember);
    Object.values(tag.materialTargets ?? {}).flat().forEach((key) => remember(key.slice(0, key.lastIndexOf(":"))));
  }
  return bindings;
}

export function restoreInteractionBindings(tags: HoverInteractionTag[], bindings: InteractionBindings, assetId: string, objects: ObjectRegistry) {
  const byPath = new Map([...objects.values()].map((object) => [object.userData.glbStudioSourcePath, object.uuid]));
  const remapped = new Map<string, string>();
  for (const [uuid, binding] of Object.entries(bindings)) {
    const replacement = binding.assetId === assetId ? byPath.get(binding.sourcePath) : undefined;
    if (replacement) remapped.set(uuid, replacement);
  }
  if (!remapped.size) return tags;
  const resolve = (uuid: string) => remapped.get(uuid) ?? uuid;
  return tags.map((tag) => ({
    ...tag,
    objectUuids: tag.objectUuids.map(resolve),
    materialTargets: Object.fromEntries(Object.entries(tag.materialTargets ?? {}).map(([uuid, slots]) => [
      resolve(uuid),
      slots.map((slot) => {
        const separator = slot.lastIndexOf(":");
        return separator < 0 ? slot : resolve(slot.slice(0, separator)) + slot.slice(separator);
      }),
    ])),
  }));
}
