//! Pixels lives in the menu bar / system tray. `capture` is the testable capture
//! service; `shell` is the OS-facing glue around it; `commands` is what the web side
//! may call (mirrored by `src/ipc/pixels.ts`).

pub mod capture;
mod commands;
pub mod output;
pub mod settings;
mod shell;
pub mod shortcuts;

use std::sync::Mutex;

use capture::CaptureService;

#[cfg(feature = "e2e")]
use capture::synthetic::SyntheticScreens as Screens;
#[cfg(not(feature = "e2e"))]
use capture::xcap_source::XcapScreens as Screens;

type Capture = Mutex<CaptureService<Screens>>;

pub fn run() {
    tauri::Builder::default()
        .manage(Capture::new(CaptureService::new(Screens)))
        .manage(shell::shortcuts::Bound::default())
        .plugin(shell::shortcuts::plugin())
        .plugin(tauri_plugin_clipboard_manager::init())
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_autostart::init(
            tauri_plugin_autostart::MacosLauncher::LaunchAgent,
            None,
        ))
        .setup(|app| {
            shell::windows::stay_in_tray(app.handle());
            shell::tray::create(app.handle())?;
            Ok(())
        })
        .on_window_event(shell::windows::handle_event)
        .invoke_handler(tauri::generate_handler![
            commands::frozen_frame,
            commands::window_at,
            commands::reveal_overlay,
            commands::finish_selection,
            commands::cancel_capture,
            commands::captured_image,
            commands::pick_color,
            commands::copy_text,
            commands::open_screen_recording_settings,
            commands::copy_image,
            commands::saved_file_names,
            commands::save_image,
            commands::save_image_as,
            commands::load_settings,
            commands::save_settings,
            commands::apply_shortcuts,
            commands::system_screenshot_hotkeys,
            commands::open_keyboard_settings,
            commands::pick_folder,
            commands::autostart_enabled,
            commands::set_autostart,
            #[cfg(feature = "e2e")]
            commands::e2e_start_region_capture,
        ])
        .run(tauri::generate_context!())
        .expect("failed to run Pixels");
}
