(() => {
  const htmlTags = new Set("a b bdi blockquote br caption code dd del details dfn div dl dt em figcaption figure h1 h2 h3 h4 h5 h6 hr i kbd li mark ol p pre s samp small span strong sub summary sup table tbody td th thead tfoot tr u ul var".split(" "));
  const mathTags = new Set("math menclose merror mfenced mfrac mi mmultiscripts mn mo mover mpadded mphantom mprescripts mroot mrow ms mspace msqrt mstyle msub msubsup msup mtable mtd mtext mtr munder munderover none".split(" "));
  const mathAttributes = new Set("accent accentunder align columnalign columnlines columnspacing columnspan display displaystyle fence frame height largeop lspace mathsize mathvariant maxsize minsize movablelimits notation rowalign rowlines rowspacing rowspan rspace scriptlevel separator stretchy symmetric voffset width".split(" "));
  const ignore = "button, input, form, textarea, select, script, style, template, noscript, svg, canvas, iframe, video, audio, [role=button], [role=toolbar]";
  const virtualSelector = "[data-virtualized-turn]";
  const finalSelector = "[data-final-response]";

  function webLink(raw) {
    if (!raw) return null;
    try {
      const url = new URL(raw, location.href);
      return ["http:", "https:"].includes(url.protocol) && !url.username && !url.password ? url.href : null;
    } catch {
      return null;
    }
  }

  function exportNode(node, depth = 0) {
    if (node.nodeType === Node.TEXT_NODE) return [node.data];
    if (node.nodeType !== Node.ELEMENT_NODE || depth > 100 || node.matches(ignore)) return [];
    if (node.classList.contains("katex")) {
      const math = node.querySelector(".katex-mathml math, math");
      if (math) return exportNode(math, depth + 1);
    }
    if (node.localName === "img") {
      const label = node.getAttribute("alt") || "תמונה";
      const url = webLink(node.getAttribute("src"));
      return url ? [["a", { href: url }, label]] : [label];
    }
    const children = [...node.childNodes].flatMap(child => exportNode(child, depth + 1));
    const tag = node.localName;
    const math = node.namespaceURI === "http://www.w3.org/1998/Math/MathML";
    if (math) {
      if (tag === "annotation" || tag === "annotation-xml") return [];
      if (!mathTags.has(tag)) return children;
      const attributes = {};
      for (const attribute of node.attributes) if (mathAttributes.has(attribute.name)) attributes[attribute.name] = attribute.value;
      if (tag === "mtext" && /[א-ת]/.test(node.textContent)) attributes.dir = "rtl";
      return [[tag, attributes, ...children]];
    }
    if (!htmlTags.has(tag)) return children;
    // ChatGPT wraps each Markdown block in one or more layout divs.
    if (tag === "div" && children.some(child => Array.isArray(child) &&
      /^(div|blockquote|figure|h[1-6]|hr|ol|p|pre|table|ul)$/.test(child[0]))) return children;
    const attributes = {};
    const direction = node.getAttribute("data-rightly-chat-dir") || node.getAttribute("dir");
    if (direction === "rtl" || direction === "ltr") attributes.dir = direction;
    else if (/^(blockquote|h[1-6]|li|p|td|th)$/.test(tag)) attributes.dir = /[א-ת]/.test(node.textContent) ? "rtl" : "auto";
    if (tag === "a") {
      const href = webLink(node.getAttribute("href"));
      if (!href) return children;
      attributes.href = href;
    }
    for (const name of ["colspan", "rowspan", "start"]) {
      const value = node.getAttribute(name);
      if (/^\d{1,4}$/.test(value)) attributes[name] = value;
    }
    return children.length || ["br", "hr"].includes(tag) ? [[tag, attributes, ...children]] : [];
  }

  function nativeTurns(root) {
    const virtual = [...root.querySelectorAll(virtualSelector)];
    if (virtual.length) return virtual.flatMap(element => {
      const question = element.querySelector("[data-user-message-bubble], [data-conversation-role=user]");
      const final = [...element.querySelectorAll(finalSelector)].at(-1);
      const answer = final?.querySelector("[data-dil-response], [data-response-body]") || final;
      const id = element.querySelector("[data-turn-key]")?.getAttribute("data-turn-key") ||
        question?.closest("[data-accepted-prompt-id]")?.getAttribute("data-accepted-prompt-id");
      return id && question ? [{ id, element, question, answer }] : [];
    });

    const turns = [];
    for (const message of root.querySelectorAll("[data-message-author-role]")) {
      if (message.dataset.messageAuthorRole === "user") {
        const id = message.getAttribute("data-message-id") || message.closest("[data-testid^=conversation-turn-]")?.getAttribute("data-testid");
        if (id) turns.push({ id, question: message, element: message });
      } else if (message.dataset.messageAuthorRole === "assistant" && turns.length) {
        const turn = turns.at(-1);
        turn.answer = message.querySelector(".markdown, .prose") || message;
        turn.element = message.closest("[data-testid^=conversation-turn-]") || message;
      }
    }
    if (turns.length && root.querySelector("[data-testid=stop-button]")) delete turns.at(-1).answer;
    return turns;
  }

  function snapshot({ id, question, answer }) {
    const label = question.textContent.replace(/\s+/g, " ").trim().slice(0, 180) || "שאלה";
    return {
      id, label,
      question: [...question.childNodes].flatMap(node => exportNode(node)),
      answer: [...answer.childNodes].flatMap(node => exportNode(node))
    };
  }

  function scrollHost(main, turn) {
    const known = main.querySelector("[data-app-action-timeline-scroll]");
    if (known?.contains(turn)) return known;
    for (let el = turn?.parentElement; el && main.contains(el); el = el.parentElement) {
      if (/auto|scroll/.test(getComputedStyle(el).overflowY) && el.clientHeight > 0) return el;
    }
    return document.scrollingElement;
  }

  const delay = ms => new Promise(resolve => setTimeout(resolve, ms));
  const rect = (el, scroll) => el.getBoundingClientRect().bottom - scroll.getBoundingClientRect().top;

  async function collect(call, signal) {
    const start = Date.now();
    const order = new Set();
    const saved = new Set();
    const importId = await call("begin", { title: document.title.replace(/\s*[|–-]\s*ChatGPT$/i, "") });
    let scroll, originalY, complete = false;
    const find = () => {
      const main = document.querySelector("main");
      return main ? nativeTurns(main) : [];
    };
    const capture = async turns => {
      for (const turn of turns) {
        if (signal.aborted) return;
        if (!turn.answer || saved.has(turn.id)) continue;
        const pair = snapshot(turn);
        if (!pair.answer.length) continue;
        if (!await call("pair", { importId, pair })) throw new Error("Import closed");
        saved.add(turn.id);
      }
    };

    try {
      let turns = find();
      while (!turns.length && !signal.aborted && Date.now() - start < 15000) {
        await delay(200);
        turns = find();
      }
      if (!turns.length || signal.aborted) return;
      scroll = scrollHost(document.querySelector("main"), turns[0].element);
      originalY = scroll.scrollTop;
      const virtual = !!document.querySelector(virtualSelector);
      if (!virtual) {
        await capture(turns);
        turns.forEach(turn => order.add(turn.id));
        complete = !signal.aborted && turns.length > 0 && saved.size === turns.length;
        return;
      }

      // Start with the currently displayed answer so reading can begin while
      // the source tab mounts the rest through its normal virtual scroller.
      await capture(turns);
      let target = 0;
      let endChecks = 0;
      for (let step = 0; step < 600 && Date.now() - start < 8 * 60 * 1000 && !signal.aborted; step++) {
        scroll.scrollTo({ top: target, behavior: "instant" });
        const settledBefore = Date.now() + 11000;
        const previousY = scroll.scrollTop;
        do {
          await delay(90);
          turns = find();
          const inView = turns.some(turn => {
            const box = turn.element.getBoundingClientRect();
            const viewport = scroll.getBoundingClientRect();
            return box.bottom > viewport.top && box.top < viewport.top + scroll.clientHeight && box.height > 0;
          });
          if (inView && turns.some(turn => turn.answer)) break;
        } while (!signal.aborted && Date.now() < settledBefore);
        if (signal.aborted || !turns.length) break;
        if (!turns.some(turn => {
          const viewport = scroll.getBoundingClientRect();
          const box = turn.element.getBoundingClientRect();
          return box.height > 0 && box.bottom > viewport.top && box.top < viewport.top + scroll.clientHeight;
        })) break; // A spacer is still in view; preserve the partial result.
        for (const turn of turns) order.add(turn.id);
        await capture(turns);
        const bottom = Math.max(0, scroll.scrollHeight - scroll.clientHeight);
        if (scroll.scrollTop >= bottom - 3) {
          if (++endChecks < 2) {
            target = bottom;
            continue;
          }
          complete = order.size > 0 && [...order].every(id => saved.has(id)) &&
            [...saved].every(id => order.has(id));
          break;
        }
        endChecks = 0;
        const lastBottom = Math.max(...turns.map(turn => rect(turn.element, scroll)));
        const viewportHeight = scroll.clientHeight;
        target = Math.min(bottom, scroll.scrollTop + Math.max(
          viewportHeight * 0.67,
          lastBottom - viewportHeight * 0.38
        ));
        if (target <= previousY + 2 && target < bottom - 3) break;
      }
    } finally {
      if (scroll?.isConnected && !signal.aborted) scroll.scrollTo({ top: originalY, behavior: "instant" });
      await call("finish", { importId, complete: complete && !signal.aborted, order: [...order] });
    }
  }

  globalThis.__rightlyReader = { collect };
})();
