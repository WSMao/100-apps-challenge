//! The window list on macOS, read in one call. `xcap` re-fetches the whole list for every
//! property of every window, which is too slow to run on a capture hotkey.

use std::ffi::c_void;

use objc2_core_foundation::{CFDictionary, CFNumber, CFNumberType, CFString, CGRect};
use objc2_core_graphics::{
    CGRectMakeWithDictionaryRepresentation, CGWindowListCopyWindowInfo, CGWindowListOption,
};

use super::WindowBounds;

/// Window layers from here up belong to the system: Dock, menu bar, notifications, menus.
const DOCK_LAYER: f64 = 20.0;

/// The windows the user can see, frontmost first.
pub fn windows() -> Result<Vec<WindowBounds>, String> {
    let options =
        CGWindowListOption::OptionOnScreenOnly | CGWindowListOption::ExcludeDesktopElements;
    let list = CGWindowListCopyWindowInfo(options, 0).ok_or("could not list the windows")?;
    Ok((0..list.count())
        .filter_map(|index| {
            // SAFETY: the list holds one CFDictionary per window and outlives this borrow.
            let window = unsafe { list.value_at_index(index).cast::<CFDictionary>().as_ref()? };
            bounds(window)
        })
        .collect())
}

fn bounds(window: &CFDictionary) -> Option<WindowBounds> {
    let layer = number(window, "kCGWindowLayer")?;
    if !(0.0..DOCK_LAYER).contains(&layer) || number(window, "kCGWindowAlpha")? == 0.0 {
        return None;
    }
    let mut rect = CGRect::default();
    // SAFETY: `kCGWindowBounds` is a dictionary, and `rect` is a valid destination.
    let read = unsafe {
        let frame = value(window, "kCGWindowBounds")?
            .cast::<CFDictionary>()
            .as_ref()?;
        CGRectMakeWithDictionaryRepresentation(Some(frame), &mut rect)
    };
    read.then_some(WindowBounds {
        x: rect.origin.x as i32,
        y: rect.origin.y as i32,
        width: rect.size.width as u32,
        height: rect.size.height as u32,
    })
}

fn value(window: &CFDictionary, key: &str) -> Option<*const c_void> {
    let key = CFString::from_str(key);
    let key: *const CFString = &*key;
    // SAFETY: the dictionary is keyed by CFString.
    let value = unsafe { window.value(key.cast()) };
    (!value.is_null()).then_some(value)
}

fn number(window: &CFDictionary, key: &str) -> Option<f64> {
    let mut out = 0.0_f64;
    // SAFETY: the keys asked for hold CFNumbers, and `out` matches `DoubleType`.
    let read = unsafe {
        let number = value(window, key)?.cast::<CFNumber>().as_ref()?;
        number.value(
            CFNumberType::DoubleType,
            (&mut out as *mut f64).cast::<c_void>(),
        )
    };
    read.then_some(out)
}
