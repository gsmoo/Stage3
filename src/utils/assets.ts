import type { UploadedAsset } from "../types";

export const fileToAsset = (file: File): UploadedAsset => ({
  id: crypto.randomUUID(),
  file,
  name: file.name,
  url: URL.createObjectURL(file),
});

export const downloadText = (filename: string, content: string, type = "application/json") => {
  const blob = new Blob([content], { type });
  const url = URL.createObjectURL(blob);
  triggerDownload(filename, url);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
};

export const downloadFileAsset = (asset: UploadedAsset) => {
  triggerDownload(asset.name, asset.url);
};

export const downloadUrlAsset = (name: string, url: string) => {
  triggerDownload(name, url);
};

const triggerDownload = (filename: string, url: string) => {
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
};
