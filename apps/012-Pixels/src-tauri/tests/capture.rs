use pixels_lib::capture::{
    to_wire, CaptureError, CaptureService, PixelPoint, PixelRect, RgbaImage, ScreenInfo,
    ScreenSource, WindowBounds,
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

    /// Front to back. On PRIMARY: a small window over a big one, and one hanging off the
    /// right edge. On LEFT: one straddling the gap to PRIMARY.
    fn windows(&self) -> Result<Vec<WindowBounds>, String> {
        let window = |x, y, width, height| WindowBounds {
            x,
            y,
            width,
            height,
        };
        Ok(vec![
            window(2, 2, 2, 2),
            window(1, 1, 5, 4),
            window(7, 0, 4, 2),
            window(-3, 3, 5, 2),
        ])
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
    assert_eq!(service.frozen(LEFT.id).unwrap().dimensions(), (10, 5));

    assert_eq!(service.capture_at((0, 0)).unwrap(), PRIMARY);
    assert_eq!(service.frozen(PRIMARY.id).unwrap().dimensions(), (16, 12));
}

#[test]
fn finishing_a_selection_crops_the_frozen_frame_in_image_pixels() {
    let mut service = CaptureService::new(FakeScreens);
    service.capture_at((0, 0)).unwrap();

    service
        .finish_selection(PRIMARY.id, PixelRect {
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
    assert!(service.frozen(PRIMARY.id).is_none());
}

#[test]
fn a_selection_reaching_past_the_frame_is_clamped_to_it() {
    let mut service = CaptureService::new(FakeScreens);
    service.capture_at((0, 0)).unwrap();

    service
        .finish_selection(PRIMARY.id, PixelRect {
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
        .finish_selection(PRIMARY.id, PixelRect {
            x: 2,
            y: 2,
            width: 0,
            height: 4
        })
        .is_err());
    assert!(service
        .finish_selection(PRIMARY.id, PixelRect {
            x: 99,
            y: 0,
            width: 4,
            height: 4
        })
        .is_err());
    assert!(service.frozen(PRIMARY.id).is_some());
    assert!(service.result().is_none());
}

#[test]
fn cancelling_drops_the_frozen_frame_and_keeps_the_previous_result() {
    let mut service = CaptureService::new(FakeScreens);
    service.capture_at((0, 0)).unwrap();
    service
        .finish_selection(PRIMARY.id, PixelRect {
            x: 0,
            y: 0,
            width: 2,
            height: 2,
        })
        .unwrap();
    service.capture_at((0, 0)).unwrap();

    service.cancel();

    assert!(service.frozen(PRIMARY.id).is_none());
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
fn a_full_screen_capture_takes_exactly_the_screen_under_the_cursor() {
    let mut service = CaptureService::new(FakeScreens);

    service.capture_screen((-1, 3)).unwrap();

    let result = service.result().unwrap();
    assert_eq!(result.dimensions(), (10, 5));
    assert_eq!(result.get_pixel(9, 4), &Rgba([9, 4, 2, 255]));
    assert!(service.frozen(PRIMARY.id).is_none());
}

/// A rectangle in image pixels.
fn pixels(x: i32, y: i32, width: u32, height: u32) -> Option<PixelRect> {
    Some(PixelRect {
        x,
        y,
        width,
        height,
    })
}

#[test]
fn the_frontmost_window_under_a_point_is_hit_with_bounds_in_image_pixels() {
    let mut service = CaptureService::new(FakeScreens);
    service.capture_at((0, 0)).unwrap();

    // PRIMARY is 2x, so desktop bounds double.
    assert_eq!(service.window_at(PRIMARY.id, 5, 5), pixels(4, 4, 4, 4));
    assert_eq!(service.window_at(PRIMARY.id, 3, 3), pixels(2, 2, 10, 8));
    assert_eq!(service.window_at(PRIMARY.id, 0, 11), None);
}

#[test]
fn window_bounds_are_relative_to_their_screen_and_clipped_to_it() {
    let mut service = CaptureService::new(FakeScreens);

    service.capture_at((0, 0)).unwrap();
    assert_eq!(service.window_at(PRIMARY.id, 15, 0), pixels(14, 0, 2, 4));

    // LEFT starts at (-10, 2) and ends at x = 0.
    service.capture_at((-1, 3)).unwrap();
    assert_eq!(service.window_at(LEFT.id, 9, 2), pixels(7, 1, 3, 2));
    assert_eq!(service.window_at(LEFT.id, 0, 0), None);
}

#[test]
fn there_are_no_windows_to_hit_once_the_selection_is_over() {
    let mut service = CaptureService::new(FakeScreens);
    service.capture_at((0, 0)).unwrap();

    service.cancel();

    assert_eq!(service.window_at(PRIMARY.id, 5, 5), None);
}

#[test]
fn crops_are_in_the_pixels_of_each_screen_whatever_its_scale() {
    let mut service = CaptureService::new(FakeScreens);

    for (point, screen, size) in [((-10, 2), LEFT, (10, 5)), ((5, -1), ABOVE, (18, 12))] {
        service.capture_at(point).unwrap();
        assert_eq!(service.frozen(screen.id).unwrap().dimensions(), size);

        service
            .finish_selection(screen.id, PixelRect {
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

    fn windows(&self) -> Result<Vec<WindowBounds>, String> {
        FakeScreens.windows()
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
    assert_eq!(
        service.capture_screen((0, 0)),
        Err(CaptureError::PermissionDenied)
    );
    assert!(service.frozen(PRIMARY.id).is_none());
    assert!(service.result().is_none());
}

#[test]
fn a_finished_capture_is_handed_over_once() {
    let mut capture = CaptureService::new(FakeScreens);
    capture.capture_screen((1, 1)).unwrap();

    assert!(capture.take_result().is_some());
    assert!(capture.take_result().is_none());
}

/// The pixel a layer leaves alone.
const CLEAR: Rgba<u8> = Rgba([0, 0, 0, 0]);

#[test]
fn a_whiteboard_is_composited_over_the_screen_it_was_opened_on() {
    let mut service = CaptureService::new(FakeScreens);
    let (screen, size) = service.open_whiteboard((-1, 3)).unwrap();
    assert_eq!((screen, size), (LEFT, (10, 5)));

    let mut layer = RgbaImage::from_pixel(10, 5, CLEAR);
    layer.put_pixel(4, 2, Rgba([200, 100, 50, 255]));
    layer.put_pixel(5, 2, Rgba([255, 255, 255, 51]));
    // Another capture in between must not change which screen is read.
    service.capture_screen((1, 1)).unwrap();
    let image = service.composite_whiteboard(&layer, None).unwrap();

    assert_eq!(image.dimensions(), (10, 5));
    assert_eq!(image.get_pixel(0, 0).0, [0, 0, 2, 255]);
    assert_eq!(image.get_pixel(4, 2).0, [200, 100, 50, 255]);
    // A fifth of white over (5, 2, 2), as highlighter ink would be.
    assert_eq!(image.get_pixel(5, 2).0, [55, 52, 52, 255]);
}

#[test]
fn a_whiteboard_layer_is_stretched_to_the_captured_size() {
    let mut service = CaptureService::new(FakeScreens);
    let (_, size) = service.open_whiteboard((1, 1)).unwrap();
    assert_eq!(size, (16, 12));

    let layer = RgbaImage::from_pixel(8, 6, Rgba([9, 8, 7, 255]));
    let image = service.composite_whiteboard(&layer, None).unwrap();

    assert_eq!(image.dimensions(), (16, 12));
    assert_eq!(image.get_pixel(15, 11).0, [9, 8, 7, 255]);
}

#[test]
fn a_closed_whiteboard_cannot_be_composited() {
    let mut service = CaptureService::new(FakeScreens);
    service.open_whiteboard((1, 1)).unwrap();
    service.close_whiteboard();

    assert!(service
        .composite_whiteboard(&RgbaImage::from_pixel(16, 12, CLEAR), None)
        .is_err());
}

#[test]
fn a_whiteboard_capture_can_be_cut_to_a_part_given_in_layer_pixels() {
    let mut service = CaptureService::new(FakeScreens);
    service.open_whiteboard((1, 1)).unwrap();
    // A layer half the screen's size: its part (1, 1)-(4, 3) is (2, 2)-(8, 6) on screen.
    let layer = RgbaImage::from_pixel(8, 6, Rgba([9, 8, 7, 255]));

    let image = service.composite_whiteboard(&layer, Some([1, 1, 4, 3])).unwrap();

    assert_eq!(image.dimensions(), (6, 4));
    assert!(service.composite_whiteboard(&layer, Some([3, 3, 3, 5])).is_err());
}

#[test]
fn freezes_every_screen_with_the_one_under_the_cursor_first() {
    let mut service = CaptureService::new(FakeScreens);

    assert_eq!(service.capture_all((-1, 3)).unwrap(), vec![LEFT, PRIMARY, ABOVE]);
    assert_eq!(service.frozen(LEFT.id).unwrap().dimensions(), (10, 5));
    assert_eq!(service.frozen(PRIMARY.id).unwrap().dimensions(), (16, 12));
    assert_eq!(service.frozen(ABOVE.id).unwrap().dimensions(), (18, 12));
    assert!(service.frozen(99).is_none());
    assert_eq!(service.cursor(), Some(PixelPoint { x: 9, y: 1 }));
}

#[test]
fn each_frozen_screen_knows_its_own_windows() {
    let mut service = CaptureService::new(FakeScreens);
    service.capture_all((-1, 3)).unwrap();

    assert_eq!(service.window_at(LEFT.id, 9, 2), pixels(7, 1, 3, 2));
    assert_eq!(service.window_at(PRIMARY.id, 5, 5), pixels(4, 4, 4, 4));
}

#[test]
fn a_selection_on_any_screen_ends_the_capture_on_all_of_them() {
    let mut service = CaptureService::new(FakeScreens);
    service.capture_all((3, 2)).unwrap();

    service
        .finish_selection(
            LEFT.id,
            PixelRect {
                x: 2,
                y: 1,
                width: 3,
                height: 2,
            },
        )
        .unwrap();

    let result = service.result().unwrap();
    assert_eq!(result.dimensions(), (3, 2));
    assert_eq!(result.get_pixel(0, 0), &Rgba([2, 1, LEFT.id as u8, 255]));
    assert!(service.frozen(PRIMARY.id).is_none());
    assert!(service.frozen(LEFT.id).is_none());
}

#[test]
fn cancelling_unfreezes_every_screen() {
    let mut service = CaptureService::new(FakeScreens);
    service.capture_all((3, 2)).unwrap();

    service.cancel();

    assert!(service.frozen(PRIMARY.id).is_none());
    assert!(service.frozen(ABOVE.id).is_none());
}

#[test]
fn lists_the_screens_to_cover() {
    let service = CaptureService::new(FakeScreens);

    assert_eq!(service.screens().unwrap(), vec![PRIMARY, LEFT, ABOVE]);
}
