//! What only a Windows window needs: a place to come back from, and glass.

use tauri::{
    menu::{Menu, MenuItem},
    tray::{MouseButton, MouseButtonState, TrayIcon, TrayIconBuilder, TrayIconEvent},
    window::{Effect, EffectsBuilder},
    AppHandle, Manager, WebviewWindow,
};

/// The first Windows 11 that blurs the desktop behind a window by itself.
const GLASS: u32 = 22621;

/// Whether the desktop shows softly through the window. Before Windows 11 it stays solid.
pub fn glass() -> bool {
    windows_version::OsVersion::current().build >= GLASS
}

pub fn dress(window: &WebviewWindow) -> tauri::Result<()> {
    if glass() {
        window.set_effects(EffectsBuilder::new().effect(Effect::Acrylic).build())?;
    }
    Ok(())
}

/// Brings the window back, wherever it went.
pub fn show(app: &AppHandle) {
    if let Some(window) = app.get_webview_window("main") {
        let _ = window.show();
        let _ = window.unminimize();
        let _ = window.set_focus();
    }
}

/// The icon by the clock. It shows only while closing the window leaves the app running.
pub fn tray(app: &AppHandle) -> tauri::Result<TrayIcon> {
    let open = MenuItem::with_id(app, "open", "Open Finance Hub", true, None::<&str>)?;
    let quit = MenuItem::with_id(app, "quit", "Quit", true, None::<&str>)?;
    let mut tray = TrayIconBuilder::with_id("main")
        .tooltip("Finance Hub")
        .menu(&Menu::with_items(app, &[&open, &quit])?)
        .show_menu_on_left_click(false)
        .on_menu_event(|app, event| match event.id.as_ref() {
            "open" => show(app),
            "quit" => app.exit(0),
            _ => {}
        })
        .on_tray_icon_event(|tray, event| {
            if let TrayIconEvent::Click { button: MouseButton::Left, button_state: MouseButtonState::Up, .. } = event {
                show(tray.app_handle());
            }
        });
    if let Some(icon) = app.default_window_icon() {
        tray = tray.icon(icon.clone());
    }
    let tray = tray.build(app)?;
    tray.set_visible(false)?;
    Ok(tray)
}
