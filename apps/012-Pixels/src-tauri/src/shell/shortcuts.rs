//! Global shortcuts. The web side owns the bindings and their defaults
//! (`src/settings/settings.ts`) and applies them when it starts and on every change.

use std::{collections::HashMap, sync::Mutex};

use tauri::{plugin::TauriPlugin, AppHandle, Manager, Wry};
use tauri_plugin_global_shortcut::{GlobalShortcutExt, ShortcutState};

use super::{
    capture::{self, Mode, Tool},
    whiteboard,
};
use crate::shortcuts::{register_all, Action, Bindings, Failure};

/// The action behind each registered shortcut.
#[derive(Default)]
pub struct Bound(Mutex<HashMap<u32, Action>>);

pub fn plugin() -> TauriPlugin<Wry> {
    tauri_plugin_global_shortcut::Builder::new()
        .with_handler(|app, shortcut, event| {
            if event.state() != ShortcutState::Pressed {
                return;
            }
            let action = app
                .state::<Bound>()
                .0
                .lock()
                .ok()
                .and_then(|bound| bound.get(&shortcut.id()).copied());
            match action {
                Some(Action::Region) => capture::start(app, Mode::Region),
                Some(Action::Window) => capture::start(app, Mode::Window),
                Some(Action::FullScreen) => capture::start_full_screen(app),
                Some(Action::Ruler) => capture::start_tool(app, Tool::Ruler),
                Some(Action::Protractor) => capture::start_tool(app, Tool::Protractor),
                Some(Action::Crosshair) => capture::start_tool(app, Tool::Crosshair),
                Some(Action::ColorPicker) => capture::start_tool(app, Tool::Picker),
                Some(Action::Whiteboard) => whiteboard::start(app),
                None => {}
            }
        })
        .build()
}

/// Replaces every registration. A failed one does not stop the others.
pub fn apply(app: &AppHandle, bindings: &Bindings) -> Result<Vec<Failure>, String> {
    let shortcuts = app.global_shortcut();
    shortcuts.unregister_all().map_err(|e| e.to_string())?;
    let registered = register_all(bindings, |shortcut| {
        shortcuts.register(shortcut).map_err(|e| e.to_string())
    });
    *app.state::<Bound>().0.lock().map_err(|e| e.to_string())? = registered.actions;
    Ok(registered.failures)
}
