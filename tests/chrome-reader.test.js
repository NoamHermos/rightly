"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { chromium } = require("playwright");

const source = "https://chatgpt.com/c/rightly-reader-fixture";
const script = () => {
  const scroll = document.querySelector("[data-app-action-timeline-scroll]");
  const body = scroll.firstElementChild;
  const stride = 900;
  const math = '<span class="katex"><span class="katex-mathml"><math xmlns="http://www.w3.org/1998/Math/MathML"><semantics><mfrac><mi>x</mi><mn>2</mn></mfrac><annotation encoding="application/x-tex">x/2</annotation></semantics></math></span><span class="katex-html">visual clone</span></span>';
  const payload = '<p><a href="javascript:alert(1)" onclick="alert(1)">קישור חשוד</a></p>' +
    '<iframe srcdoc="unsafe"></iframe><script>throw new Error("unsafe")</script><pre><code>const x = 2;</code></pre>' +
    '<table><tbody><tr><td>ערך</td></tr></tbody></table><p>גם נוסחה ' + math + '</p>';
  const long = Array.from({ length: 700 }, (_, i) => '<div><p>סעיף ' + (i + 1) +
    ' · הסבר ארוך על אלגוריתמים, מדוע ההוכחה עובדת ומה נרצה ללמוד בהמשך.</p></div>').join("");

  let current = -1;
  function render() {
    const index = Math.min(5, Math.floor((scroll.scrollTop + 80) / stride));
    if (index === current) return;
    current = index;
    body.innerHTML = [
      '<div data-virtualized-turns-above style="height:', index * stride,
      'px"></div><div data-virtualized-turn style="height:', stride,
      'px;overflow:hidden"><div data-turn-key="pair-', index + 1,
      '"><div data-user-message-bubble><p>שאלה מספר ', index + 1,
      '</p></div><div data-final-response><div data-response-body><p data-version>תשובה מספר ', index + 1,
      '</p>', payload, index === 3 ? long : '',
      '</div></div></div></div><div data-virtualized-turns-below style="height:', (5 - index) * stride,
      'px"></div>'
    ].join("");
  }

  scroll.addEventListener("scroll", render);
  render();
  scroll.scrollTop = stride * 5;
  render();
};

const fixtureScript = script.toString().replace("</script>", "</scr' + 'ipt>");
const fixture = '<!doctype html><meta charset="utf-8"><title>שיעור בדיקה | ChatGPT</title>' +
  '<main><div style="height:600px;overflow:auto" data-app-action-timeline-scroll><div></div></div></main>' +
  '<script>(' + fixtureScript + ')();</script>';

