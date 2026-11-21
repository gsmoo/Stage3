use std::fs;
use std::path::{Component, Path};
use base64::{engine::general_purpose::STANDARD, Engine as _};
use serde::Deserialize;
use tauri::{menu::{Menu, MenuItem, PredefinedMenuItem, Submenu}, Emitter};

#[tauri::command]
fn prepare_project(root_path: String, scene_slug: String) -> Result<(), String> {
  let root = Path::new(&root_path);
  for path in [
    root.join("src/scenes"),
    root.join(format!("public/assets/{scene_slug}/models")),
    root.join(format!("public/assets/{scene_slug}/textures")),
    root.join(format!("public/assets/{scene_slug}/hdri")),
    root.join(format!("public/assets/{scene_slug}/videos")),
  ] {
    fs::create_dir_all(path).map_err(|error| error.to_string())?;
  }

  let scene_file = root.join("src/scenes").join(format!("{scene_slug}.ts"));
  if !scene_file.exists() {
    let scene_module = format!(
      "import * as THREE from \"three\";\n\nexport function createPreparedScene(scene: THREE.Scene) {{\n  const root = new THREE.Group();\n  root.name = \"{scene_slug}\";\n  scene.add(root);\n  return root;\n}}\n"
    );
    fs::write(scene_file, scene_module).map_err(|error| error.to_string())?;
  }
  Ok(())
}

#[tauri::command]
fn save_scene_document(document_path: String, content: String) -> Result<String, String> {
  let path = Path::new(&document_path);
  if let Some(parent) = path.parent() {
    fs::create_dir_all(parent).map_err(|error| error.to_string())?;
  }
  fs::write(path, content).map_err(|error| error.to_string())?;
  Ok(path.to_string_lossy().into_owned())
}

#[tauri::command]
fn open_scene_document(document_path: String) -> Result<String, String> {
  fs::read_to_string(document_path).map_err(|error| error.to_string())
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct ProjectExportFile {
  relative_path: String,
  data_base64: String,
}

#[tauri::command]
fn write_project_export(root_path: String, files: Vec<ProjectExportFile>) -> Result<Vec<String>, String> {
  let root = fs::canonicalize(&root_path).map_err(|error| error.to_string())?;
  let mut written = Vec::with_capacity(files.len());

  for file in files {
    let relative = Path::new(&file.relative_path);
    if relative.is_absolute() || relative.components().any(|component| matches!(component, Component::ParentDir | Component::RootDir | Component::Prefix(_))) {
      return Err(format!("Invalid project-relative export path: {}", file.relative_path));
    }
    let target = root.join(relative);
    if let Some(parent) = target.parent() {
      fs::create_dir_all(parent).map_err(|error| error.to_string())?;
    }
    let bytes = STANDARD.decode(file.data_base64).map_err(|error| error.to_string())?;
    fs::write(&target, bytes).map_err(|error| error.to_string())?;
    written.push(target.to_string_lossy().into_owned());
  }
  Ok(written)
}

pub fn run() {
  tauri::Builder::default()
    .plugin(tauri_plugin_dialog::init())
    .invoke_handler(tauri::generate_handler![prepare_project, save_scene_document, open_scene_document, write_project_export])
    .setup(|app| {
      let about = PredefinedMenuItem::about(app, Some("About Stage3"), None)?;
      let app_separator = PredefinedMenuItem::separator(app)?;
      let quit = PredefinedMenuItem::quit(app, Some("Quit Stage3"))?;
      let application = Submenu::with_items(app, "Stage3", true, &[&about, &app_separator, &quit])?;

      let new_project = MenuItem::with_id(app, "new-project", "New Project…", true, Some("CmdOrCtrl+N"))?;
      let file_separator = PredefinedMenuItem::separator(app)?;
      let save = MenuItem::with_id(app, "save-scene", "Save", true, Some("CmdOrCtrl+S"))?;
      let open = MenuItem::with_id(app, "open-scene", "Open…", true, Some("CmdOrCtrl+O"))?;
      let export = MenuItem::with_id(app, "export-scene", "Export…", true, None::<&str>)?;
      let file = Submenu::with_items(app, "File", true, &[&new_project, &file_separator, &save, &open, &export])?;

      let undo = PredefinedMenuItem::undo(app, None)?;
      let redo = PredefinedMenuItem::redo(app, None)?;
      let edit_separator = PredefinedMenuItem::separator(app)?;
      let cut = PredefinedMenuItem::cut(app, None)?;
      let copy = PredefinedMenuItem::copy(app, None)?;
      let paste = PredefinedMenuItem::paste(app, None)?;
      let select_all = PredefinedMenuItem::select_all(app, None)?;
      let edit = Submenu::with_items(app, "Edit", true, &[&undo, &redo, &edit_separator, &cut, &copy, &paste, &select_all])?;
      let open_create = MenuItem::with_id(app, "open-create", "Open Create Menu", true, None::<&str>)?;
      let create = Submenu::with_items(app, "Create", true, &[&open_create])?;

      let fullscreen = PredefinedMenuItem::fullscreen(app, None)?;
      let view = Submenu::with_items(app, "View", true, &[&fullscreen])?;
      let minimize = PredefinedMenuItem::minimize(app, None)?;
      let close = PredefinedMenuItem::close_window(app, None)?;
      let window = Submenu::with_items(app, "Window", true, &[&minimize, &close])?;
      let help_item = MenuItem::new(app, "Stage3 Help", true, None::<&str>)?;
      let help = Submenu::with_items(app, "Help", true, &[&help_item])?;
      let menu = Menu::with_items(app, &[&application, &file, &edit, &create, &view, &window, &help])?;
      app.set_menu(menu)?;
      Ok(())
    })
    .on_menu_event(|app, event| {
      let event_name = match event.id().as_ref() {
        "new-project" => Some("menu-new-project"),
        "save-scene" => Some("menu-save-scene"),
        "open-scene" => Some("menu-open-scene"),
        "export-scene" => Some("menu-export-scene"),
        "open-create" => Some("menu-create"),
        _ => None,
      };
      if let Some(event_name) = event_name {
        let _ = app.emit(event_name, ());
      }
    })
    .run(tauri::generate_context!())
    .expect("error while running Stage3");
}
