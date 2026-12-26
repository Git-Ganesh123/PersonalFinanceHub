// Prevents an extra console window on Windows in release builds.
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod market;
mod notify;
#[cfg(windows)]
mod pc;
mod update;
mod vault;

use std::sync::{
    atomic::{AtomicBool, Ordering},
    Mutex,
};
#[cfg(target_os = "macos")]
use tauri::RunEvent;
use tauri::{AppHandle, Manager, State, WindowEvent};
use tauri_plugin_dialog::DialogExt;

/// Serialises access to the file, so two quick saves can't interleave.
struct Lock(Mutex<()>);

/// Whether closing the window leaves the app running, so it can watch prices.
struct StayOpen(AtomicBool);

fn data_dir(app: &AppHandle) -> Result<std::path::PathBuf, String> {
    app.path().app_data_dir().map_err(|e| e.to_string())
}

#[tauri::command(async)]
fn load(app: AppHandle, lock: State<Lock>) -> Result<Option<String>, String> {
    let _guard = lock.0.lock().map_err(|e| e.to_string())?;
    vault::load(&data_dir(&app)?, &vault::SystemKeychain)
}

#[tauri::command(async)]
fn save(app: AppHandle, lock: State<Lock>, data: String) -> Result<(), String> {
    let _guard = lock.0.lock().map_err(|e| e.to_string())?;
    vault::save(&data_dir(&app)?, &vault::SystemKeychain, &data)
}

#[tauri::command(async)]
fn quote(symbol: String, range: market::Range) -> Result<market::Quote, String> {
    market::quote(&symbol, range)
}

#[tauri::command(async)]
fn since(symbol: String, from: i64) -> Result<market::Quote, String> {
    market::since(&symbol, from)
}

#[tauri::command(async)]
fn close(symbol: String, until: i64) -> Result<market::Close, String> {
    market::close(&symbol, until)
}

#[tauri::command(async)]
fn events(symbol: String) -> Result<market::Events, String> {
    market::events(&symbol)
}

/// Asks where to put a backup and writes it there. False when that was cancelled.
#[tauri::command(async)]
fn backup_save(window: tauri::WebviewWindow, data: String, password: String, name: String) -> Result<bool, String> {
    write_chosen(&window, name, &vault::seal_backup(&password, &data)?)
}

/// The same for a spreadsheet, which isn't locked so that other programs can open it.
#[tauri::command(async)]
fn sheet_save(window: tauri::WebviewWindow, data: String, name: String) -> Result<bool, String> {
    write_chosen(&window, name, data.as_bytes())
}

fn write_chosen(window: &tauri::WebviewWindow, name: String, bytes: &[u8]) -> Result<bool, String> {
    let Some(chosen) = window.dialog().file().set_parent(window).set_file_name(name).blocking_save_file() else { return Ok(false) };
    let path = chosen.into_path().map_err(|e| e.to_string())?;
    std::fs::write(path, bytes).map_err(|e| e.to_string())?;
    Ok(true)
}

#[tauri::command(async)]
fn backup_open(file: Vec<u8>, password: String) -> Result<String, String> {
    vault::open_backup(&password, &file)
}

/// Makes room for a backup when the saved file can't be opened.
#[tauri::command(async)]
fn set_aside(app: AppHandle, lock: State<Lock>) -> Result<(), String> {
    let _guard = lock.0.lock().map_err(|e| e.to_string())?;
    vault::set_aside(&data_dir(&app)?)
}

#[tauri::command(async)]
fn search(query: String) -> Result<Vec<market::Match>, String> {
    market::search(&query)
}

/// Asks to show notifications. Resolves to whether they are.
#[tauri::command(async)]
fn notify_allow() -> Result<bool, String> {
    notify::allow()
}

/// Replaces every reminder waiting to be shown.
#[tauri::command(async)]
fn notify_plan(reminders: Vec<notify::Reminder>) -> Result<(), String> {
    notify::plan(&reminders)
}

#[tauri::command(async)]
fn notify_now(id: String, kind: String, title: String, body: String) -> Result<(), String> {
    notify::now(&id, &kind, &title, &body)
}

#[tauri::command]
fn notify_answers() -> Vec<notify::Answer> {
    notify::answers()
}

#[tauri::command]
fn stay_open(app: AppHandle, state: State<StayOpen>, on: bool) {
    state.0.store(on, Ordering::Relaxed);
    #[cfg(windows)]
    if let Some(tray) = app.tray_by_id("main") {
        let _ = tray.set_visible(on);
    }
    #[cfg(not(windows))]
    let _ = app;
}

/// Whether the desktop shows softly through the window.
#[tauri::command]
fn glass() -> bool {
    #[cfg(windows)]
    return pc::glass();
    #[cfg(not(windows))]
    cfg!(target_os = "macos")
}

#[tauri::command]
async fn update_check(app: AppHandle) -> Result<Option<String>, String> {
    update::check(&app).await
}

#[tauri::command]
async fn update_install(app: AppHandle) -> Result<(), String> {
    update::install(&app).await
}

fn main() {
    #[cfg(not(windows))]
    notify::start();
    let builder = tauri::Builder::default();
    // Opening the app again brings back the copy that's already running.
    #[cfg(windows)]
    let builder = builder.plugin(tauri_plugin_single_instance::init(|app, _, _| pc::show(app)));
    builder
        .plugin(tauri_plugin_updater::Builder::new().build())
        .plugin(tauri_plugin_dialog::init())
        .manage(Lock(Mutex::new(())))
        .manage(StayOpen(AtomicBool::new(false)))
        .invoke_handler(tauri::generate_handler![
            load, save, quote, since, close, events, search, backup_save, backup_open, sheet_save, set_aside, notify_allow, notify_plan, notify_now, notify_answers, stay_open, glass, update_check, update_install
        ])
        .setup(|app| {
            let app = app.handle().clone();
            #[cfg(windows)]
            {
                pc::tray(&app)?;
                if let Some(window) = app.get_webview_window("main") {
                    pc::dress(&window)?;
                    // An answer that needs nothing more shouldn't cover what you're doing.
                    if notify::started_for_answer() {
                        let _ = window.minimize();
                    }
                }
            }
            let handle = app.clone();
            let answered = move |forward| {
                let Some(window) = handle.get_webview_window("main") else { return };
                if forward {
                    #[cfg(windows)]
                    let _ = window.unminimize();
                    let _ = window.show();
                    let _ = window.set_focus();
                }
                let _ = window.eval("window.dispatchEvent(new Event('answer'))");
            };
            #[cfg(windows)]
            if let Err(error) = notify::start(&data_dir(&app)?, answered) {
                eprintln!("Notifications can't be answered: {error}");
            }
            #[cfg(not(windows))]
            notify::on_answer(answered);
            Ok(())
        })
        .on_window_event(|window, event| {
            if let WindowEvent::CloseRequested { api, .. } = event {
                // The Dock icon brings it back on a Mac, and the icon by the clock on Windows.
                if cfg!(any(target_os = "macos", windows)) && window.state::<StayOpen>().0.load(Ordering::Relaxed) {
                    api.prevent_close();
                    let _ = window.hide();
                }
            }
        })
        .build(tauri::generate_context!())
        .expect("could not start Finance Hub")
        .run(|_app, _event| {
            #[cfg(target_os = "macos")]
            if let RunEvent::Reopen { .. } = _event {
                if let Some(window) = _app.get_webview_window("main") {
                    let _ = window.show();
                    let _ = window.set_focus();
                }
            }
        });
}
