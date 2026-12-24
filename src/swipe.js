// Drag a sheet down by its top to close it, on a touch screen.

import { calm } from "./dom.js";

const EASE = "cubic-bezier(0.32, 0.72, 0, 1)";
const FLICK = 0.5; // pixels a millisecond, fast enough to close from any distance

export function swipeToClose(sheet, handle) {
  let drag = null; // { id, from, y, speed, at }
  let motion = null; // the slide after letting go

  const place = (y) => { sheet.style.transform = `translateY(${y}px)`; };

  /** Slides on from where the finger left it. It can be caught again on the way. */
  function slide(from, to, duration, then) {
    sheet.style.transform = "";
    motion = sheet.animate([{ transform: `translateY(${from}px)` }, { transform: `translateY(${to}px)` }],
      { duration: calm() ? 0 : duration, easing: EASE, fill: "forwards" });
    motion.onfinish = () => {
      then?.();
      stop();
    };
  }
  function stop() {
    motion?.cancel();
    motion = null;
    sheet.classList.remove("held", "leaving");
  }

  sheet.addEventListener("pointerdown", (event) => {
    if (event.pointerType !== "touch" || drag || !event.target.closest(handle) || event.target.closest("button")) return;
    const y = new DOMMatrix(getComputedStyle(sheet).transform).m42;
    stop();
    sheet.classList.add("held");
    place(y);
    drag = { id: event.pointerId, from: event.clientY - y, y, speed: 0, at: event.timeStamp };
    sheet.setPointerCapture(event.pointerId);
  });

  sheet.addEventListener("pointermove", (event) => {
    if (event.pointerId !== drag?.id) return;
    const raw = event.clientY - drag.from;
    const y = raw < 0 ? raw * 0.15 : raw; // pulling up only stretches a little
    const time = event.timeStamp - drag.at;
    if (time > 0) drag.speed = 0.6 * ((y - drag.y) / time) + 0.4 * drag.speed;
    Object.assign(drag, { y, at: event.timeStamp });
    place(y);
  });

  function release(event) {
    if (event.pointerId !== drag?.id) return;
    const { y, at } = drag;
    // A finger that stopped before lifting isn't flicking.
    const speed = event.timeStamp - at > 80 ? 0 : drag.speed;
    drag = null;
    const height = sheet.offsetHeight + 16;
    const closing = event.type === "pointerup" && y > 0 && speed > -0.1 && (speed > FLICK || y > height * 0.4);
    if (!closing) return slide(y, 0, 300);
    sheet.classList.add("leaving");
    slide(y, height, Math.min(300, Math.max(140, (height - y) / Math.max(speed, 0.1))), () => {
      sheet.classList.add("instant"); // it's already off the screen, so it shouldn't fade out too
      sheet.close();
    });
  }
  sheet.addEventListener("pointerup", release);
  sheet.addEventListener("pointercancel", release);
  // Closed some other way part-way through.
  sheet.addEventListener("close", () => {
    drag = null;
    sheet.style.transform = "";
    stop();
  });
}
