//! The strings Rust shows, read from the same tables as the web side's (`src/i18n/`).
//! The web side decides the language and passes it to `set_language`.

use std::{
    collections::HashMap,
    sync::{
        atomic::{AtomicBool, Ordering},
        LazyLock,
    },
};

use serde::{Deserialize, Serialize};

/// Mirrors `Locale` in `src/i18n/index.ts`.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub enum Language {
    #[serde(rename = "zh-TW")]
    ZhTw,
    #[serde(rename = "en")]
    En,
}

/// The tray menu from top to bottom: each item's id and the key of its text. The ids are
/// handled in `shell/tray.rs`.
/// The tray menu, top to bottom; `SEPARATOR` draws a divider between groups.
pub const TRAY_ITEMS: &[(&str, &str)] = &[
    ("open-editor", "tray.openEditor"),
    SEPARATOR,
    ("capture-region", "action.region"),
    ("capture-window", "action.window"),
    ("capture-screen", "action.fullScreen"),
    SEPARATOR,
    ("tool-picker", "action.colorPicker"),
    ("tool-ruler", "action.ruler"),
    ("tool-protractor", "action.protractor"),
    ("tool-crosshair", "action.crosshair"),
    ("whiteboard", "action.whiteboard"),
    SEPARATOR,
    ("open-settings", "tray.settings"),
    ("quit", "tray.quit"),
];

/// A divider in `TRAY_ITEMS`.
pub const SEPARATOR: (&str, &str) = ("", "");

type Table = HashMap<String, String>;

fn parse(json: &str) -> Table {
    serde_json::from_str(json).expect("the string tables are flat JSON objects")
}

/// The text under `key`, or the key itself if there is none.
pub fn text(language: Language, key: &str) -> &str {
    static ZH_TW: LazyLock<Table> =
        LazyLock::new(|| parse(include_str!("../../src/i18n/zh-TW.json")));
    static EN: LazyLock<Table> = LazyLock::new(|| parse(include_str!("../../src/i18n/en.json")));
    let table = match language {
        Language::ZhTw => &ZH_TW,
        Language::En => &EN,
    };
    table.get(key).map_or(key, String::as_str)
}

/// The text under `key`, with each `{name}` replaced.
pub fn fill(language: Language, key: &str, args: &[(&str, &str)]) -> String {
    args.iter()
        .fold(text(language, key).to_string(), |filled, (name, value)| {
            filled.replace(&format!("{{{name}}}"), value)
        })
}

/// Chinese until the web side has read the settings.
static ENGLISH: AtomicBool = AtomicBool::new(false);

pub fn set_current(language: Language) {
    ENGLISH.store(language == Language::En, Ordering::Relaxed);
}

/// A message for the user, such as an error, in the language of the interface.
pub fn message(key: &str, args: &[(&str, &str)]) -> String {
    let language = if ENGLISH.load(Ordering::Relaxed) {
        Language::En
    } else {
        Language::ZhTw
    };
    fill(language, key, args)
}

/// What only a bug can cause.
pub fn internal(detail: &str) -> String {
    message("error.internal", &[("detail", detail)])
}

/// One entry of the macOS app menu. All but `Quit` are the system's own actions.
#[derive(Debug, Clone, Copy, PartialEq)]
pub enum MenuEntry {
    Separator,
    About,
    Services,
    Hide,
    HideOthers,
    Quit,
    CloseWindow,
    Undo,
    Redo,
    Cut,
    Copy,
    Paste,
    SelectAll,
    Fullscreen,
    Minimize,
    Zoom,
}

impl MenuEntry {
    /// The key of its text; a separator has none.
    pub fn key(self) -> Option<&'static str> {
        Some(match self {
            Self::Separator => return None,
            Self::About => "menu.about",
            Self::Services => "menu.services",
            Self::Hide => "menu.hide",
            Self::HideOthers => "menu.hideOthers",
            Self::Quit => "menu.quit",
            Self::CloseWindow => "menu.closeWindow",
            Self::Undo => "menu.undo",
            Self::Redo => "menu.redo",
            Self::Cut => "menu.cut",
            Self::Copy => "menu.copy",
            Self::Paste => "menu.paste",
            Self::SelectAll => "menu.selectAll",
            Self::Fullscreen => "menu.fullscreen",
            Self::Minimize => "menu.minimize",
            Self::Zoom => "menu.zoom",
        })
    }
}

pub struct AppSubmenu {
    pub title: &'static str,
    pub items: &'static [MenuEntry],
}

/// The macOS menu bar from left to right.
pub const APP_MENU: &[AppSubmenu] = {
    use MenuEntry::*;
    &[
        AppSubmenu {
            title: "menu.app",
            items: &[
                About, Separator, Services, Separator, Hide, HideOthers, Separator, Quit,
            ],
        },
        AppSubmenu {
            title: "menu.file",
            items: &[CloseWindow],
        },
        AppSubmenu {
            title: "menu.edit",
            items: &[Undo, Redo, Separator, Cut, Copy, Paste, SelectAll],
        },
        AppSubmenu {
            title: "menu.view",
            items: &[Fullscreen],
        },
        AppSubmenu {
            title: "menu.window",
            items: &[Minimize, Zoom, Separator, CloseWindow],
        },
    ]
};
