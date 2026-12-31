use pixels_lib::{
    settings,
    shortcuts::{register_all, Action, Bindings, Modifier},
};
use tauri_plugin_global_shortcut::Shortcut;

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

    let registered = register_all(&bindings, &[], |shortcut| {
        asked += 1;
        if shortcut.key.to_string() == "KeyC" {
            return Err("taken".into());
        }
        Ok(())
    });

    let mut actions: Vec<_> = registered.actions.values().map(|t| t.action).collect();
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
    let registered = register_all(&bindings, &[], |_| Ok(()));

    assert_eq!(
        registered
            .actions
            .into_values()
            .map(|t| t.action)
            .collect::<Vec<_>>(),
        [Action::Whiteboard]
    );
}

#[test]
fn the_full_screen_shortcut_is_also_registered_with_each_destination_modifier_it_lacks() {
    let bindings = Bindings::from([
        (Action::Region, Some("Control+Shift+Digit4".into())),
        (Action::FullScreen, Some("Control+Shift+Digit3".into())),
    ]);
    let mut seen = Vec::new();

    let registered = register_all(&bindings, &[Modifier::Ctrl, Modifier::Alt], |shortcut| {
        seen.push(shortcut.into_string());
        Ok(())
    });

    // Ctrl is already part of the shortcut, so only Alt makes a variant.
    assert_eq!(
        seen,
        [
            "shift+control+Digit4",
            "shift+control+Digit3",
            "shift+control+alt+Digit3"
        ]
    );
    let held: Vec<_> = seen
        .iter()
        .map(|s| {
            let id = s.parse::<Shortcut>().unwrap().id();
            registered.actions[&id].held.clone()
        })
        .collect();
    use Modifier::{Alt, Ctrl, Shift};
    assert_eq!(
        held,
        [vec![Ctrl, Shift], vec![Ctrl, Shift], vec![Ctrl, Alt, Shift]]
    );
    let variant = seen[2].parse::<Shortcut>().unwrap().id();
    assert_eq!(registered.actions[&variant].hotkey, [Ctrl, Shift]);
}

#[test]
fn a_variant_never_takes_another_actions_shortcut_nor_reports_a_failure() {
    let bindings = Bindings::from([
        (Action::FullScreen, Some("Super+Shift+Digit3".into())),
        (Action::Ruler, Some("Control+Shift+Super+Digit3".into())),
    ]);

    let registered = register_all(&bindings, &[Modifier::Ctrl, Modifier::Alt], |shortcut| {
        // The system refuses everything with Alt.
        if shortcut.into_string().contains("alt") {
            Err("taken".into())
        } else {
            Ok(())
        }
    });

    assert!(registered.failures.is_empty());
    let id = "Control+Shift+Super+Digit3"
        .parse::<Shortcut>()
        .unwrap()
        .id();
    assert_eq!(registered.actions[&id].action, Action::Ruler);
    assert_eq!(registered.actions.len(), 2);
}
