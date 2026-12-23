//! Runs a capture: freeze the screen under the cursor, hand over to the overlay,
//! and tell the editor how it ended.

use tauri::{AppHandle, Emitter, Manager};

use super::windows::{self, EDITOR, OVERLAY};
use crate::Capture;

/// What a click or drag on the overlay selects; the overlay can switch with Space.
#[derive(Clone, Copy, serde::Serialize)]
#[serde(rename_all = "lowercase")]
pub enum Mode {
    Region,
    Window,
}

/// Region or window capture: both select on the overlay.
pub fn start(app: &AppHandle, mode: Mode) {
    report(app, freeze(app, mode));
}

/// The screen under the cursor, straight to the editor.
pub fn start_full_screen(app: &AppHandle) {
    report(app, full_screen(app));
}

fn report(app: &AppHandle, outcome: Result<(), String>) {
    if let Err(error) = outcome {
        eprintln!("capture failed: {error}");
        windows::show_editor(app);
        let _ = app.emit_to(EDITOR, "capture-failed", error);
    }
}

fn full_screen(app: &AppHandle) -> Result<(), String> {
    if windows::overlay_is_visible(app)? {
        return Ok(());
    }
    let point = cursor_on_desktop(app)?;
    app.state::<Capture>()
        .lock()
        .map_err(|e| e.to_string())?
        .capture_screen(point)?;
    completed(app)
}

pub fn completed(app: &AppHandle) -> Result<(), String> {
    windows::show_editor(app);
    app.emit_to(EDITOR, "capture-completed", ())
        .map_err(|e| e.to_string())
}

fn freeze(app: &AppHandle, mode: Mode) -> Result<(), String> {
    if windows::overlay_is_visible(app)? {
        return Ok(());
    }
    let point = cursor_on_desktop(app)?;
    let screen = app
        .state::<Capture>()
        .lock()
        .map_err(|e| e.to_string())?
        .capture_at(point)?;
    windows::place_overlay(app, screen)?;
    app.emit_to(OVERLAY, "capture-frozen", mode)
        .map_err(|e| e.to_string())
}

/// The cursor in the coordinate space of `ScreenInfo`. Tauri reports physical pixels;
/// on macOS screens are laid out in points, scaled by the primary screen's factor.
fn cursor_on_desktop(app: &AppHandle) -> Result<(i32, i32), String> {
    let cursor = app.cursor_position().map_err(|e| e.to_string())?;
    let divisor = if cfg!(target_os = "macos") {
        app.primary_monitor()
            .map_err(|e| e.to_string())?
            .map_or(1.0, |monitor| monitor.scale_factor())
    } else {
        1.0
    };
    Ok((
        (cursor.x / divisor).floor() as i32,
        (cursor.y / divisor).floor() as i32,
    ))
}
