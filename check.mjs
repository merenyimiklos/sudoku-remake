import { chromium } from "playwright";
import { spawn } from "node:child_process";
import { once } from "node:events";
import assert from "node:assert/strict";
const child = spawn(process.execPath, ["server.js"], {
  env: { ...process.env, PORT: "4189", HOST: "127.0.0.1", DB_FILE: ":memory:" },
});
child.stderr.pipe(process.stderr);
let browser;
try {
  await once(child.stdout, "data");
  browser = await chromium.launch({ channel: "chrome" });
  const open = async () => {
    const p = await browser.newPage({
      viewport: { width: 390, height: 844 },
      isMobile: true,
      hasTouch: true,
    });
    p.setDefaultTimeout(4500);
    p.on("pageerror", (e) => console.error(e));
    p.on("console", (m) => {
      if (m.type() === "error") console.error(m.text());
    });
    await p.goto("http://127.0.0.1:4189/");
    await p.getByText("Online", { exact: true }).waitFor();
    return p;
  };
  const a = await open(),
    b = await open();
  const click = (p, k) => p.click('[data-a="' + k + '"]');
  await a.screenshot({ path: "shots/home.png" });
  for (const m of ["coop", "race"]) {
    await click(a, m);
    const code = await a.locator(".room button").innerText();
    await click(b, "join");
    await b.fill("#code", code);
    await click(b, "enter");
    await a.locator(".room small").nth(1).waitFor();
    if (m === "race") {
      await click(a, "start");
      await b.locator(".board").waitFor();
    }
    await a.screenshot({ path: "shots/game.png" });
    await click(a, "pen");
    await click(a, "num1");
    await a
      .locator("sub")
      .getByText("1")
      .first()
      .waitFor()
      .catch(async () =>
        assert.equal(
          await a
            .locator("sub")
            .allTextContents()
            .then((x) => x.join("")),
          "1",
        ),
      );
    await click(a, "undo");
    await click(a, "pen");
    await click(a, "hint");
    await a.locator(".filled:not(:has(sub))").first().waitFor();
    if (m === "coop")
      await b.locator(".filled:not(:has(sub))").first().waitFor();
    else assert.equal(await b.locator(".filled:not(:has(sub))").count(), 0);
    await click(a, "home");
    await click(b, "home");
    console.log(m, "OK");
  }
  await click(a, "daily");
  await click(b, "daily");
  await b.locator(".board").waitFor();
  assert.equal(
    await a.locator(".board").textContent(),
    await b.locator(".board").textContent(),
  );
  await click(a, "home");
  await click(a, "resume");
  await a.locator(".board").waitFor();
  await click(a, "home");
  await click(a, "solo");
  await a.locator(".board").waitFor();
  const cells = await a
    .locator(".filled")
    .evaluateAll((xs) => xs.map((x) => x.dataset.a));
  for (const [j, key] of cells.entries()) {
    await click(a, key);
    await click(a, "hint");
    if (j < cells.length - 1)
      await a.waitForFunction(
        (k) =>
          document.querySelector('[data-a="' + k + '"]').innerText.trim() !==
          "",
        key,
      );
  }
  await a.getByText("Megoldottad!").waitFor();
  const result = await a.locator("h1").innerText();
  const [min, sec] = result.split(":").map(Number);
  assert.ok(min * 60 + sec >= cells.length * 30);
  await click(a, "home");
  await click(a, "stats");
  await a.locator(".entry").nth(1).waitFor();
  assert.equal(await a.locator(".entry strong").first().innerText(), result);
  console.log("daily, resume, scoring, leaderboard OK");
  await click(b, "home");
  await b.context().setOffline(true);
  await b.getByText("Offline", { exact: true }).waitFor();
  await click(b, "solo");
  await b.locator(".board").waitFor();
  console.log("offline OK");
} finally {
  await browser?.close();
  child.kill();
}
