//! Window lifecycle. Both windows are created hidden at startup (tauri.conf.json), so a
//! capture only has to move and show them.

use tauri::{AppHandle, Emitter, Manager, WebviewWindow, Window, WindowEvent};

use crate::capture::ScreenInfo;

pub const EDITOR: &str = "editor";
pub const OVERLAY: &str = "overlay";

/// macOS: no Dock icon or Cmd+Tab entry. Windows needs nothing: hidden windows have no
/// taskbar entry.
pub fn stay_in_tray(app: &AppHandle) {
    set_in_dock(app, false);
}

pub fn show_editor(app: &AppHandle) {
    set_in_dock(app, true);
    if let Some(editor) = app.get_webview_window(EDITOR) {
        let _ = editor.unminimize();
        let _ = editor.show();
        let _ = editor.set_focus();
    }
}

/// The settings dialog lives in the editor window.
pub fn show_settings(app: &AppHandle) {
    show_editor(app);
    let _ = app.emit_to(EDITOR, "open-settings", ());
}

/// Closing the editor only hides it, keeping its contents.
pub fn handle_event(window: &Window, event: &WindowEvent) {
    if let WindowEvent::CloseRequested { api, .. } = event {
        api.prevent_close();
        let _ = window.hide();
        if window.label() == EDITOR {
            set_in_dock(window.app_handle(), false);
        }
    }
}

pub fn overlay_is_visible(app: &AppHandle) -> Result<bool, String> {
    overlay(app)?.is_visible().map_err(text)
}

pub fn place_overlay(app: &AppHandle, screen: ScreenInfo) -> Result<(), String> {
    let overlay = overlay(app)?;
    #[cfg(target_os = "macos")]
    {
        overlay
            .set_position(tauri::LogicalPosition::new(screen.x, screen.y))
            .map_err(text)?;
        overlay
            .set_size(tauri::LogicalSize::new(screen.width, screen.height))
            .map_err(text)
    }
    #[cfg(not(target_os = "macos"))]
    {
        overlay
            .set_position(tauri::PhysicalPosition::new(screen.x, screen.y))
            .map_err(text)?;
        overlay
            .set_size(tauri::PhysicalSize::new(screen.width, screen.height))
            .map_err(text)
    }
}

pub fn show_overlay(app: &AppHandle) -> Result<(), String> {
    let overlay = overlay(app)?;
    // Sharing lowers it.
    overlay.set_always_on_top(true).map_err(text)?;
    overlay.show().map_err(text)?;
    // Simple fullscreen is what lets the window cover the menu bar and Dock.
    #[cfg(target_os = "macos")]
    overlay.set_simple_fullscreen(true).map_err(text)?;
    overlay.set_focus().map_err(text)
}

pub fn hide_overlay(app: &AppHandle) -> Result<(), String> {
    let overlay = overlay(app)?;
    #[cfg(target_os = "macos")]
    overlay.set_simple_fullscreen(false).map_err(text)?;
    overlay.hide().map_err(text)
}

fn overlay(app: &AppHandle) -> Result<WebviewWindow, String> {
    app.get_webview_window(OVERLAY)
        .ok_or_else(|| "overlay window is missing".into())
}

fn set_in_dock(_app: &AppHandle, _in_dock: bool) {
    #[cfg(target_os = "macos")]
    {
        use tauri::ActivationPolicy::{Accessory, Regular};
        let _ = _app.set_activation_policy(if _in_dock { Regular } else { Accessory });
    }
}

fn text(error: tauri::Error) -> String {
    error.to_string()
}
