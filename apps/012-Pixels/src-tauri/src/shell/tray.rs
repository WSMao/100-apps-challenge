//! The menu bar / system tray icon, the app's only permanent presence.

use tauri::{
    menu::{Menu, MenuItem},
    tray::TrayIconBuilder,
    AppHandle, Wry,
};

use super::{
    capture::{self, Mode, Tool},
    editor, whiteboard, windows,
};
use crate::i18n::{self, Language, TRAY_ITEMS};

const ID: &str = "main";

fn menu(app: &AppHandle, language: Language) -> tauri::Result<Menu<Wry>> {
    let menu = Menu::new(app)?;
    for &(id, key) in TRAY_ITEMS {
        let label = i18n::text(language, key);
        menu.append(&MenuItem::with_id(app, id, label, true, None::<&str>)?)?;
    }
    Ok(menu)
}

pub fn set_language(app: &AppHandle, language: Language) -> tauri::Result<()> {
    match app.tray_by_id(ID) {
        Some(tray) => tray.set_menu(Some(menu(app, language)?)),
        None => Ok(()),
    }
}

pub fn create(app: &AppHandle) -> tauri::Result<()> {
    // macOS tints a black template image for light and dark; Windows shows it as is,
    // so it gets the coloured icon.
    #[cfg(target_os = "macos")]
    let icon = tauri::include_image!("icons/tray.png");
    #[cfg(not(target_os = "macos"))]
    let icon = tauri::include_image!("icons/32x32.png");

    TrayIconBuilder::with_id(ID)
        .icon_templated(icon)
        .tooltip("Pixels")
        // Until the web side has read the settings and calls `set_language`.
        .menu(&menu(app, Language::ZhTw)?)
        .on_menu_event(|app, event| match event.id.as_ref() {
            "capture-region" => capture::start(app, Mode::Region, Vec::new()),
            "capture-window" => capture::start(app, Mode::Window, Vec::new()),
            "capture-screen" => capture::start_full_screen(app, Vec::new(), Vec::new()),
            "tool-ruler" => capture::start_tool(app, Tool::Ruler),
            "tool-protractor" => capture::start_tool(app, Tool::Protractor),
            "tool-crosshair" => capture::start_tool(app, Tool::Crosshair),
            "tool-picker" => capture::start_tool(app, Tool::Picker),
            "whiteboard" => whiteboard::start(app),
            "open-editor" => windows::show_editor(app),
            "open-settings" => windows::show_settings(app),
            // Also the app menu's Quit: a menu handler hears every menu.
            "quit" => editor::request_quit(app),
            _ => {}
        })
        .build(app)?;
    Ok(())
}

#[cfg(test)]
mod tests {
    /// macOS only reads the alpha of a template image, so colour would be lost.
    #[test]
    fn menu_bar_icon_is_a_36px_template_image() {
        let icon = tauri::include_image!("icons/tray.png");
        assert_eq!((icon.width(), icon.height()), (36, 36));
        let pixels = || icon.rgba().as_chunks::<4>().0.iter();
        assert!(pixels().all(|p| p[3] == 0 || p[..3] == [0, 0, 0]));
        assert!(pixels().any(|p| p[3] == 0) && pixels().any(|p| p[3] > 0));
    }
}
