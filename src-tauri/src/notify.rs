//! Notifications. On a Mac, reminders are handed to macOS with their dates, so
//! it shows them on time even while the app is closed. Windows has its own way, in
//! `notify/pc.rs`. Nothing goes online.

use serde::{Deserialize, Serialize};
use std::sync::Mutex;

/// A notification for a set time, in the computer's own time zone.
#[derive(Deserialize)]
#[cfg_attr(not(any(target_os = "macos", windows)), allow(dead_code))]
pub struct Reminder {
    pub id: String,
    /// Which buttons it has: `topup`, `topup-open`, `deposit`, `bonus`, `checkin` or `move`.
    pub kind: String,
    pub title: String,
    pub body: String,
    pub year: isize,
    pub month: isize,
    pub day: isize,
    pub hour: isize,
}

/// What the person chose on a notification: a button, or `open` for a click on the notification itself.
#[derive(Serialize)]
#[cfg_attr(not(any(target_os = "macos", windows)), allow(dead_code))]
pub struct Answer {
    pub id: String,
    pub action: String,
}

/// The buttons for each kind of notification: its name, its label, and whether it brings the app forward.
#[cfg_attr(not(any(target_os = "macos", windows)), allow(dead_code))]
const KINDS: [(&str, &[(&str, &str, bool)]); 6] = [
    ("topup", &[("yes", "Yes", false), ("no", "No", false), ("skip", "Skip this one", false)]),
    ("topup-open", &[("yes", "Yes", true), ("no", "No", false), ("skip", "Skip this one", false)]),
    ("deposit", &[("open", "Show", true), ("ok", "OK", false)]),
    ("bonus", &[("yes", "Done", false), ("open", "Show", true)]),
    ("checkin", &[("open", "Start", true), ("ok", "Later", false)]),
    ("move", &[("open", "Show graph", true), ("ok", "OK", false)]),
];

/// Answers wait here until the page asks for them, which may be after a cold start.
static ANSWERS: Mutex<Vec<Answer>> = Mutex::new(Vec::new());

/// Takes the answers that haven't been dealt with yet.
pub fn answers() -> Vec<Answer> {
    ANSWERS.lock().map(|mut a| std::mem::take(&mut *a)).unwrap_or_default()
}

#[cfg(target_os = "macos")]
pub use mac::*;

#[cfg(windows)]
mod pc;
#[cfg(windows)]
pub use pc::*;

#[cfg(not(any(target_os = "macos", windows)))]
pub use other::*;

#[cfg(not(any(target_os = "macos", windows)))]
mod other {
    use super::Reminder;

    const NOT_HERE: &str = "Notifications work only on a Mac or Windows for now.";

    pub fn start() {}
    pub fn on_answer(_: impl Fn(bool) + Send + 'static) {}
    pub fn allow() -> Result<bool, String> {
        Err(NOT_HERE.into())
    }
    pub fn plan(_: &[Reminder]) -> Result<(), String> {
        Err(NOT_HERE.into())
    }
    pub fn now(_: &str, _: &str, _: &str, _: &str) -> Result<(), String> {
        Err(NOT_HERE.into())
    }
}

#[cfg(target_os = "macos")]
mod mac {
    use super::{Answer, Reminder, ANSWERS, KINDS};
    use block2::{DynBlock, RcBlock};
    use objc2::{
        define_class, msg_send,
        rc::Retained,
        runtime::{Bool, NSObject, NSObjectProtocol, ProtocolObject},
        AnyThread,
    };
    use objc2_foundation::{NSArray, NSBundle, NSCalendar, NSDateComponents, NSError, NSSet, NSString};
    use objc2_user_notifications::{
        UNAuthorizationOptions, UNCalendarNotificationTrigger, UNMutableNotificationContent, UNNotification,
        UNNotificationAction, UNNotificationActionOptions, UNNotificationCategory, UNNotificationCategoryOptions,
        UNNotificationPresentationOptions, UNNotificationRequest, UNNotificationResponse, UNNotificationSound, UNNotificationTrigger,
        UNUserNotificationCenter, UNUserNotificationCenterDelegate,
    };
    use std::{
        sync::{mpsc, Mutex},
        time::Duration,
    };

    type Told = Box<dyn Fn(bool) + Send>;
    static TOLD: Mutex<Option<Told>> = Mutex::new(None);

    define_class!(
        // SAFETY: NSObject has no subclassing rules, and this class has no fields or Drop.
        #[unsafe(super(NSObject))]
        #[name = "FinanceHubNotifications"]
        struct Delegate;

        unsafe impl NSObjectProtocol for Delegate {}

        unsafe impl UNUserNotificationCenterDelegate for Delegate {
            /// Shows notifications while the app is in front too.
            #[unsafe(method(userNotificationCenter:willPresentNotification:withCompletionHandler:))]
            fn will_present(
                &self,
                _center: &UNUserNotificationCenter,
                _notification: &UNNotification,
                done: &DynBlock<dyn Fn(UNNotificationPresentationOptions)>,
            ) {
                done.call((UNNotificationPresentationOptions::Banner
                    | UNNotificationPresentationOptions::List
                    | UNNotificationPresentationOptions::Sound,));
            }

            #[unsafe(method(userNotificationCenter:didReceiveNotificationResponse:withCompletionHandler:))]
            fn did_receive(
                &self,
                _center: &UNUserNotificationCenter,
                response: &UNNotificationResponse,
                done: &DynBlock<dyn Fn()>,
            ) {
                let id = response.notification().request().identifier().to_string();
                let name = response.actionIdentifier().to_string();
                let known = KINDS.iter().flat_map(|(_, buttons)| *buttons).any(|(button, ..)| *button == name);
                // Anything else is macOS's own name for a click on the notification.
                let action = if known { name } else { "open".to_string() };
                let forward = action == "open" || (action == "yes" && response.notification().request().content().categoryIdentifier().to_string() == "topup-open");
                if let Ok(mut answers) = ANSWERS.lock() {
                    answers.push(Answer { id, action });
                }
                if let Ok(told) = TOLD.lock() {
                    if let Some(tell) = &*told {
                        tell(forward);
                    }
                }
                done.call(());
            }
        }
    );

