//! Window lifecycle. All windows are created hidden at startup (tauri.conf.json), so a
//! capture only has to move and show them.

use tauri::{
    AppHandle, Emitter, EventTarget, Manager, WebviewUrl, WebviewWindow, WebviewWindowBuilder,
    Window, WindowEvent,
};
use std::sync::atomic::{AtomicU64, Ordering};

use tauri_plugin_global_shortcut::{Code, GlobalShortcutExt, Shortcut};

use crate::{capture::ScreenInfo, i18n::internal};

pub const EDITOR: &str = "editor";
/// Every screen has an overlay of its own, `overlay-<screen id>`, so an overlay never
/// moves between screens.
const OVERLAY_PREFIX: &str = "overlay-";
pub const WHITEBOARD: &str = "whiteboard";

/// macOS: no Dock icon or Cmd+Tab entry. Windows needs nothing: hidden windows have no
/// taskbar entry.
pub fn stay_in_tray(app: &AppHandle) {
    set_in_dock(app, false);
}

pub fn show_editor(app: &AppHandle) {
    set_in_dock(app, true);
    if let Some(editor) = app.get_webview_window(EDITOR) {
        let _ = editor.unminimize();
        let _ = editor.show();
        let _ = editor.set_focus();
    }
}

/// The settings dialog lives in the editor window.
pub fn show_settings(app: &AppHandle) {
    show_editor(app);
    let _ = app.emit_to(EDITOR, "open-settings", ());
}

/// Closing the editor only hides it, keeping its contents.
pub fn handle_event(window: &Window, event: &WindowEvent) {
    if let WindowEvent::CloseRequested { api, .. } = event {
        api.prevent_close();
        if window.label() == WHITEBOARD {
            let _ = super::whiteboard::close(window.app_handle());
            return;
        }
        if is_overlay(window.label()) {
            let _ = hide_overlays(window.app_handle());
            return;
        }
        let _ = window.hide();
        if window.label() == EDITOR {
            set_in_dock(window.app_handle(), false);
        }
    }
}

/// Whether something of ours covers a screen: the capture overlay or the whiteboard.
pub fn surface_is_up(app: &AppHandle) -> Result<bool, String> {
    if window(app, WHITEBOARD)?.is_visible().map_err(text)? {
        return Ok(true);
    }
    Ok(app
        .webview_windows()
        .iter()
        .any(|(label, window)| is_overlay(label) && window.is_visible().unwrap_or(false)))
}

/// Makes a hidden window the size of `screen`.
pub fn place(app: &AppHandle, label: &str, screen: ScreenInfo) -> Result<(), String> {
    let window = window(app, label)?;
    #[cfg(target_os = "macos")]
    {
        window
            .set_position(tauri::LogicalPosition::new(screen.x, screen.y))
            .map_err(text)?;
        window
            .set_size(tauri::LogicalSize::new(screen.width, screen.height))
            .map_err(text)
    }
    #[cfg(not(target_os = "macos"))]
    {
        window
            .set_position(tauri::PhysicalPosition::new(screen.x, screen.y))
            .map_err(text)?;
        window
            .set_size(tauri::PhysicalSize::new(screen.width, screen.height))
            .map_err(text)
    }
}

/// Puts the hidden overlay `label` over `screen`. macOS: straight in points, as a
/// conversion through the window's current scale is wrong for another screen.
pub fn place_overlay(app: &AppHandle, label: &str, screen: ScreenInfo) -> Result<(), String> {
    #[cfg(target_os = "macos")]
    {
        use objc2_app_kit::{NSScreen, NSWindow};
        use objc2_foundation::{MainThreadMarker, NSPoint, NSRect, NSSize};

        let window = window(app, label)?;
        let ns_window = window.ns_window().map_err(text)? as usize;
        let (done, placed) = std::sync::mpsc::channel();
        window
            .run_on_main_thread(move || {
                let Some(main) = MainThreadMarker::new() else {
                    return;
                };
                // Cocoa counts up from the bottom of the primary screen; ScreenInfo down
                // from its top.
                let Some(primary) = NSScreen::screens(main).firstObject() else {
                    return;
                };
                let bottom = primary.frame().size.height
                    - f64::from(screen.y)
                    - f64::from(screen.height);
                let frame = NSRect::new(
                    NSPoint::new(f64::from(screen.x), bottom),
                    NSSize::new(f64::from(screen.width), f64::from(screen.height)),
                );
                // SAFETY: Tauri's NSWindow, used on the main thread while the window lives.
                let ns_window: &NSWindow = unsafe { &*(ns_window as *const NSWindow) };
                ns_window.setFrame_display(frame, false);
                let _ = done.send(());
            })
            .map_err(text)?;
        // Placed before the overlay is told to paint, so it lays out at its size.
        let _ = placed.recv_timeout(std::time::Duration::from_secs(1));
        Ok(())
    }
    #[cfg(not(target_os = "macos"))]
    place(app, label, screen)
}

