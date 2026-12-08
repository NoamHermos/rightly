import { deleteChat, getChat, getPair, listChats, savePosition, sourceKey } from "./reader-db.js";

const query = new URLSearchParams(location.search);
const url = sourceKey(query.get("chat"));
const sourceTab = /^\d+$/.test(query.get("source")) ? Number(query.get("source")) : null;
const $ = id => document.getElementById(id);
const reading = $("reading");
const page = $("page");
history.scrollRestoration = "manual";
const navigation = $("navigation");
const mathNamespace = "http://www.w3.org/1998/Math/MathML";
const htmlTags = new Set("a b bdi blockquote br caption code dd del details dfn div dl dt em figcaption figure h1 h2 h3 h4 h5 h6 hr i kbd li mark ol p pre s samp small span strong sub summary sup table tbody td th thead tfoot tr u ul var".split(" "));
const mathTags = new Set("math menclose merror mfenced mfrac mi mmultiscripts mn mo mover mpadded mphantom mprescripts mroot mrow ms mspace msqrt mstyle msub msubsup msup mtable mtd mtext mtr munder munderover none".split(" "));
const attributes = new Set("dir colspan rowspan start accent accentunder align columnalign columnlines columnspacing columnspan display displaystyle fence frame height largeop lspace mathsize mathvariant maxsize minsize movablelimits notation rowalign rowlines rowspacing rspace scriptlevel separator stretchy symmetric voffset width".split(" "));

function addContent(parent, nodes, inMath = false) {
  for (const node of nodes) {
    if (typeof node === "string") {
      parent.append(document.createTextNode(node));
      continue;
    }
    if (!Array.isArray(node)) continue;
    const [tag, props, ...children] = node;
    const math = inMath || tag === "math";
    if (!(math ? mathTags : htmlTags).has(tag)) continue;
    const element = math ? document.createElementNS(mathNamespace, tag) : document.createElement(tag);
    for (const [name, value] of Object.entries(props || {})) {
      if (attributes.has(name)) element.setAttribute(name, value);
    }
    if (tag === "a" && /^https?:\/\//i.test(props?.href || "")) {
      element.href = props.href;
      element.target = "_blank";
      element.rel = "noopener noreferrer";
    }
    addContent(element, children, math);
    if (tag === "table" || tag === "math" && element.getAttribute("display") === "block") {
      const wrapper = document.createElement("div");
      wrapper.className = tag === "table" ? "table-scroll" : "math-block";
      wrapper.append(element);
      parent.append(wrapper);
    } else parent.append(element);
  }
}

function blockWeight(node) {
  if (typeof node === "string") return node.length;
  return (node[0] === "math" ? 270 : 27) + node.slice(2).reduce((sum, child) => sum + blockWeight(child), 0);
}

function splitAnswer(nodes) {
  const chunks = [];
  let group = [], weight = 0;
  for (const node of nodes) {
    if (node === "" || typeof node === "string" && !node.trim()) continue;
    const next = blockWeight(node);
    if (group.length && weight + next > 1600) {
      chunks.push({ nodes: group, weight });
      group = [];
      weight = 0;
    }
    group.push(node);
    weight += next;
  }
  if (group.length) chunks.push({ nodes: group, weight });
  return chunks;
}

let chat, selected, shownVersion, navigationSignature, currentChunks = [];
let observer, scrollTimer, renderVersion = 0, loadingId, waitingUntil = Date.now() + 18000;
let actionMessage = "";
const position = () => {
  const viewport = reading.getBoundingClientRect();
  let chunk = currentChunks.findIndex(el => el.getBoundingClientRect().bottom > viewport.top + 4);
  if (chunk < 0) chunk = Math.max(0, currentChunks.length - 1);
  const top = currentChunks[chunk]?.getBoundingClientRect().top ?? viewport.top;
  return { chunk, offset: reading.scrollTop === 0 ? -10000 : viewport.top - top };
};
const anchorKey = (id, version) => JSON.stringify([url, id, version]);

function previousPosition(entry) {
  try {
    return JSON.parse(sessionStorage.getItem(anchorKey(entry.id, entry.version))) || entry.position;
  } catch {
    return entry.position;
  }
}

function rememberPosition() {
  if (selected && currentChunks.length && !loadingId) {
    const anchor = position();
    try { sessionStorage.setItem(anchorKey(selected, shownVersion), JSON.stringify(anchor)); } catch { /* Use the durable cache. */ }
    savePosition(url, selected, anchor, false).catch(() => {});
  }
}

