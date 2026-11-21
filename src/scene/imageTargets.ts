import type { Object3D } from "three";
import type { ObjectRegistry } from "../types";

type ContentRef = { uuid: string; assetId?: string; sourcePath?: string };

export type ImageTargetData = {
  imageName: string;
  thumbnail: string;
  width: number;
  height: number;
  mindData: string;
  scale: number;
  content: ContentRef[];
};

export function getImageTarget(object?: Object3D | null): ImageTargetData | undefined {
  return object?.userData.stage3CreateKind === "xr-image" ? object.userData.stage3ImageTarget : undefined;
}

export function imageTargetContentRef(object: Object3D): ContentRef {
  const { glbStudioAssetId: assetId, glbStudioSourcePath: sourcePath } = object.userData;
  return typeof assetId === "string" && typeof sourcePath === "string"
    ? { uuid: object.uuid, assetId, sourcePath } : { uuid: object.uuid };
}

export function resolveImageTargetContent(target: ImageTargetData, objects: ObjectRegistry) {
  return target.content.flatMap(({ uuid, assetId, sourcePath }) => {
    const object = objects.get(uuid) ?? (assetId && sourcePath
      ? [...objects.values()].find((item) => item.userData.glbStudioAssetId === assetId && item.userData.glbStudioSourcePath === sourcePath)
      : undefined);
    return object ? [object] : [];
  });
}

function toDataUrl(blob: Blob) {
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(blob);
  });
}

export async function compileImageTarget(file: File, onProgress: (progress: number) => void): Promise<ImageTargetData> {
  if (!/\.(png|jpe?g|webp)$/i.test(file.name)) throw new Error("Choose a PNG, JPG or WebP image.");
  if (file.size > 25 * 1024 * 1024) throw new Error("The image must be under 25 MB.");
  const sourceUrl = URL.createObjectURL(file);
  const source = new Image();
  try {
    source.src = sourceUrl;
    await source.decode();
    if (Math.min(source.naturalWidth, source.naturalHeight) < 128) throw new Error("The image should be at least 128 pixels on both sides.");
    const ratio = Math.min(1, 1024 / Math.max(source.naturalWidth, source.naturalHeight));
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(source.naturalWidth * ratio);
    canvas.height = Math.round(source.naturalHeight * ratio);
    if (Math.min(canvas.width, canvas.height) < 64) throw new Error("Choose an image with a less extreme aspect ratio.");
    const context = canvas.getContext("2d");
    if (!context) throw new Error("Could not prepare the target image.");
    context.fillStyle = "#ffffff";
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.drawImage(source, 0, 0, canvas.width, canvas.height);
    const thumbnail = canvas.toDataURL("image/jpeg", 0.88);
    const image = new Image();
    image.src = thumbnail;
    await image.decode();
    const { Compiler } = await import("mind-ar/dist/mindar-image.prod.js");
    const compiler = new Compiler();
    let timeout: ReturnType<typeof setTimeout> | undefined;
    try {
      await Promise.race([
        compiler.compileImageTargets([image], (value) => onProgress(Math.min(99, Math.max(0, Math.round(value))))),
        new Promise<never>((_, reject) => { timeout = setTimeout(() => reject(new Error("Image compilation timed out. Try a smaller, textured image.")), 60000); }),
      ]);
      const bytes = new Uint8Array(compiler.exportData());
      if (!bytes.length) throw new Error("MindAR did not produce a target.");
      const mindData = await toDataUrl(new Blob([bytes.buffer], { type: "application/octet-stream" }));
      onProgress(100);
      return { imageName: file.name, thumbnail, width: canvas.width, height: canvas.height, mindData, scale: 0.2, content: [] };
    } finally {
      if (timeout) clearTimeout(timeout);
    }
  } finally {
    URL.revokeObjectURL(sourceUrl);
  }
}
