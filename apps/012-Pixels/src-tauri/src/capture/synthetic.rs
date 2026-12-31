//! A screen made of numbers, so the end-to-end test does not depend on what the CI
//! runner shows. Only built for tests and with the `e2e` feature.

use super::{RgbaImage, ScreenInfo, ScreenSource, WindowBounds};

/// Where the cursor is taken to be, in desktop coordinates.
pub const CURSOR: (i32, i32) = (400, 300);

// Small enough to fit the desktop of a CI runner.
const WIDTH: u32 = 800;
const HEIGHT: u32 = 600;

pub struct SyntheticScreens;

impl ScreenSource for SyntheticScreens {
    fn screens(&self) -> Result<Vec<ScreenInfo>, String> {
        Ok(vec![ScreenInfo {
            id: 1,
            x: 0,
            y: 0,
            width: WIDTH,
            height: HEIGHT,
            scale: 1.0,
        }])
    }

    fn windows(&self) -> Result<Vec<WindowBounds>, String> {
        Ok(Vec::new())
    }

    fn capture(&self, _screen_id: u32) -> Result<RgbaImage, String> {
        // Red and green repeat every 256 pixels and give a pixel's position away.
        Ok(RgbaImage::from_fn(WIDTH, HEIGHT, |x, y| {
            [x as u8, y as u8, 128, 255].into()
        }))
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::capture::{CaptureService, PixelRect};

    /// The end-to-end test reads these pixel values back out of the editor.
    #[test]
    fn a_region_of_the_synthetic_screen_keeps_its_position_in_the_colours() {
        let mut service = CaptureService::new(SyntheticScreens);
        let screen = service.capture_at(CURSOR).unwrap();
        assert_eq!(
            (screen.x, screen.y, screen.width, screen.height),
            (0, 0, 800, 600)
        );

        service
            .finish_selection(screen.id, PixelRect {
                x: 300,
                y: 100,
                width: 40,
                height: 30,
            })
            .unwrap();
        let image = service.result().unwrap();
        assert_eq!(image.dimensions(), (40, 30));
        assert_eq!(image.get_pixel(0, 0).0, [44, 100, 128, 255]);
    }
}