reading.addEventListener("scroll", () => {
  clearTimeout(scrollTimer);
  scrollTimer = setTimeout(rememberPosition, 180);
}, { passive: true });
window.addEventListener("pagehide", rememberPosition);

function highlight() {
  for (const child of navigation.children) {
    if (child.dataset.pair === selected) child.setAttribute("aria-current", "true");
    else child.removeAttribute("aria-current");
  }
}

function fillChunk(element, chunk) {
  if (element.hasAttribute("data-filled")) return;
  const viewport = reading.getBoundingClientRect();
  const old = element.getBoundingClientRect();
  const before = reading.scrollTop && old.bottom < viewport.top;
  addContent(element, chunk.nodes);
  element.setAttribute("data-filled", "");
  if (before) reading.scrollTop += element.getBoundingClientRect().height - old.height;
}

async function choose(id, moveFocus = false) {
  if (loadingId === id) return;
  rememberPosition();
  const attempt = ++renderVersion;
  loadingId = id;
  try {
    const pair = await getPair(url, id);
    if (!pair || attempt !== renderVersion) return;
    const entry = chat.entries.find(item => item.id === id);
    if (!entry) return;
    observer?.disconnect();
    page.replaceChildren();
    selected = id;
    shownVersion = entry.version;
    const question = document.createElement("section");
    question.className = "question";
    const qTitle = document.createElement("h2");
    qTitle.textContent = "שאלה";
    const qBody = document.createElement("div");
    qBody.className = "question-body";
    qBody.dir = "auto";
    addContent(qBody, pair.question);
    question.append(qTitle, qBody);
    const answer = document.createElement("article");
    answer.className = "answer";
    const aTitle = document.createElement("h2");
    aTitle.textContent = "תשובה";
    answer.append(aTitle);
    const chunks = splitAnswer(pair.answer);
    currentChunks = chunks.map(({ weight }, index) => {
      const element = document.createElement("section");
      element.className = "chunk";
      element.dataset.chunk = String(index);
      element.style.setProperty("--estimate", Math.min(2000, 170 + weight * .23) + "px");
      answer.append(element);
      return element;
    });
    page.append(question, answer);
    reading.scrollTop = 0;
    const saved = previousPosition(entry);
    const restore = saved && saved.offset > -10000 ? Math.min(saved.chunk, chunks.length - 1) : -1;
    const first = restore < 0 ? 0 : restore;
    for (let i = Math.max(0, first - 1); i <= Math.min(first + 1, chunks.length - 1); i++) {
      fillChunk(currentChunks[i], chunks[i]);
    }
    if (restore >= 0) {
      const anchor = currentChunks[restore].getBoundingClientRect();
      reading.scrollTop = Math.max(0, anchor.top - reading.getBoundingClientRect().top + saved.offset);
    }
    const chunkObserver = new IntersectionObserver(entries => {
      for (const event of entries) if (event.isIntersecting) {
        chunkObserver.unobserve(event.target);
        if (attempt !== renderVersion) return;
        fillChunk(event.target, chunks[Number(event.target.dataset.chunk)]);
      }
    }, { root: reading, rootMargin: "900px 0px" });
    observer = chunkObserver;
    for (const element of currentChunks) if (!element.hasAttribute("data-filled")) observer.observe(element);
    history.replaceState(null, "", "#" + encodeURIComponent(id));
    highlight();
    await savePosition(url, id, null, true);
    if (moveFocus && attempt === renderVersion) reading.focus({ preventScroll: true });
  } finally {
    if (attempt === renderVersion) loadingId = null;
  }
}

function renderNavigation() {
  const signature = JSON.stringify(chat.entries.map(({ id, label }) => [id, label]));
  if (navigationSignature === signature) return;
  navigationSignature = signature;
  const buttons = chat.entries.map((entry, index) => {
    const button = document.createElement("button");
    button.type = "button";
    button.dataset.pair = entry.id;
    button.title = entry.label;
    const text = document.createElement("span");
    text.dir = "auto";
    text.textContent = (index + 1) + ". " + entry.label;
    button.append(text);
    button.addEventListener("click", () => {
      choose(entry.id, true).catch(showFailure);
      if (matchMedia("(max-width: 720px)").matches) setCollapsed(true);
    });
    return button;
  });
  navigation.replaceChildren(...buttons);
  highlight();
}

