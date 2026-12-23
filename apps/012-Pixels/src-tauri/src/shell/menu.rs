//! The macOS app menu, there while the editor is open. Its predefined Quit ends the
//! process without asking, so ours takes its place.

use tauri::{
    menu::{Menu, MenuItem, MenuItemKind, Submenu},
    AppHandle, Wry,
};

use crate::i18n::{self, Language};

const QUIT: &str = "menu.quit";

/// The item's id is the tray's "quit", whose handler answers for both.
pub fn guard_quit(app: &AppHandle) -> tauri::Result<()> {
    let menu = Menu::default(app)?;
    // It ends with Quit.
    if let Some(own) = own_submenu(&menu)? {
        let last = own.items()?.len().saturating_sub(1);
        own.remove_at(last)?;
        own.append(&MenuItem::with_id(
            app,
            "quit",
            // Until the web side calls `set_language`.
            i18n::text(Language::ZhTw, QUIT),
            true,
            Some("CmdOrCtrl+Q"),
        )?)?;
    }
    app.set_menu(menu)?;
    Ok(())
}

pub fn set_language(app: &AppHandle, language: Language) -> tauri::Result<()> {
    let Some(menu) = app.menu() else {
        return Ok(());
    };
    if let Some(MenuItemKind::MenuItem(quit)) = own_submenu(&menu)?.and_then(|own| own.get("quit"))
    {
        quit.set_text(i18n::text(language, QUIT))?;
    }
    Ok(())
}

/// The first submenu is the app's own.
fn own_submenu(menu: &Menu<Wry>) -> tauri::Result<Option<Submenu<Wry>>> {
    Ok(match menu.items()?.into_iter().next() {
        Some(MenuItemKind::Submenu(own)) => Some(own),
        _ => None,
    })
}
