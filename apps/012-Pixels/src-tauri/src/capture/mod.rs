//! Capture service: everything that decides *what* gets captured and cropped.
//! The operating system is only reached through [`ScreenSource`].

use xcap::image::imageops;
pub use xcap::image::RgbaImage;

pub mod xcap_source;

/// A screen's place on the desktop. Position and size are in the desktop coordinate
/// space of the OS (points on macOS, physical pixels on Windows).
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct ScreenInfo {
    pub id: u32,
    pub x: i32,
    pub y: i32,
    pub width: u32,
    pub height: u32,
    pub scale: f64,
}

impl ScreenInfo {
    fn contains(&self, (px, py): (i32, i32)) -> bool {
        (self.x..self.x + self.width as i32).contains(&px)
            && (self.y..self.y + self.height as i32).contains(&py)
    }
}

/// A selection in image pixels of the frozen frame.
#[derive(Debug, Clone, Copy, PartialEq, serde::Deserialize)]
pub struct PixelRect {
    pub x: i32,
    pub y: i32,
    pub width: u32,
    pub height: u32,
}

/// A position in image pixels of the frozen frame.
#[derive(Debug, Clone, Copy, PartialEq, serde::Serialize)]
pub struct PixelPoint {
    pub x: u32,
    pub y: u32,
}

/// Why a screen could not be frozen.
#[derive(Debug, PartialEq)]
pub enum CaptureError {
    /// The user has not allowed screen recording (macOS only).
    PermissionDenied,
    Failed(String),
}

impl From<String> for CaptureError {
    fn from(message: String) -> Self {
        Self::Failed(message)
    }
}

pub trait ScreenSource {
    /// Whether the OS lets this app read the screen. Without it macOS does not fail a
    /// capture, it returns the wallpaper, so this is the only reliable check.
    fn has_permission(&self) -> bool {
        true
    }
    fn screens(&self) -> Result<Vec<ScreenInfo>, String>;
    /// Raw RGBA pixels of one screen, in physical pixels.
    fn capture(&self, screen_id: u32) -> Result<RgbaImage, String>;
}

pub struct CaptureService<S> {
    source: S,
    frozen: Option<RgbaImage>,
    cursor: Option<PixelPoint>,
    result: Option<RgbaImage>,
}

impl<S: ScreenSource> CaptureService<S> {
    pub fn new(source: S) -> Self {
        Self {
            source,
            frozen: None,
            cursor: None,
            result: None,
        }
    }

    /// Freezes the screen containing `point` (desktop coordinates).
    pub fn capture_at(&mut self, point: (i32, i32)) -> Result<ScreenInfo, CaptureError> {
        if !self.source.has_permission() {
            return Err(CaptureError::PermissionDenied);
        }
        let screen = self
            .source
            .screens()?
            .into_iter()
            .find(|screen| screen.contains(point))
            .ok_or_else(|| format!("no screen at {point:?}"))?;
        let frame = self.source.capture(screen.id)?;
        let to_pixel = |offset: i32, points: u32, pixels: u32| {
            (i64::from(offset) * i64::from(pixels) / i64::from(points)) as u32
        };
        self.cursor = Some(PixelPoint {
            x: to_pixel(point.0 - screen.x, screen.width, frame.width()),
            y: to_pixel(point.1 - screen.y, screen.height, frame.height()),
        });
        self.frozen = Some(frame);
        Ok(screen)
    }

    /// Where the cursor was on the last frozen frame.
    pub fn cursor(&self) -> Option<PixelPoint> {
        self.cursor
    }

    /// Crops the frozen frame into the capture result and ends the selection.
    pub fn finish_selection(&mut self, rect: PixelRect) -> Result<(), String> {
        let frozen = self.frozen.as_ref().ok_or("no capture to select from")?;
        let (left, width) = clamp_span(rect.x, rect.width, frozen.width());
        let (top, height) = clamp_span(rect.y, rect.height, frozen.height());
        if width == 0 || height == 0 {
            return Err("empty selection".into());
        }
        self.result = Some(imageops::crop_imm(frozen, left, top, width, height).to_image());
        self.frozen = None;
        Ok(())
    }

    pub fn cancel(&mut self) {
        self.frozen = None;
    }

    /// The last finished capture.
    pub fn result(&self) -> Option<&RgbaImage> {
        self.result.as_ref()
    }

    pub fn frozen(&self) -> Option<&RgbaImage> {
        self.frozen.as_ref()
    }
}

/// The part of `start..start + length` that lies within `0..limit`, as (start, length).
fn clamp_span(start: i32, length: u32, limit: u32) -> (u32, u32) {
    let end = (i64::from(start) + i64::from(length)).clamp(0, i64::from(limit)) as u32;
    let start = (i64::from(start)).clamp(0, i64::from(limit)) as u32;
    (start, end.saturating_sub(start))
}

/// Binary form sent over IPC: width and height as little-endian u32, then raw RGBA.
pub fn to_wire(image: &RgbaImage) -> Vec<u8> {
    let mut bytes = Vec::with_capacity(8 + image.as_raw().len());
    bytes.extend_from_slice(&image.width().to_le_bytes());
    bytes.extend_from_slice(&image.height().to_le_bytes());
    bytes.extend_from_slice(image.as_raw());
    bytes
}
