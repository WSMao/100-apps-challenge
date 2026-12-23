//! Pixels lives in the menu bar / system tray. `capture` is the testable capture
//! service; `shell` is the OS-facing glue around it; `commands` is what the web side
//! may call (mirrored by `src/ipc/pixels.ts`).

pub mod capture;
mod commands;
mod shell;

use std::sync::Mutex;

use capture::{xcap_source::XcapScreens, CaptureService};

type Capture = Mutex<CaptureService<XcapScreens>>;

pub fn run() {
    tauri::Builder::default()
        .manage(Capture::new(CaptureService::new(XcapScreens)))
        .plugin(shell::shortcuts::plugin())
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
        ])
        .run(tauri::generate_context!())
        .expect("failed to run Pixels");
}
