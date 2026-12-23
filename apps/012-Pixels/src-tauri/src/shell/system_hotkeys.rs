//! The macOS system screenshot shortcuts, which silently win over an app's: registration
//! succeeds, but the key never arrives. Reading them is all this does; the web side
//! decides what clashes (`src/settings/shortcuts.ts`).

/// The `AppleSymbolicHotKeys` table as JSON; `None` if it cannot be read.
#[cfg(target_os = "macos")]
pub fn read() -> Option<String> {
    use std::{
        io::Write,
        process::{Command, Stdio},
    };

    let preferences = Command::new("defaults")
        .args(["export", "com.apple.symbolichotkeys", "-"])
        .output()
        .ok()
        .filter(|output| output.status.success())?;
    let mut plutil = Command::new("plutil")
        .args(["-extract", "AppleSymbolicHotKeys", "json", "-o", "-", "-"])
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::null())
        .spawn()
        .ok()?;
    plutil.stdin.take()?.write_all(&preferences.stdout).ok()?;
    let output = plutil.wait_with_output().ok()?;
    output
        .status
        .success()
        .then(|| String::from_utf8(output.stdout).ok())?
}

#[cfg(not(target_os = "macos"))]
pub fn read() -> Option<String> {
    None
}

/// Opens the keyboard shortcuts pane of System Settings.
#[cfg(target_os = "macos")]
pub fn open_settings() -> Result<(), String> {
    const PAGE: &str = "x-apple.systempreferences:com.apple.Keyboard-Settings.extension?Shortcuts";

    std::process::Command::new("open")
        .arg(PAGE)
        .status()
        .map_err(|error| error.to_string())
        .and_then(|status| {
            status
                .success()
                .then_some(())
                .ok_or_else(|| format!("could not open System Settings: {status}"))
        })
}

#[cfg(not(target_os = "macos"))]
pub fn open_settings() -> Result<(), String> {
    Ok(())
}
