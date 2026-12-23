//! Pixels lives in the menu bar / system tray. `capture` is the testable capture
//! service; `shell` is the OS-facing glue around it; `commands` is what the web side
//! may call (mirrored by `src/ipc/pixels.ts`).

pub mod capture;
mod commands;
pub mod inbox;
pub mod output;
mod shell;

use std::sync::Mutex;

use capture::{xcap_source::XcapScreens, CaptureService};
use inbox::Inbox;

type Capture = Mutex<CaptureService<XcapScreens>>;
type Images = Mutex<Inbox>;

pub fn run() {
    tauri::Builder::default()
        .manage(Capture::new(CaptureService::new(XcapScreens)))
        .manage(Images::default())
        .plugin(shell::shortcuts::plugin())
        .plugin(tauri_plugin_clipboard_manager::init())
        .plugin(tauri_plugin_dialog::init())
        .setup(|app| {
            shell::windows::stay_in_tray(app.handle());
            shell::shortcuts::register(app.handle());
            shell::tray::create(app.handle())?;
            #[cfg(target_os = "macos")]
            shell::menu::guard_quit(app.handle())?;
            Ok(())
        })
        .on_window_event(shell::windows::handle_event)
        .invoke_handler(tauri::generate_handler![
            commands::frozen_frame,
            commands::window_at,
            commands::reveal_overlay,
            commands::finish_selection,
            commands::cancel_capture,
            commands::take_image,
            commands::set_unsaved,
            commands::quit,
            commands::open_screen_recording_settings,
            commands::copy_image,
            commands::saved_file_names,
            commands::save_image,
            commands::save_image_as,
        ])
        .run(tauri::generate_context!())
        .expect("failed to run Pixels");
}
