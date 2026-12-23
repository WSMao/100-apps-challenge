//! Commands invoked by the web side. Images go over as binary (`to_wire`); an empty
//! body means there is no image.

use tauri::{ipc::Response, AppHandle, Manager, State};
use tauri_plugin_autostart::ManagerExt;
use tauri_plugin_dialog::DialogExt;

use crate::{
    capture::{to_wire, PixelRect, RgbaImage},
    settings, shell,
    shortcuts::{Bindings, Failure},
    Capture,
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
    shell::windows::show_overlay(&app)
}

#[tauri::command]
pub fn finish_selection(
    app: AppHandle,
    capture: State<Capture>,
    rect: PixelRect,
) -> Result<(), String> {
    capture.lock().map_err(text)?.finish_selection(rect)?;
    shell::windows::hide_overlay(&app)?;
    shell::capture::completed(&app)
}

#[tauri::command]
pub fn cancel_capture(app: AppHandle, capture: State<Capture>) -> Result<(), String> {
    capture.lock().map_err(text)?.cancel();
    shell::windows::hide_overlay(&app)
}

#[tauri::command]
pub fn captured_image(capture: State<Capture>) -> Result<Response, String> {
    Ok(response(capture.lock().map_err(text)?.result()))
}

#[tauri::command]
pub fn open_screen_recording_settings() -> Result<(), String> {
    shell::permission::open_settings()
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
