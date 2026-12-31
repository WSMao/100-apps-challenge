use pixels_lib::{
    i18n::{fill, text, Language, APP_MENU, SEPARATOR, TRAY_ITEMS},
    shortcuts::Action,
};

#[test]
fn the_tray_menu_reads_the_web_side_tables() {
    let language: Language = serde_json::from_str(r#""en""#).unwrap();

    assert_eq!(text(language, "action.region"), "Region capture");
    assert_eq!(text(Language::ZhTw, "action.region"), "範圍截圖");
}

#[test]
fn the_tray_menu_offers_the_whiteboard() {
    assert!(TRAY_ITEMS.contains(&("whiteboard", "action.whiteboard")));
    assert_eq!(text(Language::ZhTw, "action.whiteboard"), "螢幕白板");
}

/// The tray items, without the dividers between groups.
fn tray_items() -> impl Iterator<Item = &'static (&'static str, &'static str)> {
    TRAY_ITEMS.iter().filter(|item| **item != SEPARATOR)
}

#[test]
fn the_tray_menu_opens_with_the_editor() {
    assert_eq!(TRAY_ITEMS[0], ("open-editor", "tray.openEditor"));
}

#[test]
fn the_tray_menu_groups_never_start_or_end_with_a_divider() {
    assert_ne!(TRAY_ITEMS.first(), Some(&SEPARATOR));
    assert_ne!(TRAY_ITEMS.last(), Some(&SEPARATOR));
    assert!(!TRAY_ITEMS.windows(2).any(|w| w[0] == SEPARATOR && w[1] == SEPARATOR));
}

#[test]
fn every_tray_item_has_a_text_in_both_languages() {
    for (id, key) in tray_items() {
        for language in [Language::ZhTw, Language::En] {
            assert_ne!(text(language, key), *key, "{id} has no {language:?} text");
        }
    }
}

#[test]
fn every_app_menu_title_and_item_has_a_text_in_both_languages() {
    let keys = APP_MENU.iter().flat_map(|menu| {
        std::iter::once(menu.title).chain(menu.items.iter().filter_map(|i| i.key()))
    });

    for key in keys {
        for language in [Language::ZhTw, Language::En] {
            assert_ne!(text(language, key), key, "no {language:?} text");
        }
    }
}

#[test]
fn an_error_is_worded_in_the_chosen_language() {
    let args = [("screen", "7")];

    assert_eq!(
        fill(Language::En, "error.screenGone", &args),
        "Screen 7 is gone"
    );
    assert_eq!(
        fill(Language::ZhTw, "error.screenGone", &args),
        "螢幕 7 已不存在"
    );
}

#[test]
fn every_tray_item_runs_an_action_or_is_the_apps_own() {
    for &(id, _) in tray_items() {
        let own = ["open-editor", "open-settings", "quit"].contains(&id);
        assert_eq!(Action::from_tray_id(id).is_none(), own, "{id}");
    }
    assert_eq!(
        Action::from_tray_id("tool-picker"),
        Some(Action::ColorPicker)
    );
}
