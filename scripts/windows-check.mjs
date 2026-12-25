// The part of windows-check.ps1 that looks inside the open app. All numbers are made up, and amounts are in cents.
import assert from "node:assert/strict";
import { setTimeout as wait } from "node:timers/promises";

async function connect() {
  for (let i = 0; i < 60; i++, await wait(1000)) {
    const pages = await fetch("http://127.0.0.1:9222/json").then((r) => r.json()).catch(() => []);
    const page = pages.find((p) => p.type === "page" && p.url.includes("tauri.localhost"));
    if (!page) continue;
    const socket = new WebSocket(page.webSocketDebuggerUrl);
    await new Promise((open, fail) => { socket.onopen = open; socket.onerror = fail; });
    return socket;
  }
  throw new Error("The window didn't open");
}

const socket = await connect();
let count = 0;
/** Runs code in the app's page and returns what it resolves to. */
function run(code) {
  const id = ++count;
  return new Promise((done, fail) => {
    socket.addEventListener("message", function answer({ data }) {
      const { id: of, result } = JSON.parse(data);
      if (of !== id) return;
      socket.removeEventListener("message", answer);
      if (result.exceptionDetails) fail(new Error(result.exceptionDetails.exception?.description ?? result.exceptionDetails.exception?.value));
      else done(result.result.value);
    });
    socket.send(JSON.stringify({ id, method: "Runtime.evaluate", params: { expression: `(async () => { ${code} })()`, awaitPromise: true, returnByValue: true } }));
  });
}
const call = (command, args = {}) => run(`return window.__TAURI__.core.invoke(${JSON.stringify(command)}, ${JSON.stringify(args)})`);
const saved = async () => JSON.parse(await call("load"));
async function until(what, test) {
  for (let i = 0; i < 30; i++, await wait(500)) if (await test().catch(() => false)) return;
  throw new Error(`Never happened: ${what}`);
}
const amount = async (id) => (await saved()).savings.find((s) => s.id === id).amount;

const parts = {
  async first() {
    await until("the hub shows", () => run(`return !document.getElementById("hub").hidden`));
    console.log("Glass:", await call("glass"), "· Browser:", await run("return navigator.userAgent"));
    assert.equal(await call("load"), null);

    const day = await run(`return (await import("/portfolio.js")).toDay()`);
    const topUp = { every: "month", start: day, amount: 2000 };
    const state = await run(`return (await import("/portfolio.js")).EMPTY`);
    await call("save", { data: JSON.stringify({
      ...state,
      holdings: [{ id: "h1", kind: "share", symbol: "BHP.AX", name: "Example Energy", units: 10, price: 40, cost: 35000, currency: "AUD", fx: 1 }],
      savings: ["s1", "s2"].map((id, i) => ({ id, bank: "Example Bank", account: `Saver ${i + 1}`, amount: 100000, rate: 4, day, topUp })),
      deposits: [{ id: "d1", bank: "Example Bank", amount: 500000, rate: 4.5, start: day, end: "2030-01-02" }],
      alerts: { ...state.alerts, moves: 5, deposits: true, savings: true },
    }) });
    await run(`localStorage.setItem("guide-seen-2", "1"); location.reload()`).catch(() => {});
    await wait(3000);
    await until("the numbers show", () => run(`return document.getElementById("total-number").textContent.includes("7,")`));

    assert.equal(await call("notify_allow"), true);
    await call("notify_now", { id: `topup:s1:${day}`, kind: "topup", title: "Example Bank savings", body: "Did you put $20 into Saver 1?" });
    const quote = await call("quote", { symbol: "BHP.AX", range: "day" }).then((q) => q.price, (e) => e);
    console.log("Price lookup:", quote);
    assert.equal(typeof quote, "number");
  },
  async answered() {
    await until("the top-up is added", async () => (await amount("s1")) === 102000);
    assert.equal(await amount("s2"), 100000);
  },
  async reopened() {
    await until("the top-up is added", async () => (await amount("s2")) === 102000);
    assert.equal(await amount("s1"), 102000, "what was saved before is still there");
  },
};
await parts[process.argv[2]]();
console.log("OK:", process.argv[2]);
socket.close();
