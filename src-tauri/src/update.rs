//! Asks GitHub whether there's a newer Finance Hub, and installs it when told to.
//!
//! The request is for one public file and says nothing about you or what you
//! hold. A download is installed only if it was signed with this app's own key.

use tauri::AppHandle;
use tauri_plugin_updater::UpdaterExt;

/// The newer version, or nothing when this is the latest.
pub async fn check(app: &AppHandle) -> Result<Option<String>, String> {
    let update = app.updater().map_err(text)?.check().await.map_err(text)?;
    Ok(update.map(|u| u.version))
}

/// Downloads and installs the newer version, then starts it.
pub async fn install(app: &AppHandle) -> Result<(), String> {
    let update = app.updater().map_err(text)?.check().await.map_err(text)?;
    if let Some(update) = update {
        update.download_and_install(|_, _| {}, || {}).await.map_err(text)?;
        app.restart();
    }
    Ok(())
}

fn text(error: tauri_plugin_updater::Error) -> String {
    error.to_string()
}
