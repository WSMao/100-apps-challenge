//! Runs a capture: freeze the screen under the cursor, hand over to the overlay,
//! and tell the editor how it ended.

use serde::Serialize;
use tauri::{AppHandle, Emitter, Manager};

use super::{
    editor,
    windows::{self, EDITOR, OVERLAY},
};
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
    Picker,
}

/// What a click or drag on the overlay selects; the overlay can switch with Space.
#[derive(Debug, Clone, Copy, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum Mode {
    Region,
    Window,
}

/// What the overlay needs to start selecting.
#[derive(Clone, Serialize)]
struct Frozen {
    cursor: Option<PixelPoint>,
    mode: Mode,
}

/// Region or window capture: both select on the overlay.
pub fn start(app: &AppHandle, mode: Mode) {
    freeze(app, "capture-frozen", |cursor| Frozen { cursor, mode });
}

/// The screen under the cursor, straight to the editor.
pub fn start_full_screen(app: &AppHandle) {
    report(app, full_screen(app));
}

pub fn start_tool(app: &AppHandle, tool: Tool) {
    freeze(app, "tool-opened", |_| tool);
}

fn full_screen(app: &AppHandle) -> Result<(), CaptureError> {
    if windows::surface_is_up(app)? {
        return Ok(());
    }
    let point = cursor_on_desktop(app)?;
    app.state::<Capture>()
        .lock()
        .map_err(|e| e.to_string())?
        .capture_screen(point)?;
    Ok(completed(app)?)
}

/// Moves the finished capture into the editor and shows it.
pub fn completed(app: &AppHandle) -> Result<(), String> {
    let image = app
        .state::<Capture>()
        .lock()
        .map_err(|e| e.to_string())?
        .take_result();
    let image = image.ok_or("no capture to show")?;
    windows::show_editor(app);
    editor::add_image(app, image)
}

/// Freezes the screen under the cursor and tells the overlay what to do with it.
/// Does nothing while the overlay or whiteboard is up.
fn freeze<T: Serialize + Clone>(
    app: &AppHandle,
    event: &str,
    payload: impl FnOnce(Option<PixelPoint>) -> T,
) {
    report(app, try_freeze(app, event, payload));
}

pub(super) fn report(app: &AppHandle, outcome: Result<(), CaptureError>) {
    match outcome {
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
    if windows::surface_is_up(app)? {
        return Ok(());
    }
    let point = cursor_on_desktop(app)?;
    let (screen, cursor) = {
        let capture = app.state::<Capture>();
        let mut capture = capture.lock().map_err(|e| e.to_string())?;
        (capture.capture_at(point)?, capture.cursor())
    };
    windows::place(app, OVERLAY, screen)?;
    app.emit_to(OVERLAY, event, payload(cursor))
        .map_err(|e| e.to_string())?;
    Ok(())
}

/// The cursor in the coordinate space of `ScreenInfo`. Tauri reports physical pixels;
/// on macOS screens are laid out in points, scaled by the primary screen's factor.
pub(super) fn cursor_on_desktop(app: &AppHandle) -> Result<(i32, i32), String> {
    // The synthetic screen has its own cursor, wherever the runner's mouse is.
    #[cfg(feature = "e2e")]
    if true {
        return Ok(crate::capture::synthetic::CURSOR);
    }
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
