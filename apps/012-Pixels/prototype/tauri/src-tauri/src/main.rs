// PROTOTYPE - throwaway. Question: can Tauri do hotkey -> overlay -> drag region -> result, fast and accurate?
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

use std::{sync::Mutex, time::Instant};
use tauri::{
    ipc::Response,
    menu::{Menu, MenuItem},
    tray::TrayIconBuilder,
    AppHandle, Emitter, LogicalPosition, LogicalSize, Manager, PhysicalPosition, PhysicalSize, State, WindowEvent,
};
use tauri_plugin_global_shortcut::{Code, GlobalShortcutExt, Modifiers, Shortcut, ShortcutState};
use xcap::{image::{imageops, RgbaImage}, Monitor};

#[derive(Default)]
struct Shot {
    started: Option<Instant>,
    full: Option<RgbaImage>,
    crop: Option<RgbaImage>,
    info: Info,
}

#[derive(Default, Clone, serde::Serialize)]
struct Info {
    width: u32,
    height: u32,
    monitor: String,
    capture_ms: u128,
    reveal_ms: u128,
    selection: String,
}

type Shared = Mutex<Shot>;
type R<T> = Result<T, String>;

fn e<E: std::fmt::Display>(err: E) -> String {
    err.to_string()
}

fn set_regular(_app: &AppHandle, _regular: bool) {
    #[cfg(target_os = "macos")]
    {
        use tauri::ActivationPolicy::{Accessory, Regular};
        let _ = _app.set_activation_policy(if _regular { Regular } else { Accessory });
    }
}

fn capture(app: &AppHandle) -> R<()> {
    let started = Instant::now();
    let overlay = app.get_webview_window("overlay").ok_or("no overlay")?;
    if overlay.is_visible().map_err(e)? {
        return Ok(());
    }
    let cursor = app.cursor_position().map_err(e)?;
    // xcap takes points on macOS and physical pixels elsewhere.
    let divisor = if cfg!(target_os = "macos") {
        app.primary_monitor().map_err(e)?.map_or(1.0, |m| m.scale_factor())
    } else {
        1.0
    };
    let monitor = Monitor::from_point((cursor.x / divisor) as i32, (cursor.y / divisor) as i32).map_err(e)?;
    let image = monitor.capture_image().map_err(e)?;
    let (x, y) = (monitor.x().map_err(e)?, monitor.y().map_err(e)?);
    let (w, h) = (monitor.width().map_err(e)?, monitor.height().map_err(e)?);
    let scale = monitor.scale_factor().map_err(e)?;

    if cfg!(target_os = "macos") {
        overlay.set_position(LogicalPosition::new(x, y)).map_err(e)?;
        overlay.set_size(LogicalSize::new(w, h)).map_err(e)?;
    } else {
        overlay.set_position(PhysicalPosition::new(x, y)).map_err(e)?;
        overlay.set_size(PhysicalSize::new(w, h)).map_err(e)?;
    }

    let info = Info {
        width: image.width(),
        height: image.height(),
        monitor: format!("origin {x},{y} size {w}x{h} scale {scale}; cursor {:.0},{:.0}", cursor.x, cursor.y),
        capture_ms: started.elapsed().as_millis(),
        ..Info::default()
    };
    {
        let state: State<Shared> = app.state();
        let mut shot = state.lock().map_err(e)?;
        shot.started = Some(started);
        shot.full = Some(image);
        shot.info = info.clone();
    }
    app.emit_to("overlay", "captured", info).map_err(e)
}

fn trigger(app: &AppHandle) {
    if let Err(err) = capture(app) {
        eprintln!("capture failed: {err}");
        show_editor(app);
        let _ = app.emit_to("editor", "failed", err);
    }
}

fn show_editor(app: &AppHandle) {
    set_regular(app, true);
    if let Some(w) = app.get_webview_window("editor") {
        let _ = w.show();
        let _ = w.set_focus();
    }
}

