//! Dock > Quit, logout, restart and Apple events end a macOS app through
//! `applicationShouldTerminate:`, which the windowing library does not implement, so
//! they never reach `RunEvent::ExitRequested`. This adds the method to its delegate.

use std::sync::OnceLock;

use objc2::{
    ffi::class_addMethod,
    runtime::{AnyClass, AnyObject, Imp, Sel},
    sel, MainThreadMarker,
};
use objc2_app_kit::{NSApplication, NSApplicationTerminateReply};
use tauri::AppHandle;

static APP: OnceLock<AppHandle> = OnceLock::new();

extern "C-unwind" fn should_terminate(
    _: &AnyObject,
    _: Sel,
    _: &NSApplication,
) -> NSApplicationTerminateReply {
    // Cancelling also cancels a logout, which the user then repeats.
    if APP.get().is_none_or(super::editor::may_quit) {
        NSApplicationTerminateReply::TerminateNow
    } else {
        NSApplicationTerminateReply::TerminateCancel
    }
}

/// Call once the app is set up, on the main thread.
pub fn guard(app: &AppHandle) -> Result<(), String> {
    let main = MainThreadMarker::new().ok_or("not on the main thread")?;
    let delegate = NSApplication::sharedApplication(main)
        .delegate()
        .ok_or("the app has no delegate")?;
    let delegate: &AnyObject = (*delegate).as_ref();
    let _ = APP.set(app.clone());

    let method: extern "C-unwind" fn(_, _, _) -> _ = should_terminate;
    // SAFETY: the type encoding matches `should_terminate`, which has the signature
    // AppKit expects of this selector: it returns an NSUInteger and takes one object.
    let added = unsafe {
        class_addMethod(
            (delegate.class() as *const AnyClass).cast_mut(),
            sel!(applicationShouldTerminate:),
            std::mem::transmute::<*const (), Imp>(method as *const ()),
            c"Q@:@".as_ptr(),
        )
    };
    added
        .as_bool()
        .then_some(())
        .ok_or_else(|| "the delegate already decides about quitting".into())
}
