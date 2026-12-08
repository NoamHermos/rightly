const NAME = "rightly-reader";
const LIMIT = 96 * 1024 * 1024;
const validId = value => typeof value === "string" && value.length > 0 && value.length <= 240;

export function sourceKey(href) {
  try {
    const url = new URL(href);
    if (url.protocol !== "https:" || !["chatgpt.com", "chat.openai.com"].includes(url.host)) return null;
    const id = url.pathname.match(/\/c\/([\w-]{1,100})\/?$/)?.[1];
    return id ? url.origin + url.pathname.replace(/\/$/, "") : null;
  } catch {
    return null;
  }
}

const request = operation => new Promise((resolve, reject) => {
  operation.onsuccess = () => resolve(operation.result);
  operation.onerror = () => reject(operation.error);
});

let connection;
function database() {
  if (!connection) {
    const open = indexedDB.open(NAME, 1);
    open.onupgradeneeded = () => {
      open.result.createObjectStore("chats", { keyPath: "url" });
      open.result.createObjectStore("pairs");
    };
    connection = request(open).catch(error => {
      connection = null;
      throw error;
    });
  }
  return connection;
}

async function transaction(mode, operate) {
  const db = await database();
  const tx = db.transaction(["chats", "pairs"], mode);
  const done = new Promise((resolve, reject) => {
    tx.oncomplete = resolve;
    tx.onabort = () => reject(tx.error || new Error("Cache transaction aborted"));
  });
  try {
    const result = await operate(tx.objectStore("chats"), tx.objectStore("pairs"));
    await done;
    return result;
  } catch (error) {
    try { tx.abort(); } catch { /* The transaction may have already aborted. */ }
    await done.catch(() => {});
    throw error;
  }
}

const erase = (pairs, chat) => {
  const keys = IDBKeyRange.bound([chat], [chat, []], false, true);
  pairs.delete(keys);
};

async function enforceLimit(chats, pairs, active) {
  const all = await request(chats.getAll());
  let size = all.reduce((sum, chat) => sum + chat.size, 0);
  for (const chat of all.sort((a, b) => a.updated - b.updated)) {
    if (size <= LIMIT) break;
    if (chat.url === active || chat.status === "collecting") continue;
    chats.delete(chat.url);
    erase(pairs, chat.url);
    size -= chat.size;
  }
  if (size > LIMIT) throw new Error("cache-limit");
}

export const getChat = url => transaction("readonly", chats => request(chats.get(url)));
export const listChats = () => transaction("readonly", chats => request(chats.getAll()));
export const getPair = (url, id) => transaction("readonly", (_, pairs) => request(pairs.get([url, id])));

export function beginImport(url, title) {
  return transaction("readwrite", async chats => {
    const chat = await request(chats.get(url)) || { url, entries: [], size: 0 };
    chat.title = title.trim().slice(0, 180) || chat.title || "שיחת ChatGPT";
    chat.status = "collecting";
    chat.importId = crypto.randomUUID();
    chat.updated = Date.now();
    chats.put(chat);
    return chat.importId;
  });
}

export function putPair(url, importId, pair) {
  if (!validId(pair?.id) || !Array.isArray(pair.question) || !Array.isArray(pair.answer) ||
      typeof pair.label !== "string") throw new Error("invalid-pair");
  const size = JSON.stringify(pair).length * 2;
  if (size > 12 * 1024 * 1024) throw new Error("pair-limit");
  return transaction("readwrite", async (chats, pairs) => {
    const chat = await request(chats.get(url));
    if (!chat || chat.importId !== importId) return false;
    const previous = chat.entries.find(entry => entry.id === pair.id);
    const entry = { id: pair.id, label: pair.label.slice(0, 180), size,
      position: previous?.position, version: crypto.randomUUID() };
    if (previous) Object.assign(previous, entry);
    else chat.entries.push(entry);
    chat.size = chat.entries.reduce((sum, entry) => sum + entry.size, 0);
    chat.updated = Date.now();
    chats.put(chat);
    pairs.put(pair, [url, pair.id]);
    await enforceLimit(chats, pairs, url);
    return true;
  });
}

export function finishImport(url, importId, order, complete) {
  return transaction("readwrite", async (chats, pairs) => {
    const chat = await request(chats.get(url));
    if (!chat || chat.importId !== importId) return;
    const entries = new Map(chat.entries.map(entry => [entry.id, entry]));
    const ids = [...new Set(order.filter(id => entries.has(id)))];
    if (complete && ids.length) {
      const retained = new Set(ids);
      for (const id of entries.keys()) if (!retained.has(id)) pairs.delete([url, id]);
      chat.entries = ids.map(id => entries.get(id));
      if (!retained.has(chat.selected)) delete chat.selected;
    } else {
      chat.entries = [...ids.map(id => entries.get(id)), ...chat.entries.filter(entry => !ids.includes(entry.id))];
    }
    chat.size = chat.entries.reduce((sum, entry) => sum + entry.size, 0);
    chat.status = complete && ids.length ? "complete" : "partial";
    delete chat.importId;
    chat.updated = Date.now();
    chats.put(chat);
  });
}

export function savePosition(url, id, position, selected) {
  return transaction("readwrite", async chats => {
    const chat = await request(chats.get(url));
    const entry = chat?.entries.find(item => item.id === id);
    if (!entry) return;
    if (Number.isInteger(position?.chunk) && Number.isFinite(position.offset)) entry.position = position;
    if (selected) chat.selected = id;
    chats.put(chat);
  });
}

export function deleteChat(url) {
  return transaction("readwrite", (chats, pairs) => {
    chats.delete(url);
    erase(pairs, url);
  });
}
