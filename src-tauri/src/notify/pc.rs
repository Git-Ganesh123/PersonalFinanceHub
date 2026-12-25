//! Notifications on Windows. Reminders are handed to Windows with their dates,
//! so it shows them even while the app is closed. Nothing goes online.
//!
//! Windows hands a click back through COM: it calls the running app, or starts
//! the app first if it's closed. Both need a few entries in the registry, under
//! the signed-in user only. The uninstaller removes them (`installer.nsh`).

use super::{Answer, Reminder, ANSWERS, KINDS};
use std::{os::windows::ffi::OsStrExt, path::Path, sync::mpsc, sync::OnceLock};
use windows::{
    core::{implement, w, Interface, Ref, BOOL, GUID, HSTRING, PCWSTR},
    Data::Xml::Dom::XmlDocument,
    Foundation::DateTime,
    Win32::{
        Foundation::{CLASS_E_NOAGGREGATION, FILETIME, SYSTEMTIME},
        System::{
            Com::{
                CoInitializeEx, CoRegisterClassObject, IClassFactory, IClassFactory_Impl, CLSCTX_LOCAL_SERVER, COINIT_MULTITHREADED,
                REGCLS_MULTIPLEUSE,
            },
            Registry::{RegSetKeyValueW, HKEY_CURRENT_USER, REG_SZ},
            Time::{SystemTimeToFileTime, TzSpecificLocalTimeToSystemTimeEx},
        },
        UI::Notifications::{INotificationActivationCallback, INotificationActivationCallback_Impl, NOTIFICATION_USER_INPUT_DATA},
    },
    UI::Notifications::{NotificationSetting, ScheduledToastNotification, ToastNotification, ToastNotificationManager, ToastNotifier},
};

/// The name Windows knows the notifications by. Also in `installer.nsh`.
const APP: &str = "io.github.git-ganesh123.personalfinancehub.reminders";
/// The class Windows calls with an answer. Also in `installer.nsh`.
const CLASS: GUID = GUID::from_u128(0x6f0d6c5e_3b0a_4b57_9d0e_5a1c7f24b8d3);
/// Given to the app when Windows starts it to hand over an answer.
const FOR_ANSWER: &str = "--answer";

type Told = Box<dyn Fn(bool) + Send + Sync>;
static TOLD: OnceLock<Told> = OnceLock::new();

/// Whether Windows started the app because a notification was clicked.
pub fn started_for_answer() -> bool {
    std::env::args().any(|a| a == FOR_ANSWER)
}

/// Tells Windows who to call with answers, and runs `tell` whenever one arrives,
/// with whether the window should come forward. `dir` is where the icon is kept.
pub fn start(dir: &Path, tell: impl Fn(bool) + Send + Sync + 'static) -> Result<(), String> {
    let _ = TOLD.set(Box::new(tell));
    register(dir)?;
    let (ready, answer) = mpsc::channel();
    // This thread keeps COM open for as long as the app runs. The calls arrive on COM's own threads.
    std::thread::spawn(move || {
        // SAFETY: a new thread, so nothing else has set COM up on it. It's never closed.
        let listening = unsafe {
            CoInitializeEx(None, COINIT_MULTITHREADED)
                .ok()
                .and_then(|()| CoRegisterClassObject(&CLASS, &IClassFactory::from(Factory), CLSCTX_LOCAL_SERVER, REGCLS_MULTIPLEUSE))
        };
        let failed = listening.is_err();
        let _ = ready.send(listening.map(|_| ()).map_err(text));
        while !failed {
            std::thread::park();
        }
    });
    answer.recv().map_err(|e| e.to_string())?
}

#[implement(IClassFactory)]
struct Factory;

