//! Commands invoked by the web side. Images go over as binary (`to_wire`); an empty
//! body means there is no image.

use tauri::{ipc::Response, AppHandle, State};

use crate::{
    capture::{to_wire, PixelRect, RgbaImage},
    shell, Capture,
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

fn response(image: Option<&RgbaImage>) -> Response {
    Response::new(image.map(to_wire).unwrap_or_default())
}

fn text(error: impl std::fmt::Display) -> String {
    error.to_string()
}
