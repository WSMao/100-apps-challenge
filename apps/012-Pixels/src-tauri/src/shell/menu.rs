//! The macOS app menu, there while the editor is open. It is built here rather than
//! taken from `Menu::default`, which is English only and whose Quit does not ask.

use tauri::{
    menu::{
        AboutMetadata, IsMenuItem, Menu, MenuItem, PredefinedMenuItem, Submenu, WINDOW_SUBMENU_ID,
    },
    AppHandle, Wry,
};

use crate::i18n::{self, Language, MenuEntry, APP_MENU};

/// Replaces the whole menu, at startup and on a language switch.
pub fn set_language(app: &AppHandle, language: Language) -> tauri::Result<()> {
    let menu = Menu::new(app)?;
    for submenu in APP_MENU {
        let items = submenu
            .items
            .iter()
            .map(|&entry| item(app, entry, language))
            .collect::<tauri::Result<Vec<_>>>()?;
        let items: Vec<&dyn IsMenuItem<Wry>> = items.iter().map(AsRef::as_ref).collect();
        let title = i18n::text(language, submenu.title);
        // macOS adds the open windows to the menu with this id.
        let id = match submenu.title {
            "menu.window" => WINDOW_SUBMENU_ID,
            other => other,
        };
        menu.append(&Submenu::with_id_and_items(app, id, title, true, &items)?)?;
    }
    app.set_menu(menu)?;
    Ok(())
}

fn item(
    app: &AppHandle,
    entry: MenuEntry,
    language: Language,
) -> tauri::Result<Box<dyn IsMenuItem<Wry>>> {
    use MenuEntry as E;
    type P = PredefinedMenuItem<Wry>;

    let label = entry.key().map(|key| i18n::text(language, key));
    let predefined = match entry {
        // The id is the tray's "quit", whose handler answers for both.
        E::Quit => {
            let label = label.unwrap_or_default();
            let item = MenuItem::with_id(app, "quit", label, true, Some("CmdOrCtrl+Q"))?;
            return Ok(Box::new(item));
        }
        E::Separator => P::separator(app),
        E::About => {
            let about = AboutMetadata {
                name: Some(app.package_info().name.clone()),
                version: Some(app.package_info().version.to_string()),
                ..Default::default()
            };
            P::about(app, label, Some(about))
        }
        E::Services => P::services(app, label),
        E::Hide => P::hide(app, label),
        E::HideOthers => P::hide_others(app, label),
        E::CloseWindow => P::close_window(app, label),
        E::Undo => P::undo(app, label),
        E::Redo => P::redo(app, label),
        E::Cut => P::cut(app, label),
        E::Copy => P::copy(app, label),
        E::Paste => P::paste(app, label),
        E::SelectAll => P::select_all(app, label),
        E::Fullscreen => P::fullscreen(app, label),
        E::Minimize => P::minimize(app, label),
        E::Zoom => P::maximize(app, label),
    }?;
    Ok(Box::new(predefined))
}
