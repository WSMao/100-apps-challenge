//! Global shortcuts. Defaults: Cmd+Shift+3 / 4 (macOS), Ctrl+Shift+3 / 4 (Windows).

use tauri::{plugin::TauriPlugin, AppHandle, Wry};
use tauri_plugin_global_shortcut::{Code, GlobalShortcutExt, Modifiers, Shortcut, ShortcutState};

use super::capture::{self, Mode};

const FULL_SCREEN: Code = Code::Digit3;
const REGION: Code = Code::Digit4;

pub fn plugin() -> TauriPlugin<Wry> {
    tauri_plugin_global_shortcut::Builder::new()
        .with_handler(|app, shortcut, event| {
            if event.state() != ShortcutState::Pressed {
                return;
            }
            match shortcut.key {
                FULL_SCREEN => capture::start_full_screen(app),
                REGION => capture::start(app, Mode::Region),
                _ => {}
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
    for key in [FULL_SCREEN, REGION] {
        let shortcut = Shortcut::new(Some(primary | Modifiers::SHIFT), key);
        if let Err(error) = app.global_shortcut().register(shortcut) {
            eprintln!("could not register the {key} capture shortcut: {error}");
        }
    }
}
