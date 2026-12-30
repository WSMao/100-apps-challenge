//! Global shortcuts. The web side owns the bindings and their defaults
//! (`src/settings/settings.ts`) and applies them when it starts and on every change.

use std::{collections::HashMap, sync::Mutex};

use tauri::{plugin::TauriPlugin, AppHandle, Emitter, Manager, Wry};
use tauri_plugin_global_shortcut::{GlobalShortcutExt, ShortcutState};

use super::{
    capture::{self, Mode, Tool},
    whiteboard, windows,
};
use crate::shortcuts::{register_all, Action, Bindings, Failure, Modifier, Trigger};

/// What each registered shortcut stands for.
#[derive(Default)]
pub struct Bound(Mutex<HashMap<u32, Trigger>>);

pub fn plugin() -> TauriPlugin<Wry> {
    tauri_plugin_global_shortcut::Builder::new()
        .with_handler(|app, shortcut, event| {
            if event.state() != ShortcutState::Pressed {
                return;
            }
            if let Some((_, code)) = windows::overlay_keys()
                .into_iter()
                .find(|(key, _)| key.id() == shortcut.id())
            {
                let _ = app.emit_to(windows::OVERLAY, "overlay-key", code);
                return;
            }
            let trigger = app
                .state::<Bound>()
                .0
                .lock()
                .ok()
                .and_then(|bound| bound.get(&shortcut.id()).cloned());
            let Some(Trigger {
                action,
                hotkey,
                held,
            }) = trigger
            else {
                return;
            };
            run(app, action, hotkey, held);
        })
        .build()
}

/// Does what `action` stands for. `hotkey` and `held` are empty when it was not asked
/// for by a shortcut.
pub fn run(app: &AppHandle, action: Action, hotkey: Vec<Modifier>, held: Vec<Modifier>) {
    match action {
        Action::Region => capture::start(app, Mode::Region, hotkey),
        Action::Window => capture::start(app, Mode::Window, hotkey),
        Action::FullScreen => capture::start_full_screen(app, hotkey, held),
        Action::Ruler => capture::start_tool(app, Tool::Ruler),
        Action::Protractor => capture::start_tool(app, Tool::Protractor),
        Action::Crosshair => capture::start_tool(app, Tool::Crosshair),
        Action::ColorPicker => capture::start_tool(app, Tool::Picker),
        Action::Whiteboard => whiteboard::start(app),
    }
}

/// Replaces every registration. A failed one does not stop the others.
pub fn apply(
    app: &AppHandle,
    bindings: &Bindings,
    destinations: &[Modifier],
) -> Result<Vec<Failure>, String> {
    let shortcuts = app.global_shortcut();
    shortcuts.unregister_all().map_err(|e| e.to_string())?;
    let registered = register_all(bindings, destinations, |shortcut| {
        shortcuts.register(shortcut).map_err(|e| e.to_string())
    });
    *app.state::<Bound>().0.lock().map_err(|e| e.to_string())? = registered.actions;
    Ok(registered.failures)
}
