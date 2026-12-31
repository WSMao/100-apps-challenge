//! Runs a capture: freeze the screen under the cursor, hand over to the overlay,
//! and tell the editor how it ended.

use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Emitter, Manager};

use super::{
    editor, output,
    windows::{self, EDITOR},
};
use crate::{
    capture::{CaptureError, PixelPoint},
    i18n::message,
    shortcuts::Modifier,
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
    /// The modifiers of the shortcut that asked, which do not pick a destination.
    hotkey: Vec<Modifier>,
}

/// A full screen capture with more held than its shortcut: the overlay decides where it
/// goes, as it does for a selection.
#[derive(Clone, Serialize)]
struct FrozenScreen {
    hotkey: Vec<Modifier>,
    held: Vec<Modifier>,
}

/// Region or window capture: both select on the overlay.
/// Every screen is frozen, so the selection can be made on any of them.
pub fn start(app: &AppHandle, mode: Mode, hotkey: Vec<Modifier>) {
    report(app, try_freeze_all(app, mode, hotkey));
}

/// The screen under the cursor, straight to the editor unless more than the shortcut's
/// modifiers were held.
pub fn start_full_screen(app: &AppHandle, hotkey: Vec<Modifier>, held: Vec<Modifier>) {
    if held == hotkey {
        report(app, full_screen(app));
    } else {
        freeze(app, "screen-frozen", |_| FrozenScreen { hotkey, held });
    }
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
    Ok(completed(
        app,
        CaptureDestination {
            copy: false,
            show: Show::Editor,
        },
        None,
    )?)
}

/// What happens with a finished capture besides getting an editor tab; mirrors
/// `CaptureDestination` in `src/overlay/destination.ts`.
#[derive(Debug, Clone, Copy, Deserialize)]
pub struct CaptureDestination {
    pub copy: bool,
    pub show: Show,
}

/// Mirrors `Show` in `src/overlay/destination.ts`.
#[derive(Debug, Clone, Copy, PartialEq, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Show {
    Editor,
    Toolbar,
    None,
}

/// Sends the finished capture where `destination` says. `screen` is the id of the screen
/// it was taken on, where a toolbar goes.
pub fn completed(
    app: &AppHandle,
    destination: CaptureDestination,
    screen: Option<u32>,
) -> Result<(), String> {
    match (destination.show, screen) {
        // The toolbar is drawn on the overlay, which a full screen capture has not shown yet.
        (Show::Toolbar, Some(screen)) => {
            let label = windows::overlay_label(screen);
            windows::hide_overlays_except(app, Some(&label))?;
            windows::show_overlay(app, &label, true)?;
        }
        _ => windows::hide_overlays(app)?,
    }
    let image = app
        .state::<Capture>()
        .lock()
        .map_err(|e| e.to_string())?
        .take_result();
    let image = image.ok_or_else(|| message("error.noCapture", &[]))?;
    // A failing clipboard must not lose the capture.
    let copied = if destination.copy {
        output::copy(app, &image)
    } else {
        Ok(())
    };
    if destination.show == Show::Editor || copied.is_err() {
        windows::show_editor(app);
    }
    editor::add_image(app, image)?;
    copied.inspect_err(|error| {
        let _ = app.emit_to(EDITOR, "capture-failed", error.clone());
    })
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
    windows::ensure_overlays(app, &[screen.id]);
    let label = windows::overlay_label(screen.id);
    windows::place_overlay(app, &label, screen)?;
    app.emit_to(label.as_str(), event, payload(cursor))
        .map_err(|e| e.to_string())?;
    Ok(())
}

fn try_freeze_all(app: &AppHandle, mode: Mode, hotkey: Vec<Modifier>) -> Result<(), CaptureError> {
    if windows::surface_is_up(app)? {
        return Ok(());
    }
    let point = cursor_on_desktop(app)?;
    let (screens, cursor) = {
        let capture = app.state::<Capture>();
        let mut capture = capture.lock().map_err(|e| e.to_string())?;
        (capture.capture_all(point)?, capture.cursor())
    };
    let under = screens[0].id;
    let ready = windows::ensure_overlays(app, &screens.iter().map(|s| s.id).collect::<Vec<_>>());
    for screen in screens.into_iter().filter(|s| ready.contains(&s.id)) {
        let label = windows::overlay_label(screen.id);
        windows::place_overlay(app, &label, screen)?;
        let frozen = Frozen {
            cursor: if screen.id == under { cursor } else { None },
            mode,
            hotkey: hotkey.clone(),
        };
        app.emit_to(label.as_str(), "capture-frozen", frozen)
            .map_err(|e| e.to_string())?;
    }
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
