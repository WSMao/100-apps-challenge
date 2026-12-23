//! Runs a capture: freeze the screen under the cursor, hand over to the overlay,
//! and tell the editor how it ended.

use tauri::{AppHandle, Emitter, Manager};

use super::windows::{self, EDITOR, OVERLAY};
use crate::{capture::CaptureError, Capture};

pub fn start_region(app: &AppHandle) {
    match freeze(app) {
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

pub fn completed(app: &AppHandle) -> Result<(), String> {
    windows::show_editor(app);
    app.emit_to(EDITOR, "capture-completed", ())
        .map_err(|e| e.to_string())
}

fn freeze(app: &AppHandle) -> Result<(), CaptureError> {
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
    app.emit_to(OVERLAY, "capture-frozen", cursor)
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
