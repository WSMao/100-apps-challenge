//! OS-facing glue: tray, global shortcuts, windows and the capture entry point.

pub mod capture;
pub mod editor;
#[cfg(target_os = "macos")]
pub mod menu;
pub mod output;
pub mod permission;
pub mod share;
pub mod shortcuts;
pub mod system_hotkeys;
#[cfg(target_os = "macos")]
mod system_settings;
#[cfg(target_os = "macos")]
pub mod terminate;
pub mod tray;
pub mod whiteboard;
pub mod windows;
