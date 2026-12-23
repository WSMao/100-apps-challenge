//! The menu bar / system tray icon, the app's only permanent presence.

use tauri::{
    menu::{Menu, MenuItem},
    tray::TrayIconBuilder,
    AppHandle,
};

use super::{
    capture::{self, Mode, Tool},
    windows,
};

pub fn create(app: &AppHandle) -> tauri::Result<()> {
    let region = MenuItem::with_id(app, "capture-region", "範圍截圖", true, None::<&str>)?;
    let window = MenuItem::with_id(app, "capture-window", "視窗截圖", true, None::<&str>)?;
    let screen = MenuItem::with_id(app, "capture-screen", "全螢幕截圖", true, None::<&str>)?;
    let ruler = MenuItem::with_id(app, "tool-ruler", "像素尺", true, None::<&str>)?;
    let protractor = MenuItem::with_id(app, "tool-protractor", "量角器", true, None::<&str>)?;
    let crosshair = MenuItem::with_id(app, "tool-crosshair", "十字準星", true, None::<&str>)?;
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
            &[
                &region,
                &window,
                &screen,
                &ruler,
                &protractor,
                &crosshair,
                &editor,
                &quit,
            ],
        )?)
        .on_menu_event(|app, event| match event.id.as_ref() {
            "capture-region" => capture::start(app, Mode::Region),
            "capture-window" => capture::start(app, Mode::Window),
            "capture-screen" => capture::start_full_screen(app),
            "tool-ruler" => capture::start_tool(app, Tool::Ruler),
            "tool-protractor" => capture::start_tool(app, Tool::Protractor),
            "tool-crosshair" => capture::start_tool(app, Tool::Crosshair),
            "open-editor" => windows::show_editor(app),
            "quit" => app.exit(0),
            _ => {}
        })
        .build(app)?;
    Ok(())
}
