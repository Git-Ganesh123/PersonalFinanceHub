// Talks to the Rust side, which encrypts the portfolio and saves it on this device.
// Opened in a plain browser there is no Rust side, so nothing is kept.

const invoke = window.__TAURI__?.core.invoke;

// An iPad calls itself a Mac, but only the iPad has a touch screen.
const touch = navigator.maxTouchPoints > 0;
const mac = navigator.userAgent.includes("Macintosh");
export const onMac = Boolean(invoke) && mac && !touch;
export const onWindows = Boolean(invoke) && navigator.userAgent.includes("Windows");
export const onPhone = Boolean(invoke) && (/iPhone|iPad/.test(navigator.userAgent) || (mac && touch));
/** False in a plain browser, where nothing is kept. */
export const canSave = Boolean(invoke);
/** On a computer, where the app can stay open and update itself. */
export const native = onMac || onWindows;
/** Whether the device can show reminders. */
export const canRemind = native || onPhone;
export const DEVICE = onPhone ? "device" : "computer";
/** Resolves to whether the desktop shows softly through the window, as on a Mac and Windows 11. Elsewhere it's solid. */
export const seeThrough = onWindows ? invoke("glass") : Promise.resolve(onMac);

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

/* Backups. The file is locked with a password on the Rust side, and saved wherever you choose. */

/** Resolves to false when choosing where to save was cancelled. */
export const saveBackup = (data, password, name) => invoke("backup_save", { data, password, name });
export const openBackup = (file, password) => invoke("backup_open", { file, password });
/** Moves a saved file that won't open out of the way. It isn't deleted. */
export const setAside = () => invoke("set_aside");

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
