//! The menu bar / system tray icon, the app's only permanent presence.

use tauri::{
    menu::{Menu, MenuItem},
    tray::TrayIconBuilder,
    AppHandle,
};

use super::{
    capture::{self, Mode},
    windows,
};

pub fn create(app: &AppHandle) -> tauri::Result<()> {
    let region = MenuItem::with_id(app, "capture-region", "範圍截圖", true, None::<&str>)?;
    let window = MenuItem::with_id(app, "capture-window", "視窗截圖", true, None::<&str>)?;
    let screen = MenuItem::with_id(app, "capture-screen", "全螢幕截圖", true, None::<&str>)?;
    let editor = MenuItem::with_id(app, "open-editor", "開啟編輯器", true, None::<&str>)?;
    let quit = MenuItem::with_id(app, "quit", "結束", true, None::<&str>)?;

    // macOS tints a black template image for light and dark; Windows shows it as is,
    // so it gets the coloured icon.
    #[cfg(target_os = "macos")]
    let icon = tauri::include_image!("icons/tray.png");
    #[cfg(not(target_os = "macos"))]
    let icon = tauri::include_image!("icons/32x32.png");

    TrayIconBuilder::with_id("main")
        .icon_templated(icon)
        .tooltip("Pixels")
        .menu(&Menu::with_items(
            app,
            &[&region, &window, &screen, &editor, &quit],
        )?)
        .on_menu_event(|app, event| match event.id.as_ref() {
            "capture-region" => capture::start(app, Mode::Region),
            "capture-window" => capture::start(app, Mode::Window),
            "capture-screen" => capture::start_full_screen(app),
            "open-editor" => windows::show_editor(app),
            "quit" => app.exit(0),
            _ => {}
        })
        .build(app)?;
    Ok(())
}
