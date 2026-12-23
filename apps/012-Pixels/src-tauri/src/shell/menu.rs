//! The macOS app menu, there while the editor is open. Its predefined Quit ends the
//! process without asking, so ours takes its place.

use tauri::{
    menu::{Menu, MenuItem, MenuItemKind},
    AppHandle,
};

/// The item's id is the tray's "quit", whose handler answers for both.
pub fn guard_quit(app: &AppHandle) -> tauri::Result<()> {
    let menu = Menu::default(app)?;
    // The first submenu is the app's own, and it ends with Quit.
    if let Some(MenuItemKind::Submenu(own)) = menu.items()?.into_iter().next() {
        let last = own.items()?.len().saturating_sub(1);
        own.remove_at(last)?;
        own.append(&MenuItem::with_id(
            app,
            "quit",
            "結束 Pixels",
            true,
            Some("CmdOrCtrl+Q"),
        )?)?;
    }
    app.set_menu(menu)?;
    Ok(())
}
