// Talks to the Rust side, which encrypts the portfolio and saves it on this computer.
// Opened in a plain browser there is no Rust side, so nothing is kept.

const invoke = window.__TAURI__?.core.invoke;

export async function load() {
  const text = invoke ? await invoke("load") : null;
  return text ? JSON.parse(text) : null;
}

export async function save(state) {
  if (invoke) await invoke("save", { data: JSON.stringify(state) });
}
