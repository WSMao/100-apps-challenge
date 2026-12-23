//! Global shortcuts. Defaults: Cmd+Shift+4 (macOS), Ctrl+Shift+4 (Windows).

use tauri::{plugin::TauriPlugin, AppHandle, Wry};
use tauri_plugin_global_shortcut::{Code, GlobalShortcutExt, Modifiers, Shortcut, ShortcutState};

use super::capture;

pub fn plugin() -> TauriPlugin<Wry> {
    tauri_plugin_global_shortcut::Builder::new()
        .with_handler(|app, _shortcut, event| {
            // Region capture is the only binding so far.
            if event.state() == ShortcutState::Pressed {
                capture::start_region(app);
            }
        })
        .build()
}

/// A failed registration must not stop the app: the tray menu still works.
pub fn register(app: &AppHandle) {
    let primary = if cfg!(target_os = "macos") {
        Modifiers::SUPER
    } else {
        Modifiers::CONTROL
    };
    let region = Shortcut::new(Some(primary | Modifiers::SHIFT), Code::Digit4);
    if let Err(error) = app.global_shortcut().register(region) {
        eprintln!("could not register the region capture shortcut: {error}");
    }
}