impl IClassFactory_Impl for Factory_Impl {
    fn CreateInstance(&self, outer: Ref<windows::core::IUnknown>, iid: *const GUID, object: *mut *mut core::ffi::c_void) -> windows::core::Result<()> {
        if !outer.is_null() {
            return Err(CLASS_E_NOAGGREGATION.into());
        }
        // SAFETY: COM passes valid pointers here.
        unsafe { INotificationActivationCallback::from(Listener).query(iid, object).ok() }
    }

    fn LockServer(&self, _: BOOL) -> windows::core::Result<()> {
        Ok(())
    }
}

#[implement(INotificationActivationCallback)]
struct Listener;

impl INotificationActivationCallback_Impl for Listener_Impl {
    fn Activate(&self, _app: &PCWSTR, chosen: &PCWSTR, _: *const NOTIFICATION_USER_INPUT_DATA, _: u32) -> windows::core::Result<()> {
        // SAFETY: Windows passes the text this file put in the notification, or null.
        let chosen = if chosen.is_null() { String::new() } else { unsafe { chosen.to_string() }? };
        if let Some((answer, forward)) = read(&chosen) {
            if let Ok(mut answers) = ANSWERS.lock() {
                answers.push(answer);
            }
            if let Some(tell) = TOLD.get() {
                tell(forward);
            }
        }
        Ok(())
    }
}

/// Reads `action|id`, and whether that action brings the app forward.
fn read(chosen: &str) -> Option<(Answer, bool)> {
    let (action, id) = chosen.split_once('|')?;
    let forward = action == "open" || buttons(id.split(':').next()?).iter().any(|(name, _, forward)| *name == action && *forward);
    Some((Answer { id: id.into(), action: action.into() }, forward))
}

fn buttons(kind: &str) -> &'static [(&'static str, &'static str, bool)] {
    KINDS.iter().find(|(name, _)| *name == kind).map_or(&[], |(_, buttons)| buttons)
}

/// Writes the entries that give notifications their name, icon and answers.
fn register(dir: &Path) -> Result<(), String> {
    let icon = dir.join("icon.png");
    std::fs::create_dir_all(dir).map_err(|e| e.to_string())?;
    std::fs::write(&icon, include_bytes!("../../icons/128x128.png")).map_err(|e| e.to_string())?;

    let class = format!("{{{CLASS:?}}}");
    let app = format!(r"Software\Classes\AppUserModelId\{APP}");
    set(&app, w!("DisplayName"), "Finance Hub".as_ref())?;
    set(&app, w!("IconUri"), icon.as_os_str())?;
    set(&app, w!("CustomActivator"), class.as_ref())?;

    let mut command = std::ffi::OsString::from("\"");
    command.push(std::env::current_exe().map_err(|e| e.to_string())?);
    command.push(format!("\" {FOR_ANSWER}"));
    set(&format!(r"Software\Classes\CLSID\{class}\LocalServer32"), PCWSTR::null(), &command)
}

fn set(key: &str, name: PCWSTR, value: &std::ffi::OsStr) -> Result<(), String> {
    let wide: Vec<u16> = value.encode_wide().chain([0]).collect();
    // SAFETY: the size given is that of the text, with the zero at its end.
    unsafe {
        RegSetKeyValueW(HKEY_CURRENT_USER, &HSTRING::from(key), name, REG_SZ.0, Some(wide.as_ptr().cast()), (wide.len() * 2) as u32)
    }
    .ok()
    .map_err(text)
}

fn notifier() -> Result<ToastNotifier, String> {
    ToastNotificationManager::CreateToastNotifierWithId(&HSTRING::from(APP)).map_err(text)
}

/// Windows doesn't ask first. Notifications are on until they're turned off in its settings.
pub fn allow() -> Result<bool, String> {
    // There's no answer until the first notification, and then they're on.
    Ok(notifier()?.Setting().map_or(true, |s| s == NotificationSetting::Enabled))
}

