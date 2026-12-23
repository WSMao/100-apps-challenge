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

/// Quits, unless that would lose an image; then the editor asks first.
pub fn request_quit(app: &AppHandle) {
    if app.state::<Images>().lock().is_ok_and(|i| i.has_unsaved()) {
        windows::show_editor(app);
        let _ = app.emit_to(EDITOR, "quit-requested", ());
    } else {
        app.exit(0);
    }
}