/// Shows the overlay `label`; only the one under the cursor takes the focus.
pub fn show_overlay(app: &AppHandle, label: &str, focus: bool) -> Result<(), String> {
    let window = window(app, label)?;
    hold_overlay_keys(app, true);
    raise_overlay(&window, focus)
}

pub fn show(app: &AppHandle, label: &str) -> Result<(), String> {
    let window = window(app, label)?;
    // Sharing lowers the overlay.
    window.set_always_on_top(true).map_err(text)?;
    window.show().map_err(text)?;
    // Simple fullscreen is what lets the window cover the menu bar and Dock.
    #[cfg(target_os = "macos")]
    window.set_simple_fullscreen(true).map_err(text)?;
    window.set_focus().map_err(text)
}

/// Shows an overlay over everything, the menu bar and Dock included, focused if `focus`.
/// macOS: by window level, not simple fullscreen, which is one state for the whole app
/// and fails on a window that is not on a screen yet.
#[cfg(target_os = "macos")]
fn raise_overlay(window: &WebviewWindow, focus: bool) -> Result<(), String> {
    use objc2_app_kit::{NSApplication, NSWindow};
    use objc2_foundation::MainThreadMarker;

    let ns_window = window.ns_window().map_err(text)? as usize;
    window
        .run_on_main_thread(move || {
            let Some(main) = MainThreadMarker::new() else {
                return;
            };
            // SAFETY: Tauri's NSWindow, used on the main thread while the window lives.
            let ns_window: &NSWindow = unsafe { &*(ns_window as *const NSWindow) };
            // NSScreenSaverWindowLevel: above the menu bar and Dock.
            ns_window.setLevel(1000);
            if focus {
                ns_window.makeKeyAndOrderFront(None);
                #[allow(deprecated)]
                NSApplication::sharedApplication(main).activateIgnoringOtherApps(true);
            } else {
                ns_window.orderFrontRegardless();
            }
        })
        .map_err(text)
}

#[cfg(not(target_os = "macos"))]
fn raise_overlay(window: &WebviewWindow, focus: bool) -> Result<(), String> {
    window.set_always_on_top(true).map_err(text)?;
    window.show().map_err(text)?;
    if focus {
        window.set_focus().map_err(text)?;
    }
    Ok(())
}

pub fn hide(app: &AppHandle, label: &str) -> Result<(), String> {
    let window = window(app, label)?;
    #[cfg(target_os = "macos")]
    if !is_overlay(label) {
        window.set_simple_fullscreen(false).map_err(text)?;
    }
    window.hide().map_err(text)
}

/// The label of the overlay of screen `id`.
pub fn overlay_label(id: u32) -> String {
    format!("{OVERLAY_PREFIX}{id}")
}

/// The id of the screen the overlay `label` is for; `None` if it is no overlay.
pub fn overlay_screen(label: &str) -> Option<u32> {
    label.strip_prefix(OVERLAY_PREFIX)?.parse().ok()
}

pub fn is_overlay(label: &str) -> bool {
    overlay_screen(label).is_some()
}

/// Makes sure each of `screens` has an overlay, and returns those that already had
/// one. A new one is still loading, so it can only serve the next capture.
pub fn ensure_overlays(app: &AppHandle, screens: &[u32]) -> Vec<u32> {
    let mut ready = Vec::new();
    for &id in screens {
        let label = overlay_label(id);
        if app.get_webview_window(&label).is_some() {
            ready.push(id);
            continue;
        }
        let built = WebviewWindowBuilder::new(app, &label, WebviewUrl::App("overlay.html".into()))
            .decorations(false)
            .always_on_top(true)
            .skip_taskbar(true)
            .resizable(false)
            .visible(false)
            .visible_on_all_workspaces(true)
            .accept_first_mouse(true)
            .build();
        if let Err(error) = built {
            eprintln!("could not make {label}: {error}");
        }
    }
    ready
}

/// Ends a capture on screen: hides every overlay but `except`, and tells them to let go
/// of their frames.
pub fn hide_overlays_except(app: &AppHandle, except: Option<&str>) -> Result<(), String> {
    for (label, window) in app.webview_windows() {
        if !is_overlay(&label) || Some(label.as_str()) == except {
            continue;
        }
        let _ = window.emit_to(label.as_str(), "overlay-hidden", ());
        if window.is_visible().map_err(text)? {
            hide(app, &label)?;
        }
    }
    if except.is_none() {
        hold_overlay_keys(app, false);
    }
    Ok(())
}

