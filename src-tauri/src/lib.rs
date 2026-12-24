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
    std::fs::write(std::path::Path::new(&std::env::var("HOME").unwrap()).join("Documents/page.txt"), format!("PROBE page {query}\n")).unwrap();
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
                    use std::{fmt::Write, time::Duration};
                    let mut out = String::new();
                    let base = data_dir(&app).unwrap();
                    let dir = base.join("probe");
                    let _ = writeln!(out, "PROBE save {:?}", vault::save(&dir, &vault::SystemKeychain, "hello"));
                    let _ = writeln!(out, "PROBE load {:?}", vault::load(&dir, &vault::SystemKeychain));
                    let _ = writeln!(out, "PROBE price {:?}", market::quote("BHP.AX", market::Range::Day).map(|q| serde_json::to_string(&q).unwrap().len()));
                    let _ = writeln!(out, "PROBE plan {:?}", notify::plan(&[]));
                    let _ = std::fs::create_dir_all(&base);
                    std::fs::write(base.join("probe.txt"), &out).unwrap();
                    let w = app.get_webview_window("main").unwrap();
                    std::thread::sleep(Duration::from_secs(8));
                    let _ = w.eval(PROBE_SEED);
                    std::thread::sleep(Duration::from_secs(8));
                    let _ = w.eval(PROBE_LOOK);
                    std::thread::sleep(Duration::from_secs(14));
                    let _ = w.eval("document.querySelector('.cell-head').click(); setTimeout(() => document.querySelector('.item').click(), 700)");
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

#[cfg(mobile)]
const PROBE_SEED: &str = r#"
localStorage.setItem('guide-seen-2', '1');
const at = Math.floor(Date.now() / 1000), day = (n) => new Date(Date.now() + n * 864e5).toISOString().slice(0, 10);
window.__TAURI__.core.invoke('save', { data: JSON.stringify({ version: 2, hidden: false, theme: null, alerts: { moves: false, deposits: false, savings: false }, told: {},
holdings: [{ id: 'a', kind: 'share', name: 'BHP Group', symbol: 'BHP.AX', currency: 'AUD', price: 40, previous: 40, at, fx: 1, units: 40, cost: 160000, trades: [{ id: 'a0', made: 1, date: null, units: 40, cost: 160000 }] }],
savings: [{ id: 's', bank: 'Example Bank', account: 'Saver', rate: 4.5, amount: 250000, day: day(-3), topUp: null }],
deposits: [{ id: 'd', bank: 'Example Bank', amount: 500000, rate: 4.6, start: day(-60), end: day(120) }] }) }).then(() => location.reload(), (e) => { document.title = String(e); window.__TAURI__.core.invoke('search', { query: 'save failed ' + e }); });
"#;
#[cfg(mobile)]
const PROBE_LOOK: &str = r#"
const box = document.createElement('i'); box.style.cssText = 'position:fixed;padding:env(safe-area-inset-top) env(safe-area-inset-right) env(safe-area-inset-bottom) env(safe-area-inset-left)'; document.body.append(box);
window.__TAURI__.core.invoke('search', { query: JSON.stringify([innerWidth, innerHeight, screen.height, document.body.offsetHeight, getComputedStyle(box).padding, navigator.userAgent, document.documentElement.className]) }); box.remove();
"#;
