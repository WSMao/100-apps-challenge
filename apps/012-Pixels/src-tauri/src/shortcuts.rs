//! Which global shortcut runs which action. Registering with the system is the caller's
//! part, so the bookkeeping is testable.

use std::collections::{BTreeMap, HashMap};

use serde::{Deserialize, Serialize};
use tauri_plugin_global_shortcut::{Modifiers, Shortcut};

use crate::i18n::message;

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

impl Action {
    /// The action of a tray menu item; `None` for the items that are not actions.
    pub fn from_tray_id(id: &str) -> Option<Self> {
        Some(match id {
            "capture-region" => Self::Region,
            "capture-window" => Self::Window,
            "capture-screen" => Self::FullScreen,
            "tool-ruler" => Self::Ruler,
            "tool-protractor" => Self::Protractor,
            "tool-crosshair" => Self::Crosshair,
            "tool-picker" => Self::ColorPicker,
            "whiteboard" => Self::Whiteboard,
            _ => return None,
        })
    }
}

pub type Bindings = BTreeMap<Action, Option<String>>;

/// Mirrors `MODIFIERS` in `src/settings/settings.ts`, in the same order.
#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Modifier {
    Ctrl,
    Alt,
    Shift,
    Meta,
}

impl Modifier {
    const ALL: [Self; 4] = [Self::Ctrl, Self::Alt, Self::Shift, Self::Meta];

    fn flag(self) -> Modifiers {
        match self {
            Self::Ctrl => Modifiers::CONTROL,
            Self::Alt => Modifiers::ALT,
            Self::Shift => Modifiers::SHIFT,
            Self::Meta => Modifiers::SUPER,
        }
    }

    fn all_in(mods: Modifiers) -> Vec<Self> {
        Self::ALL
            .into_iter()
            .filter(|modifier| mods.contains(modifier.flag()))
            .collect()
    }
}

/// What one registered key combination stands for.
#[derive(Debug, Clone)]
pub struct Trigger {
    pub action: Action,
    /// The modifiers of the shortcut bound to the action.
    pub hotkey: Vec<Modifier>,
    /// The modifiers of the combination that was pressed; more than `hotkey` for a variant.
    pub held: Vec<Modifier>,
}

#[derive(Debug, Clone, Serialize)]
pub struct Failure {
    pub action: Action,
    pub error: String,
}

#[derive(Debug, Default)]
pub struct Registered {
    /// Keyed by `Shortcut::id`.
    pub actions: HashMap<u32, Trigger>,
    pub failures: Vec<Failure>,
}

/// Registers one by one, in `Action` order, so that each failure is reported.
///
/// A global shortcut only fires on its exact modifiers, and a full screen capture reads
/// them at the press. So that shortcut is also registered with the `destinations`
/// modifiers added. Those variants are extras: one that is in use or refused is skipped.
pub fn register_all(
    bindings: &Bindings,
    destinations: &[Modifier],
    mut register: impl FnMut(Shortcut) -> Result<(), String>,
) -> Registered {
    let mut registered = Registered::default();
    let mut full_screen = None;
    for (&action, binding) in bindings {
        let Some(binding) = binding else { continue };
        let outcome = binding
            .parse::<Shortcut>()
            .map_err(|error| error.to_string())
            .and_then(|shortcut| {
                if registered.actions.contains_key(&shortcut.id()) {
                    return Err(message("error.shortcutTaken", &[]));
                }
                register(shortcut)?;
                Ok(shortcut)
            });
        match outcome {
            Ok(shortcut) => {
                let hotkey = Modifier::all_in(shortcut.mods);
                let held = hotkey.clone();
                registered.actions.insert(
                    shortcut.id(),
                    Trigger {
                        action,
                        hotkey,
                        held,
                    },
                );
                if action == Action::FullScreen {
                    full_screen = Some(shortcut);
                }
            }
            Err(error) => registered.failures.push(Failure { action, error }),
        }
    }

    let Some(base) = full_screen else {
        return registered;
    };
    let mut combined = vec![base.mods];
    for destination in destinations {
        for mods in combined.clone() {
            let mods = mods | destination.flag();
            if !combined.contains(&mods) {
                combined.push(mods);
            }
        }
    }
    for &mods in &combined[1..] {
        let variant = Shortcut::new(Some(mods), base.key);
        if registered.actions.contains_key(&variant.id()) || register(variant).is_err() {
            continue;
        }
        registered.actions.insert(
            variant.id(),
            Trigger {
                action: Action::FullScreen,
                hotkey: Modifier::all_in(base.mods),
                held: Modifier::all_in(mods),
            },
        );
    }
    registered
}