    /// macOS ends any program that asks for this outside an app bundle, as in development.
    fn center() -> Result<Retained<UNUserNotificationCenter>, String> {
        if NSBundle::mainBundle().bundleIdentifier().is_none() {
            return Err("Notifications work only in the installed app.".into());
        }
        Ok(UNUserNotificationCenter::currentNotificationCenter())
    }

    /// Runs whenever an answer arrives, with whether the window should come forward.
    pub fn on_answer(tell: impl Fn(bool) + Send + 'static) {
        if let Ok(mut told) = TOLD.lock() {
            *told = Some(Box::new(tell));
        }
    }

    fn categories() -> Retained<NSSet<UNNotificationCategory>> {
        let all: Vec<_> = KINDS
            .iter()
            .map(|(kind, buttons)| {
                let actions: Vec<_> = buttons
                    .iter()
                    .map(|(name, label, forward)| {
                        let options =
                            if *forward { UNNotificationActionOptions::Foreground } else { UNNotificationActionOptions::empty() };
                        UNNotificationAction::actionWithIdentifier_title_options(
                            &NSString::from_str(name),
                            &NSString::from_str(label),
                            options,
                        )
                    })
                    .collect();
                UNNotificationCategory::categoryWithIdentifier_actions_intentIdentifiers_options(
                    &NSString::from_str(kind),
                    &NSArray::from_retained_slice(&actions),
                    &NSArray::new(),
                    UNNotificationCategoryOptions::empty(),
                )
            })
            .collect();
        NSSet::from_retained_slice(&all)
    }

    /// Called before the app finishes launching, so an answer that started it isn't lost.
    pub fn start() {
        let Ok(center) = center() else { return };
        center.setNotificationCategories(&categories());
        // SAFETY: a plain init of an NSObject subclass.
        let delegate: Retained<Delegate> = unsafe { msg_send![Delegate::alloc(), init] };
        center.setDelegate(Some(ProtocolObject::from_ref(&*delegate)));
        // The center holds it weakly, and it's needed for as long as the app runs.
        std::mem::forget(delegate);
    }

    pub fn allow() -> Result<bool, String> {
        let (tell, answer) = mpsc::channel();
        let done = RcBlock::new(move |allowed: Bool, _: *mut NSError| {
            let _ = tell.send(allowed.as_bool());
        });
        center()?.requestAuthorizationWithOptions_completionHandler(
            UNAuthorizationOptions::Alert | UNAuthorizationOptions::Sound,
            &done,
        );
        // The first time, macOS waits for the person to answer.
        Ok(answer.recv_timeout(Duration::from_secs(120)).unwrap_or(false))
    }

    pub fn plan(reminders: &[Reminder]) -> Result<(), String> {
        let center = center()?;
        center.removeAllPendingNotificationRequests();
        for r in reminders {
            let when = NSDateComponents::new();
            when.setCalendar(Some(&NSCalendar::currentCalendar()));
            when.setYear(r.year);
            when.setMonth(r.month);
            when.setDay(r.day);
            when.setHour(r.hour);
            when.setMinute(0);
            let trigger = UNCalendarNotificationTrigger::triggerWithDateMatchingComponents_repeats(&when, false);
            add(&center, &r.id, &r.kind, &r.title, &r.body, Some(&trigger))?;
        }
        Ok(())
    }

    pub fn now(id: &str, kind: &str, title: &str, body: &str) -> Result<(), String> {
        add(&*center()?, id, kind, title, body, None)
    }

    /// Hands one notification to macOS and waits to hear that it was taken.
    fn add(
        center: &UNUserNotificationCenter,
        id: &str,
        kind: &str,
        title: &str,
        body: &str,
        trigger: Option<&UNNotificationTrigger>,
    ) -> Result<(), String> {
        let content = UNMutableNotificationContent::new();
        content.setTitle(&NSString::from_str(title));
        content.setBody(&NSString::from_str(body));
        content.setCategoryIdentifier(&NSString::from_str(kind));
        content.setSound(Some(&UNNotificationSound::defaultSound()));
        let request =
            UNNotificationRequest::requestWithIdentifier_content_trigger(&NSString::from_str(id), &content, trigger);
        let (tell, answer) = mpsc::channel();
        let done = RcBlock::new(move |error: *mut NSError| {
            // SAFETY: macOS passes null or an error that lives for this call.
            let _ = tell.send(unsafe { error.as_ref() }.map(|e| e.localizedDescription().to_string()));
        });
        center.addNotificationRequest_withCompletionHandler(&request, Some(&done));
        match answer.recv_timeout(Duration::from_secs(10)) {
            Ok(None) => Ok(()),
            Ok(Some(message)) => Err(message),
            Err(_) => Err("macOS didn’t answer.".into()),
        }
    }
}
