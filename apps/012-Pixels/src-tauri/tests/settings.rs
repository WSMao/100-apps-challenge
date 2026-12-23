use pixels_lib::{
    settings,
    shortcuts::{register_all, Action, Bindings},
};

fn temp_dir(name: &str) -> std::path::PathBuf {
    let dir = std::env::temp_dir().join(format!("pixels-{name}-{}", std::process::id()));
    let _ = std::fs::remove_dir_all(&dir);
    dir
}

#[test]
fn there_is_no_settings_file_until_one_is_saved() {
    let dir = temp_dir("settings").join("not-yet-created");

    assert_eq!(settings::load(&dir).unwrap(), None);

    settings::save(&dir, r#"{"format":"jpg"}"#).unwrap();
    assert_eq!(
        settings::load(&dir).unwrap().as_deref(),
        Some(r#"{"format":"jpg"}"#)
    );

    settings::save(&dir, "{}").unwrap();
    assert_eq!(settings::load(&dir).unwrap().as_deref(), Some("{}"));
    assert!(dir.join("settings.json").is_file());
}

#[test]
fn registers_every_bound_shortcut_and_reports_each_one_that_fails() {
    let bindings: Bindings = serde_json::from_str(
        r#"{
            "region": "Super+Shift+Digit4",
            "fullScreen": "Super+Shift+Digit3",
            "window": null,
            "ruler": "Shift+Super+Digit4",
            "protractor": "Control+Nonsense",
            "crosshair": "Alt+KeyC",
            "colorPicker": "Alt+KeyP"
        }"#,
    )
    .unwrap();
    let mut asked = 0;

    let registered = register_all(&bindings, |shortcut| {
        asked += 1;
        if shortcut.key.to_string() == "KeyC" {
            return Err("taken".into());
        }
        Ok(())
    });

    let mut actions: Vec<_> = registered.actions.values().copied().collect();
    actions.sort();
    assert_eq!(
        actions,
        [Action::Region, Action::FullScreen, Action::ColorPicker]
    );
    let failed: Vec<_> = registered.failures.iter().map(|f| f.action).collect();
    assert_eq!(
        failed,
        [Action::Ruler, Action::Protractor, Action::Crosshair]
    );
    // The duplicate and the unreadable one never reach the system.
    assert_eq!(asked, 4);
}

#[test]
fn the_whiteboard_can_be_bound() {
    let bindings: Bindings = serde_json::from_str(r#"{"whiteboard":"Alt+KeyW"}"#).unwrap();
    let registered = register_all(&bindings, |_| Ok(()));

    assert_eq!(
        registered.actions.into_values().collect::<Vec<_>>(),
        [Action::Whiteboard]
    );
}