(async () => {
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), "rightly-reader-test-"));
  const extension = path.resolve(__dirname, "../src/chrome");
  let context;
  try {
    context = await chromium.launchPersistentContext(profile, {
      executablePath: chromium.executablePath(),
      headless: true,
      viewport: { width: 1280, height: 820 },
      args: ["--disable-extensions-except=" + extension, "--load-extension=" + extension]
    });
    let worker = context.serviceWorkers()[0];
    if (!worker) worker = await context.waitForEvent("serviceworker");
    const extensionOrigin = "chrome-extension://" + new URL(worker.url()).host;
    const errors = [];
    await context.route(source, route => route.fulfill({ contentType: "text/html", body: fixture }));
    const tab = context.pages()[0];
    await tab.goto(source);
    await tab.locator("#rightly-reader-entry").waitFor();
    assert.equal(await tab.locator("[data-virtualized-turn]").count(), 1);
    assert.match(await tab.locator("[data-turn-key]").getAttribute("data-turn-key"), /pair-6/);

    const opened = context.waitForEvent("page");
    await tab.locator("#rightly-reader-entry").click();
    const reader = await opened;
    reader.on("pageerror", error => errors.push(error.message));
    await reader.waitForFunction(() => document.querySelectorAll("#navigation button").length === 6, null, { timeout: 30000 });
    await reader.waitForFunction(() => document.querySelector("#status").textContent === "");
    assert.deepEqual(await reader.locator("#navigation button").evaluateAll(buttons => buttons.map(el => el.dataset.pair)),
      ["pair-1", "pair-2", "pair-3", "pair-4", "pair-5", "pair-6"]);
    assert.equal(await tab.locator("[data-turn-key]").getAttribute("data-turn-key"), "pair-6");

    await reader.locator('[data-pair="pair-4"]').click();
    await reader.waitForFunction(() => document.querySelector(".question-body")?.textContent.includes("4"));
    assert.equal(await reader.locator("article.answer").count(), 1);
    assert.equal(await reader.locator(".answer math").count(), 1);
    assert.equal(await reader.locator(".answer .katex-html, .answer iframe, .answer script, .answer a[href^=javascript]").count(), 0);
    assert.equal(await reader.locator(".answer code").textContent(), "const x = 2;");
    const opening = await reader.evaluate(() => ({
      distant: document.querySelectorAll(".chunk:not([data-filled])").length,
      mounted: document.querySelectorAll(".answer p").length,
      total: document.querySelectorAll(".chunk").length,
      viewport: document.querySelector("#reading").clientHeight,
      height: document.querySelector("#reading").scrollHeight
    }));
    assert.ok(opening.distant > 15 && opening.mounted < 170,
      "a long answer must leave distant paragraphs unrendered: " + JSON.stringify(opening));
    await reader.locator("#reading").evaluate(el => { el.scrollTop = 6000; });
    await reader.waitForFunction(() => {
      const scroller = document.querySelector("#reading").getBoundingClientRect();
      return [...document.querySelectorAll(".chunk[data-filled] p")].some(el => {
        const rect = el.getBoundingClientRect();
        return rect.bottom > scroller.top && rect.top < scroller.bottom;
      });
    });
    const storedPosition = () => reader.evaluate(async () => {
      const { getChat } = await import(chrome.runtime.getURL("reader-db.js"));
      const chat = await getChat(new URL(location.href).searchParams.get("chat"));
      return chat?.entries.find(x => x.id === "pair-4")?.position;
    });
    for (let i = 0; i < 15 && !(await storedPosition())?.chunk; i++) {
      await new Promise(resolve => setTimeout(resolve, 100));
    }
    assert.ok((await storedPosition())?.chunk > 0, "position should be stored before closing ChatGPT");
    await tab.close();
    await context.setOffline(true);
    await reader.reload();
    await reader.waitForFunction(() => document.querySelector("#navigation [aria-current]")?.dataset.pair === "pair-4");
    const restored = await reader.evaluate(async () => {
      const { getChat } = await import(chrome.runtime.getURL("reader-db.js"));
      const chat = await getChat(new URL(location.href).searchParams.get("chat"));
      return { top: document.querySelector("#reading").scrollTop,
        position: chat.entries.find(x => x.id === "pair-4").position,
        filled: [...document.querySelectorAll(".chunk[data-filled]")].map(el => el.dataset.chunk) };
    });
    assert.ok(restored.top > 1500, "scroll anchor did not restore: " + JSON.stringify(restored));
    await reader.locator('[data-pair="pair-2"]').click();
    await reader.waitForFunction(() => document.querySelector(".question-body")?.textContent.includes("2"));
    assert.match(await reader.locator(".answer").textContent(), /תשובה מספר 2/);
    assert.doesNotMatch(await reader.locator(".answer").textContent(), /תשובה מספר 4/);

    const library = await context.newPage();
    await library.goto(extensionOrigin + "/reader.html");
    await library.getByRole("link", { name: "שיעור בדיקה" }).click();
    await library.waitForFunction(() => document.querySelector("#navigation [aria-current]")?.dataset.pair === "pair-2");
    library.once("dialog", dialog => dialog.accept());
    await library.locator("#forget").click();
    await library.getByText("העותק המקומי יופיע כאן", { exact: false }).waitFor();
    assert.deepEqual(errors, []);
    console.log("Verified 6 virtualized pairs, isolated reader, lazy answer chunks, safe MathML, offline reopening, reading position and cache deletion.");
  } finally {
    await context?.close();
    fs.rmSync(profile, { recursive: true, force: true, maxRetries: 5 });
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