function setCollapsed(collapsed) {
  $("sidebar").toggleAttribute("data-collapsed", collapsed);
  $("toggle").setAttribute("aria-expanded", String(!collapsed));
  $("toggle").textContent = collapsed ? "הצגת שאלות" : "הסתרת שאלות";
}

function showFailure() {
  $("status").textContent = "קריאת המטמון נכשלה. אפשר לרענן את הלשונית ולנסות שוב.";
}

function showPageText(text) {
  const p = document.createElement("p");
  p.textContent = text;
  page.replaceChildren(p);
}

function hashId() {
  try { return decodeURIComponent(location.hash.slice(1)); } catch { return ""; }
}

async function update() {
  const latest = await getChat(url);
  const collecting = latest?.status === "collecting" && Date.now() - latest.updated < 9 * 60 * 1000;
  const waiting = !latest && sourceTab !== null && Date.now() < waitingUntil && !actionMessage;
  $("status").textContent = collecting ? "אוסף שאלות מהלשונית המקורית…" : actionMessage ||
    (latest?.status === "partial" || latest?.status === "collecting" ? "חלק מהשאלות נשמרו. אפשר לנסות לעדכן מהשיחה." : "");
  $("stop").hidden = !collecting || sourceTab === null;
  $("refresh").hidden = collecting;
  $("forget").hidden = !latest;
  if (!latest?.entries.length) {
    if (!loadingId) showPageText(waiting || collecting ? "מכין את התשובה הראשונה לקריאה…" :
      "השיחה עדיין אינה שמורה. פתחו אותה ב־ChatGPT ולחצו על ״מצב קריאה״.");
    return;
  }

  chat = latest;
  $("title").textContent = chat.title;
  document.title = chat.title + " · Rightly";
  renderNavigation();
  const ids = new Set(chat.entries.map(entry => entry.id));
  const wanted = [selected, hashId(), chat.selected, chat.entries[0].id].find(id => ids.has(id));
  const entry = chat.entries.find(item => item.id === wanted);
  if (!loadingId && (wanted !== selected || shownVersion !== entry.version)) await choose(wanted);
}

async function messageSource(type) {
  if (sourceTab === null) return false;
  try {
    return await chrome.tabs.sendMessage(sourceTab, { type, url });
  } catch {
    return false;
  }
}

async function library() {
  const chats = (await listChats()).filter(chat => chat.entries.length).sort((a, b) => b.updated - a.updated);
  if (!chats.length) {
    showPageText("פתחו שיחה ב־ChatGPT ולחצו על ״מצב קריאה״. העותק המקומי יופיע כאן.");
    return;
  }
  const heading = document.createElement("h2");
  heading.textContent = "שיחות שמורות";
  const list = document.createElement("ul");
  list.className = "saved";
  for (const chat of chats) {
    const link = document.createElement("a");
    link.textContent = chat.title;
    link.href = "reader.html?chat=" + encodeURIComponent(chat.url);
    const item = document.createElement("li");
    item.append(link);
    list.append(item);
  }
  page.replaceChildren(heading, list);
}

if (url) {
  $("sidebar").hidden = false;
  $("source-link").hidden = false;
  $("source-link").href = url;
  $("toggle").addEventListener("click", () => setCollapsed(!$("sidebar").hasAttribute("data-collapsed")));
  $("refresh").addEventListener("click", async () => {
    actionMessage = await messageSource("reader-refresh") ? "" :
      "כדי לעדכן, פתחו את השיחה ב־ChatGPT, לחצו על ״מצב קריאה״ ובחרו ״עדכון מהשיחה״.";
    await update().catch(showFailure);
  });
  $("stop").addEventListener("click", async () => {
    await messageSource("reader-stop");
  });
  $("forget").addEventListener("click", async () => {
    if (!confirm("למחוק את העותק המקומי של השיחה מהמכשיר הזה?")) return;
    try {
      await deleteChat(url);
      location.replace("reader.html");
    } catch {
      showFailure();
    }
  });
  update().catch(showFailure);
  setInterval(() => { if (!document.hidden) update().catch(showFailure); }, 950);
} else {
  library().catch(() => showPageText("לא ניתן לקרוא את השיחות השמורות."));
}