#[tauri::command]
fn full_pixels(state: State<Shared>) -> R<Response> {
    let shot = state.lock().map_err(e)?;
    Ok(Response::new(shot.full.as_ref().ok_or("no capture")?.as_raw().clone()))
}

#[tauri::command]
fn crop_pixels(state: State<Shared>) -> R<Response> {
    let shot = state.lock().map_err(e)?;
    Ok(Response::new(shot.crop.as_ref().ok_or("no crop")?.as_raw().clone()))
}

/// Called by the overlay once the frozen frame is drawn.
#[tauri::command]
fn reveal(app: AppHandle, state: State<Shared>) -> R<()> {
    let overlay = app.get_webview_window("overlay").ok_or("no overlay")?;
    overlay.show().map_err(e)?;
    #[cfg(target_os = "macos")]
    overlay.set_simple_fullscreen(true).map_err(e)?;
    overlay.set_focus().map_err(e)?;
    let mut shot = state.lock().map_err(e)?;
    shot.info.reveal_ms = shot.started.map_or(0, |s| s.elapsed().as_millis());
    Ok(())
}

fn hide_overlay(app: &AppHandle) -> R<()> {
    let overlay = app.get_webview_window("overlay").ok_or("no overlay")?;
    #[cfg(target_os = "macos")]
    overlay.set_simple_fullscreen(false).map_err(e)?;
    overlay.hide().map_err(e)
}

#[tauri::command]
fn cancel(app: AppHandle) -> R<()> {
    hide_overlay(&app)
}

/// Selection is in image pixels.
#[tauri::command]
fn finish(app: AppHandle, state: State<Shared>, x: u32, y: u32, w: u32, h: u32, window: String) -> R<()> {
    let info = {
        let mut shot = state.lock().map_err(e)?;
        let full = shot.full.as_ref().ok_or("no capture")?;
        let crop = imageops::crop_imm(full, x, y, w, h).to_image();
        shot.info.selection = format!("x {x}, y {y}, {}x{} px; overlay {window}", crop.width(), crop.height());
        shot.info.width = crop.width();
        shot.info.height = crop.height();
        shot.crop = Some(crop);
        shot.info.clone()
    };
    hide_overlay(&app)?;
    show_editor(&app);
    app.emit_to("editor", "result", info).map_err(e)
}

fn main() {
    let modifier = if cfg!(target_os = "macos") { Modifiers::SUPER } else { Modifiers::CONTROL };
    let hotkey = Shortcut::new(Some(modifier | Modifiers::SHIFT), Code::Digit2);

    tauri::Builder::default()
        .manage(Shared::default())
        .plugin(
            tauri_plugin_global_shortcut::Builder::new()
                .with_handler(|app, _, event| {
                    if event.state() == ShortcutState::Pressed {
                        trigger(app);
                    }
                })
                .build(),
        )
        .setup(move |app| {
            set_regular(app.handle(), false);
            app.global_shortcut().register(hotkey)?;
            let shoot = MenuItem::with_id(app, "capture", "Capture region", true, None::<&str>)?;
            let editor = MenuItem::with_id(app, "editor", "Open editor", true, None::<&str>)?;
            let quit = MenuItem::with_id(app, "quit", "Quit", true, None::<&str>)?;
            TrayIconBuilder::new()
                .icon(app.default_window_icon().ok_or("no icon")?.clone())
                .menu(&Menu::with_items(app, &[&shoot, &editor, &quit])?)
                .on_menu_event(|app, event| match event.id.as_ref() {
                    "capture" => trigger(app),
                    "editor" => show_editor(app),
                    "quit" => app.exit(0),
                    _ => {}
                })
                .build(app)?;
            Ok(())
        })
        .on_window_event(|window, event| {
            if let WindowEvent::CloseRequested { api, .. } = event {
                api.prevent_close();
                let _ = window.hide();
                set_regular(window.app_handle(), false);
            }
        })
        .invoke_handler(tauri::generate_handler![full_pixels, crop_pixels, reveal, cancel, finish])
        .run(tauri::generate_context!())
        .expect("error while running prototype");
}
