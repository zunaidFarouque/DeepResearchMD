(function (root) {
  "use strict";

  const DEFAULT_PREFS = {
    includeCitations: true,
    includeSources: true,
    includeToc: false,
    tocLinks: true,
    syncScroll: true,
    visualMode: "compact",
    imageMode: "zip",
    theme: "dark",
    frontmatter: {
      enabled: false,
      fields: {
        title: true,
        source: true,
        platform: true,
        account: false,
        exportedAt: true,
        exporter: true
      }
    }
  };

  function sanitizeHtmlFragment(html) {
    if (typeof html !== "string" || !html) return "";
    return html
      .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, "")
      .replace(/\son[a-z]+\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, "")
      .replace(/(href|src)\s*=\s*(["'])\s*javascript:[^"']*\2/gi, '$1=$2#$2');
  }

  function renderMarkdownToHtmlWithMath(md, deps = {}) {
    const guards = deps.MarkdownGuards || root.MarkdownGuards;
    const markedLib = deps.marked || root.marked;
    const katexLib = deps.katex || root.katex;

    if (!guards || !markedLib) {
      return sanitizeHtmlFragment(String(md || ""));
    }

    const { text, math } = guards.extractProtectedMath(md || "");
    const rawHtml =
      typeof markedLib.parse === "function"
        ? markedLib.parse(text, { gfm: true, breaks: false })
        : markedLib(text);

    let safeHtml = sanitizeHtmlFragment(rawHtml);

    if (math && math.size > 0) {
      safeHtml = safeHtml.replace(
        /<span data-drm-math="(\d+)" data-display="(0|1)"><\/span>/g,
        (_, id, disp) => {
          const entry = math.get(id);
          if (!entry) return "";
          if (katexLib && typeof katexLib.renderToString === "function") {
            try {
              return katexLib.renderToString(entry.latex, {
                displayMode: disp === "1",
                throwOnError: false
              });
            } catch {
              return `<code>${entry.latex}</code>`;
            }
          }
          return disp === "1" ? `<div class="katex-display">${entry.latex}</div>` : `<span>${entry.latex}</span>`;
        }
      );
    }

    return safeHtml;
  }

  function buildDownloadArtifact(options) {
    const {
      markdown,
      images,
      baseFilename,
      imageMode,
      visualCleaner
    } = options;

    const cleanBase = (baseFilename || "gemini-report").replace(/\.(md|zip)$/i, "");
    const hasImages = Array.isArray(images) && images.length > 0;

    if (imageMode === "zip" && hasImages && visualCleaner && typeof visualCleaner.buildZipArchive === "function") {
      const entries = [{ name: `${cleanBase}.md`, data: markdown }];
      for (let i = 0; i < images.length; i++) {
        const img = images[i];
        if (img && img.path && img.src && img.src.startsWith("data:")) {
          entries.push({
            name: img.path,
            data: visualCleaner.dataUrlToUint8Array(img.src)
          });
        }
      }
      return {
        isZip: true,
        filename: `${cleanBase}.zip`,
        mimeType: "application/zip",
        content: visualCleaner.buildZipArchive(entries)
      };
    }

    return {
      isZip: false,
      filename: `${cleanBase}.md`,
      mimeType: "text/markdown;charset=utf-8",
      content: markdown
    };
  }

  function renderMathInDom(container, katexLib) {
    if (!container || !katexLib || typeof katexLib.render !== "function") return;
    const mathNodes = container.querySelectorAll("[data-math]");
    for (let i = 0; i < mathNodes.length; i++) {
      const el = mathNodes[i];
      const latex = el.getAttribute("data-math") || el.textContent || "";
      const isDisplay = el.tagName.toLowerCase() === "div" || el.classList.contains("math-block");
      try {
        katexLib.render(latex, el, { displayMode: isDisplay, throwOnError: false });
      } catch {
        // Leave fallback text intact
      }
    }
  }

  async function initPreviewApp() {
    if (typeof document === "undefined") return;

    const stored =
      typeof chrome !== "undefined" && chrome.storage && chrome.storage.local
        ? await chrome.storage.local.get(["previewData", "prefs"])
        : {};

    const report = stored.previewData || {
      title: "Gemini Report",
      url: "",
      platform: "Gemini Deep Research",
      theme: "dark",
      exportedAt: new Date().toISOString(),
      html: "<p>No report loaded yet. Trigger <strong>Export to Markdown</strong> from Gemini Deep Research.</p>",
      sourcesTitle: "Sources",
      sources: []
    };

    const prefs = Object.assign({}, DEFAULT_PREFS, stored.prefs || {});
    prefs.frontmatter = Object.assign({}, DEFAULT_PREFS.frontmatter, (stored.prefs && stored.prefs.frontmatter) || {});
    prefs.frontmatter.fields = Object.assign(
      {},
      DEFAULT_PREFS.frontmatter.fields,
      (stored.prefs && stored.prefs.frontmatter && stored.prefs.frontmatter.fields) || {}
    );
    if (!stored.prefs && report.theme) {
      prefs.theme = report.theme;
    }

    const els = {
      metaSummary: document.getElementById("report-meta-summary"),
      filenameInput: document.getElementById("filename-input"),
      filenameExt: document.getElementById("filename-ext"),
      btnSettings: document.getElementById("btn-settings"),
      settingsDrawer: document.getElementById("settings-drawer"),
      btnTheme: document.getElementById("btn-theme"),
      btnCopy: document.getElementById("btn-copy"),
      btnDownload: document.getElementById("btn-download"),
      leftRendered: document.getElementById("left-rendered"),
      leftHtml: document.getElementById("left-html"),
      rightPreview: document.getElementById("right-preview"),
      rightMarkdown: document.getElementById("right-markdown"),
      optCitations: document.getElementById("opt-citations"),
      optSources: document.getElementById("opt-sources"),
      optToc: document.getElementById("opt-toc"),
      optTocLinks: document.getElementById("opt-toc-links"),
      optSyncScroll: document.getElementById("opt-sync-scroll"),
      optVisualMode: document.getElementById("opt-visual-mode"),
      optImageMode: document.getElementById("opt-image-mode"),
      optFmEnabled: document.getElementById("opt-fm-enabled"),
      optFmTitle: document.getElementById("opt-fm-title"),
      optFmSource: document.getElementById("opt-fm-source"),
      optFmPlatform: document.getElementById("opt-fm-platform"),
      optFmAccount: document.getElementById("opt-fm-account"),
      optFmExportedAt: document.getElementById("opt-fm-exportedAt"),
      optFmExporter: document.getElementById("opt-fm-exporter")
    };

    const slugger = root.VisualCleaner ? root.VisualCleaner.slugifySegment : (s) => String(s || "gemini-report").toLowerCase().replace(/[^a-z0-9]+/g, "-");
    els.filenameInput.value = slugger(report.title || "gemini-report", 48) || "gemini-report";
    els.metaSummary.textContent = `${report.title || "Gemini Report"} · ${(report.sources || []).length} sources`;

    let currentMarkdown = "";
    let currentImages = [];
    const sandboxFrames = new Map();

    function applyTheme(theme) {
      document.documentElement.setAttribute("data-theme", theme);
      for (const iframe of sandboxFrames.values()) {
        if (iframe.contentWindow) {
          iframe.contentWindow.postMessage({ type: "APPLY_THEME", theme }, "*");
        }
      }
    }

    function savePrefs() {
      if (typeof chrome !== "undefined" && chrome.storage && chrome.storage.local) {
        chrome.storage.local.set({ prefs }).catch(() => {});
      }
    }

    function syncControlsFromPrefs() {
      els.optCitations.checked = prefs.includeCitations;
      els.optSources.checked = prefs.includeSources;
      els.optToc.checked = prefs.includeToc;
      els.optTocLinks.checked = prefs.tocLinks;
      els.optSyncScroll.checked = prefs.syncScroll;
      els.optVisualMode.value = prefs.visualMode;
      els.optImageMode.value = prefs.imageMode;
      els.optFmEnabled.checked = prefs.frontmatter.enabled;
      els.optFmTitle.checked = prefs.frontmatter.fields.title;
      els.optFmSource.checked = prefs.frontmatter.fields.source;
      els.optFmPlatform.checked = prefs.frontmatter.fields.platform;
      els.optFmAccount.checked = prefs.frontmatter.fields.account;
      els.optFmExportedAt.checked = prefs.frontmatter.fields.exportedAt;
      els.optFmExporter.checked = prefs.frontmatter.fields.exporter;
    }

    function mountLeftPane() {
      const safeLeftHtml = sanitizeHtmlFragment(report.html || "");
      els.leftRendered.innerHTML = safeLeftHtml;
      els.leftHtml.textContent = report.html || "";

      renderMathInDom(els.leftRendered, root.katex);

      sandboxFrames.clear();
      const markers = els.leftRendered.querySelectorAll(".drm-visual-report[data-visual-html]");
      for (let i = 0; i < markers.length; i++) {
        const marker = markers[i];
        const id = `vis-${i + 1}`;
        const title = marker.getAttribute("data-visual-title") || `Visual Report ${i + 1}`;
        let visualHtml = "";
        try {
          visualHtml = decodeURIComponent(marker.getAttribute("data-visual-html") || "");
        } catch {
          visualHtml = marker.getAttribute("data-visual-html") || "";
        }

        const wrap = document.createElement("div");
        wrap.className = "drm-sandbox-wrap";

        const header = document.createElement("div");
        header.className = "drm-sandbox-header";
        header.textContent = title;

        const iframe = document.createElement("iframe");
        iframe.className = "drm-sandbox-iframe";
        iframe.src = "visual-sandbox.html";
        iframe.addEventListener("load", () => {
          if (iframe.contentWindow) {
            iframe.contentWindow.postMessage(
              { type: "RENDER_VISUAL", id, html: visualHtml, theme: prefs.theme },
              "*"
            );
          }
        });

        sandboxFrames.set(id, iframe);
        wrap.appendChild(header);
        wrap.appendChild(iframe);
        marker.replaceWith(wrap);
      }
    }

    function recomputeOutput() {
      const result = root.DeepResearchParser.convertHtmlToMarkdown(report.html || "", {
        includeCitations: prefs.includeCitations,
        includeSources: prefs.includeSources,
        includeToc: prefs.includeToc,
        tocLinks: prefs.tocLinks,
        visualMode: prefs.visualMode,
        imageMode: prefs.imageMode,
        frontmatter: prefs.frontmatter,
        reportTitle: els.filenameInput.value.trim() || report.title,
        meta: {
          title: report.title,
          url: report.url,
          platform: report.platform,
          account: report.account || "",
          exportedAt: report.exportedAt
        },
        sources: report.sources || [],
        sourcesTitle: report.sourcesTitle || "Sources"
      });

      currentMarkdown = result.markdown;
      currentImages = result.images || [];

      els.rightMarkdown.textContent = currentMarkdown;
      els.rightPreview.innerHTML = renderMarkdownToHtmlWithMath(currentMarkdown);

      const willZip = prefs.imageMode === "zip" && currentImages.length > 0;
      els.filenameExt.textContent = willZip ? ".zip" : ".md";
      els.btnDownload.textContent = willZip ? "Download .zip" : "Download .md";
    }

    window.addEventListener("message", (event) => {
      const data = event && event.data;
      if (!data || data.type !== "VISUAL_HEIGHT" || !data.id) return;
      const frame = sandboxFrames.get(data.id);
      if (frame && typeof data.height === "number") {
        frame.style.height = `${Math.max(120, Math.ceil(data.height))}px`;
      }
    });

    document.querySelectorAll(".seg-btn").forEach((btn) => {
      btn.addEventListener("click", () => {
        const pane = btn.dataset.pane;
        const view = btn.dataset.view;
        document.querySelectorAll(`.seg-btn[data-pane="${pane}"]`).forEach((b) => b.classList.remove("active"));
        btn.classList.add("active");

        if (pane === "left") {
          els.leftRendered.hidden = view !== "rendered";
          els.leftHtml.hidden = view !== "html";
        } else {
          els.rightPreview.hidden = view !== "preview";
          els.rightMarkdown.hidden = view !== "markdown";
        }
      });
    });

    els.btnSettings.addEventListener("click", () => {
      const nextHidden = !els.settingsDrawer.hidden;
      els.settingsDrawer.hidden = nextHidden;
      els.btnSettings.setAttribute("aria-expanded", String(!nextHidden));
    });

    els.btnTheme.addEventListener("click", () => {
      prefs.theme = prefs.theme === "dark" ? "light" : "dark";
      applyTheme(prefs.theme);
      savePrefs();
    });

    els.filenameInput.addEventListener("blur", () => {
      recomputeOutput();
    });

    const bindPrefChange = (el, updater) => {
      el.addEventListener("change", () => {
        updater();
        savePrefs();
        recomputeOutput();
      });
    };

    bindPrefChange(els.optCitations, () => { prefs.includeCitations = els.optCitations.checked; });
    bindPrefChange(els.optSources, () => { prefs.includeSources = els.optSources.checked; });
    bindPrefChange(els.optToc, () => { prefs.includeToc = els.optToc.checked; });
    bindPrefChange(els.optTocLinks, () => { prefs.tocLinks = els.optTocLinks.checked; });
    bindPrefChange(els.optSyncScroll, () => { prefs.syncScroll = els.optSyncScroll.checked; });
    bindPrefChange(els.optVisualMode, () => { prefs.visualMode = els.optVisualMode.value; });
    bindPrefChange(els.optImageMode, () => { prefs.imageMode = els.optImageMode.value; });
    bindPrefChange(els.optFmEnabled, () => { prefs.frontmatter.enabled = els.optFmEnabled.checked; });
    bindPrefChange(els.optFmTitle, () => { prefs.frontmatter.fields.title = els.optFmTitle.checked; });
    bindPrefChange(els.optFmSource, () => { prefs.frontmatter.fields.source = els.optFmSource.checked; });
    bindPrefChange(els.optFmPlatform, () => { prefs.frontmatter.fields.platform = els.optFmPlatform.checked; });
    bindPrefChange(els.optFmAccount, () => { prefs.frontmatter.fields.account = els.optFmAccount.checked; });
    bindPrefChange(els.optFmExportedAt, () => { prefs.frontmatter.fields.exportedAt = els.optFmExportedAt.checked; });
    bindPrefChange(els.optFmExporter, () => { prefs.frontmatter.fields.exporter = els.optFmExporter.checked; });

    els.btnCopy.addEventListener("click", async () => {
      try {
        await navigator.clipboard.writeText(currentMarkdown);
        const orig = els.btnCopy.textContent;
        els.btnCopy.textContent = "Copied!";
        setTimeout(() => { els.btnCopy.textContent = orig; }, 1400);
      } catch {
        els.btnCopy.textContent = "Copy failed";
      }
    });

    els.btnDownload.addEventListener("click", () => {
      const artifact = buildDownloadArtifact({
        markdown: currentMarkdown,
        images: currentImages,
        baseFilename: els.filenameInput.value.trim() || "gemini-report",
        imageMode: prefs.imageMode,
        visualCleaner: root.VisualCleaner
      });
      const blob = new Blob([artifact.content], { type: artifact.mimeType });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = artifact.filename;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    });

    let syncingScroll = false;
    els.leftRendered.addEventListener("scroll", () => {
      if (!prefs.syncScroll || syncingScroll) return;
      const maxLeft = els.leftRendered.scrollHeight - els.leftRendered.clientHeight;
      const maxRight = els.rightPreview.scrollHeight - els.rightPreview.clientHeight;
      if (maxLeft <= 0 || maxRight <= 0) return;
      syncingScroll = true;
      els.rightPreview.scrollTop = (els.leftRendered.scrollTop / maxLeft) * maxRight;
      requestAnimationFrame(() => { syncingScroll = false; });
    });

    syncControlsFromPrefs();
    applyTheme(prefs.theme);
    mountLeftPane();
    recomputeOutput();
  }

  if (typeof document !== "undefined") {
    if (document.readyState === "loading") {
      document.addEventListener("DOMContentLoaded", initPreviewApp);
    } else {
      initPreviewApp();
    }
  }

  const api = {
    DEFAULT_PREFS,
    sanitizeHtmlFragment,
    renderMarkdownToHtmlWithMath,
    buildDownloadArtifact
  };

  if (typeof module !== "undefined" && module.exports) {
    module.exports = api;
  }
  if (root) {
    root.DeepResearchPreview = api;
  }
})(typeof globalThis !== "undefined" ? globalThis : this);
