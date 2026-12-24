//! The screen whiteboard: a see-through window over one screen of the live desktop. Its
//! drawings live on the web side until they are saved.

use std::{thread, time::Duration};

use serde::Serialize;
use tauri::{AppHandle, Emitter, Manager};

use super::{
    capture::{cursor_on_desktop, report},
    editor,
    windows::{self, WHITEBOARD},
};
use crate::{
    capture::{CaptureError, RgbaImage},
    i18n::message,
    Capture,
};

/// How long the OS gets to take the hidden window, and on macOS the returning menu bar
/// and Dock, off and onto the screen before it is read.
const SETTLE: Duration = Duration::from_millis(300);

/// The size to draw at, in the physical pixels of the screen.
#[derive(Clone, Serialize)]
struct Opened {
    width: u32,
    height: u32,
}

/// Puts the whiteboard on the screen under the cursor. Does nothing while it or the
/// capture overlay is up.
pub fn start(app: &AppHandle) {
    report(app, open(app));
}

fn open(app: &AppHandle) -> Result<(), CaptureError> {
    if windows::surface_is_up(app)? {
        return Ok(());
    }
    let point = cursor_on_desktop(app)?;
    let (screen, (width, height)) = app
        .state::<Capture>()
        .lock()
        .map_err(|e| e.to_string())?
        .open_whiteboard(point)?;
    windows::place(app, WHITEBOARD, screen)?;
    // The web side clears the last drawings, then asks to be shown.
    app.emit_to(WHITEBOARD, "whiteboard-opened", Opened { width, height })
        .map_err(|e| e.to_string())?;
    Ok(())
}

pub fn close(app: &AppHandle) -> Result<(), String> {
    app.state::<Capture>()
        .lock()
        .map_err(|e| e.to_string())?
        .close_whiteboard();
    windows::hide(app, WHITEBOARD)
}

/// Opens the screen with `layer` over it in a new editor tab. Blocks while the screen
/// settles, so never call it on the main thread. On failure the whiteboard comes back.
/// Puts the screen with the drawings, or `part` of it, in the editor. With `keep_open`
/// the whiteboard comes back to be drawn on further and the editor stays where it is.
pub fn save(
    app: &AppHandle,
    layer: &RgbaImage,
    part: Option<[u32; 4]>,
    keep_open: bool,
) -> Result<(), String> {
    windows::hide(app, WHITEBOARD)?;
    thread::sleep(SETTLE);
    let composed = app
        .state::<Capture>()
        .lock()
        .map_err(|e| e.to_string())
        .and_then(|capture| {
            capture
                .composite_whiteboard(layer, part)
                .map_err(|error| match error {
                    CaptureError::PermissionDenied => message("error.permissionDenied", &[]),
                    CaptureError::Failed(message) => message,
                })
        });
    match composed {
        Ok(image) if keep_open => {
            windows::show(app, WHITEBOARD)?;
            editor::add_image(app, image)
        }
        Ok(image) => {
            close(app)?;
            windows::show_editor(app);
            editor::add_image(app, image)
        }
        Err(error) => {
            windows::show(app, WHITEBOARD)?;
            Err(error)
        }
    }
}
