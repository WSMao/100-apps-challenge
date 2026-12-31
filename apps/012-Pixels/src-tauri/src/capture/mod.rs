//! Capture service: everything that decides *what* gets captured and cropped.
//! The operating system is only reached through [`ScreenSource`].

use xcap::image::imageops;
pub use xcap::image::RgbaImage;

use crate::i18n::message;

#[cfg(target_os = "macos")]
mod macos_windows;
#[cfg(any(test, feature = "e2e"))]
pub mod synthetic;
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

/// A visible window's frame, in the same desktop coordinates as [`ScreenInfo`].
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct WindowBounds {
    pub x: i32,
    pub y: i32,
    pub width: u32,
    pub height: u32,
}

/// A rectangle in image pixels of the frozen frame.
#[derive(Debug, Clone, Copy, PartialEq, serde::Serialize, serde::Deserialize)]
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
    /// The visible windows, frontmost first.
    fn windows(&self) -> Result<Vec<WindowBounds>, String>;
    /// Raw RGBA pixels of one screen, in physical pixels.
    fn capture(&self, screen_id: u32) -> Result<RgbaImage, String>;
}

/// One screen as it was when the capture began.
struct FrozenScreen {
    screen: ScreenInfo,
    frame: RgbaImage,
    /// Its windows, frontmost first, in the frame's image pixels.
    windows: Vec<PixelRect>,
}

pub struct CaptureService<S> {
    source: S,
    /// The screens of the capture under way, the one under the cursor first.
    frozen: Vec<FrozenScreen>,
    cursor: Option<PixelPoint>,
    result: Option<RgbaImage>,
    /// The id of the screen the whiteboard is on.
    whiteboard: Option<u32>,
}

impl<S: ScreenSource> CaptureService<S> {
    pub fn new(source: S) -> Self {
        Self {
            source,
            frozen: Vec::new(),
            cursor: None,
            result: None,
            whiteboard: None,
        }
    }

    /// Freezes the screen containing `point` (desktop coordinates).
    pub fn capture_at(&mut self, point: (i32, i32)) -> Result<ScreenInfo, CaptureError> {
        let screen = self.screen_at(point)?;
        self.freeze(point, vec![screen])?;
        Ok(screen)
    }

    /// Freezes every screen, the one containing `point` first, and returns them in that
    /// order.
    pub fn capture_all(&mut self, point: (i32, i32)) -> Result<Vec<ScreenInfo>, CaptureError> {
        let under = self.screen_at(point)?;
        let mut screens = vec![under];
        screens.extend(
            self.source
                .screens()?
                .into_iter()
                .filter(|screen| screen.id != under.id),
        );
        self.freeze(point, screens.clone())?;
        Ok(screens)
    }

    /// Freezes `screens`; `point` is on the first.
    fn freeze(&mut self, point: (i32, i32), screens: Vec<ScreenInfo>) -> Result<(), CaptureError> {
        self.frozen.clear();
        // Without a window list region capture still works, so a failure is not fatal.
        let windows = self.source.windows().unwrap_or_default();
        let mut frozen = Vec::with_capacity(screens.len());
        for screen in &screens {
            let frame = self.source.capture(screen.id)?;
            let windows = windows
                .iter()
                .filter_map(|window| on_frame(*window, *screen, &frame))
                .collect();
            frozen.push(FrozenScreen {
                screen: *screen,
                frame,
                windows,
            });
        }
        let (screen, frame) = (screens[0], &frozen[0].frame);
        let to_pixel = |offset: i32, points: u32, pixels: u32| {
            (i64::from(offset) * i64::from(pixels) / i64::from(points)) as u32
        };
        self.cursor = Some(PixelPoint {
            x: to_pixel(point.0 - screen.x, screen.width, frame.width()),
            y: to_pixel(point.1 - screen.y, screen.height, frame.height()),
        });
        self.frozen = frozen;
        Ok(())
    }

    /// Takes the whole screen containing `point` as the capture result, with no selection.
    pub fn capture_screen(&mut self, point: (i32, i32)) -> Result<(), CaptureError> {
        let screen = self.screen_at(point)?;
        self.result = Some(self.source.capture(screen.id)?);
        Ok(())
    }

    /// Puts the whiteboard on the screen containing `point`. Returns that screen and its
    /// size in physical pixels, the size to draw the whiteboard layer at.
    pub fn open_whiteboard(
        &mut self,
        point: (i32, i32),
    ) -> Result<(ScreenInfo, (u32, u32)), CaptureError> {
        let screen = self.screen_at(point)?;
        // Only a capture tells the pixel size the same way on every OS.
        let size = self.source.capture(screen.id)?.dimensions();
        self.whiteboard = Some(screen.id);
        Ok((screen, size))
    }

