import { beginImport, finishImport, getChat, putPair, sourceKey } from "./reader-db.js";

const openReader = (url, source) => {
  const page = new URL(chrome.runtime.getURL("reader.html"));
  if (url) page.searchParams.set("chat", url);
  if (Number.isInteger(source)) page.searchParams.set("source", source);
  return chrome.tabs.create({ url: page.href });
};

chrome.action.onClicked.addListener(async tab => {
  if (tab.id !== undefined) {
    try {
      if (await chrome.tabs.sendMessage(tab.id, { type: "reader-launch" })) return;
    } catch { /* The tab may have been open before the extension was activated. */ }
  }
  await openReader();
});

chrome.runtime.onMessage.addListener((message, sender, respond) => {
  const url = sourceKey(sender.url);
  if (!url || sender.frameId !== 0 || !sender.tab || typeof message?.type !== "string" ||
      !message.type.startsWith("rightly-reader-")) return;
  const handle = async () => {
    switch (message.type) {
      case "rightly-reader-open": {
        const chat = await getChat(url);
        await openReader(url, sender.tab.id);
        return { collect: chat?.status !== "complete" };
      }
      case "rightly-reader-begin":
        return beginImport(url, typeof message.title === "string" ? message.title : "");
      case "rightly-reader-pair":
        return putPair(url, message.importId, message.pair);
      case "rightly-reader-finish":
        if (!Array.isArray(message.order)) throw new Error("invalid-order");
        return finishImport(url, message.importId, message.order, message.complete === true);
      default:
        throw new Error("unknown-reader-message");
    }
  };
  handle().then(value => respond({ ok: true, value }), error => respond({ ok: false, error: error.message }));
  return true;
});
