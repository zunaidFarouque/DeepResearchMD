(function () {
  "use strict";

  const EXPORT_MENU_BTN_SEL = '[data-test-id="export-menu-button"]';
  const MENU_INJECTED_ATTR = "data-drm-injected";
  const SAFE_PROTOCOLS = new Set(["http:", "https:", "mailto:", "tel:"]);

  let lastClickedReportContainer = null;

  function isSafeUrl(rawUrl) {
    if (!rawUrl || typeof rawUrl !== "string") return false;
    const trimmed = rawUrl.trim();
    if (!trimmed) return false;
    if (trimmed.startsWith("#") || trimmed.startsWith("/")) return true;
    try {
      const parsed = new URL(trimmed, window.location.origin);
      return SAFE_PROTOCOLS.has(parsed.protocol);
    } catch {
      return false;
    }
  }

  function normalizeGeminiUrl(rawUrl) {
    try {
      const u = new URL(rawUrl);
      u.pathname = u.pathname.replace(/\/u\/\d+(\/|$)/, "/");
      return u.toString();
    } catch {
      return rawUrl;
    }
  }

  function detectGeminiTheme() {
    if (
      document.body.classList.contains("dark-theme") ||
      document.documentElement.classList.contains("dark-theme") ||
      document.documentElement.getAttribute("data-theme") === "dark"
    ) {
      return "dark";
    }
    try {
      const stored = window.localStorage.getItem("Bard-Color-Theme");
      if (stored && stored.toLowerCase().includes("dark")) return "dark";
    } catch {
      // Ignore storage access errors
    }
    if (window.matchMedia && window.matchMedia("(prefers-color-scheme: dark)").matches) {
      return "dark";
    }
    return "light";
  }

  function resolveReportContainerFromButton(btn) {
    if (!btn || typeof btn.closest !== "function") return null;
    const direct = btn.closest(
      "deep-research-immersive-panel, .model-response-message-content, .markdown-main-panel"
    );
    if (direct) return direct;

    let cur = btn.parentElement;
    while (cur && cur !== document.body) {
      if (
        cur.querySelector(
          ".model-response-message-content, .markdown-main-panel, deep-research-immersive-panel"
        )
      ) {
        return cur;
      }
      cur = cur.parentElement;
    }
    return null;
  }

  function bindExportButtonTracking(root = document) {
    const buttons = root.querySelectorAll(EXPORT_MENU_BTN_SEL);
    for (let i = 0; i < buttons.length; i++) {
      const btn = buttons[i];
      if (btn.dataset.drmTracked) continue;
      btn.dataset.drmTracked = "1";
      btn.addEventListener(
        "mousedown",
        () => {
          lastClickedReportContainer = resolveReportContainerFromButton(btn);
        },
        true
      );
    }
  }

  function selectReportBodyElement() {
    const scope =
      lastClickedReportContainer && document.contains(lastClickedReportContainer)
        ? lastClickedReportContainer
        : document;

    const selectors = [
      "deep-research-immersive-panel .markdown-main-panel",
      '[class*="report-body"]',
      '[class*="content-body"]',
      "deep-research-immersive-panel",
      ".markdown-main-panel",
      ".model-response-message-content"
    ];

    for (const sel of selectors) {
      const el = scope.querySelector(sel) || (scope.matches && scope.matches(sel) ? scope : null);
      if (el) return el;
    }
    if (scope !== document) {
      for (const sel of selectors) {
        const el = document.querySelector(sel);
        if (el) return el;
      }
    }
    return null;
  }

  function extractTitle(reportEl) {
    const panel = document.querySelector("deep-research-immersive-panel");
    const candidates = [
      panel && panel.querySelector("h1"),
      reportEl && reportEl.querySelector("h1"),
      document.querySelector(".markdown-main-panel h1"),
      document.querySelector("h1")
    ];
    for (const h1 of candidates) {
      const text = h1 && h1.textContent ? h1.textContent.trim() : "";
      if (text) return text;
    }
    return "Gemini Report";
  }

  function extractSources() {
    const container = document.querySelector(
      "deep-research-source-lists, .deep-research-source-lists"
    );
    if (!container) {
      return { sourcesTitle: "Sources", sources: [] };
    }

    const titleBtn = container.querySelector('[data-test-id="used-sources-button"]');
    const sourcesTitle =
      (titleBtn && titleBtn.textContent && titleBtn.textContent.trim()) || "Sources";

    const listEl = container.querySelector(".source-list.used-sources") || container;
    const items = Array.from(listEl.children).filter((el) =>
      /^browse-.*-item$/i.test(el.tagName)
    );

    const sources = [];
    for (let i = 0; i < items.length; i++) {
      const item = items[i];
      const tag = item.tagName.toLowerCase();
      const index = i + 1;

      if (tag === "browse-web-item") {
        const titleEl = item.querySelector(".sub-title, .title");
        const domainEl = item.querySelector(".display-name, .domain");
        const linkEl = item.querySelector("a[href]");
        const rawHref = linkEl ? linkEl.getAttribute("href") || linkEl.href : "";
        const url = isSafeUrl(rawHref) ? rawHref : "";

        sources.push({
          type: "web",
          index,
          title: (titleEl && titleEl.textContent.trim()) || domainEl?.textContent.trim() || `Source ${index}`,
          domain: (domainEl && domainEl.textContent.trim()) || "",
          url
        });
      } else {
        const titleEl = item.querySelector(".display-name, .title");
        sources.push({
          type: "file",
          index,
          title: (titleEl && titleEl.textContent.trim()) || `Source ${index}`,
          domain: "",
          url: ""
        });
      }
    }

    return { sourcesTitle, sources };
  }

  async function requestVisualSources() {
    try {
      const resp = await chrome.runtime.sendMessage({ type: "GET_VISUAL_SOURCES" });
      return (resp && resp.sources) || {};
    } catch {
      return {};
    }
  }

  async function resolveVisualSourcesWithRetry(liveReportEl) {
    let sources = await requestVisualSources();
    const previews = Array.from(liveReportEl.querySelectorAll("web-preview"));
    if (previews.length === 0 || !window.VisualCleaner) {
      return sources;
    }

    const getUnmatched = (srcMap) =>
      previews.filter((wp) => {
        const iframe = wp.querySelector("iframe");
        const src = iframe ? iframe.getAttribute("src") || iframe.src || "" : "";
        return src && !window.VisualCleaner.matchVisualSource(src, srcMap);
      });

    let missing = getUnmatched(sources);
    if (missing.length === 0) {
      return sources;
    }

    for (const wp of missing) {
      const iframe = wp.querySelector("iframe") || wp;
      try {
        iframe.scrollIntoView({ behavior: "instant", block: "center" });
      } catch {
        // Ignore scroll errors
      }
    }

    const deadline = Date.now() + 2500;
    while (missing.length > 0 && Date.now() < deadline) {
      await new Promise((r) => setTimeout(r, 250));
      sources = await requestVisualSources();
      missing = getUnmatched(sources);
    }

    if (missing.length > 0) {
      for (const wp of missing) {
        const iframe = wp.querySelector("iframe");
        const src = iframe ? iframe.getAttribute("src") || iframe.src || "" : "(no src)";
        console.warn("[DeepResearchMD] Missing visual frame:", src);
      }
    }

    return sources;
  }

  function cloneAndPrepareReportDom(reportEl, visualSources) {
    const clone = reportEl.cloneNode(true);

    const junkSelectors = [
      "deep-research-source-lists",
      ".deep-research-source-lists",
      '[class*="toolbar"]',
      '[class*="thinking"]',
      "model-thoughts",
      ".thoughts-container"
    ];
    for (const sel of junkSelectors) {
      const nodes = clone.querySelectorAll(sel);
      for (let i = 0; i < nodes.length; i++) {
        nodes[i].remove();
      }
    }

    if (window.VisualCleaner) {
      window.VisualCleaner.replaceWebPreviewsWithVisualMarkers(clone, visualSources);
    }

    return clone.innerHTML;
  }

  async function runExportPipeline() {
    const reportEl = selectReportBodyElement();
    if (!reportEl) {
      console.warn("[DeepResearchMD] Could not locate Deep Research report body.");
      return;
    }

    const visualSources = await resolveVisualSourcesWithRetry(reportEl);
    const title = extractTitle(reportEl);
    const html = cloneAndPrepareReportDom(reportEl, visualSources);
    const { sourcesTitle, sources } = extractSources();

    const payload = {
      title,
      url: normalizeGeminiUrl(window.location.href),
      platform: "Gemini Deep Research",
      theme: detectGeminiTheme(),
      language: document.documentElement.lang || "en",
      exportedAt: new Date().toISOString(),
      html,
      sourcesTitle,
      sources
    };

    await chrome.runtime.sendMessage({
      type: "STORE_PREVIEW_DATA",
      data: payload
    });
  }

  function injectMenuOptionIfApplicable(overlayPane) {
    if (!document.querySelector("deep-research-immersive-panel")) {
      return;
    }

    const menu = overlayPane.querySelector('[role="menu"], [role="listbox"]');
    if (!menu || menu.getAttribute(MENU_INJECTED_ATTR) === "true") {
      return;
    }

    if (
      menu.querySelector('[data-test-id="pin-button"]') ||
      menu.querySelector('[data-test-id="rename-button"]') ||
      menu.querySelector('[data-test-id="delete-button"]')
    ) {
      return;
    }

    const isExportOrShareMenu =
      menu.querySelector('[data-test-id="export-to-docs-button"]') ||
      menu.querySelector('[data-test-id="share-button"]');
    if (!isExportOrShareMenu) {
      return;
    }

    menu.setAttribute(MENU_INJECTED_ATTR, "true");

    const divider = document.createElement("div");
    divider.setAttribute("role", "separator");
    divider.style.cssText =
      "height: 1px; margin: 4px 0; background: currentColor; opacity: 0.14;";

    const item = document.createElement("button");
    item.type = "button";
    item.setAttribute("role", "menuitem");
    item.setAttribute("data-test-id", "drm-export-markdown-button");
    item.className = "mat-mdc-menu-item mat-focus-indicator";
    item.style.cssText =
      "display: flex; align-items: center; gap: 12px; width: 100%; padding: 0 16px; min-height: 44px; border: 0; background: transparent; color: inherit; font: inherit; text-align: left; cursor: pointer;";

    const iconSpan = document.createElement("span");
    iconSpan.textContent = "⬇";
    iconSpan.setAttribute("aria-hidden", "true");
    iconSpan.style.cssText = "font-size: 16px; width: 20px; text-align: center; opacity: 0.85;";

    const labelSpan = document.createElement("span");
    labelSpan.textContent = "Export to Markdown";

    item.appendChild(iconSpan);
    item.appendChild(labelSpan);

    item.addEventListener("mouseenter", () => {
      item.style.background = "rgba(128, 128, 128, 0.12)";
    });
    item.addEventListener("mouseleave", () => {
      item.style.background = "transparent";
    });
    item.addEventListener("click", (e) => {
      e.preventDefault();
      e.stopPropagation();
      const backdrop = document.querySelector(".cdk-overlay-backdrop");
      if (backdrop) backdrop.click();
      runExportPipeline().catch((err) => {
        console.error("[DeepResearchMD] Export failed:", err);
      });
    });

    menu.appendChild(divider);
    menu.appendChild(item);
  }

  function startObserver() {
    bindExportButtonTracking(document);

    const observer = new MutationObserver((mutations) => {
      for (let i = 0; i < mutations.length; i++) {
        const added = mutations[i].addedNodes;
        for (let j = 0; j < added.length; j++) {
          const node = added[j];
          if (node.nodeType !== 1) continue;

          if (node.matches && node.matches(EXPORT_MENU_BTN_SEL)) {
            bindExportButtonTracking(node.parentElement || document);
          } else if (node.querySelector && node.querySelector(EXPORT_MENU_BTN_SEL)) {
            bindExportButtonTracking(node);
          }

          if (node.matches && node.matches(".cdk-overlay-pane")) {
            injectMenuOptionIfApplicable(node);
          } else if (node.querySelectorAll) {
            const panes = node.querySelectorAll(".cdk-overlay-pane");
            for (let p = 0; p < panes.length; p++) {
              injectMenuOptionIfApplicable(panes[p]);
            }
          }
        }
      }
    });

    if (document.body) {
      observer.observe(document.body, { childList: true, subtree: true });
    }
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", startObserver);
  } else {
    startObserver();
  }
})();
