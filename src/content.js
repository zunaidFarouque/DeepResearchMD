(function () {
  "use strict";

  const EXPORT_MENU_BTN_SEL = '[data-test-id="export-menu-button"]';
  const MENU_INJECTED_ATTR = "data-drm-injected";
  const SAFE_PROTOCOLS = new Set(["http:", "https:", "mailto:", "tel:"]);

  let lastClickedReportContainer = null;
  let isExporting = false;
  const scannedReportUrls = new Set();
  const PAGE_LOAD_TS = Math.floor(
    (typeof performance !== "undefined" && performance.timeOrigin) || Date.now()
  );

  function injectHostStyles() {
    if (document.getElementById("drm-host-styles")) return;
    const style = document.createElement("style");
    style.id = "drm-host-styles";
    style.textContent = `
      @keyframes drm-subtle-glow {
        0%, 100% { box-shadow: 0 0 0 1px rgba(128, 128, 128, 0.22); }
        50% { box-shadow: 0 0 0 2px rgba(99, 102, 241, 0.38); }
      }
      [data-test-id="export-menu-button"][data-drm-tracked="1"] {
        border-radius: 999px;
        animation: drm-subtle-glow 3.6s ease-in-out infinite;
      }
      #drm-page-toast {
        position: fixed;
        bottom: 24px;
        left: 50%;
        transform: translateX(-50%) translateY(8px);
        z-index: 2147483647;
        display: inline-flex;
        align-items: center;
        gap: 8px;
        padding: 9px 16px;
        border-radius: 999px;
        background: #18181b;
        color: #fafafa;
        border: 1px solid rgba(255, 255, 255, 0.14);
        box-shadow: 0 10px 30px rgba(0, 0, 0, 0.32);
        font: 500 13px/1.3 -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
        opacity: 0;
        pointer-events: none;
        transition: opacity 0.2s ease, transform 0.2s ease;
      }
      #drm-page-toast.drm-visible {
        opacity: 1;
        transform: translateX(-50%) translateY(0);
      }
    `;
    (document.head || document.documentElement).appendChild(style);
  }

  function showPageToast(message) {
    let toast = document.getElementById("drm-page-toast");
    if (!toast) {
      toast = document.createElement("div");
      toast.id = "drm-page-toast";
      document.body.appendChild(toast);
    }
    toast.textContent = message;
    toast.classList.add("drm-visible");
    clearTimeout(toast._drmTimer);
    toast._drmTimer = setTimeout(() => {
      toast.classList.remove("drm-visible");
    }, 3000);
  }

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
      if (stored === "Bard-Dark-Theme" || (stored && stored.toLowerCase().includes("dark"))) return "dark";
      if (stored === "Bard-Light-Theme" || (stored && stored.toLowerCase().includes("light"))) return "light";
    } catch {
      // Ignore storage access errors
    }
    return "system";
  }

  function extractAccountEmail() {
    const emailRe = /[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/;
    const candidates = document.querySelectorAll("[aria-label], [data-email], [title]");
    for (let i = 0; i < candidates.length; i++) {
      const el = candidates[i];
      const vals = [
        el.getAttribute("data-email"),
        el.getAttribute("aria-label"),
        el.getAttribute("title")
      ];
      for (const v of vals) {
        if (!v) continue;
        const m = v.match(emailRe);
        if (m) return m[0];
      }
    }
    return "";
  }

  function extractLanguage() {
    const raw = (document.documentElement.lang || navigator.language || "en").trim();
    const primary = raw.split(/[-_]/)[0].toLowerCase();
    return primary || "en";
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

  function findSourceListsContainer() {
    const panel =
      (lastClickedReportContainer &&
        document.contains(lastClickedReportContainer) &&
        lastClickedReportContainer.closest("deep-research-immersive-panel")) ||
      document.querySelector("deep-research-immersive-panel");
    return (
      (panel && panel.querySelector("deep-research-source-lists, .deep-research-source-lists")) ||
      document.querySelector("deep-research-source-lists, .deep-research-source-lists")
    );
  }

  function extractSources() {
    const container = findSourceListsContainer();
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
          title: (titleEl && titleEl.textContent.trim()) || "Unknown",
          domain: (domainEl && domainEl.textContent.trim()) || "",
          url
        });
      } else {
        const titleEl = item.querySelector(".display-name, .title");
        sources.push({
          type: "file",
          index,
          title: (titleEl && titleEl.textContent.trim()) || "Unknown",
          domain: "",
          url: ""
        });
      }
    }

    return { sourcesTitle, sources };
  }

  async function requestVisualSources() {
    try {
      const resp = await chrome.runtime.sendMessage({
        type: "GET_VISUAL_SOURCES",
        minTimestamp: PAGE_LOAD_TS - 2000
      });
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

    const deadline = Date.now() + 4000;
    while (missing.length > 0 && Date.now() < deadline) {
      await new Promise((r) => setTimeout(r, 250));
      sources = await requestVisualSources();
      missing = getUnmatched(sources);
    }

    if (missing.length > 0) {
      for (const wp of missing) {
        const iframe = wp.querySelector("iframe");
        const src = iframe ? iframe.getAttribute("src") || iframe.src || "" : "(no src)";
        console.debug("[DeepResearchMD] Missing visual frame:", src);
      }
    }

    return sources;
  }

  function cloneAndPrepareReportDom(reportEl, visualSources) {
    const clone = reportEl.cloneNode(true);

    const junkSelectors = [
      "deep-research-source-lists",
      ".deep-research-source-lists",
      "deep-research-panel-toolbar",
      ".share-export-toolbar",
      '[class*="toolbar"]',
      '[class*="thinking-panel"]',
      '[class*="research-process"]',
      "thinking-panel",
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

    // Append cloned source list HTML so left-pane preview displays used sources 1-to-1 with right pane
    const sourceListEl = findSourceListsContainer();
    if (sourceListEl) {
      const sourceClone = sourceListEl.cloneNode(true);
      const headingBtn = sourceClone.querySelector('[data-test-id="used-sources-button"]');
      if (headingBtn) {
        const h3 = document.createElement("h3");
        h3.textContent = headingBtn.textContent.trim() || "Sources";
        headingBtn.replaceWith(h3);
      }
      // Remove secondary "other/unused sources" lists so left pane matches 1..N used sources
      const extraLists = sourceClone.querySelectorAll(".source-list:not(.used-sources)");
      for (let i = 0; i < extraLists.length; i++) {
        extraLists[i].remove();
      }
      const extraBtns = sourceClone.querySelectorAll("button:not([data-test-id='used-sources-button'])");
      for (let i = 0; i < extraBtns.length; i++) {
        extraBtns[i].remove();
      }
      clone.appendChild(sourceClone);
    }

    return clone.innerHTML;
  }

  function createScopedProgressOverlay(panelEl, abortController, skipController) {
    const host = document.createElement("div");
    host.id = "drm-export-overlay-host";
    const rect = panelEl && typeof panelEl.getBoundingClientRect === "function"
      ? panelEl.getBoundingClientRect()
      : null;

    const top = rect && rect.height > 0 ? `${Math.max(0, rect.top)}px` : "0";
    const left = rect && rect.width > 0 ? `${Math.max(0, rect.left)}px` : "0";
    const width = rect && rect.width > 0 ? `${rect.width}px` : "100vw";
    const height = rect && rect.height > 0 ? `${rect.height}px` : "100vh";

    host.style.cssText = [
      "position: fixed",
      `top: ${top}`,
      `left: ${left}`,
      `width: ${width}`,
      `height: ${height}`,
      "z-index: 999999",
      "pointer-events: auto"
    ].join("; ");

    const shadow = host.attachShadow({ mode: "open" });
    shadow.innerHTML = `
      <style>
        .backdrop {
          width: 100%;
          height: 100%;
          display: flex;
          align-items: center;
          justify-content: center;
          background: rgba(9, 9, 11, 0.68);
          backdrop-filter: blur(6px);
          -webkit-backdrop-filter: blur(6px);
          font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
          color: #fafafa;
          box-sizing: border-box;
          padding: 20px;
        }
        .card {
          width: 100%;
          max-width: 360px;
          background: #18181b;
          border: 1px solid rgba(255, 255, 255, 0.14);
          border-radius: 14px;
          padding: 20px 22px;
          box-shadow: 0 20px 50px rgba(0, 0, 0, 0.45);
          display: flex;
          flex-direction: column;
          gap: 12px;
        }
        .top-row {
          display: flex;
          align-items: center;
          gap: 12px;
        }
        .spinner {
          width: 20px;
          height: 20px;
          border-radius: 50%;
          border: 2.5px solid rgba(255, 255, 255, 0.18);
          border-top-color: #818cf8;
          animation: drm-spin 0.8s linear infinite;
          flex-shrink: 0;
        }
        @keyframes drm-spin {
          to { transform: rotate(360deg); }
        }
        .status {
          font-size: 13.5px;
          font-weight: 600;
          line-height: 1.35;
          color: #fafafa;
        }
        .helper {
          font-size: 12px;
          line-height: 1.4;
          color: #a1a1aa;
          margin: 0;
        }
        .track {
          width: 100%;
          height: 6px;
          border-radius: 999px;
          background: rgba(255, 255, 255, 0.1);
          overflow: hidden;
        }
        .fill {
          height: 100%;
          width: 0%;
          border-radius: 999px;
          background: #818cf8;
          transition: width 0.18s ease;
        }
        .footer {
          display: flex;
          align-items: center;
          justify-content: space-between;
          gap: 10px;
          margin-top: 2px;
        }
        .meta {
          font-size: 11.5px;
          color: #a1a1aa;
          font-variant-numeric: tabular-nums;
        }
        .btn-row {
          display: flex;
          align-items: center;
          gap: 8px;
          flex-wrap: wrap;
          justify-content: flex-end;
        }
        .skip-btn {
          height: 30px;
          padding: 0 11px;
          border-radius: 7px;
          border: 1px solid rgba(129, 140, 248, 0.45);
          background: rgba(129, 140, 248, 0.16);
          color: #e0e7ff;
          font: 500 12px/1 inherit;
          cursor: pointer;
        }
        .skip-btn:hover {
          background: rgba(129, 140, 248, 0.28);
        }
        .skip-btn[hidden] {
          display: none;
        }
        .cancel-btn {
          height: 30px;
          padding: 0 12px;
          border-radius: 7px;
          border: 1px solid rgba(255, 255, 255, 0.16);
          background: rgba(255, 255, 255, 0.06);
          color: #fafafa;
          font: 500 12.5px/1 inherit;
          cursor: pointer;
        }
        .cancel-btn:hover {
          background: rgba(255, 255, 255, 0.14);
        }
      </style>
      <div class="backdrop" role="dialog" aria-modal="true" aria-label="Exporting report">
        <div class="card">
          <div class="top-row">
            <div class="spinner" aria-hidden="true"></div>
            <div class="status" id="drm-status">Preparing export…</div>
          </div>
          <p class="helper">Auto-scrolling report — please don't click inside the panel</p>
          <div class="track"><div class="fill" id="drm-fill"></div></div>
          <div class="footer">
            <span class="meta" id="drm-meta">0%</span>
            <div class="btn-row">
              <button type="button" class="skip-btn" id="drm-skip" hidden>Export Now (Skip Remaining)</button>
              <button type="button" class="cancel-btn" id="drm-cancel">Cancel</button>
            </div>
          </div>
        </div>
      </div>
    `;

    const statusEl = shadow.getElementById("drm-status");
    const fillEl = shadow.getElementById("drm-fill");
    const metaEl = shadow.getElementById("drm-meta");
    const skipBtn = shadow.getElementById("drm-skip");
    const cancelBtn = shadow.getElementById("drm-cancel");

    const onSkip = () => {
      if (skipController) skipController.abort();
    };
    const onCancel = () => {
      abortController.abort();
    };
    const onKeyDown = (e) => {
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        abortController.abort();
      }
    };

    skipBtn.addEventListener("click", onSkip);
    cancelBtn.addEventListener("click", onCancel);
    document.addEventListener("keydown", onKeyDown, true);
    document.body.appendChild(host);

    return {
      update({ percent = 0, message = "Exporting…", matchedCount = 0, totalCount = 0, elapsedWaitMs = 0 }) {
        const clamped = Math.max(0, Math.min(100, Math.round(percent)));
        statusEl.textContent = message;
        fillEl.style.width = `${clamped}%`;
        metaEl.textContent = totalCount > 0 ? `${clamped}% · ${matchedCount}/${totalCount} charts` : `${clamped}%`;
        if (elapsedWaitMs >= 3500) {
          skipBtn.hidden = false;
        }
      },
      destroy() {
        document.removeEventListener("keydown", onKeyDown, true);
        if (host.parentNode) host.parentNode.removeChild(host);
      }
    };
  }

  async function runExportPipeline() {
    if (isExporting) {
      return;
    }

    const reportEl = selectReportBodyElement();
    if (!reportEl) {
      console.warn("[DeepResearchMD] Could not locate Deep Research report body.");
      return;
    }

    const panelEl =
      document.querySelector("deep-research-immersive-panel") ||
      (reportEl.closest && reportEl.closest("deep-research-immersive-panel")) ||
      reportEl;
    const reportUrl = normalizeGeminiUrl(window.location.href);

    isExporting = true;
    const abortController = new AbortController();
    const skipController = new AbortController();
    const overlay = createScopedProgressOverlay(panelEl, abortController, skipController);

    try {
      let visualSources = {};
      if (window.VisualHydrator) {
        const res = await window.VisualHydrator.hydrateVisualReports({
          panelEl,
          reportEl,
          reportUrl,
          scannedUrls: scannedReportUrls,
          requestVisualSources,
          matchVisualSource: window.VisualCleaner && window.VisualCleaner.matchVisualSource,
          signal: abortController.signal,
          skipSignal: skipController.signal,
          onProgress: (info) => overlay.update(info)
        });
        visualSources = res.sources || {};
      } else {
        visualSources = await resolveVisualSourcesWithRetry(reportEl);
      }

      if (abortController.signal.aborted) {
        return;
      }

      console.debug("[DeepResearchMD] content fetched visual sources:", Object.keys(visualSources).length);
      overlay.update({ percent: 96, message: "Building Markdown preview…" });
      const title = extractTitle(reportEl);
      const html = cloneAndPrepareReportDom(reportEl, visualSources);
      const { sourcesTitle, sources } = extractSources();

      const payload = {
        title,
        url: reportUrl,
        platform: "Gemini Deep Research",
        account: extractAccountEmail(),
        theme: detectGeminiTheme(),
        language: extractLanguage(),
        exportedAt: new Date().toISOString(),
        html,
        sourcesTitle,
        sources
      };

      if (abortController.signal.aborted) {
        return;
      }

      overlay.update({ percent: 100, message: "Opening preview…" });
      await chrome.runtime.sendMessage({
        type: "STORE_PREVIEW_DATA",
        data: payload
      });
    } catch (err) {
      if (err && err.name === "AbortError") {
        showPageToast("Export cancelled.");
        return;
      }
      throw err;
    } finally {
      overlay.destroy();
      isExporting = false;
    }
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
      "height: 1px; margin: 6px 12px; background: currentColor; opacity: 0.12;";

    const item = document.createElement("button");
    item.type = "button";
    item.setAttribute("role", "menuitem");
    item.setAttribute("data-test-id", "drm-export-markdown-button");
    item.className = "mat-mdc-menu-item mat-focus-indicator";
    item.style.cssText = [
      "display: flex",
      "align-items: center",
      "justify-content: space-between",
      "gap: 10px",
      "width: calc(100% - 16px)",
      "margin: 4px 8px",
      "padding: 8px 10px",
      "min-height: 40px",
      "border: 1px solid rgba(128, 128, 128, 0.2)",
      "border-radius: 8px",
      "background: rgba(128, 128, 128, 0.06)",
      "color: inherit",
      "font: 500 13.5px/1.2 inherit",
      "text-align: left",
      "cursor: pointer",
      "transition: background 0.15s ease, border-color 0.15s ease"
    ].join("; ");

    const leftWrap = document.createElement("span");
    leftWrap.style.cssText = "display: inline-flex; align-items: center; gap: 10px; min-width: 0;";

    const iconBadge = document.createElement("span");
    iconBadge.setAttribute("aria-hidden", "true");
    iconBadge.style.cssText =
      "display: inline-flex; align-items: center; justify-content: center; width: 22px; height: 22px; border-radius: 6px; background: rgba(99, 102, 241, 0.14); color: inherit; flex-shrink: 0;";
    iconBadge.innerHTML =
      '<svg width="13" height="13" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M8 2.5v8m0 0-3-3m3 3 3-3M3 13.5h10"/></svg>';

    const labelSpan = document.createElement("span");
    labelSpan.textContent = "Export to Markdown";

    leftWrap.appendChild(iconBadge);
    leftWrap.appendChild(labelSpan);

    const badgePill = document.createElement("span");
    badgePill.textContent = "MD";
    badgePill.style.cssText =
      "font-size: 10px; font-weight: 700; letter-spacing: 0.05em; padding: 2px 6px; border-radius: 999px; border: 1px solid rgba(128, 128, 128, 0.28); opacity: 0.78; flex-shrink: 0;";

    item.appendChild(leftWrap);
    item.appendChild(badgePill);

    item.addEventListener("mouseenter", () => {
      item.style.background = "rgba(128, 128, 128, 0.14)";
      item.style.borderColor = "rgba(128, 128, 128, 0.36)";
    });
    item.addEventListener("mouseleave", () => {
      item.style.background = "rgba(128, 128, 128, 0.06)";
      item.style.borderColor = "rgba(128, 128, 128, 0.2)";
    });
    item.addEventListener("click", (e) => {
      e.preventDefault();
      e.stopPropagation();
      const backdrop = document.querySelector(".cdk-overlay-backdrop");
      if (backdrop) backdrop.click();
      runExportPipeline().catch((err) => {
        console.error("[DeepResearchMD] Export failed:", err);
        showPageToast("Export failed: unable to extract or store report.");
      });
    });

    menu.appendChild(divider);
    menu.appendChild(item);
  }

  function startObserver() {
    injectHostStyles();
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
