//! The settings file, `settings.json` in the app's config folder. Its contents belong to
//! the web side (`src/settings/`), which also fills in the defaults.

use std::{fs, io::ErrorKind, path::Path};

const FILE: &str = "settings.json";

pub fn load(dir: &Path) -> Result<Option<String>, String> {
    match fs::read_to_string(dir.join(FILE)) {
        Ok(json) => Ok(Some(json)),
        Err(error) if error.kind() == ErrorKind::NotFound => Ok(None),
        Err(error) => Err(error.to_string()),
    }
}

/// Written beside the old file and renamed over it, so a crash cannot leave half a file.
pub fn save(dir: &Path, json: &str) -> Result<(), String> {
    let partial = dir.join("settings.json.partial");
    fs::create_dir_all(dir)
        .and_then(|()| fs::write(&partial, json))
        .and_then(|()| fs::rename(&partial, dir.join(FILE)))
        .map_err(|error| error.to_string())
}
