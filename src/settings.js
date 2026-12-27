// Settings: which notifications you get, the guide, and updates.

import * as p from "./portfolio.js";
import * as store from "./store.js";
import { $, el, icons } from "./dom.js";
import { now, commit } from "./app.js";
import { showSheet, sheetError, earlierSheet } from "./sheets.js";
import { guide } from "./guide.js";
import { backupSheet, openBackup } from "./backup.js";
import { saveEverything, yearSheet } from "./files.js";
import { formatDay } from "./format.js";

const DENIED = "Notifications are off for Finance Hub. Turn them on in "
  + (store.onWindows ? "Windows Settings, under System, then Notifications" : "System Settings, under Notifications") + ", then try again.";

/** A Mac asks the first time. Resolves to whether notifications can be shown. */
export async function allowed() {
  try {
    if (await store.allowNotifications()) {
      document.querySelector(".sheet-error")?.remove();
      return true;
    }
    sheetError(DENIED);
  } catch (error) {
    sheetError(String(error));
  }
  return false;
}

const setAlert = (name, value) => (s) => ({ ...s, alerts: { ...s.alerts, [name]: value } });

function toggle(label, note, name, on = true, extra) {
  const id = `alert-${name}`;
  const input = el("input", { type: "checkbox", role: "switch", id, "aria-describedby": `${id}-note` });
  input.checked = Boolean(now().alerts[name]);
  input.addEventListener("change", async () => {
    const wanted = input.checked;
    const saved = (!wanted || (await allowed())) && (await commit(setAlert(name, wanted ? (typeof on === "function" ? on() : on) : false)));
    if (!saved) input.checked = !wanted;
  });
  return el("div", { class: "toggle" },
    el("div", {}, el("label", { for: id }, label), el("p", { class: "note", id: `${id}-note` }, note), extra), input);
}

export function settingsSheet() {
  const size = el("select", { "aria-label": "How big a move" }, [3, 5, 10, 15].map((n) => el("option", { value: n }, `${n}% or more`)));
  size.value = String(now().alerts.moves || 5);
  size.addEventListener("change", () => now().alerts.moves && commit(setAlert("moves", Number(size.value))));

  const status = el("p", { class: "note", role: "status" });
  store.version().then((v) => { status.textContent = v ? `Version ${v}` : ""; }, () => {});
  const check = el("button", { class: "secondary", type: "button", onclick: async () => {
    status.textContent = "Checking…";
    const found = await lookForUpdate();
    if (found) updateSheet();
    else status.textContent = found === null ? "You have the latest version." : "Couldn’t check for updates. Try again when you’re online.";
  } }, "Check for updates");

  showSheet("Settings", null, [
    store.native ? el("section", { class: "toggles" },
      el("h3", {}, "Notifications"),
      toggle("Big price moves", "Something you own falls or jumps in a day.", "moves", () => Number(size.value),
        el("span", { class: "choice small" }, size, icons.chevron())),
      toggle("Term deposits ending", "A week before, and on the day.", "deposits"),
      toggle("Savings top-ups", "On the days you set for each account.", "savings"),
      toggle("Monthly check-in", "In the last week of each month, when it opens.", "checkIn"),
      toggle("Savings bonus rates", "Five days before the month ends, if you haven’t earned it.", "bonus"),
      el("p", { class: "note" }, store.onWindows
        ? "To watch prices, Finance Hub keeps running by the clock when you close its window. Quit it there and those alerts stop. The other reminders arrive at 9 am if the computer is on."
        : "To watch prices, Finance Hub keeps running when you close its window. Quit it and those alerts stop. The other reminders still arrive.")) : null,
    store.canSave ? el("section", { class: "backup" },
      el("h3", {}, "Backup"),
      el("p", { class: "note" }, now().backedUp ? `Last backed up ${formatDay(now().backedUp)}.` : "If this computer is lost, a backup is the only way to get your numbers back."),
      el("div", { class: "pair" },
        el("button", { class: "secondary", type: "button", onclick: backupSheet }, "Back up"),
        el("button", { class: "secondary", type: "button", onclick: () => openBackup() }, "Open a backup"))) : null,
    store.canSave ? el("section", { class: "backup" },
      el("h3", {}, "Records"),
      el("p", { class: "note" }, "See a financial year’s sales, dividends and interest, or save everything as a spreadsheet."),
      el("div", { class: "pair" },
        el("button", { class: "secondary", type: "button", onclick: () => yearSheet() }, "Financial year"),
        el("button", { class: "secondary", type: "button", onclick: saveEverything }, "Save spreadsheet")),
      el("button", { class: "secondary", type: "button", onclick: earlierSheet }, "Add earlier totals")) : null,
    el("div", { class: "rows" },
      el("button", { class: "secondary", type: "button", onclick: () => guide() }, "How to use Finance Hub"),
      store.native ? check : null),
    status,
  ].filter(Boolean));
}

/* Updates */

let newer = null;
/** The newer version, null when this is the latest, or undefined when there's no answer. */
export async function lookForUpdate() {
  try {
    newer = await store.checkForUpdate();
  } catch {
    return undefined;
  }
  $("update").hidden = !newer;
  return newer;
}

export function updateSheet() {
  const button = el("button", { class: "primary wide", type: "button", onclick: async () => {
    button.disabled = true;
    button.textContent = "Updating…";
    try {
      await store.installUpdate(); // restarts the app, so there's nothing to do after it
    } catch (error) {
      button.disabled = false;
      button.textContent = "Try again";
      sheetError(error === "move first"
        ? "Finance Hub is open from its download. Quit it, drag it to your Applications folder, open it from there and update again."
        : "The update didn’t install. Finance Hub is still as it was.");
    }
  } }, "Update and restart");
  showSheet("An update is ready", `Version ${newer}`, [
    el("p", { class: "said" }, "Your numbers stay on this computer and will be here when it opens again."
      + (store.onMac ? " Your Mac may ask for your password so the new version can read them." : "")),
    button,
  ]);
}
