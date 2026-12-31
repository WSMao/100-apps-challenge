//! Commands invoked by the web side. Images go over as binary (`to_wire`); an empty
//! body means there is no image.

use tauri::{
    ipc::{InvokeBody, Request, Response},
    AppHandle, Emitter, Manager, State, WebviewWindow,
};
use tauri_plugin_autostart::ManagerExt;
use tauri_plugin_dialog::DialogExt;

use crate::{
    capture::{to_wire, PixelRect, RgbaImage},
    i18n::{self, internal, Language},
    output::{self, Format},
    settings, shell,
    shortcuts::{Bindings, Failure, Modifier},
    Capture, Images,
};

/// The id of the screen the overlay `window` is for.
fn screen_of(window: &WebviewWindow) -> Result<u32, String> {
    shell::windows::overlay_screen(window.label())
        .ok_or_else(|| internal(&format!("{} is no overlay", window.label())))
}

/// The frozen frame of the asking overlay's screen.
#[tauri::command]
pub fn frozen_frame(window: WebviewWindow, capture: State<Capture>) -> Result<Response, String> {
    let at = screen_of(&window)?;
    Ok(response(capture.lock().map_err(text)?.frozen(at)))
}

/// The frontmost window under an image pixel of the asking overlay's frozen frame.
#[tauri::command]
pub fn window_at(
    window: WebviewWindow,
    capture: State<Capture>,
    x: i32,
    y: i32,
) -> Result<Option<PixelRect>, String> {
    let at = screen_of(&window)?;
    Ok(capture.lock().map_err(text)?.window_at(at, x, y))
}

/// Called by an overlay once its frozen frame is painted, so it never flashes.
#[tauri::command]
pub fn reveal_overlay(
    app: AppHandle,
    window: WebviewWindow,
    capture: State<Capture>,
) -> Result<(), String> {
    let at = screen_of(&window)?;
    let under_cursor = {
        let capture = capture.lock().map_err(text)?;
        if capture.frozen(at).is_none() {
            return Ok(());
        }
        capture.under_cursor() == Some(at)
    };
    shell::windows::show_overlay(&app, window.label(), under_cursor)
}

#[tauri::command]
pub fn finish_selection(
    app: AppHandle,
    window: WebviewWindow,
    capture: State<Capture>,
    rect: Option<PixelRect>,
    destination: shell::capture::CaptureDestination,
) -> Result<(), String> {
    // No rectangle means the whole frame.
    let rect = rect.unwrap_or(PixelRect {
        x: 0,
        y: 0,
        width: u32::MAX,
        height: u32::MAX,
    });
    let at = screen_of(&window)?;
    capture.lock().map_err(text)?.finish_selection(at, rect)?;
    shell::capture::completed(&app, destination, Some(at))
}

#[tauri::command]
pub fn cancel_capture(app: AppHandle, capture: State<Capture>) -> Result<(), String> {
    capture.lock().map_err(text)?.cancel();
    shell::windows::hide_overlays(&app)
}

/// Called by the whiteboard once it is cleared for a new session.
#[tauri::command]
pub fn reveal_whiteboard(app: AppHandle) -> Result<(), String> {
    shell::windows::show(&app, shell::windows::WHITEBOARD)
}

#[tauri::command]
pub fn close_whiteboard(app: AppHandle) -> Result<(), String> {
    shell::whiteboard::close(&app)
}

/// Mirrors `WhiteboardCapture` in `src/ipc/pixels.ts`.
#[derive(Default, serde::Deserialize)]
#[serde(rename_all = "camelCase", default)]
struct WhiteboardCapture {
    part: Option<[u32; 4]>,
    keep_open: bool,
}

/// The body is as for `copy_image`, with a `WhiteboardCapture` or `null`; the image is
/// the drawings on transparency. Async because it waits for the screen.
#[tauri::command]
pub async fn save_whiteboard(app: AppHandle, request: Request<'_>) -> Result<(), String> {
    let (meta, layer) = output::split_request(raw(&request)?)?;
    let options: Option<WhiteboardCapture> = serde_json::from_slice(meta).map_err(text)?;
    let WhiteboardCapture { part, keep_open } = options.unwrap_or_default();
    shell::whiteboard::save(&app, &output::from_wire(layer)?, part, keep_open)
}

/// Opens the color picker from the editor, e.g. from an empty palette.
#[tauri::command]
pub fn start_color_picker(app: AppHandle) {
    shell::shortcuts::run(&app, crate::shortcuts::Action::ColorPicker, Vec::new(), Vec::new());
}