    /// The whiteboard's screen as it looks now, with `layer`, the drawings on
    /// transparency, over it. The whiteboard window must be out of sight by now.
    /// The screen under the whiteboard with `layer` drawn over it, cut to `part` if given:
    /// `[left, top, right, bottom]` in the layer's pixels.
    pub fn composite_whiteboard(
        &self,
        layer: &RgbaImage,
        part: Option<[u32; 4]>,
    ) -> Result<RgbaImage, CaptureError> {
        let id = self
            .whiteboard
            .ok_or_else(|| message("error.noWhiteboard", &[]))?;
        if !self.source.has_permission() {
            return Err(CaptureError::PermissionDenied);
        }
        let mut image = self.source.capture(id)?;
        let (width, height) = image.dimensions();
        if layer.dimensions() == (width, height) {
            imageops::overlay(&mut image, layer, 0, 0);
        } else {
            let filter = imageops::FilterType::Triangle;
            let stretched = imageops::resize(layer, width, height, filter);
            imageops::overlay(&mut image, &stretched, 0, 0);
        }
        let Some([left, top, right, bottom]) = part else {
            return Ok(image);
        };
        // The layer may be smaller than the screen it was stretched over.
        let (layer_width, layer_height) = layer.dimensions();
        let x = |v: u32| (u64::from(v) * u64::from(width) / u64::from(layer_width.max(1))) as u32;
        let y = |v: u32| (u64::from(v) * u64::from(height) / u64::from(layer_height.max(1))) as u32;
        let (left, top) = (x(left).min(width), y(top).min(height));
        let (right, bottom) = (x(right).min(width), y(bottom).min(height));
        if right <= left || bottom <= top {
            return Err(CaptureError::Failed(message("error.emptyRegion", &[])));
        }
        Ok(imageops::crop_imm(&image, left, top, right - left, bottom - top).to_image())
    }

    pub fn close_whiteboard(&mut self) {
        self.whiteboard = None;
    }

    fn screen_at(&self, point: (i32, i32)) -> Result<ScreenInfo, CaptureError> {
        if !self.source.has_permission() {
            return Err(CaptureError::PermissionDenied);
        }
        self.source
            .screens()?
            .into_iter()
            .find(|screen| screen.contains(point))
            .ok_or_else(|| message("error.noScreen", &[("point", &format!("{point:?}"))]).into())
    }

    /// Every screen, as the OS lists them.
    pub fn screens(&self) -> Result<Vec<ScreenInfo>, String> {
        self.source.screens()
    }

    fn frozen_screen(&self, id: u32) -> Option<&FrozenScreen> {
        self.frozen.iter().find(|frozen| frozen.screen.id == id)
    }

    /// The frontmost window of frozen screen `id` containing its image pixel `(x, y)`.
    pub fn window_at(&self, id: u32, x: i32, y: i32) -> Option<PixelRect> {
        self.frozen_screen(id)?
            .windows
            .iter()
            .copied()
            .find(|window| window.contains(x, y))
    }

    /// The id of the frozen screen the cursor was on.
    pub fn under_cursor(&self) -> Option<u32> {
        self.frozen.first().map(|frozen| frozen.screen.id)
    }

    /// Where the cursor was on the last frozen frame.
    pub fn cursor(&self) -> Option<PixelPoint> {
        self.cursor
    }

    /// Crops frozen screen `id` into the capture result and ends the capture.
    pub fn finish_selection(&mut self, id: u32, rect: PixelRect) -> Result<(), String> {
        let frozen = self.frozen(id).ok_or("no capture to select from")?;
        let (left, width) = clamp_span(rect.x, rect.width, frozen.width());
        let (top, height) = clamp_span(rect.y, rect.height, frozen.height());
        if width == 0 || height == 0 {
            return Err(message("error.emptySelection", &[]));
        }
        self.result = Some(imageops::crop_imm(frozen, left, top, width, height).to_image());
        self.frozen.clear();
        Ok(())
    }

    pub fn cancel(&mut self) {
        self.frozen.clear();
    }

    /// The last finished capture.
    pub fn result(&self) -> Option<&RgbaImage> {
        self.result.as_ref()
    }

    /// Hands the last finished capture over, so it is not kept twice.
    pub fn take_result(&mut self) -> Option<RgbaImage> {
        self.result.take()
    }

    /// The frame of frozen screen `id`.
    pub fn frozen(&self, id: u32) -> Option<&RgbaImage> {
        self.frozen_screen(id).map(|screen| &screen.frame)
    }
}

impl PixelRect {
    fn contains(&self, x: i32, y: i32) -> bool {
        (self.x..self.x + self.width as i32).contains(&x)
            && (self.y..self.y + self.height as i32).contains(&y)
    }
}

/// The part of `window` that shows on `screen`, in the pixels of its `frame`.
fn on_frame(window: WindowBounds, screen: ScreenInfo, frame: &RgbaImage) -> Option<PixelRect> {
    let span = |start: i32, length: u32, size: u32, pixels: u32| {
        let scale = f64::from(pixels) / f64::from(size);
        let from = (f64::from(start) * scale).round() as i32;
        let to = (f64::from(start + length as i32) * scale).round() as i32;
        clamp_span(from, (to - from) as u32, pixels)
    };
    let (x, width) = span(
        window.x - screen.x,
        window.width,
        screen.width,
        frame.width(),
    );
    let (y, height) = span(
        window.y - screen.y,
        window.height,
        screen.height,
        frame.height(),
    );
    (width > 0 && height > 0).then_some(PixelRect {
        x: x as i32,
        y: y as i32,
        width,
        height,
    })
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
