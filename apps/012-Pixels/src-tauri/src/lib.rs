//! Pixels lives in the menu bar / system tray. `capture` is the testable capture
//! service; `shell` is the OS-facing glue around it; `commands` is what the web side
//! may call (mirrored by `src/ipc/pixels.ts`).

pub mod capture;
mod commands;
pub mod i18n;
pub mod inbox;
pub mod output;
pub mod settings;
mod shell;
pub mod shortcuts;

use std::sync::Mutex;

use tauri::Manager;

use capture::CaptureService;
use inbox::Inbox;

#[cfg(feature = "e2e")]
use capture::synthetic::SyntheticScreens as Screens;
#[cfg(not(feature = "e2e"))]
use capture::xcap_source::XcapScreens as Screens;

type Capture = Mutex<CaptureService<Screens>>;
type Images = Mutex<Inbox>;

pub fn run() {
    tauri::Builder::default()
        .manage(Capture::new(CaptureService::new(Screens)))
        .manage(Images::default())
        .manage(output::Written::default())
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
            shell::share::clear(app.handle());
            shell::tray::create(app.handle())?;
            // Ready before the first capture, which would otherwise wait for them to load.
            let screens = app.state::<Capture>().lock().ok().and_then(|c| c.screens().ok());
            let ids: Vec<u32> = screens.unwrap_or_default().iter().map(|s| s.id).collect();
            shell::windows::ensure_overlays(app.handle(), &ids);
            #[cfg(target_os = "macos")]
            // Until the web side has read the settings and calls `set_language`.
            #[cfg(target_os = "macos")]
            shell::menu::set_language(app.handle(), i18n::Language::ZhTw)?;
            #[cfg(target_os = "macos")]
            shell::terminate::guard(app.handle())?;
            Ok(())
        })
        .on_window_event(shell::windows::handle_event)
        .invoke_handler(tauri::generate_handler![
            commands::frozen_frame,
            commands::window_at,
            commands::reveal_overlay,
            commands::finish_selection,
            commands::share_image,
            commands::set_save_folder,
            commands::cancel_capture,
            commands::capture_saved,
            commands::take_image,
            commands::set_unsaved,
            commands::quit,
            commands::reveal_whiteboard,
            commands::close_whiteboard,
            commands::save_whiteboard,
            commands::pick_color,
            commands::start_color_picker,
            commands::overwrite_image,
            commands::copy_text,
            commands::open_screen_recording_settings,
            commands::copy_image,
            commands::saved_file_names,
            commands::save_image,
            commands::save_image_as,
            commands::set_language,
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
        .build(tauri::generate_context!())
        .expect("failed to run Pixels")
        .run(|app, event| {
            if let tauri::RunEvent::ExitRequested { api, .. } = event {
                if !shell::editor::may_quit(app) {
                    api.prevent_exit();
                }
            }
        });
}
