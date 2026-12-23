use pixels_lib::capture::{
    to_wire, CaptureError, CaptureService, PixelPoint, PixelRect, RgbaImage, ScreenInfo,
    ScreenSource,
};
use xcap::image::Rgba;

/// Three screens: a 2x primary, a 1x one to its left (negative x) and a 1.5x one above
/// it (negative y).
/// Each pixel encodes its screen id and position so crops can be verified.
struct FakeScreens;

const PRIMARY: ScreenInfo = ScreenInfo {
    id: 1,
    x: 0,
    y: 0,
    width: 8,
    height: 6,
    scale: 2.0,
};
const LEFT: ScreenInfo = ScreenInfo {
    id: 2,
    x: -10,
    y: 2,
    width: 10,
    height: 5,
    scale: 1.0,
};

const ABOVE: ScreenInfo = ScreenInfo {
    id: 3,
    x: 0,
    y: -8,
    width: 12,
    height: 8,
    scale: 1.5,
};

impl ScreenSource for FakeScreens {
    fn screens(&self) -> Result<Vec<ScreenInfo>, String> {
        Ok(vec![PRIMARY, LEFT, ABOVE])
    }

    fn capture(&self, screen_id: u32) -> Result<RgbaImage, String> {
        let screen = [PRIMARY, LEFT, ABOVE]
            .into_iter()
            .find(|screen| screen.id == screen_id)
            .unwrap();
        let (w, h) = (
            (screen.width as f64 * screen.scale) as u32,
            (screen.height as f64 * screen.scale) as u32,
        );
        Ok(RgbaImage::from_fn(w, h, |x, y| {
            Rgba([x as u8, y as u8, screen_id as u8, 255])
        }))
    }
}

#[test]
fn freezes_the_screen_under_the_cursor_including_negative_coordinates() {
    let mut service = CaptureService::new(FakeScreens);

    assert_eq!(service.capture_at((-1, 3)).unwrap(), LEFT);
    assert_eq!(service.frozen().unwrap().dimensions(), (10, 5));

    assert_eq!(service.capture_at((0, 0)).unwrap(), PRIMARY);
    assert_eq!(service.frozen().unwrap().dimensions(), (16, 12));
}

#[test]
fn finishing_a_selection_crops_the_frozen_frame_in_image_pixels() {
    let mut service = CaptureService::new(FakeScreens);
    service.capture_at((0, 0)).unwrap();

    service
        .finish_selection(PixelRect {
            x: 3,
            y: 4,
            width: 5,
            height: 2,
        })
        .unwrap();

    let result = service.result().unwrap();
    assert_eq!(result.dimensions(), (5, 2));
    assert_eq!(result.get_pixel(0, 0), &Rgba([3, 4, 1, 255]));
    assert_eq!(result.get_pixel(4, 1), &Rgba([7, 5, 1, 255]));
    assert!(service.frozen().is_none());
}

#[test]
fn a_selection_reaching_past_the_frame_is_clamped_to_it() {
    let mut service = CaptureService::new(FakeScreens);
    service.capture_at((0, 0)).unwrap();

    service
        .finish_selection(PixelRect {
            x: -2,
            y: 10,
            width: 6,
            height: 9,
        })
        .unwrap();

    let result = service.result().unwrap();
    assert_eq!(result.dimensions(), (4, 2));
    assert_eq!(result.get_pixel(0, 0), &Rgba([0, 10, 1, 255]));
}

#[test]
fn an_empty_selection_is_rejected_and_the_frame_stays_frozen() {
    let mut service = CaptureService::new(FakeScreens);
    service.capture_at((0, 0)).unwrap();

    assert!(service
        .finish_selection(PixelRect {
            x: 2,
            y: 2,
            width: 0,
            height: 4
        })
        .is_err());
    assert!(service
        .finish_selection(PixelRect {
            x: 99,
            y: 0,
            width: 4,
            height: 4
        })
        .is_err());
    assert!(service.frozen().is_some());
    assert!(service.result().is_none());
}

#[test]
fn cancelling_drops_the_frozen_frame_and_keeps_the_previous_result() {
    let mut service = CaptureService::new(FakeScreens);
    service.capture_at((0, 0)).unwrap();
    service
        .finish_selection(PixelRect {
            x: 0,
            y: 0,
            width: 2,
            height: 2,
        })
        .unwrap();
    service.capture_at((0, 0)).unwrap();

    service.cancel();

    assert!(service.frozen().is_none());
    assert_eq!(service.result().unwrap().dimensions(), (2, 2));
}

#[test]
fn pixels_cross_to_the_web_side_as_little_endian_size_then_raw_rgba() {
    let image = RgbaImage::from_raw(2, 1, vec![1, 2, 3, 4, 5, 6, 7, 8]).unwrap();

    assert_eq!(
        to_wire(&image),
        [2, 0, 0, 0, 1, 0, 0, 0, 1, 2, 3, 4, 5, 6, 7, 8]
    );
}

#[test]
fn crops_are_in_the_pixels_of_each_screen_whatever_its_scale() {
    let mut service = CaptureService::new(FakeScreens);

    for (point, screen, size) in [((-10, 2), LEFT, (10, 5)), ((5, -1), ABOVE, (18, 12))] {
        service.capture_at(point).unwrap();
        assert_eq!(service.frozen().unwrap().dimensions(), size);

        service
            .finish_selection(PixelRect {
                x: size.0 as i32 - 3,
                y: 1,
                width: 3,
                height: 2,
            })
            .unwrap();

        let result = service.result().unwrap();
        assert_eq!(result.dimensions(), (3, 2));
        assert_eq!(
            result.get_pixel(0, 0),
            &Rgba([size.0 as u8 - 3, 1, screen.id as u8, 255])
        );
    }
}

/// A screen source the user has not yet allowed to record the screen.
struct ForbiddenScreens;

impl ScreenSource for ForbiddenScreens {
    fn has_permission(&self) -> bool {
        false
    }

    fn screens(&self) -> Result<Vec<ScreenInfo>, String> {
        FakeScreens.screens()
    }

    fn capture(&self, screen_id: u32) -> Result<RgbaImage, String> {
        FakeScreens.capture(screen_id)
    }
}

#[test]
fn reports_the_cursor_as_an_image_pixel_of_the_frozen_screen() {
    let mut service = CaptureService::new(FakeScreens);
    assert_eq!(service.cursor(), None);

    for (point, expected) in [((-1, 3), (9, 1)), ((3, 2), (6, 4)), ((3, -5), (4, 4))] {
        service.capture_at(point).unwrap();

        let (x, y) = expected;
        assert_eq!(service.cursor(), Some(PixelPoint { x, y }));
    }
}

#[test]
fn without_screen_recording_permission_nothing_is_frozen() {
    let mut service = CaptureService::new(ForbiddenScreens);

    assert_eq!(
        service.capture_at((0, 0)),
        Err(CaptureError::PermissionDenied)
    );
    assert!(service.frozen().is_none());
}