pub fn plan(reminders: &[Reminder]) -> Result<(), String> {
    let notifier = notifier()?;
    for old in notifier.GetScheduledToastNotifications().map_err(text)? {
        notifier.RemoveFromSchedule(&old).map_err(text)?;
    }
    for r in reminders {
        let toast = moment(r)
            .and_then(|when| ScheduledToastNotification::CreateScheduledToastNotification(&content(&r.id, &r.kind, &r.title, &r.body)?, when))
            .map_err(text)?;
        toast.SetTag(&HSTRING::from(&r.id)).map_err(text)?;
        notifier.AddToSchedule(&toast).map_err(text)?;
    }
    Ok(())
}

pub fn now(id: &str, kind: &str, title: &str, body: &str) -> Result<(), String> {
    let toast = content(id, kind, title, body).and_then(|c| ToastNotification::CreateToastNotification(&c)).map_err(text)?;
    toast.SetTag(&HSTRING::from(id)).map_err(text)?;
    notifier()?.Show(&toast).map_err(text)
}

fn content(id: &str, kind: &str, title: &str, body: &str) -> windows::core::Result<XmlDocument> {
    let document = XmlDocument::new()?;
    document.LoadXml(&HSTRING::from(xml(id, kind, title, body)))?;
    Ok(document)
}

fn xml(id: &str, kind: &str, title: &str, body: &str) -> String {
    let (id, title, body) = (escape(id), escape(title), escape(body));
    let actions: String = buttons(kind)
        .iter()
        .map(|(name, label, _)| match *name {
            // Only closes the notification, so there's no need to start the app.
            "ok" => format!(r#"<action content="{label}" arguments="dismiss" activationType="system"/>"#),
            _ => format!(r#"<action content="{label}" arguments="{name}|{id}"/>"#),
        })
        .collect();
    format!(
        r#"<toast launch="open|{id}"><visual><binding template="ToastGeneric"><text>{title}</text><text>{body}</text></binding></visual><actions>{actions}</actions></toast>"#
    )
}

fn escape(text: &str) -> String {
    text.replace('&', "&amp;").replace('<', "&lt;").replace('>', "&gt;").replace('"', "&quot;")
}

/// A reminder's time where this computer is, as Windows counts it.
fn moment(r: &Reminder) -> windows::core::Result<DateTime> {
    let local = SYSTEMTIME { wYear: r.year as u16, wMonth: r.month as u16, wDay: r.day as u16, wHour: r.hour as u16, ..Default::default() };
    let (mut world, mut time) = (SYSTEMTIME::default(), FILETIME::default());
    // SAFETY: plain values that outlive both calls.
    unsafe {
        TzSpecificLocalTimeToSystemTimeEx(None, &local, &mut world)?;
        SystemTimeToFileTime(&world, &mut time)?;
    }
    Ok(DateTime { UniversalTime: (i64::from(time.dwHighDateTime) << 32) | i64::from(time.dwLowDateTime) })
}

fn text(error: windows::core::Error) -> String {
    error.to_string()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn reads_answers_and_knows_which_come_forward() {
        let forward = |chosen| read(chosen).map(|(answer, forward)| (answer.action, answer.id, forward));
        assert_eq!(forward("yes|topup:a1:2030-01-02"), Some(("yes".into(), "topup:a1:2030-01-02".into(), false)));
        assert!(forward("yes|topup-open:a1:2030-01-02").unwrap().2);
        assert!(forward("open|deposit:a1:2030-01-02").unwrap().2);
        assert_eq!(forward(""), None);
    }

    #[test]
    fn windows_accepts_every_kind_of_notification() {
        for (kind, _) in KINDS {
            content("topup:<1>:2030-01-02", kind, "Example & \"Sons\"", "Did you put $20 into <this>?").unwrap();
        }
    }

    #[test]
    fn times_are_local() {
        let at = |hour| moment(&Reminder { id: String::new(), kind: String::new(), title: String::new(), body: String::new(), year: 2030, month: 1, day: 2, hour }).unwrap();
        assert_eq!(at(10).UniversalTime - at(9).UniversalTime, 36_000_000_000);
    }
}
