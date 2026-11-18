import { invoke } from "@tauri-apps/api/core";
import { open, save } from "@tauri-apps/plugin-dialog";

export function isDesktopApp() {
  return "__TAURI_INTERNALS__" in window;
}

export async function chooseProjectDirectory(): Promise<FileSystemDirectoryHandle | string | null> {
  if (isDesktopApp()) {
    const selected = await open({ directory: true, multiple: false, title: "Choose project folder" });
    return typeof selected === "string" ? selected : null;
  }
  if (!window.showDirectoryPicker) return null;
  return window.showDirectoryPicker({ mode: "readwrite" });
}

export async function prepareDesktopProject(rootPath: string, sceneSlug: string) {
  await invoke("prepare_project", { rootPath, sceneSlug });
}

export async function chooseDesktopSceneSavePath(defaultPath: string) {
  return save({
    defaultPath,
    filters: [{ name: "Stage3 document", extensions: ["glbscene"] }],
    title: "Save scene",
  });
}

export async function saveDesktopScene(documentPath: string, content: string) {
  return invoke<string>("save_scene_document", { documentPath, content });
}

export async function chooseDesktopSceneOpenPath() {
  const selected = await open({
    multiple: false,
    filters: [{ name: "Stage3 document", extensions: ["glbscene"] }],
    title: "Open Stage3 scene",
  });
  return typeof selected === "string" ? selected : null;
}

export async function openDesktopScene(documentPath: string) {
  return invoke<string>("open_scene_document", { documentPath });
}

export type ProjectExportFile = {
  relativePath: string;
  dataBase64: string;
};

export async function writeDesktopProjectExport(rootPath: string, files: ProjectExportFile[]) {
  return invoke<string[]>("write_project_export", { rootPath, files });
}