pub fn hide_overlays(app: &AppHandle) -> Result<(), String> {
    hide_overlays_except(app, None)
}

/// Counts the overlays' times on screen; a cursor follower stops once it is not its own.
static FOLLOWING: AtomicU64 = AtomicU64::new(0);

/// While the overlays are up, gives the focus to the one under the cursor: an overlay
/// only follows the pointer while it has the focus.
fn follow_cursor(app: &AppHandle) {
    let running = FOLLOWING.load(Ordering::SeqCst);
    // Already following for this time on screen.
    if running % 2 == 1 {
        return;
    }
    let mine = running + 1;
    if FOLLOWING
        .compare_exchange(running, mine, Ordering::SeqCst, Ordering::SeqCst)
        .is_err()
    {
        return;
    }
    let app = app.clone();
    std::thread::spawn(move || {
        // The overlay that took the focus when it came up.
        let mut focused: Option<String> = None;
        while FOLLOWING.load(Ordering::SeqCst) == mine {
            std::thread::sleep(std::time::Duration::from_millis(50));
            let Ok((x, y)) = super::capture::cursor_on_desktop(&app) else {
                continue;
            };
            let under = app.webview_windows().into_iter().find(|(label, window)| {
                is_overlay(label)
                    && window.is_visible().unwrap_or(false)
                    && covers(window, x as f64, y as f64)
            });
            let Some((label, window)) = under else {
                continue;
            };
            if focused.as_deref() != Some(label.as_str()) {
                let _ = window.set_focus();
                focused = Some(label);
            }
        }
    });
}

/// Whether `window` covers the desktop point `(x, y)`, in `cursor_on_desktop`'s space.
fn covers(window: &WebviewWindow, x: f64, y: f64) -> bool {
    let (Ok(position), Ok(size), Ok(scale)) = (
        window.outer_position(),
        window.outer_size(),
        window.scale_factor(),
    ) else {
        return false;
    };
    // Laid out like ScreenInfo: points on macOS, physical pixels elsewhere.
    let scale = if cfg!(target_os = "macos") { scale } else { 1.0 };
    let (left, top) = (f64::from(position.x) / scale, f64::from(position.y) / scale);
    let (width, height) = (f64::from(size.width) / scale, f64::from(size.height) / scale);
    (left..left + width).contains(&x) && (top..top + height).contains(&y)
}

/// Sends `event` to every overlay.
pub fn emit_to_overlays<S: serde::Serialize + Clone>(app: &AppHandle, event: &str, payload: S) {
    let _ = app.emit_filter(event, payload, |target| {
        matches!(target, EventTarget::WebviewWindow { label } if is_overlay(label))
    });
}

/// The keys the overlay listens for, held as global shortcuts while it is up, with the
/// `KeyboardEvent.code` each is passed on as.
pub fn overlay_keys() -> [(Shortcut, &'static str); 2] {
    [
        (Shortcut::new(None, Code::Escape), "Escape"),
        (Shortcut::new(None, Code::Space), "Space"),
    ]
}

/// The overlay is shown without the app always becoming active (it has no Dock icon), so
/// its keys can go to the app underneath. Holding them globally makes them work either
/// way; the shortcut handler passes them on to the overlay.
fn hold_overlay_keys(app: &AppHandle, hold: bool) {
    if hold {
        follow_cursor(app);
    } else {
        // Odd while a follower runs; even again stops it.
        let _ = FOLLOWING.try_update(Ordering::SeqCst, Ordering::SeqCst, |count| {
            (count % 2 == 1).then_some(count + 1)
        });
    }
    let shortcuts = app.global_shortcut();
    for (shortcut, _) in overlay_keys() {
        if hold {
            if !shortcuts.is_registered(shortcut) {
                let _ = shortcuts.register(shortcut);
            }
        } else {
            let _ = shortcuts.unregister(shortcut);
        }
    }
}

fn window(app: &AppHandle, label: &str) -> Result<WebviewWindow, String> {
    app.get_webview_window(label)
        .ok_or_else(|| internal(&format!("{label} window is missing")))
}

fn set_in_dock(_app: &AppHandle, _in_dock: bool) {
    #[cfg(target_os = "macos")]
    {
        use tauri::ActivationPolicy::{Accessory, Regular};
        let _ = _app.set_activation_policy(if _in_dock { Regular } else { Accessory });
    }
}

fn text(error: tauri::Error) -> String {
    error.to_string()
}
