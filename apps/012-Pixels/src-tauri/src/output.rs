//! Turns an image into a file. Only the file system is reached from here.

use std::{
    collections::HashSet,
    fs,
    io::{Cursor, ErrorKind, Write},
    path::{Path, PathBuf},
    sync::Mutex,
};

use image::{codecs::jpeg::JpegEncoder, ImageFormat, RgbImage};

use crate::{
    capture::RgbaImage,
    i18n::{internal, message},
};

#[derive(Debug, Clone, Copy, PartialEq, serde::Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Format {
    Png,
    Jpg,
}

impl Format {
    /// The format a file name asks for by its extension.
    pub fn of(path: &Path) -> Option<Self> {
        match path.extension()?.to_str()?.to_ascii_lowercase().as_str() {
            "png" => Some(Self::Png),
            "jpg" | "jpeg" => Some(Self::Jpg),
            _ => None,
        }
    }
}

const JPG_QUALITY: u8 = 90;

/// Reads the binary form sent over IPC; the inverse of `capture::to_wire`.
pub fn from_wire(bytes: &[u8]) -> Result<RgbaImage, String> {
    let malformed = || internal("malformed image");
    let (width, rest) = bytes.split_first_chunk::<4>().ok_or_else(malformed)?;
    let (height, pixels) = rest.split_first_chunk::<4>().ok_or_else(malformed)?;
    let (width, height) = (u32::from_le_bytes(*width), u32::from_le_bytes(*height));
    if pixels.len() as u64 != u64::from(width) * u64::from(height) * 4 {
        return Err(malformed());
    }
    RgbaImage::from_raw(width, height, pixels.to_vec()).ok_or_else(malformed)
}

/// A save or copy request is the length of its JSON (u32 LE), the JSON, then the image.
pub fn split_request(body: &[u8]) -> Result<(&[u8], &[u8]), String> {
    body.split_first_chunk::<4>()
        .and_then(|(length, rest)| rest.split_at_checked(u32::from_le_bytes(*length) as usize))
        .ok_or_else(|| internal("malformed request"))
}

pub fn encode(image: &RgbaImage, format: Format) -> Result<Vec<u8>, String> {
    let mut bytes = Vec::new();
    match format {
        Format::Png => image.write_to(&mut Cursor::new(&mut bytes), ImageFormat::Png),
        Format::Jpg => {
            JpegEncoder::new_with_quality(&mut bytes, JPG_QUALITY).encode_image(&on_white(image))
        }
    }
    .map_err(|e| e.to_string())?;
    Ok(bytes)
}

/// JPG has no alpha channel.
fn on_white(image: &RgbaImage) -> RgbImage {
    RgbImage::from_fn(image.width(), image.height(), |x, y| {
        let [r, g, b, a] = image.get_pixel(x, y).0;
        let blend =
            |c: u8| ((u32::from(c) * u32::from(a) + 255 * (255 - u32::from(a))) / 255) as u8;
        image::Rgb([blend(r), blend(g), blend(b)])
    })
}

/// `name` comes from the web side: only a plain image file name may name a file.
pub fn checked_name(name: &str) -> Result<&str, String> {
    let plain = !name.contains(['/', '\\']) && Path::new(name).file_name() == Some(name.as_ref());
    if plain && Format::of(Path::new(name)).is_some() {
        Ok(name)
    } else {
        Err(message("error.notFileName", &[("name", name)]))
    }
}

/// A save folder from the web side; a relative one would depend on where the app started.
pub fn absolute_folder(folder: String) -> Result<PathBuf, String> {
    let folder = PathBuf::from(folder);
    if folder.is_absolute() {
        Ok(folder)
    } else {
        Err(message(
            "error.relativeFolder",
            &[("folder", &folder.display().to_string())],
        ))
    }
}

/// Writes `name` into `folder`, creating the folder. Never replaces an existing file.
pub fn write_new(folder: &Path, name: &str, bytes: &[u8]) -> Result<PathBuf, String> {
    let path = folder.join(checked_name(name)?);
    fs::create_dir_all(folder).map_err(|e| e.to_string())?;
    fs::File::create_new(&path)
        .and_then(|mut file| file.write_all(bytes))
        .map_err(|e| format!("{}: {e}", path.display()))?;
    Ok(path)
}

/// As `write_new`, after removing a file of that name.
pub fn write_replacing(folder: &Path, name: &str, bytes: &[u8]) -> Result<PathBuf, String> {
    let _ = fs::remove_file(folder.join(checked_name(name)?));
    write_new(folder, name, bytes)
}

/// The image file names in `folder`; none when it does not exist yet.
pub fn file_names(folder: &Path) -> Result<Vec<String>, String> {
    let entries = match fs::read_dir(folder) {
        Ok(entries) => entries,
        Err(error) if error.kind() == ErrorKind::NotFound => return Ok(Vec::new()),
        Err(error) => return Err(error.to_string()),
    };
    let mut names = Vec::new();
    for entry in entries {
        let name = entry.map_err(|e| e.to_string())?.file_name();
        let name = name.to_string_lossy().into_owned();
        if Format::of(Path::new(&name)).is_some() {
            names.push(name);
        }
    }
    Ok(names)
}

/// The files this run has saved, which plain save may write over again; no other file.
#[derive(Default)]
pub struct Written(Mutex<HashSet<PathBuf>>);

impl Written {
    pub fn remember(&self, path: &Path) {
        if let Ok(mut paths) = self.0.lock() {
            paths.insert(path.to_path_buf());
        }
    }

    /// Writes `bytes` over `path`, which must be one this run saved.
    pub fn overwrite(&self, path: &Path, bytes: &[u8]) -> Result<(), String> {
        let known = self.0.lock().map_err(|e| internal(&e.to_string()))?.contains(path);
        if !known {
            return Err(internal("not a file Pixels saved"));
        }
        fs::write(path, bytes).map_err(|e| format!("{}: {e}", path.display()))
    }
}
