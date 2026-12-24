//! Finance Hub. The computer and phone apps both start here.

mod market;
mod notify;
#[cfg(desktop)]
mod update;
mod vault;

use std::sync::{
    atomic::{AtomicBool, Ordering},
    Mutex,
};
#[cfg(target_os = "macos")]
use tauri::RunEvent;
#[cfg(desktop)]
use tauri::WindowEvent;
use tauri::{AppHandle, Manager, State};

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
fn search(query: String) -> Result<Vec<market::Match>, String> {
    println!("PROBE page {query}");
    market::search(&query)
}

/// Asks the device to allow notifications. Resolves to whether they are.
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
fn stay_open(state: State<StayOpen>, on: bool) {
    state.0.store(on, Ordering::Relaxed);
}

#[cfg(desktop)]
#[tauri::command]
async fn update_check(app: AppHandle) -> Result<Option<String>, String> {
    update::check(&app).await
}

#[cfg(desktop)]
#[tauri::command]
async fn update_install(app: AppHandle) -> Result<(), String> {
    update::install(&app).await
}

/// iOS shortens the page by the clock and the home bar, which leaves a blank strip at the bottom.
/// The page leaves room for both itself.
#[cfg(target_os = "ios")]
fn fill_screen(app: &AppHandle) {
    use objc2::{msg_send, runtime::AnyObject};
    const NEVER: isize = 2; // UIScrollViewContentInsetAdjustmentNever
    let Some(window) = app.get_webview_window("main") else { return };
    let _ = window.with_webview(|webview| unsafe {
        let webview = webview.inner().cast::<AnyObject>();
        let scroll: *mut AnyObject = msg_send![webview, scrollView];
        let _: () = msg_send![scroll, setContentInsetAdjustmentBehavior: NEVER];
    });
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    notify::start();
    let builder = tauri::Builder::default()
        .manage(Lock(Mutex::new(())))
        .manage(StayOpen(AtomicBool::new(false)))
        .invoke_handler(tauri::generate_handler![
            load,
            save,
            quote,
            since,
            close,
            search,
            notify_allow,
            notify_plan,
            notify_now,
            notify_answers,
            stay_open,
            #[cfg(desktop)]
            update_check,
            #[cfg(desktop)]
            update_install
        ])
        .setup(|app| {
            let app = app.handle().clone();
            #[cfg(target_os = "ios")]
            fill_screen(&app);
            #[cfg(mobile)]
            {
                let app = app.clone();
                std::thread::spawn(move || {
                    let dir = data_dir(&app).unwrap().join("probe");
                    println!("PROBE save {:?}", vault::save(&dir, &vault::SystemKeychain, "hello"));
                    println!("PROBE load {:?}", vault::load(&dir, &vault::SystemKeychain));
                    println!("PROBE price {:?}", market::quote("BHP.AX", market::Range::Day).map(|q| serde_json::to_string(&q).unwrap().len()));
                    std::thread::sleep(std::time::Duration::from_secs(8));
                    let w = app.get_webview_window("main").unwrap();
                    let _ = w.eval("document.title = JSON.stringify([innerWidth, innerHeight, getComputedStyle(document.querySelector('.bar')).paddingTop, navigator.userAgent, document.documentElement.className]); window.__TAURI__.core.invoke('search', { query: document.title }); ");
                    println!("PROBE plan {:?}", notify::plan(&[]));
                });
            }
            notify::on_answer(move |_forward| {
                let Some(window) = app.get_webview_window("main") else { return };
                // A phone brings the app forward by itself.
                #[cfg(desktop)]
                if _forward {
                    let _ = window.show();
                    let _ = window.set_focus();
                }
                let _ = window.eval("window.dispatchEvent(new Event('answer'))");
            });
            Ok(())
        });

    // A phone gets its updates from TestFlight or the App Store, and has no window to close.
    #[cfg(desktop)]
    let builder = builder.plugin(tauri_plugin_updater::Builder::new().build()).on_window_event(|window, event| {
        if let WindowEvent::CloseRequested { api, .. } = event {
            // The Dock icon brings it back, which only a Mac has.
            if cfg!(target_os = "macos") && window.state::<StayOpen>().0.load(Ordering::Relaxed) {
                api.prevent_close();
                let _ = window.hide();
            }
        }
    });

    builder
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
