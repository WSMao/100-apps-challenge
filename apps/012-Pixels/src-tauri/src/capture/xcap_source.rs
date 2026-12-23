//! The real [`ScreenSource`], backed by the operating system through `xcap`.

use xcap::Monitor;

use super::{RgbaImage, ScreenInfo, ScreenSource};

pub struct XcapScreens;

impl ScreenSource for XcapScreens {
    fn screens(&self) -> Result<Vec<ScreenInfo>, String> {
        monitors()?.iter().map(info).collect()
    }

    fn capture(&self, screen_id: u32) -> Result<RgbaImage, String> {
        for monitor in monitors()? {
            if monitor.id().map_err(text)? == screen_id {
                return monitor.capture_image().map_err(text);
            }
        }
        Err(format!("screen {screen_id} is gone"))
    }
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
