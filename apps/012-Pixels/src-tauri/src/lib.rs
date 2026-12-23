//! Pixels lives in the menu bar / system tray. `capture` is the testable capture
//! service; `shell` is the OS-facing glue around it; `commands` is what the web side
//! may call (mirrored by `src/ipc/pixels.ts`).

pub mod capture;
mod commands;
pub mod output;
mod shell;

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
        .plugin(shell::shortcuts::plugin())
        .plugin(tauri_plugin_clipboard_manager::init())
        .plugin(tauri_plugin_dialog::init())
        .setup(|app| {
            shell::windows::stay_in_tray(app.handle());
            shell::shortcuts::register(app.handle());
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
            commands::open_screen_recording_settings,
            commands::copy_image,
            commands::saved_file_names,
            commands::save_image,
            commands::save_image_as,
            #[cfg(feature = "e2e")]
            commands::e2e_start_region_capture,
        ])
        .run(tauri::generate_context!())
        .expect("failed to run Pixels");
}