/// The color picker is done: the editor keeps and shows the color.
#[tauri::command]
pub fn pick_color(app: AppHandle, capture: State<Capture>, color: String) -> Result<(), String> {
    cancel_capture(app.clone(), capture)?;
    shell::windows::show_editor(&app);
    app.emit_to(shell::windows::EDITOR, "color-picked", color)
        .map_err(text)
}

#[tauri::command]
pub fn copy_text(app: AppHandle, text: String) -> Result<(), String> {
    shell::output::copy_text(&app, text)
}

#[tauri::command]
pub fn take_image(images: State<Images>) -> Result<Response, String> {
    Ok(response(images.lock().map_err(text)?.take().as_ref()))
}

#[tauri::command]
pub fn set_unsaved(images: State<Images>, unsaved: bool) -> Result<(), String> {
    images.lock().map_err(text)?.set_unsaved(unsaved);
    Ok(())
}

/// The editor calls this once the user has agreed to lose what is unsaved.
#[tauri::command]
pub fn quit(app: AppHandle, images: State<Images>) -> Result<(), String> {
    images.lock().map_err(text)?.confirm_quit();
    app.exit(0);
    Ok(())
}

#[tauri::command]
pub fn open_screen_recording_settings() -> Result<(), String> {
    shell::permission::open_settings()
}

/// Does what the region shortcut does, for runners where a global shortcut never
/// arrives. Not part of a release build.
#[cfg(feature = "e2e")]
#[tauri::command]
pub fn e2e_start_region_capture(app: AppHandle) {
    shell::capture::start(&app, shell::capture::Mode::Region, Vec::new());
}

/// Mirrors `SaveTarget` in `src/ipc/pixels.ts`.
#[derive(serde::Deserialize)]
pub struct SaveTarget {
    folder: Option<String>,
    name: String,
    format: Format,
}

/// Mirrors `Anchor` in `src/ipc/pixels.ts`, sent along with the `SaveTarget`.
#[derive(serde::Deserialize)]
struct Shared {
    anchor: shell::share::Anchor,
}

#[tauri::command]
pub async fn share_image(window: WebviewWindow, request: Request<'_>) -> Result<(), String> {
    let (target, image) = save_request(&request)?;
    let (meta, _) = output::split_request(raw(&request)?)?;
    let Shared { anchor } = serde_json::from_slice(meta).map_err(text)?;
    let bytes = output::encode(&image, target.format)?;
    shell::share::share(&window, &target.name, &bytes, anchor)
}

/// The overlay chose a save folder; the editor owns the settings.
#[tauri::command]
pub fn set_save_folder(app: AppHandle, folder: Option<String>) -> Result<(), String> {
    app.emit_to(shell::windows::EDITOR, "save-folder-chosen", folder)
        .map_err(text)
}

/// The capture toolbar saved its capture; the editor marks that tab.
#[tauri::command]
pub fn capture_saved(app: AppHandle) -> Result<(), String> {
    app.emit_to(shell::windows::EDITOR, "capture-saved", ())
        .map_err(text)
}

// The output commands are async so that encoding a large image never blocks the UI.

#[tauri::command]
pub async fn copy_image(app: AppHandle, request: Request<'_>) -> Result<(), String> {
    let (_, image) = output::split_request(raw(&request)?)?;
    shell::output::copy(&app, &output::from_wire(image)?)
}

#[tauri::command]
pub async fn saved_file_names(
    app: AppHandle,
    folder: Option<String>,
) -> Result<Vec<String>, String> {
    output::file_names(&shell::output::save_folder(&app, folder)?)
}

#[tauri::command]
pub async fn save_image(app: AppHandle, request: Request<'_>) -> Result<String, String> {
    let (target, image) = save_request(&request)?;
    let folder = shell::output::save_folder(&app, target.folder)?;
    let bytes = output::encode(&image, target.format)?;
    let path = output::write_new(&folder, &target.name, &bytes)?;
    app.state::<output::Written>().remember(&path);
    Ok(path.display().to_string())
}

/// Mirrors `overwriteImage` in `src/ipc/pixels.ts`.
#[derive(serde::Deserialize)]
struct OverwriteTarget {
    path: String,
}

