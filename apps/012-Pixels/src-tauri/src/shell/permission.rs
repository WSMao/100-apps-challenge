//! The macOS screen recording permission. Checking it is part of the screen source;
//! this is what the guide's button does.

/// Asks macOS for the permission, which also adds Pixels to the list in System
/// Settings, then opens that page.
#[cfg(target_os = "macos")]
pub fn open_settings() -> Result<(), String> {
    const PAGE: &str =
        "x-apple.systempreferences:com.apple.preference.security?Privacy_ScreenCapture";

    objc2_core_graphics::CGRequestScreenCaptureAccess();
    super::system_settings::open(PAGE)
}

/// Other systems need no permission, so the guide is never shown there.
#[cfg(not(target_os = "macos"))]
pub fn open_settings() -> Result<(), String> {
    Ok(())
}
