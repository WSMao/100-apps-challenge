//! The system share sheet. It takes a file, so the image is written to a temporary one,
//! which stays until the next start: the chosen service reads it in its own time.

use std::path::{Path, PathBuf};

use serde::Deserialize;
use tauri::{AppHandle, Manager, WebviewWindow};

use super::windows::is_overlay;
use crate::output;

/// Where on the page the sheet points, in CSS pixels. Only macOS places it.
#[derive(Debug, Clone, Copy, Deserialize)]
#[cfg_attr(not(target_os = "macos"), allow(dead_code))]
pub struct Anchor {
    x: f64,
    y: f64,
    width: f64,
    height: f64,
}

fn folder(app: &AppHandle) -> Result<PathBuf, String> {
    let temp = app.path().temp_dir().map_err(|e| e.to_string())?;
    Ok(temp.join("pixels-share"))
}

/// Removes the files shared by earlier runs.
pub fn clear(app: &AppHandle) {
    if let Ok(folder) = folder(app) {
        let _ = std::fs::remove_dir_all(folder);
    }
}

/// Never call it on the main thread: it waits for the main thread to show the sheet.
pub fn share(
    window: &WebviewWindow,
    name: &str,
    bytes: &[u8],
    anchor: Anchor,
) -> Result<(), String> {
    let folder = folder(window.app_handle())?;
    // Two shares within a second have the same name.
    let path = output::write_replacing(&folder, name, bytes)?;
    // The sheet and what it opens would otherwise be under the overlay.
    if is_overlay(window.label()) {
        window.set_always_on_top(false).map_err(|e| e.to_string())?;
    }
    show(window, &path, anchor)
}

/// Runs `action` on the main thread and waits for its result.
fn on_main(
    window: &WebviewWindow,
    action: impl FnOnce(&WebviewWindow) -> Result<(), String> + Send + 'static,
) -> Result<(), String> {
    let (done, result) = std::sync::mpsc::channel();
    let target = window.clone();
    window
        .run_on_main_thread(move || {
            let _ = done.send(action(&target));
        })
        .map_err(|e| e.to_string())?;
    result.recv().map_err(|e| e.to_string())?
}

#[cfg(target_os = "macos")]
fn show(window: &WebviewWindow, path: &Path, anchor: Anchor) -> Result<(), String> {
    use objc2::{rc::Retained, runtime::AnyObject, AnyThread};
    use objc2_app_kit::{NSSharingServicePicker, NSView};
    use objc2_foundation::{NSArray, NSPoint, NSRect, NSRectEdge, NSSize, NSString, NSURL};

    let path = path
        .to_str()
        .ok_or_else(|| crate::i18n::internal("unreadable path"))?
        .to_owned();
    on_main(window, move |window| {
        let view = window.ns_view().map_err(|e| e.to_string())?;
        // SAFETY: the pointer is this live window's content view, used on the main thread.
        let view: &NSView = unsafe { &*view.cast() };
        let url: Retained<NSURL> = NSURL::fileURLWithPath(&NSString::from_str(&path));
        let item: &AnyObject = url.as_ref();
        let items = NSArray::from_slice(&[item]);
        // SAFETY: a file URL is an item the picker accepts.
        let picker = unsafe {
            NSSharingServicePicker::initWithItems(NSSharingServicePicker::alloc(), &items)
        };
        // AppKit counts from the bottom unless the view is flipped. Show it below.
        let (y, below) = if view.isFlipped() {
            (anchor.y, NSRectEdge::MaxY)
        } else {
            let height = view.bounds().size.height;
            (height - anchor.y - anchor.height, NSRectEdge::MinY)
        };
        let rect = NSRect::new(
            NSPoint::new(anchor.x, y),
            NSSize::new(anchor.width, anchor.height),
        );
        picker.showRelativeToRect_ofView_preferredEdge(rect, view, below);
        Ok(())
    })
}

#[cfg(windows)]
fn show(window: &WebviewWindow, path: &Path, _anchor: Anchor) -> Result<(), String> {
    use std::{collections::HashMap, sync::Mutex};
    use windows::{
        core::{factory, AgileReference, Interface, HSTRING},
        ApplicationModel::DataTransfer::{DataRequestedEventArgs, DataTransferManager},
        Foundation::TypedEventHandler,
        Storage::{IStorageItem, StorageFile},
        Win32::UI::Shell::IDataTransferManagerInterop,
    };
    use windows_collections::IIterable;

    /// The handler of each window, so that only the latest one answers.
    static HANDLERS: Mutex<Option<HashMap<isize, i64>>> = Mutex::new(None);
    let text = |e: windows::core::Error| e.to_string();

    // Waited for here: blocking the main thread on a WinRT operation can deadlock.
    let file = StorageFile::GetFileFromPathAsync(&HSTRING::from(path.as_os_str()))
        .and_then(|operation| operation.join())
        .and_then(|file| AgileReference::new(&file))
        .map_err(text)?;
    let title = HSTRING::from(path.file_name().unwrap_or_default());

    on_main(window, move |window| {
        let hwnd = window.hwnd().map_err(|e| e.to_string())?;
        let interop =
            factory::<DataTransferManager, IDataTransferManagerInterop>().map_err(text)?;
        // SAFETY: `hwnd` is this live window, used on the thread that owns it.
        let manager: DataTransferManager = unsafe { interop.GetForWindow(hwnd) }.map_err(text)?;
        let handler = TypedEventHandler::<DataTransferManager, DataRequestedEventArgs>::new(
            move |_, args| {
                let data = args.ok()?.Request()?.Data()?;
                data.Properties()?.SetTitle(&title)?;
                let item: IStorageItem = file.resolve()?.cast()?;
                data.SetStorageItems(&IIterable::<IStorageItem>::from(vec![Some(item)]), true)
            },
        );
        let mut handlers = HANDLERS.lock().map_err(|e| e.to_string())?;
        let handlers = handlers.get_or_insert_with(HashMap::new);
        if let Some(token) = handlers.remove(&(hwnd.0 as isize)) {
            manager.RemoveDataRequested(token).map_err(text)?;
        }
        let token = manager.DataRequested(&handler).map_err(text)?;
        handlers.insert(hwnd.0 as isize, token);
        // SAFETY: as above.
        unsafe { interop.ShowShareUIForWindow(hwnd) }.map_err(text)
    })
}

#[cfg(not(any(target_os = "macos", windows)))]
fn show(_: &WebviewWindow, _: &Path, _: Anchor) -> Result<(), String> {
    Err(crate::i18n::message("error.shareUnsupported", &[]))
}
