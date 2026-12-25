// Lifts the open sheet above a phone's keyboard, which otherwise slides over the page.

const view = window.visualViewport;
const root = document.documentElement;

function fit() {
  // Pinching to zoom shrinks the view too, and that isn't a keyboard.
  const covered = view.scale > 1.01 ? 0 : window.innerHeight - view.height;
  const open = covered > 80;
  root.style.setProperty("--keyboard", open ? `${Math.round(covered)}px` : "0px");
  if (!open) return;
  window.scrollTo(0, 0); // undoes the push iOS gives the page to show the field
  document.activeElement?.scrollIntoView?.({ block: "nearest" });
}

export function followKeyboard() {
  view?.addEventListener("resize", fit);
}
