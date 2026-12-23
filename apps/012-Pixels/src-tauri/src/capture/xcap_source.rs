//! The real [`ScreenSource`], backed by the operating system through `xcap`.

use xcap::Monitor;

use super::{RgbaImage, ScreenInfo, ScreenSource, WindowBounds};

pub struct XcapScreens;

impl ScreenSource for XcapScreens {
    #[cfg(target_os = "macos")]
    fn has_permission(&self) -> bool {
        objc2_core_graphics::CGPreflightScreenCaptureAccess()
    }

    fn screens(&self) -> Result<Vec<ScreenInfo>, String> {
        monitors()?.iter().map(info).collect()
    }

    fn windows(&self) -> Result<Vec<WindowBounds>, String> {
        windows()
    }

    fn capture(&self, screen_id: u32) -> Result<RgbaImage, String> {
        for monitor in monitors()? {
            if monitor.id().map_err(text)? == screen_id {
                return monitor.capture_image().map_err(text);
            }
        }
        Err(crate::i18n::message(
            "error.screenGone",
            &[("screen", &screen_id.to_string())],
        ))
    }
}

#[cfg(target_os = "macos")]
use super::macos_windows::windows;

#[cfg(not(target_os = "macos"))]
fn windows() -> Result<Vec<WindowBounds>, String> {
    // Already frontmost first. A window that closes meanwhile is left out.
    Ok(xcap::Window::all()
        .map_err(text)?
        .iter()
        .filter_map(|window| bounds(window).ok().flatten())
        .collect())
}

#[cfg(not(target_os = "macos"))]
fn bounds(window: &xcap::Window) -> xcap::XCapResult<Option<WindowBounds>> {
    if window.is_minimized()? {
        return Ok(None);
    }
    Ok(Some(WindowBounds {
        x: window.x()?,
        y: window.y()?,
        width: window.width()?,
        height: window.height()?,
    }))
}

fn monitors() -> Result<Vec<Monitor>, String> {
    Monitor::all().map_err(text)
}

fn info(monitor: &Monitor) -> Result<ScreenInfo, String> {
    Ok(ScreenInfo {
        id: monitor.id().map_err(text)?,
        x: monitor.x().map_err(text)?,
        y: monitor.y().map_err(text)?,
        width: monitor.width().map_err(text)?,
        height: monitor.height().map_err(text)?,
        scale: f64::from(monitor.scale_factor().map_err(text)?),
    })
}

fn text(error: xcap::XCapError) -> String {
    error.to_string()
}
