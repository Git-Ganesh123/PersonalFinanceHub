// Talks to the Rust side, which encrypts the portfolio and saves it on this device.
// Opened in a plain browser there is no Rust side, so nothing is kept.

const invoke = window.__TAURI__?.core.invoke;

// An iPad calls itself a Mac, but only the iPad has a touch screen.
const touch = navigator.maxTouchPoints > 0;
const mac = navigator.userAgent.includes("Macintosh");
export const onMac = Boolean(invoke) && mac && !touch;
export const onPhone = Boolean(invoke) && (/iPhone|iPad/.test(navigator.userAgent) || (mac && touch));
/** Whether the device can show reminders. */
export const canRemind = onMac || onPhone;
export const DEVICE = onPhone ? "device" : "computer";
/** On a Mac the desktop shows softly through the window. Elsewhere the window is solid. */
export const seeThrough = onMac;

/** Tells the window itself, so the glass behind the page turns light or dark with it. */
export function setWindowTheme(theme) {
  window.__TAURI__?.window?.getCurrentWindow().setTheme(theme).catch(() => {});
}

export async function load() {
  const text = invoke ? await invoke("load") : null;
  return text ? JSON.parse(text) : null;
}

export async function save(state) {
  if (invoke) await invoke("save", { data: JSON.stringify(state) });
}

/* Notifications and updates */

export const allowNotifications = () => invoke("notify_allow");
export const planReminders = (reminders) => invoke("notify_plan", { reminders });
export const notify = (notice) => invoke("notify_now", notice);
/** What was chosen on notifications since the last time this was asked: [{ id, action }]. */
export const takeAnswers = () => invoke("notify_answers");
/** Whether closing the window should leave the app running. */
export const stayOpen = (on) => invoke("stay_open", { on });

export const version = async () => window.__TAURI__?.app?.getVersion();
export const checkForUpdate = () => invoke("update_check");
export const installUpdate = () => invoke("update_install");
