use pixels_lib::i18n::{text, Language, TRAY_ITEMS};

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

#[test]
fn every_tray_item_has_a_text_in_both_languages() {
    for (id, key) in TRAY_ITEMS {
        for language in [Language::ZhTw, Language::En] {
            assert_ne!(text(language, key), *key, "{id} has no {language:?} text");
        }
    }
}
