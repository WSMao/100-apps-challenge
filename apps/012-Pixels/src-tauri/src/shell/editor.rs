//! What the rest of the app asks of the editor. Its web side runs from startup, hidden
//! or not, so images can be added without showing the window.

use tauri::{AppHandle, Emitter, Manager};

use super::windows::{self, EDITOR};
use crate::{capture::RgbaImage, Images};

/// Opens `image` in a new editor tab. Call `windows::show_editor` too to bring it up.
pub fn add_image(app: &AppHandle, image: RgbaImage) -> Result<(), String> {
    app.state::<Images>()
        .lock()
        .map_err(|e| e.to_string())?
        .add(image);
    app.emit_to(EDITOR, "image-added", ())
        .map_err(|e| e.to_string())
}

/// Every way of quitting asks this first. `false`: an image would be lost, so the
/// editor comes up to ask, and quits through the `quit` command if the user agrees.
pub fn may_quit(app: &AppHandle) -> bool {
    if !app.state::<Images>().lock().is_ok_and(|i| i.blocks_quit()) {
        return true;
    }
    windows::show_editor(app);
    let _ = app.emit_to(EDITOR, "quit-requested", ());
    false
}

pub fn request_quit(app: &AppHandle) {
    if may_quit(app) {
        app.exit(0);
    }
}
