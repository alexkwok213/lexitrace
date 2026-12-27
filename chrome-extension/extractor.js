// Injected on-demand into the active tab by popup.js to extract clean editorial blocks.
// Returns { title, author, summary, sourceUrl, blocks } without mutating the page DOM.
(() => {
  function getMeta(selectors) {
    for (const sel of selectors) {
      const el = document.querySelector(sel);
      const val = el?.getAttribute("content") || el?.textContent || "";
      if (val.trim()) return val.trim();
    }
    return "";
  }

  function resolveImgSrc(img) {
    const candidates = [
      img.currentSrc,
      img.getAttribute("data-src"),
      img.getAttribute("data-original"),
      img.getAttribute("data-actualsrc"),
      img.getAttribute("src"),
    ];
    for (const raw of candidates) {
      if (!raw) continue;
      const trimmed = raw.trim();
      if (!trimmed || trimmed.startsWith("data:image/svg+xml")) continue;
      try {
        return new URL(trimmed, window.location.href).href;
      } catch {
        continue;
      }
    }
    return "";
  }

  function isLikelyNoiseElement(el) {
    if (!el || el.nodeType !== 1) return true;
    const tag = el.tagName.toLowerCase();
    if (
      [
        "script",
        "style",
        "noscript",
        "nav",
        "footer",
        "header",
        "aside",
        "form",
        "button",
        "svg",
        "iframe",
        "canvas",
        "template",
      ].includes(tag)
    ) {
      return true;
    }
    const role = (el.getAttribute("role") || "").toLowerCase();
    if (["navigation", "banner", "contentinfo", "complementary", "search", "dialog"].includes(role)) {
      return true;
    }
    const marker = `${el.id || ""} ${typeof el.className === "string" ? el.className : ""}`.toLowerCase();
    if (
      /\b(nav|navbar|sidebar|footer|header|comment|comments|share|social|related|recommend|breadcrumb|advert|promo|newsletter|subscribe|cookie|popup|modal|toc|table-of-contents)\b/.test(
        marker
      )
    ) {
      return true;
    }
    return false;
  }

  function pickContentRoot() {
    // High-confidence platform & semantic selectors first
    const prioritySelectors = [
      "#js_content", // WeChat Official Accounts
      "article",
      '[role="main"] article',
      "main article",
      ".post-content",
      ".article-content",
      ".entry-content",
      ".markdown-body",
      "main",
      '[role="main"]',
    ];

    let bestEl = null;
    let bestScore = 0;

    for (const sel of prioritySelectors) {
      const nodes = document.querySelectorAll(sel);
      for (const node of nodes) {
        const textLen = (node.innerText || "").trim().length;
        const pCount = node.querySelectorAll("p").length;
        const score = textLen + pCount * 80;
        if (textLen >= 200 && score > bestScore) {
          bestScore = score;
          bestEl = node;
        }
      }
      if (bestEl && bestScore >= 800) return bestEl;
    }

    // Fallback: score block containers by paragraph text density
    const candidates = document.querySelectorAll("div, section");
    for (const el of candidates) {
      if (isLikelyNoiseElement(el)) continue;
      const directPs = Array.from(el.querySelectorAll("p")).filter(
        (p) => (p.innerText || "").trim().length >= 30
      );
      if (directPs.length < 3) continue;
      const textLen = directPs.reduce((sum, p) => sum + (p.innerText || "").trim().length, 0);
      const linkLen = Array.from(el.querySelectorAll("a")).reduce(
        (sum, a) => sum + (a.innerText || "").trim().length,
        0
      );
      const linkDensity = textLen > 0 ? linkLen / textLen : 1;
      if (linkDensity > 0.45) continue;
      const score = textLen * (1 - linkDensity);
      if (score > bestScore) {
        bestScore = score;
        bestEl = el;
      }
    }

    return bestEl || document.body;
  }

  function isVisible(el) {
    try {
      const style = window.getComputedStyle(el);
      return style.display !== "none" && style.visibility !== "hidden" && style.opacity !== "0";
    } catch {
      return true;
    }
  }

  function extractBlocks(root) {
    const blocks = [];
    const seenText = new Set();
    const seenImg = new Set();

    function pushTextBlock(type, text, extra = {}) {
      const clean = text.replace(/\u00a0/g, " ").replace(/\s+/g, " ").trim();
      if (!clean) return;
      if (type === "paragraph" && clean.length < 10) return;
      const key = `${type}::${clean}`;
      if (seenText.has(key)) return;
      seenText.add(key);
      blocks.push({ type, text: clean, ...extra });
    }

    function pushImage(img) {
      if (!isVisible(img)) return;
      const src = resolveImgSrc(img);
      if (!src || seenImg.has(src)) return;

      const w = img.naturalWidth || img.width || 0;
      const h = img.naturalHeight || img.height || 0;
      // Skip tiny UI icons / avatars / 1x1 tracking pixels when dimensions are known
      if ((w > 0 && w < 100) || (h > 0 && h < 80)) return;

      seenImg.add(src);
      const figure = img.closest("figure");
      const figCaption = figure?.querySelector("figcaption")?.innerText?.trim() || "";
      const alt = figCaption || (img.getAttribute("alt") || "").trim();
      blocks.push({ type: "image", url: src, alt });
    }

    function walk(node) {
      if (!node || node.nodeType !== 1) return;
      if (isLikelyNoiseElement(node) || !isVisible(node)) return;

      const tag = node.tagName.toLowerCase();

      if (tag === "img") {
        pushImage(node);
        return;
      }

      if (tag === "pre") {
        const codeText = (node.innerText || node.textContent || "").trim();
        if (codeText.length >= 2) {
          blocks.push({ type: "code", text: codeText.slice(0, 6000) });
        }
        return;
      }

      if (tag === "h1" || tag === "h2" || tag === "h3" || tag === "h4") {
        const level = tag === "h1" ? 1 : tag === "h2" ? 2 : 3;
        pushTextBlock("heading", node.innerText || "", { level });
        return;
      }

      if (tag === "blockquote") {
        const imgs = node.querySelectorAll("img");
        imgs.forEach(pushImage);
        pushTextBlock("quote", node.innerText || "");
        return;
      }

      if (tag === "li") {
        const imgs = node.querySelectorAll("img");
        imgs.forEach(pushImage);
        pushTextBlock("list_item", node.innerText || "");
        return;
      }

      if (tag === "p") {
        const imgs = node.querySelectorAll("img");
        const text = (node.innerText || "").trim();
        if (text) pushTextBlock("paragraph", text);
        imgs.forEach(pushImage);
        return;
      }

      if (tag === "figure") {
        const imgs = node.querySelectorAll("img");
        imgs.forEach(pushImage);
        return;
      }

      // Container element: recurse into children
      const children = Array.from(node.children);
      if (children.length === 0) {
        const text = (node.innerText || "").trim();
        if (text.length >= 30) {
          pushTextBlock("paragraph", text);
        }
        return;
      }

      for (const child of children) {
        walk(child);
      }
    }

    walk(root);
    return blocks.slice(0, 300);
  }

  const root = pickContentRoot();
  const title =
    getMeta([
      'meta[property="og:title"]',
      'meta[name="twitter:title"]',
      "#activity-name",
      "article h1",
      "main h1",
      "h1",
    ]) || document.title.trim();

  const author =
    getMeta([
      'meta[name="author"]',
      'meta[property="article:author"]',
      "#js_name",
      '[rel="author"]',
    ]) || window.location.hostname.replace(/^www\./, "");

  const summary = getMeta([
    'meta[property="og:description"]',
    'meta[name="description"]',
    'meta[name="twitter:description"]',
  ]);

  const blocks = extractBlocks(root);

  // Drop duplicated H1 matching page title at index 0
  if (
    blocks.length > 0 &&
    blocks[0].type === "heading" &&
    blocks[0].text.toLowerCase() === title.toLowerCase()
  ) {
    blocks.shift();
  }

  return {
    title,
    author,
    summary,
    sourceUrl: window.location.href,
    blocks,
  };
})();
