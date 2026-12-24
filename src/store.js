// Talks to the Rust side, which encrypts the portfolio and saves it on this computer.
// Opened in a plain browser there is no Rust side, so nothing is kept.

const invoke = window.__TAURI__?.core.invoke;

/** On a Mac the desktop shows softly through the window. Elsewhere the window is solid. */
export const seeThrough = Boolean(invoke) && navigator.userAgent.includes("Macintosh");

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
