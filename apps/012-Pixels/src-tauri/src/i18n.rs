//! The strings Rust shows, read from the same tables as the web side's (`src/i18n/`).
//! The web side decides the language and passes it to `set_language`.

use std::{collections::HashMap, sync::LazyLock};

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
pub const TRAY_ITEMS: &[(&str, &str)] = &[
    ("capture-region", "action.region"),
    ("capture-window", "action.window"),
    ("capture-screen", "action.fullScreen"),
    ("tool-ruler", "action.ruler"),
    ("tool-protractor", "action.protractor"),
    ("tool-crosshair", "action.crosshair"),
    ("tool-picker", "action.colorPicker"),
    ("whiteboard", "action.whiteboard"),
    ("open-editor", "tray.openEditor"),
    ("open-settings", "tray.settings"),
    ("quit", "tray.quit"),
];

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
