//! Commands invoked by the web side. Images go over as binary (`to_wire`); an empty
//! body means there is no image.

use tauri::{
    ipc::{InvokeBody, Request, Response},
    AppHandle, Emitter, Manager, State, WebviewWindow,
};
use tauri_plugin_autostart::ManagerExt;
use tauri_plugin_dialog::DialogExt;

use crate::{
    capture::{to_wire, PixelRect, RgbaImage},
    i18n::Language,
    output::{self, Format},
    settings, shell,
    shortcuts::{Bindings, Failure},
    Capture, Images,
};

#[tauri::command]
pub fn frozen_frame(capture: State<Capture>) -> Result<Response, String> {
    Ok(response(capture.lock().map_err(text)?.frozen()))
}

/// The frontmost window under an image pixel of the frozen frame.
#[tauri::command]
pub fn window_at(capture: State<Capture>, x: i32, y: i32) -> Result<Option<PixelRect>, String> {
    Ok(capture.lock().map_err(text)?.window_at(x, y))
}

/// Called by the overlay once the frozen frame is painted, so it never flashes.
#[tauri::command]
pub fn reveal_overlay(app: AppHandle, capture: State<Capture>) -> Result<(), String> {
    if capture.lock().map_err(text)?.frozen().is_none() {
        return Ok(());
    }
    shell::windows::show(&app, shell::windows::OVERLAY)
}

#[tauri::command]
pub fn finish_selection(
    app: AppHandle,
    capture: State<Capture>,
    rect: PixelRect,
) -> Result<(), String> {
    capture.lock().map_err(text)?.finish_selection(rect)?;
    shell::windows::hide(&app, shell::windows::OVERLAY)?;
    shell::capture::completed(&app)
}

#[tauri::command]
pub fn cancel_capture(app: AppHandle, capture: State<Capture>) -> Result<(), String> {
    capture.lock().map_err(text)?.cancel();
    shell::windows::hide(&app, shell::windows::OVERLAY)
}

/// Called by the whiteboard once it is cleared for a new session.
#[tauri::command]
pub fn reveal_whiteboard(app: AppHandle) -> Result<(), String> {
    shell::windows::show(&app, shell::windows::WHITEBOARD)
}

#[tauri::command]
pub fn close_whiteboard(app: AppHandle) -> Result<(), String> {
    shell::whiteboard::close(&app)
}

/// The body is as for `copy_image`; the image is the drawings on transparency. Async
/// because it waits for the screen.
#[tauri::command]
pub async fn save_whiteboard(app: AppHandle, request: Request<'_>) -> Result<(), String> {
    let (_, layer) = output::split_request(raw(&request)?)?;
    shell::whiteboard::save(&app, &output::from_wire(layer)?)
}

/// The color picker is done: the editor keeps and shows the color.
#[tauri::command]
pub fn pick_color(app: AppHandle, capture: State<Capture>, color: String) -> Result<(), String> {
    cancel_capture(app.clone(), capture)?;
    shell::windows::show_editor(&app);
    app.emit_to(shell::windows::EDITOR, "color-picked", color)
        .map_err(text)
}

#[tauri::command]
pub fn copy_text(app: AppHandle, text: String) -> Result<(), String> {
    shell::output::copy_text(&app, text)
}

#[tauri::command]
pub fn take_image(images: State<Images>) -> Result<Response, String> {
    Ok(response(images.lock().map_err(text)?.take().as_ref()))
}

#[tauri::command]
pub fn set_unsaved(images: State<Images>, unsaved: bool) -> Result<(), String> {
    images.lock().map_err(text)?.set_unsaved(unsaved);
    Ok(())
}

/// The editor calls this once the user has agreed to lose what is unsaved.
#[tauri::command]
pub fn quit(app: AppHandle) {
    app.exit(0);
}

#[tauri::command]
pub fn open_screen_recording_settings() -> Result<(), String> {
    shell::permission::open_settings()
}

/// Does what the region shortcut does, for runners where a global shortcut never
/// arrives. Not part of a release build.
#[cfg(feature = "e2e")]
#[tauri::command]
pub fn e2e_start_region_capture(app: AppHandle) {
    shell::capture::start(&app, shell::capture::Mode::Region);
}

/// Mirrors `SaveTarget` in `src/ipc/pixels.ts`.
#[derive(serde::Deserialize)]
pub struct SaveTarget {
    folder: Option<String>,
    name: String,
    format: Format,
}

