//! OS side of output: the clipboard, the save folder and the save dialog.

use std::path::PathBuf;

use tauri::{image::Image, AppHandle, Manager, WebviewWindow};
use tauri_plugin_clipboard_manager::ClipboardExt;
use tauri_plugin_dialog::DialogExt;

use crate::{
    capture::RgbaImage,
    output::{self, Format},
};

pub fn copy(app: &AppHandle, image: &RgbaImage) -> Result<(), String> {
    app.clipboard()
        .write_image(&Image::new(image.as_raw(), image.width(), image.height()))
        .map_err(|e| e.to_string())
}

pub fn copy_text(app: &AppHandle, text: String) -> Result<(), String> {
    app.clipboard().write_text(text).map_err(|e| e.to_string())
}

/// The chosen folder, or "Pixels" inside the system pictures folder.
pub fn save_folder(app: &AppHandle, chosen: Option<String>) -> Result<PathBuf, String> {
    match chosen {
        Some(folder) => output::absolute_folder(folder),
        None => Ok(app
            .path()
            .picture_dir()
            .map_err(|e| e.to_string())?
            .join("Pixels")),
    }
}

/// Asks where to save. Blocks until answered, so never call it on the main thread.
// The e2e build saves where suggested instead.
#[cfg_attr(feature = "e2e", allow(dead_code))]
pub fn ask_path(
    window: &WebviewWindow,
    folder: PathBuf,
    name: &str,
    format: Format,
) -> Result<Option<PathBuf>, String> {
    let png = ("PNG", &["png"][..]);
    let jpg = ("JPG", &["jpg", "jpeg"][..]);
    // The first filter is the one the dialog starts with.
    let filters = match format {
        Format::Png => [png, jpg],
        Format::Jpg => [jpg, png],
    };
    let mut dialog = window
        .dialog()
        .file()
        .set_parent(window)
        .set_directory(folder)
        .set_file_name(name);
    for (label, extensions) in filters {
        dialog = dialog.add_filter(label, extensions);
    }
    dialog
        .blocking_save_file()
        .map(|path| path.into_path().map_err(|e| e.to_string()))
        .transpose()
}