/// Saves again over a file this run saved; no other.
#[tauri::command]
pub async fn overwrite_image(app: AppHandle, request: Request<'_>) -> Result<String, String> {
    let (target, image) = output::split_request(raw(&request)?)?;
    let OverwriteTarget { path } = serde_json::from_slice(target).map_err(text)?;
    let path = std::path::PathBuf::from(path);
    let format = Format::of(&path).ok_or_else(|| internal("not a PNG or JPG file"))?;
    let bytes = output::encode(&output::from_wire(image)?, format)?;
    app.state::<output::Written>().overwrite(&path, &bytes)?;
    Ok(path.display().to_string())
}

#[tauri::command]
pub async fn save_image_as(
    window: WebviewWindow,
    request: Request<'_>,
) -> Result<Option<String>, String> {
    let (target, image) = save_request(&request)?;
    let folder = shell::output::save_folder(window.app_handle(), target.folder)?;
    let name = output::checked_name(&target.name)?;
    // The end-to-end test cannot answer a system dialog: it saves where suggested.
    #[cfg(feature = "e2e")]
    let path = Some(folder.join(name));
    #[cfg(not(feature = "e2e"))]
    let path = shell::output::ask_path(&window, folder, name, target.format)?;
    let Some(path) = path else {
        return Ok(None);
    };
    let bytes = output::encode(&image, Format::of(&path).unwrap_or(target.format))?;
    // The dialog has already asked about replacing an existing file.
    std::fs::write(&path, bytes).map_err(|e| format!("{}: {e}", path.display()))?;
    window.state::<output::Written>().remember(&path);
    Ok(Some(path.display().to_string()))
}

fn raw<'a>(request: &'a Request) -> Result<&'a [u8], String> {
    match request.body() {
        InvokeBody::Raw(bytes) => Ok(bytes),
        InvokeBody::Json(_) => Err(internal("expected a binary request")),
    }
}

fn save_request(request: &Request) -> Result<(SaveTarget, RgbaImage), String> {
    let (target, image) = output::split_request(raw(request)?)?;
    let target = serde_json::from_slice(target).map_err(text)?;
    Ok((target, output::from_wire(image)?))
}

/// The editor, which owns the settings, has switched languages.
#[tauri::command]
pub fn set_language(app: AppHandle, language: Language) -> Result<(), String> {
    i18n::set_current(language);
    shell::tray::set_language(&app, language).map_err(text)?;
    #[cfg(target_os = "macos")]
    shell::menu::set_language(&app, language).map_err(text)?;
    app.emit("language-changed", language).map_err(text)
}

#[tauri::command]
pub fn load_settings(app: AppHandle) -> Result<Option<String>, String> {
    settings::load(&app.path().app_config_dir().map_err(text)?)
}

#[tauri::command]
pub fn save_settings(app: AppHandle, json: String) -> Result<(), String> {
    settings::save(&app.path().app_config_dir().map_err(text)?, &json)
}

/// Replaces every global shortcut; returns the ones that could not be registered.
#[tauri::command]
pub fn apply_shortcuts(
    app: AppHandle,
    bindings: Bindings,
    destinations: Vec<Modifier>,
) -> Result<Vec<Failure>, String> {
    shell::shortcuts::apply(&app, &bindings, &destinations)
}

#[tauri::command]
pub fn system_screenshot_hotkeys() -> Option<String> {
    shell::system_hotkeys::read()
}

#[tauri::command]
pub fn open_keyboard_settings() -> Result<(), String> {
    shell::system_hotkeys::open_settings()
}

/// `None` when the dialog is cancelled. Async so that waiting does not block the UI.
#[tauri::command]
pub async fn pick_folder(window: WebviewWindow) -> Result<Option<String>, String> {
    // Parented, so that it does not open behind the overlay.
    match window
        .dialog()
        .file()
        .set_parent(&window)
        .blocking_pick_folder()
    {
        Some(folder) => Ok(Some(
            folder.into_path().map_err(text)?.display().to_string(),
        )),
        None => Ok(None),
    }
}

#[tauri::command]
pub fn autostart_enabled(app: AppHandle) -> Result<bool, String> {
    app.autolaunch().is_enabled().map_err(text)
}

#[tauri::command]
pub fn set_autostart(app: AppHandle, enabled: bool) -> Result<(), String> {
    let autolaunch = app.autolaunch();
    if enabled {
        autolaunch.enable().map_err(text)
    } else {
        autolaunch.disable().map_err(text)
    }
}

fn response(image: Option<&RgbaImage>) -> Response {
    Response::new(image.map(to_wire).unwrap_or_default())
}

fn text(error: impl std::fmt::Display) -> String {
    error.to_string()
}