// The output commands are async so that encoding a large image never blocks the UI.

#[tauri::command]
pub async fn copy_image(app: AppHandle, request: Request<'_>) -> Result<(), String> {
    let (_, image) = output::split_request(raw(&request)?)?;
    shell::output::copy(&app, &output::from_wire(image)?)
}

#[tauri::command]
pub async fn saved_file_names(
    app: AppHandle,
    folder: Option<String>,
) -> Result<Vec<String>, String> {
    output::file_names(&shell::output::save_folder(&app, folder)?)
}

#[tauri::command]
pub async fn save_image(app: AppHandle, request: Request<'_>) -> Result<String, String> {
    let (target, image) = save_request(&request)?;
    let folder = shell::output::save_folder(&app, target.folder)?;
    let bytes = output::encode(&image, target.format)?;
    let path = output::write_new(&folder, &target.name, &bytes)?;
    Ok(path.display().to_string())
}

#[tauri::command]
pub async fn save_image_as(
    window: WebviewWindow,
    request: Request<'_>,
) -> Result<Option<String>, String> {
    let (target, image) = save_request(&request)?;
    let folder = shell::output::save_folder(window.app_handle(), target.folder)?;
    let Some(path) = shell::output::ask_path(&window, folder, &target.name, target.format)? else {
        return Ok(None);
    };
    let bytes = output::encode(&image, Format::of(&path).unwrap_or(target.format))?;
    // The dialog has already asked about replacing an existing file.
    std::fs::write(&path, bytes).map_err(|e| format!("{}: {e}", path.display()))?;
    Ok(Some(path.display().to_string()))
}

fn raw<'a>(request: &'a Request) -> Result<&'a [u8], String> {
    match request.body() {
        InvokeBody::Raw(bytes) => Ok(bytes),
        InvokeBody::Json(_) => Err("expected a binary request".into()),
    }
}

fn save_request(request: &Request) -> Result<(SaveTarget, RgbaImage), String> {
    let (target, image) = output::split_request(raw(request)?)?;
    let target = serde_json::from_slice(target).map_err(text)?;
    Ok((target, output::from_wire(image)?))
}

/// The editor, which owns the settings, has switched languages.
#[tauri::command]
pub fn set_language(app: AppHandle, language: Language) -> Result<(), String> {
    shell::tray::set_language(&app, language).map_err(text)?;
    #[cfg(target_os = "macos")]
    shell::menu::set_language(&app, language).map_err(text)?;
    app.emit("language-changed", language).map_err(text)
}

#[tauri::command]
pub fn load_settings(app: AppHandle) -> Result<Option<String>, String> {
    settings::load(&app.path().app_config_dir().map_err(text)?)
}

#[tauri::command]
pub fn save_settings(app: AppHandle, json: String) -> Result<(), String> {
    settings::save(&app.path().app_config_dir().map_err(text)?, &json)
}

/// Replaces every global shortcut; returns the ones that could not be registered.
#[tauri::command]
pub fn apply_shortcuts(app: AppHandle, bindings: Bindings) -> Result<Vec<Failure>, String> {
    shell::shortcuts::apply(&app, &bindings)
}

#[tauri::command]
pub fn system_screenshot_hotkeys() -> Option<String> {
    shell::system_hotkeys::read()
}

#[tauri::command]
pub fn open_keyboard_settings() -> Result<(), String> {
    shell::system_hotkeys::open_settings()
}

/// `None` when the dialog is cancelled. Async so that waiting does not block the UI.
#[tauri::command]
pub async fn pick_folder(app: AppHandle) -> Result<Option<String>, String> {
    match app.dialog().file().blocking_pick_folder() {
        Some(folder) => Ok(Some(
            folder.into_path().map_err(text)?.display().to_string(),
        )),
        None => Ok(None),
    }
}

#[tauri::command]
pub fn autostart_enabled(app: AppHandle) -> Result<bool, String> {
    app.autolaunch().is_enabled().map_err(text)
}

#[tauri::command]
pub fn set_autostart(app: AppHandle, enabled: bool) -> Result<(), String> {
    let autolaunch = app.autolaunch();
    if enabled {
        autolaunch.enable().map_err(text)
    } else {
        autolaunch.disable().map_err(text)
    }
}

fn response(image: Option<&RgbaImage>) -> Response {
    Response::new(image.map(to_wire).unwrap_or_default())
}

fn text(error: impl std::fmt::Display) -> String {
    error.to_string()
}
