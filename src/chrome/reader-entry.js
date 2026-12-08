(() => {
  if (!globalThis.__rightlyReader || location.protocol !== "https:") return;
  const source = () => /\/c\/[\w-]{1,100}\/?$/.test(location.pathname) ?
    location.origin + location.pathname.replace(/\/$/, "") : null;
  async function send(type, data = {}) {
    const reply = await chrome.runtime.sendMessage({ type: "rightly-reader-" + type, ...data });
    if (!reply?.ok) throw new Error(reply?.error || "Reader unavailable");
    return reply.value;
  }

  let active, launching, current, button;
  function synchronize() {
    const url = source();
    if (url === current) return;
    current = url;
    active?.abort();
    button?.remove();
    button = null;
    if (!url) return;
    button = document.createElement("button");
    button.type = "button";
    button.id = "rightly-reader-entry";
    button.dir = "rtl";
    button.textContent = "מצב קריאה";
    button.title = "פתח קורא מהיר של Rightly בלשונית נפרדת";
    const entry = button;
    entry.addEventListener("click", () => launch().catch(() => {
      entry.textContent = "פתיחת הקורא נכשלה";
    }));
    document.body.append(button);
  }

  function start(url) {
    if (active || url !== source()) return false;
    const controller = new AbortController();
    active = controller;
    const interrupt = event => {
      if (event.isTrusted) controller.abort();
    };
    for (const name of ["wheel", "touchstart", "keydown", "pointerdown"]) {
      window.addEventListener(name, interrupt, { capture: true, signal: controller.signal });
    }
    const report = (type, data) => {
      if (url !== source()) throw new Error("Conversation changed");
      return send(type, data);
    };
    globalThis.__rightlyReader.collect(report, controller.signal).catch(() => {
      if (button && url === source()) button.title = "השמירה הושלמה חלקית. ניתן לנסות שוב מהקורא.";
    }).finally(() => {
      controller.abort();
      if (active === controller) active = null;
    });
    return true;
  }

  function launch() {
    const url = source();
    if (!url) return Promise.resolve(false);
    if (!launching) launching = send("open").then(({ collect }) => {
      if (collect) start(url);
      return true;
    }).finally(() => { launching = null; });
    return launching;
  }

  chrome.runtime.onMessage.addListener((message, sender, respond) => {
    if (sender.id !== chrome.runtime.id) return;
    if (message?.type === "reader-launch") {
      launch().then(respond, () => respond(false));
      return true;
    }
    if (message?.type === "reader-refresh" && message.url === source()) respond(start(message.url));
    if (message?.type === "reader-stop" && message.url === source()) {
      active?.abort();
      respond(true);
    }
  });

  synchronize();
  addEventListener("popstate", synchronize);
  setInterval(synchronize, 800);
})();
