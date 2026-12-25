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
    if on_disk_image(&std::env::current_exe().map_err(|e| e.to_string())?) {
        return Err(MOVE_FIRST.into());
    }
    let update = app.updater().map_err(text)?.check().await.map_err(text)?;
    if let Some(update) = update {
        update.download_and_install(|_, _| {}, || {}).await.map_err(text)?;
        app.restart();
    }
    Ok(())
}

/// What `install` answers when the app has to be moved first. The page looks for it.
const MOVE_FIRST: &str = "move first";

/// Whether the app was opened from its download, which macOS won't let it change.
/// macOS runs a freshly downloaded app from a hidden read-only place too.
fn on_disk_image(program: &std::path::Path) -> bool {
    program.starts_with("/Volumes") || program.iter().any(|part| part == "AppTranslocation")
}

fn text(error: tauri_plugin_updater::Error) -> String {
    error.to_string()
}

#[cfg(test)]
mod tests {
    use super::on_disk_image;
    use std::path::Path;

    #[test]
    fn knows_when_it_has_to_be_moved_first() {
        assert!(on_disk_image(Path::new("/Volumes/Finance Hub/Finance Hub.app/Contents/MacOS/finance-hub")));
        assert!(on_disk_image(Path::new("/private/var/folders/ab/T/AppTranslocation/1F/d/Finance Hub.app/Contents/MacOS/finance-hub")));
        assert!(!on_disk_image(Path::new("/Applications/Finance Hub.app/Contents/MacOS/finance-hub")));
    }
}
