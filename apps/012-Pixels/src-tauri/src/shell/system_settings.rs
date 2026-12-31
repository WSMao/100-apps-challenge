//! Opening a page of macOS System Settings.

use std::process::Command;

use crate::i18n::message;

/// `page` is an `x-apple.systempreferences:` URL.
pub fn open(page: &str) -> Result<(), String> {
    let failed = |reason: String| message("error.openSettings", &[("reason", &reason)]);
    let status = Command::new("open")
        .arg(page)
        .status()
        .map_err(|error| failed(error.to_string()))?;
    status
        .success()
        .then_some(())
        .ok_or_else(|| failed(status.to_string()))
}
