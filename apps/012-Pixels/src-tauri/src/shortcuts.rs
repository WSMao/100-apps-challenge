//! Which global shortcut runs which action. Registering with the system is the caller's
//! part, so the bookkeeping is testable.

use std::collections::{BTreeMap, HashMap};

use serde::{Deserialize, Serialize};
use tauri_plugin_global_shortcut::Shortcut;

/// Mirrors `ACTIONS` in `src/settings/settings.ts`.
#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum Action {
    Region,
    Window,
    FullScreen,
    Ruler,
    Protractor,
    Crosshair,
    ColorPicker,
    Whiteboard,
}

pub type Bindings = BTreeMap<Action, Option<String>>;

#[derive(Debug, Clone, Serialize)]
pub struct Failure {
    pub action: Action,
    pub error: String,
}

#[derive(Debug, Default)]
pub struct Registered {
    /// Keyed by `Shortcut::id`.
    pub actions: HashMap<u32, Action>,
    pub failures: Vec<Failure>,
}

/// Registers one by one, in `Action` order, so that each failure is reported.
pub fn register_all(
    bindings: &Bindings,
    mut register: impl FnMut(Shortcut) -> Result<(), String>,
) -> Registered {
    let mut registered = Registered::default();
    for (&action, binding) in bindings {
        let Some(binding) = binding else { continue };
        let outcome = binding
            .parse::<Shortcut>()
            .map_err(|error| error.to_string())
            .and_then(|shortcut| {
                if registered.actions.contains_key(&shortcut.id()) {
                    return Err("another action already uses this shortcut".into());
                }
                register(shortcut)?;
                Ok(shortcut.id())
            });
        match outcome {
            Ok(id) => {
                registered.actions.insert(id, action);
            }
            Err(error) => registered.failures.push(Failure { action, error }),
        }
    }
    registered
}
