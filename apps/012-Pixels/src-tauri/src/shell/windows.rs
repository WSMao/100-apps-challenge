//! Window lifecycle. All windows are created hidden at startup (tauri.conf.json), so a
//! capture only has to move and show them.

use tauri::{AppHandle, Emitter, Manager, WebviewWindow, Window, WindowEvent};
use tauri_plugin_global_shortcut::{Code, GlobalShortcutExt, Shortcut};

use crate::{capture::ScreenInfo, i18n::internal};

pub const EDITOR: &str = "editor";
pub const OVERLAY: &str = "overlay";
pub const WHITEBOARD: &str = "whiteboard";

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
        if window.label() == WHITEBOARD {
            let _ = super::whiteboard::close(window.app_handle());
            return;
        }
        let _ = window.hide();
        if window.label() == OVERLAY {
            hold_overlay_keys(window.app_handle(), false);
        }
        if window.label() == EDITOR {
            set_in_dock(window.app_handle(), false);
        }
    }
}

/// Whether something of ours covers a screen: the capture overlay or the whiteboard.
pub fn surface_is_up(app: &AppHandle) -> Result<bool, String> {
    for label in [OVERLAY, WHITEBOARD] {
        if window(app, label)?.is_visible().map_err(text)? {
            return Ok(true);
        }
    }
    Ok(false)
}

/// Makes a hidden window the size of `screen`.
pub fn place(app: &AppHandle, label: &str, screen: ScreenInfo) -> Result<(), String> {
    let window = window(app, label)?;
    #[cfg(target_os = "macos")]
    {
        window
            .set_position(tauri::LogicalPosition::new(screen.x, screen.y))
            .map_err(text)?;
        window
            .set_size(tauri::LogicalSize::new(screen.width, screen.height))
            .map_err(text)
    }
    #[cfg(not(target_os = "macos"))]
    {
        window
            .set_position(tauri::PhysicalPosition::new(screen.x, screen.y))
            .map_err(text)?;
        window
            .set_size(tauri::PhysicalSize::new(screen.width, screen.height))
            .map_err(text)
    }
}

pub fn show(app: &AppHandle, label: &str) -> Result<(), String> {
    let window = window(app, label)?;
    // Sharing lowers the overlay.
    window.set_always_on_top(true).map_err(text)?;
    window.show().map_err(text)?;
    // Simple fullscreen is what lets the window cover the menu bar and Dock.
    #[cfg(target_os = "macos")]
    window.set_simple_fullscreen(true).map_err(text)?;
    if label == OVERLAY {
        hold_overlay_keys(app, true);
    }
    window.set_focus().map_err(text)
}

pub fn hide(app: &AppHandle, label: &str) -> Result<(), String> {
    let window = window(app, label)?;
    #[cfg(target_os = "macos")]
    window.set_simple_fullscreen(false).map_err(text)?;
    if label == OVERLAY {
        hold_overlay_keys(app, false);
    }
    window.hide().map_err(text)
}

/// The keys the overlay listens for, held as global shortcuts while it is up, with the
/// `KeyboardEvent.code` each is passed on as.
pub fn overlay_keys() -> [(Shortcut, &'static str); 2] {
    [
        (Shortcut::new(None, Code::Escape), "Escape"),
        (Shortcut::new(None, Code::Space), "Space"),
    ]
}

/// The overlay is shown without the app always becoming active (it has no Dock icon), so
/// its keys can go to the app underneath. Holding them globally makes them work either
/// way; the shortcut handler passes them on to the overlay.
fn hold_overlay_keys(app: &AppHandle, hold: bool) {
    let shortcuts = app.global_shortcut();
    for (shortcut, _) in overlay_keys() {
        if hold {
            if !shortcuts.is_registered(shortcut) {
                let _ = shortcuts.register(shortcut);
            }
        } else {
            let _ = shortcuts.unregister(shortcut);
        }
    }
}

fn window(app: &AppHandle, label: &str) -> Result<WebviewWindow, String> {
    app.get_webview_window(label)
        .ok_or_else(|| internal(&format!("{label} window is missing")))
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
