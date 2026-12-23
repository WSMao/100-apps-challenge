//! Runs a capture: freeze the screen under the cursor, hand over to the overlay,
//! and tell the editor how it ended.

use serde::Serialize;
use tauri::{AppHandle, Emitter, Manager};

use super::windows::{self, EDITOR, OVERLAY};
use crate::{
    capture::{CaptureError, PixelPoint},
    Capture,
};

/// A design tool that runs on the overlay; mirrors `Tool` in `src/ipc/pixels.ts`.
#[derive(Debug, Clone, Copy, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum Tool {
    Ruler,
    Protractor,
    Crosshair,
}

pub fn start_region(app: &AppHandle) {
    freeze(app, "capture-frozen", |cursor| cursor);
}

pub fn start_tool(app: &AppHandle, tool: Tool) {
    freeze(app, "tool-opened", |_| tool);
}

pub fn completed(app: &AppHandle) -> Result<(), String> {
    windows::show_editor(app);
    app.emit_to(EDITOR, "capture-completed", ())
        .map_err(|e| e.to_string())
}

/// Freezes the screen under the cursor and tells the overlay what to do with it.
/// Does nothing while the overlay is up.
fn freeze<T: Serialize + Clone>(
    app: &AppHandle,
    event: &str,
    payload: impl FnOnce(Option<PixelPoint>) -> T,
) {
    match try_freeze(app, event, payload) {
        Ok(()) => {}
        // No overlay: the editor explains how to grant the permission instead.
        Err(CaptureError::PermissionDenied) => {
            windows::show_editor(app);
            let _ = app.emit_to(EDITOR, "screen-permission-required", ());
        }
        Err(CaptureError::Failed(error)) => {
            eprintln!("capture failed: {error}");
            windows::show_editor(app);
            let _ = app.emit_to(EDITOR, "capture-failed", error);
        }
    }
}

fn try_freeze<T: Serialize + Clone>(
    app: &AppHandle,
    event: &str,
    payload: impl FnOnce(Option<PixelPoint>) -> T,
) -> Result<(), CaptureError> {
    if windows::overlay_is_visible(app)? {
        return Ok(());
    }
    let point = cursor_on_desktop(app)?;
    let (screen, cursor) = {
        let capture = app.state::<Capture>();
        let mut capture = capture.lock().map_err(|e| e.to_string())?;
        (capture.capture_at(point)?, capture.cursor())
    };
    windows::place_overlay(app, screen)?;
    app.emit_to(OVERLAY, event, payload(cursor))
        .map_err(|e| e.to_string())?;
    Ok(())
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
