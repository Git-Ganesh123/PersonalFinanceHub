// Backups: one file with everything in it, locked with a password you choose.

import * as p from "./portfolio.js";
import * as store from "./store.js";
import { el } from "./dom.js";
import { field, readAll, form } from "./fields.js";
import { formatDay } from "./format.js";
import { now, commit, finish } from "./app.js";
import { showSheet, sheetError } from "./sheets.js";

const SHORTEST = 8;
const secret = { type: "password", autocomplete: "new-password" };
const submit = (label) => el("button", { class: "primary wide", type: "submit" }, label);

/** Runs slow work with the button saying so. */
async function busy(node, label, work) {
  const button = node.querySelector("[type=submit]");
  const before = button.textContent;
  button.disabled = true;
  button.textContent = label;
  try {
    return await work();
  } finally {
    button.disabled = false;
    button.textContent = before;
  }
}

export function backupSheet() {
  const password = field("Password", (value) => {
    if (value.length < SHORTEST) throw `Use ${SHORTEST} characters or more.`;
    return value;
  }, secret);
  const again = field("Password again", (value) => {
    if (value !== password.input.value) throw "The two passwords don’t match.";
    return value;
  }, secret);
  const node = form(async () => {
    const values = readAll(password, again);
    if (!values) return;
    const day = p.toDay();
    try {
      const saved = await busy(node, "Saving…", () =>
        store.saveBackup(JSON.stringify({ day, state: now() }), values[0], `Finance Hub ${day}.financehub`));
      if (saved) await finish((s) => ({ ...s, backedUp: day }), "Backup saved");
    } catch (error) {
      sheetError(`The backup didn’t save. ${error}`);
    }
  }, password.node, again.node, submit("Choose where to save"));
  showSheet("Back up", null, [
    el("p", { class: "said" }, "Keep the password somewhere safe. Nobody can open the backup without it, and it can’t be reset."),
    node,
  ], { focus: password.input });
}

/** Everything in a backup, ready to use. Throws for a file that isn't one. */
function unpack(text) {
  const { day, state } = JSON.parse(text);
  if (![state?.holdings, state?.savings, state?.deposits].every(Array.isArray)) throw "There’s nothing to open in that file.";
  return { day, state: p.upgrade(state) };
}

/** Asks for a file, then its password. `done` runs once it's open, instead of the usual message. */
export function openBackup({ stuck = false, done } = {}) {
  // An iPhone doesn't know this kind of file, and would grey it out.
  const picker = el("input", { type: "file", accept: store.onPhone ? "" : ".financehub", onchange: async () => {
    const [file] = picker.files;
    if (!file) return;
    const bytes = file.size < 50_000_000 ? [...new Uint8Array(await file.arrayBuffer())] : [];
    passwordSheet(file.name, bytes, stuck, done);
  } });
  picker.click();
}

function passwordSheet(name, bytes, stuck, done) {
  const password = field("Password", (value) => {
    if (!value) throw "Enter the backup’s password.";
    return value;
  }, { ...secret, autocomplete: "off" });
  const node = form(async () => {
    const values = readAll(password);
    if (!values) return;
    try {
      const { day, state } = await busy(node, "Opening…", async () => unpack(await store.openBackup(bytes, values[0])));
      const before = now();
      // How the app looks and which reminders are on belong to this device.
      const { hidden, theme, alerts } = before;
      const next = { ...state, backedUp: day, ...(stuck ? { alerts: p.EMPTY.alerts } : { hidden, theme, alerts }) };
      if (stuck) await store.setAside();
      await finish(() => next, stuck ? null : `Backup from ${formatDay(day)} opened`, () => before);
      done?.();
    } catch (error) {
      sheetError(typeof error === "string" ? error : "That file couldn’t be opened.");
    }
  }, password.node, submit("Open backup"));
  const empty = !p.KINDS.some(({ id }) => p.itemsOf(now(), id).length);
  showSheet("Open a backup", name, [
    stuck ? el("p", { class: "said" }, "The file that didn’t open is kept, and the backup takes its place.")
      : empty ? null : el("p", { class: "said" }, "It replaces everything in the app now."),
    node,
  ].filter(Boolean), { focus: password.input });
}
