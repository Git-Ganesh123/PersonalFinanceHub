// Prevents an extra console window on Windows in release builds.
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod market;
mod vault;

use std::sync::Mutex;
use tauri::{AppHandle, Manager, State};

/// Serialises access to the file, so two quick saves can't interleave.
struct Lock(Mutex<()>);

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
fn close(symbol: String, until: i64) -> Result<market::Close, String> {
    market::close(&symbol, until)
}

#[tauri::command(async)]
fn search(query: String) -> Result<Vec<market::Match>, String> {
    market::search(&query)
}

fn main() {
    tauri::Builder::default()
        .manage(Lock(Mutex::new(())))
        .invoke_handler(tauri::generate_handler![load, save, quote, close, search])
        .run(tauri::generate_context!())
        .expect("could not start Finance Hub");
}
