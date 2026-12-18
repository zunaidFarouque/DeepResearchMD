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
    theme: "system",
    language: "auto",
    frontmatter: {
      enabled: true,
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

  const I18N = {
    en: {
      brandSubtitle: "Gemini Deep Research → Markdown",
      themeSystem: "System",
      themeLight: "Light",
      themeDark: "Dark",
      settings: "Settings",
      sourceHeader: "Source · Gemini HTML",
      outputHeader: "Output · Markdown",
      viewRendered: "Rendered",
      viewHtml: "HTML",
      viewPreview: "Preview",
      viewMarkdown: "Markdown",
      copy: "Copy",
      syncScroll: "Sync Scroll",
      exportSettings: "Export Settings",
      secContent: "Content",
      secFrontmatter: "Frontmatter",
      optSources: "Sources",
      optCitations: "Inline Citations",
      optToc: "Table of Contents",
      optTocLinks: "Clickable TOC Links",
      optVisualMode: "Visual Reports",
      visCompact: "AI-Compact",
      visRaw: "Raw HTML",
      visOff: "Off",
      optImageMode: "Images",
      optFmEnabled: "Enable Frontmatter",
      resetDefaults: "Reset defaults",
      sendFeedback: "Send feedback",
      autoSaved: "Auto-saved",
      reportIssue: "Report this issue",
      converted: "✓ Converted",
      downloadMd: "Download .md",
      downloadZip: "Download .zip",
      copiedToast: "Copied to clipboard",
      downloadedPrefix: "Downloaded "
    },
    zh: {
      brandSubtitle: "Gemini Deep Research → Markdown",
      themeSystem: "跟随系统",
      themeLight: "浅色",
      themeDark: "深色",
      settings: "设置",
      sourceHeader: "来源 · Gemini HTML",
      outputHeader: "输出 · Markdown",
      viewRendered: "渲染视图",
      viewHtml: "HTML",
      viewPreview: "预览",
      viewMarkdown: "Markdown",
      copy: "复制",
      syncScroll: "同步滚动",
      exportSettings: "导出设置",
      secContent: "内容选项",
      secFrontmatter: "YAML 元数据",
      optSources: "来源列表",
      optCitations: "行内引用",
      optToc: "目录 (TOC)",
      optTocLinks: "可点击目录链接",
      optVisualMode: "可视化报告",
      visCompact: "AI 精简",
      visRaw: "原始 HTML",
      visOff: "关闭",
      optImageMode: "图片处理",
      optFmEnabled: "启用 Frontmatter",
      resetDefaults: "恢复默认",
      sendFeedback: "反馈建议",
      autoSaved: "已自动保存",
      reportIssue: "报告此问题",
      converted: "✓ 已转换",
      downloadMd: "下载 .md",
      downloadZip: "下载 .zip",
      copiedToast: "已复制到剪贴板",
      downloadedPrefix: "已下载 "
    }
  };

  function cloneDefaultPrefs() {
    return JSON.parse(JSON.stringify(DEFAULT_PREFS));
  }

  const DISALLOWED_TAGS = new Set([
    "script", "style", "iframe", "object", "embed", "link", "meta", "base",
    "svg", "math", "form", "input", "button", "select", "textarea", "noscript", "template",
    "mat-icon", "sources-carousel-inline", "sources-carousel", "toolbar", "mat-icon-button"
  ]);
  const STRIP_CLASSES = [
    "hide-from-message-actions", "button-container", "action-buttons", "toolbar",
    "cdk-visually-hidden", "visually-hidden"
  ];
  const URL_ATTRS = new Set(["href", "src", "poster", "action", "formaction", "xlink:href", "ping"]);
  const SAFE_URL_PROTOCOLS = new Set(["http:", "https:", "mailto:", "tel:"]);

  function isSafePreviewUrl(raw) {
    if (!raw || typeof raw !== "string") return false;
    const t = raw.trim();
    if (!t) return false;
    if (t.startsWith("#") || t.startsWith("/")) return true;
    try {
      const u = new URL(t, "https://gemini.google.com");
      return SAFE_URL_PROTOCOLS.has(u.protocol);
    } catch {
      return false;
    }
  }

  function sanitizeHtmlFragment(html) {
    if (typeof html !== "string" || !html) return "";
    if (typeof document === "undefined") {
      return html
        .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, "")
        .replace(/\son[a-z]+\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, "")
        .replace(/(href|src)\s*=\s*(["'])\s*javascript:[^"']*\2/gi, '$1=$2#$2');
    }

    const tpl = document.createElement("template");
    tpl.innerHTML = html;

    const walk = (rootEl) => {
      const children = Array.from(rootEl.children || []);
      for (let i = 0; i < children.length; i++) {
        const el = children[i];
        const tag = el.tagName.toLowerCase();
        if (DISALLOWED_TAGS.has(tag) || STRIP_CLASSES.some((cls) => el.classList.contains(cls))) {
          el.remove();
          continue;
        }

        const attrs = Array.from(el.attributes);
        for (let j = 0; j < attrs.length; j++) {
          const attr = attrs[j];
          const name = attr.name.toLowerCase();
          if (
            name.startsWith("on") ||
            name === "srcdoc" ||
            name === "style" ||
            name === "srcset" ||
            name === "imagesrcset"
          ) {
            el.removeAttribute(attr.name);
            continue;
          }
          if (URL_ATTRS.has(name) && !isSafePreviewUrl(attr.value)) {
            el.removeAttribute(attr.name);
          }
        }

        if (tag === "a") {
          if (el.hasAttribute("href")) {
            el.setAttribute("target", "_blank");
          }
          el.setAttribute("rel", "noreferrer noopener");
        }

        walk(el);
      }
    };

    walk(tpl.content);
    return tpl.innerHTML;
  }

  function prepareLeftPaneHtmlWithMath(rawHtml) {
    if (typeof rawHtml !== "string" || !rawHtml) {
      return { safeHtml: "", mathMap: new Map() };
    }
    if (typeof document === "undefined") {
      return { safeHtml: sanitizeHtmlFragment(rawHtml), mathMap: new Map() };
    }

    const tpl = document.createElement("template");
    tpl.innerHTML = rawHtml;
    const mathMap = new Map();
    let counter = 0;

    const mathEls = Array.from(tpl.content.querySelectorAll("[data-math]"));
    for (let i = 0; i < mathEls.length; i++) {
      const el = mathEls[i];
      if (!el.isConnected && !tpl.content.contains(el)) continue;
      const latex = (el.getAttribute("data-math") || "").trim();
      if (!latex) continue;
      const isDisplay = el.classList.contains("math-block") || el.tagName.toLowerCase() === "div";
      const id = String(++counter);
      mathMap.set(id, { latex, isDisplay });

      const placeholder = document.createElement("span");
      placeholder.setAttribute("data-drm-left-math", id);
      placeholder.setAttribute("data-display", isDisplay ? "1" : "0");
      el.replaceWith(placeholder);
    }

    return {
      safeHtml: sanitizeHtmlFragment(tpl.innerHTML),
      mathMap
    };
  }

  function extractFootnotesForPreview(md) {
    const lines = String(md || "").split("\n");
    const definitions = new Map();
    const bodyLines = [];
    let inFence = false;
    let currentId = null;

    for (let i = 0; i < lines.length; i++) {
      const line = lines[i];
      if (/^(?:[ \t]*|> ?)(`{3,}|~{3,})/.test(line)) {
        inFence = !inFence;
        currentId = null;
        bodyLines.push(line);
        continue;
      }
      if (!inFence) {
        const defMatch = line.match(/^\[\^([a-zA-Z0-9_-]+)\]:\s*(.*)$/);
        if (defMatch) {
          currentId = defMatch[1];
          definitions.set(currentId, defMatch[2]);
          continue;
        }
        if (currentId && /^\s{2,}\S/.test(line)) {
          definitions.set(currentId, `${definitions.get(currentId)} ${line.trim()}`);
          continue;
        }
      }
      currentId = null;
      bodyLines.push(line);
    }

    let bodyMd = bodyLines.join("\n");
    const refOrder = [];
    if (definitions.size > 0) {
      // Replace inline [^id] outside fenced code and inline code
      const segments = bodyMd.split(/(```[\s\S]*?```|~~~[\s\S]*?~~~|`[^`\n]+`)/g);
      for (let i = 0; i < segments.length; i++) {
        if (i % 2 === 1) continue;
        segments[i] = segments[i].replace(/\[\^([a-zA-Z0-9_-]+)\]/g, (full, id) => {
          if (!definitions.has(id)) return full;
          if (!refOrder.includes(id)) refOrder.push(id);
          return `<sup><a id="fnref-${id}" href="#fn-${id}" data-footnote-ref>${id}</a></sup>`;
        });
      }
      bodyMd = segments.join("");
    }

    return { bodyMd, definitions, refOrder };
  }

  function renderMarkdownToHtmlWithMath(md, deps = {}) {
    const guards = deps.MarkdownGuards || root.MarkdownGuards;
    const markedLib = deps.marked || root.marked;
    const katexLib = deps.katex || root.katex;

    if (!guards || !markedLib) {
      return sanitizeHtmlFragment(String(md || ""));
    }

    const { bodyMd, definitions } = extractFootnotesForPreview(md || "");
    const { text, math } = guards.extractProtectedMath(bodyMd);
    const rawHtml =
      typeof markedLib.parse === "function"
        ? markedLib.parse(text, { gfm: true, breaks: false })
        : markedLib(text);

    let safeHtml = sanitizeHtmlFragment(rawHtml);

    if (definitions.size > 0) {
      const itemsHtml = [];
      for (const [id, defText] of definitions.entries()) {
        const inlineHtml =
          typeof markedLib.parseInline === "function"
            ? markedLib.parseInline(defText, { gfm: true })
            : defText;
        const safeDef = sanitizeHtmlFragment(inlineHtml);
        itemsHtml.push(
          `<li id="fn-${id}">${safeDef} <a href="#fnref-${id}" data-footnote-backref aria-label="Back to content">↩</a></li>`
        );
      }
      safeHtml += `<section class="footnotes"><ol>${itemsHtml.join("")}</ol></section>`;
    }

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
                throwOnError: false,
                strict: "ignore"
              });
            } catch {
              return `<code>${entry.latex}</code>`;
            }
          }
          return disp === "1"
            ? `<div class="katex-display">${entry.latex}</div>`
            : `<span>${entry.latex}</span>`;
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

  function computeDocumentStats(markdown, sources, language) {
    const raw = String(markdown || "");
    const uniqueRefs = new Set();
    const refRe = /\[\^([a-zA-Z0-9_-]+)\](?!:)/g;
    let m;
    while ((m = refRe.exec(raw)) !== null) {
      uniqueRefs.add(m[1]);
    }
    const defMatches = raw.match(/^\[\^[a-zA-Z0-9_-]+\]:/gm);
    const sourceCount = defMatches ? defMatches.length : (Array.isArray(sources) ? sources.length : 0);

    const stripped = raw
      .replace(/```[\s\S]*?```/g, " ")
      .replace(/~~~[\s\S]*?~~~/g, " ")
      .replace(/^\[\^[a-zA-Z0-9_-]+\]:.*$/gm, " ")
      .replace(/\[\^[a-zA-Z0-9_-]+\]/g, "")
      .replace(/!\[[^\]]*\]\([^)]*\)/g, " ")
      .replace(/\[([^\]]+)\]\([^)]*\)/g, "$1")
      .replace(/^[ \t]*(?:#{1,6}\s+|>\s*|\|.*\|$)/gm, (line) =>
        line.startsWith("|") ? line.replace(/\|/g, " ").replace(/---+/g, " ") : ""
      )
      .replace(/[*_~`]/g, "");

    const cjkMatches = stripped.match(/[\u4e00-\u9fff\u3040-\u30ff\uac00-\ud7af]/g) || [];
    const nonCjk = stripped.replace(/[\u4e00-\u9fff\u3040-\u30ff\uac00-\ud7af]/g, " ").trim();
    const nonCjkWords = nonCjk ? nonCjk.split(/\s+/).filter(Boolean).length : 0;
    const words = cjkMatches.length + nonCjkWords;
    const chars = stripped.replace(/\s+/g, "").length;

    let detectedLang = language || "en";
    if (!language || language === "auto") {
      if (/[\u3040-\u30ff]/.test(stripped)) detectedLang = "ja";
      else if (/[\uac00-\ud7af]/.test(stripped)) detectedLang = "ko";
      else if (/[\u4e00-\u9fff]/.test(stripped)) detectedLang = "zh-CN";
      else detectedLang = "en";
    }

    return {
      words,
      chars,
      citations: uniqueRefs.size,
      sources: sourceCount,
      language: detectedLang
    };
  }

  function interpolateAnchoredScroll(sourceY, srcAnchors, tgtAnchors) {
    if (!Array.isArray(srcAnchors) || !Array.isArray(tgtAnchors) || srcAnchors.length < 2 || tgtAnchors.length < 2) {
      return 0;
    }

    // Pair matching headings in order while always keeping start (0) and end
    const pairedSrc = [srcAnchors[0].y];
    const pairedTgt = [tgtAnchors[0].y];

    let tgtSearchFrom = 1;
    const tgtEndIdx = tgtAnchors.length - 1;
    for (let i = 1; i < srcAnchors.length - 1; i++) {
      const s = srcAnchors[i];
      for (let j = tgtSearchFrom; j < tgtEndIdx; j++) {
        if (tgtAnchors[j].text === s.text || (s.text && tgtAnchors[j].text.includes(s.text))) {
          pairedSrc.push(s.y);
          pairedTgt.push(tgtAnchors[j].y);
          tgtSearchFrom = j + 1;
          break;
        }
      }
    }

    pairedSrc.push(srcAnchors[srcAnchors.length - 1].y);
    pairedTgt.push(tgtAnchors[tgtAnchors.length - 1].y);

    if (sourceY <= pairedSrc[0]) return pairedTgt[0];
    const last = pairedSrc.length - 1;
    if (sourceY >= pairedSrc[last]) return pairedTgt[last];

    for (let i = 0; i < last; i++) {
      const s0 = pairedSrc[i];
      const s1 = pairedSrc[i + 1];
      if (sourceY >= s0 && sourceY <= s1) {
        const span = s1 - s0;
        const progress = span > 0 ? (sourceY - s0) / span : 0;
        return pairedTgt[i] + progress * (pairedTgt[i + 1] - pairedTgt[i]);
      }
    }
    return pairedTgt[last];
  }

  function renderMathInDom(container, katexLib) {
    if (!container || !katexLib || typeof katexLib.render !== "function") return;
    const mathNodes = container.querySelectorAll("[data-math]");
    for (let i = 0; i < mathNodes.length; i++) {
      const el = mathNodes[i];
      const latex = el.getAttribute("data-math") || el.textContent || "";
      const isDisplay = el.tagName.toLowerCase() === "div" || el.classList.contains("math-block");
      try {
        katexLib.render(latex, el, {
          displayMode: isDisplay,
          throwOnError: false,
          strict: "ignore"
        });
      } catch {
        // Leave fallback text intact
      }
    }
  }

  async function initPreviewApp() {
    if (typeof document === "undefined") return;

    let stored = {};
    let loadError = null;
    try {
      if (typeof chrome !== "undefined" && chrome.storage && chrome.storage.local) {
        stored = await chrome.storage.local.get(["previewData", "prefs"]);
      }
    } catch (err) {
      loadError = err;
    }

    const els = {
      workspaceShell: document.getElementById("workspace-shell"),
      stateFallback: document.getElementById("state-fallback"),
      stateTitle: document.getElementById("state-title"),
      stateDesc: document.getElementById("state-desc"),
      stateActions: document.getElementById("state-actions"),
      splitWorkspace: document.getElementById("split-workspace"),
      btnLang: document.getElementById("btn-lang"),
      langMenu: document.getElementById("lang-menu"),
      langCurrentLabel: document.getElementById("lang-current-label"),
      btnTheme: document.getElementById("btn-theme"),
      themeMenu: document.getElementById("theme-menu"),
      btnSettings: document.getElementById("btn-settings"),
      settingsPanel: document.getElementById("settings-panel"),
      btnSettingsClose: document.getElementById("btn-settings-close"),
      btnResetPrefs: document.getElementById("btn-reset-prefs"),
      filenameInput: document.getElementById("filename-input"),
      filenameExt: document.getElementById("filename-ext"),
      btnDownload: document.getElementById("btn-download"),
      btnDownloadLabel: document.getElementById("btn-download-label"),
      btnCopy: document.getElementById("btn-copy"),
      sourceSizeBadge: document.getElementById("source-size-badge"),
      outputStatusPill: document.getElementById("output-status-pill"),
      leftRendered: document.getElementById("left-rendered"),
      leftHtml: document.getElementById("left-html"),
      rightPreview: document.getElementById("right-preview"),
      rightMarkdown: document.getElementById("right-markdown"),
      btnSyncScroll: document.getElementById("btn-sync-scroll"),
      statsBar: document.getElementById("stats-bar"),
      actionToast: document.getElementById("action-toast"),
      actionToastText: document.getElementById("action-toast-text"),
      optSources: document.getElementById("opt-sources"),
      optCitations: document.getElementById("opt-citations"),
      rowCitations: document.getElementById("row-citations"),
      optToc: document.getElementById("opt-toc"),
      optTocLinks: document.getElementById("opt-toc-links"),
      rowTocLinks: document.getElementById("row-toc-links"),
      segVisualMode: document.getElementById("seg-visual-mode"),
      segImageMode: document.getElementById("seg-image-mode"),
      imageModeBlock: document.getElementById("image-mode-block"),
      badgeContentCount: document.getElementById("badge-content-count"),
      badgeFmCount: document.getElementById("badge-fm-count"),
      optFmEnabled: document.getElementById("opt-fm-enabled"),
      fmFieldsList: document.getElementById("fm-fields-list"),
      rowFmAccount: document.getElementById("row-fm-account"),
      optFmTitle: document.getElementById("opt-fm-title"),
      optFmSource: document.getElementById("opt-fm-source"),
      optFmPlatform: document.getElementById("opt-fm-platform"),
      optFmAccount: document.getElementById("opt-fm-account"),
      optFmExportedAt: document.getElementById("opt-fm-exportedAt"),
      optFmExporter: document.getElementById("opt-fm-exporter")
    };

    function showFallbackState(kind, detail) {
      els.stateFallback.hidden = false;
      els.splitWorkspace.hidden = true;
      if (kind === "quota") {
        els.stateTitle.textContent = "Storage Quota Exceeded";
        els.stateDesc.textContent = detail || "This report exceeds browser storage limits. Try disabling Raw HTML or large embedded visuals.";
        els.stateActions.hidden = false;
      } else if (kind === "error") {
        els.stateTitle.textContent = "Unable to Load Report";
        els.stateDesc.textContent = detail || "An unexpected error occurred while reading the exported report.";
        els.stateActions.hidden = false;
      } else {
        els.stateTitle.textContent = "No Report Loaded";
        els.stateDesc.textContent = "Open a Gemini Deep Research report and click Export to Markdown from the Share & Export menu.";
        els.stateActions.hidden = true;
      }
    }

    const urlParams = new URLSearchParams(window.location.search || "");
    if (urlParams.get("error") === "quota") {
      const bytes = Number(urlParams.get("size") || 0);
      const formattedSize =
        bytes > 0 ? `${(bytes / (1024 * 1024)).toFixed(2)} MB` : "unknown size";
      showFallbackState(
        "quota",
        `Report payload (${formattedSize}) exceeds browser storage limits. Try disabling Raw HTML or large embedded visuals.`
      );
      return;
    }

    if (loadError) {
      const msg = loadError && loadError.message ? loadError.message : String(loadError);
      showFallbackState(/quota/i.test(msg) ? "quota" : "error", msg);
      return;
    }

    if (!stored.previewData || !stored.previewData.html) {
      showFallbackState("empty");
      return;
    }

    const report = stored.previewData;
    let prefs = Object.assign(cloneDefaultPrefs(), stored.prefs || {});
    prefs.frontmatter = Object.assign(
      cloneDefaultPrefs().frontmatter,
      (stored.prefs && stored.prefs.frontmatter) || {}
    );
    prefs.frontmatter.fields = Object.assign(
      cloneDefaultPrefs().frontmatter.fields,
      (stored.prefs && stored.prefs.frontmatter && stored.prefs.frontmatter.fields) || {}
    );

    if (report.account) {
      els.rowFmAccount.hidden = false;
    }

    const slugger = root.VisualCleaner
      ? root.VisualCleaner.slugifySegment
      : (s) => String(s || "gemini-report").toLowerCase().replace(/[^a-z0-9]+/g, "-");
    els.filenameInput.value = slugger(report.title || "gemini-report", 48) || "gemini-report";

    const byteSize = new Blob([report.html || ""]).size;
    els.sourceSizeBadge.textContent = `${Math.max(1, Math.round(byteSize / 1024))} KB`;

    let currentMarkdown = "";
    let currentImages = [];
    const sandboxFrames = new Map();
    const systemDarkQuery = window.matchMedia ? window.matchMedia("(prefers-color-scheme: dark)") : null;

    function resolveEffectiveLang() {
      if (prefs.language === "zh") return "zh";
      if (prefs.language === "en") return "en";
      const pageLang = (report.language || navigator.language || "en").toLowerCase();
      return pageLang.startsWith("zh") ? "zh" : "en";
    }

    function t(key) {
      const dict = I18N[resolveEffectiveLang()] || I18N.en;
      return dict[key] || I18N.en[key] || key;
    }

    function applyTranslations() {
      document.querySelectorAll("[data-i18n]").forEach((el) => {
        const key = el.getAttribute("data-i18n");
        if (key) el.textContent = t(key);
      });
      els.langCurrentLabel.textContent =
        prefs.language === "auto" ? "Auto" : prefs.language === "zh" ? "中文" : "EN";
      els.outputStatusPill.textContent = t("converted");
      els.langMenu.querySelectorAll("[data-lang]").forEach((btn) => {
        btn.classList.toggle("selected", btn.dataset.lang === prefs.language);
      });
      updateDownloadButtonLabel();
    }

    function resolveEffectiveTheme() {
      if (prefs.theme === "light" || prefs.theme === "dark") return prefs.theme;
      return systemDarkQuery && systemDarkQuery.matches ? "dark" : "light";
    }

    function applyTheme() {
      const effective = resolveEffectiveTheme();
      if (prefs.theme === "system") {
        document.documentElement.removeAttribute("data-theme");
      } else {
        document.documentElement.setAttribute("data-theme", prefs.theme);
      }
      els.themeMenu.querySelectorAll("[data-theme-choice]").forEach((btn) => {
        btn.classList.toggle("selected", btn.dataset.themeChoice === prefs.theme);
      });
      for (const iframe of sandboxFrames.values()) {
        if (iframe.contentWindow) {
          iframe.contentWindow.postMessage({ type: "APPLY_THEME", theme: effective }, "*");
        }
      }
    }

    if (systemDarkQuery && typeof systemDarkQuery.addEventListener === "function") {
      systemDarkQuery.addEventListener("change", () => {
        if (prefs.theme === "system") applyTheme();
      });
    }

    function savePrefs() {
      if (typeof chrome !== "undefined" && chrome.storage && chrome.storage.local) {
        chrome.storage.local.set({ prefs }).catch(() => {});
      }
    }

    let toastTimer = null;
    function showToast(message) {
      els.actionToastText.textContent = message;
      els.actionToast.hidden = false;
      clearTimeout(toastTimer);
      toastTimer = setTimeout(() => {
        els.actionToast.hidden = true;
      }, 2200);
    }

    function updateDownloadButtonLabel() {
      const willZip = prefs.imageMode === "zip" && currentImages.length > 0 && prefs.visualMode === "compact";
      els.filenameExt.textContent = willZip ? ".zip" : ".md";
      els.btnDownloadLabel.textContent = willZip ? t("downloadZip") : t("downloadMd");
    }

    function updateSettingsUiState() {
      els.optSources.checked = prefs.includeSources;
      els.optCitations.checked = prefs.includeCitations;
      els.rowCitations.classList.toggle("disabled", !prefs.includeSources);
      els.optCitations.disabled = !prefs.includeSources;

      els.optToc.checked = prefs.includeToc;
      els.optTocLinks.checked = prefs.tocLinks;
      els.rowTocLinks.classList.toggle("disabled", !prefs.includeToc);
      els.optTocLinks.disabled = !prefs.includeToc;

      els.segVisualMode.querySelectorAll(".seg-btn").forEach((b) => {
        b.classList.toggle("active", b.dataset.value === prefs.visualMode);
      });
      els.segImageMode.querySelectorAll(".seg-btn").forEach((b) => {
        b.classList.toggle("active", b.dataset.value === prefs.imageMode);
      });
      els.imageModeBlock.hidden = prefs.visualMode !== "compact";

      const contentActive = [
        prefs.includeSources,
        prefs.includeSources && prefs.includeCitations,
        prefs.includeToc,
        prefs.visualMode !== "off"
      ].filter(Boolean).length;
      els.badgeContentCount.textContent = `${contentActive}/4`;

      els.optFmEnabled.checked = prefs.frontmatter.enabled;
      els.fmFieldsList.classList.toggle("disabled", !prefs.frontmatter.enabled);
      els.optFmTitle.checked = prefs.frontmatter.fields.title;
      els.optFmSource.checked = prefs.frontmatter.fields.source;
      els.optFmPlatform.checked = prefs.frontmatter.fields.platform;
      els.optFmAccount.checked = prefs.frontmatter.fields.account;
      els.optFmExportedAt.checked = prefs.frontmatter.fields.exportedAt;
      els.optFmExporter.checked = prefs.frontmatter.fields.exporter;

      const visibleFmKeys = ["title", "source", "platform", "exportedAt", "exporter"];
      if (report.account) visibleFmKeys.push("account");
      const fmActive = visibleFmKeys.filter((k) => prefs.frontmatter.fields[k]).length;
      els.badgeFmCount.textContent = prefs.frontmatter.enabled ? `${fmActive}/${visibleFmKeys.length}` : t("visOff");

      els.btnSyncScroll.classList.toggle("active", prefs.syncScroll);
      els.btnSyncScroll.setAttribute("aria-pressed", String(prefs.syncScroll));
    }

    function mountLeftPane() {
      const { safeHtml: safeLeftHtml, mathMap } = prepareLeftPaneHtmlWithMath(report.html || "");
      els.leftRendered.innerHTML = safeLeftHtml;
      els.leftHtml.textContent = report.html || "";

      if (root.katex && typeof root.katex.render === "function") {
        const placeholders = els.leftRendered.querySelectorAll("[data-drm-left-math]");
        for (let i = 0; i < placeholders.length; i++) {
          const el = placeholders[i];
          const entry = mathMap.get(el.getAttribute("data-drm-left-math"));
          if (!entry) continue;
          try {
            root.katex.render(entry.latex, el, {
              displayMode: entry.isDisplay,
              throwOnError: false,
              strict: "ignore"
            });
          } catch {
            el.textContent = entry.latex;
          }
        }
      }
      renderMathInDom(els.leftRendered, root.katex);

      sandboxFrames.clear();
      const effectiveTheme = resolveEffectiveTheme();
      const markers = els.leftRendered.querySelectorAll(
        ".drm-visual-report[data-visual-html], .drm-visual-report[data-visual-source], " +
        ".ext-visual-report[data-visual-html], .ext-visual-report[data-visual-source], " +
        ".deepmark-visual-report[data-visual-html], .deepmark-visual-report[data-visual-source]"
      );
      for (let i = 0; i < markers.length; i++) {
        const marker = markers[i];
        const id = `vis-${i + 1}`;
        const title = marker.getAttribute("data-visual-title") || `Visual Report ${i + 1}`;
        const rawEncoded =
          marker.getAttribute("data-visual-html") ||
          marker.getAttribute("data-visual-source") ||
          "";
        let visualHtml = "";
        try {
          visualHtml = decodeURIComponent(rawEncoded);
        } catch {
          visualHtml = rawEncoded;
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
              { type: "RENDER_VISUAL", id, html: visualHtml, theme: effectiveTheme },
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
        includeCitations: prefs.includeSources && prefs.includeCitations,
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

      els.rightPreview.querySelectorAll("blockquote").forEach((bq) => {
        const firstText = (bq.textContent || "").trim();
        if (/^(?:Interactive )?Visual Report:/i.test(firstText)) {
          bq.classList.add("drm-visual-callout");
        }
      });

      const stats = computeDocumentStats(currentMarkdown, report.sources, report.language);
      els.statsBar.textContent = `${stats.words.toLocaleString()} words · ${stats.chars.toLocaleString()} chars · ${stats.citations} citations · ${stats.sources} sources · ${stats.language}`;

      updateDownloadButtonLabel();
    }

    // ── Heading-Anchored Bidirectional Scroll Sync (Smooth Glide) ──
    const ignoreScrollUntil = new WeakMap();

    function getActiveRightScrollEl() {
      return els.rightPreview.hidden ? els.rightMarkdown : els.rightPreview;
    }

    function getDomHeadingAnchors(container) {
      const maxScroll = Math.max(0, container.scrollHeight - container.clientHeight);
      const anchors = [{ text: "__start__", y: 0 }];
      const containerRect = container.getBoundingClientRect();
      const headings = container.querySelectorAll("h1, h2, h3, h4");
      for (let i = 0; i < headings.length; i++) {
        const h = headings[i];
        const text = (h.textContent || "").trim().toLowerCase();
        const y = Math.max(0, Math.min(maxScroll, container.scrollTop + (h.getBoundingClientRect().top - containerRect.top) - 16));
        if (y > anchors[anchors.length - 1].y) {
          anchors.push({ text, y });
        }
      }
      if (maxScroll > anchors[anchors.length - 1].y) {
        anchors.push({ text: "__end__", y: maxScroll });
      } else if (anchors.length === 1) {
        anchors.push({ text: "__end__", y: maxScroll });
      }
      return anchors;
    }

    function getMarkdownHeadingAnchors(preEl) {
      const maxScroll = Math.max(0, preEl.scrollHeight - preEl.clientHeight);
      const anchors = [{ text: "__start__", y: 0 }];
      const textNode = preEl.firstChild;
      if (textNode && textNode.nodeType === 3) {
        const md = textNode.textContent || "";
        const preRect = preEl.getBoundingClientRect();
        const lines = md.split("\n");
        let offset = 0;
        let inFence = false;
        const range = document.createRange();

        for (let i = 0; i < lines.length; i++) {
          const line = lines[i];
          if (/^(?:[ \t]*|> ?)(`{3,}|~{3,})/.test(line)) {
            inFence = !inFence;
          } else if (!inFence) {
            const m = line.match(/^(#{1,4})\s+(.+)$/);
            if (m) {
              try {
                range.setStart(textNode, offset);
                range.setEnd(textNode, Math.min(md.length, offset + 1));
                const rect = range.getBoundingClientRect();
                const y = Math.max(0, Math.min(maxScroll, preEl.scrollTop + (rect.top - preRect.top) - 16));
                if (y > anchors[anchors.length - 1].y) {
                  anchors.push({ text: m[2].trim().toLowerCase(), y });
                }
              } catch {
                // Ignore range errors
              }
            }
          }
          offset += line.length + 1;
        }
      }
      if (maxScroll > anchors[anchors.length - 1].y) {
        anchors.push({ text: "__end__", y: maxScroll });
      } else if (anchors.length === 1) {
        anchors.push({ text: "__end__", y: maxScroll });
      }
      return anchors;
    }

    function getAnchorsForPane(el) {
      return el === els.rightMarkdown ? getMarkdownHeadingAnchors(el) : getDomHeadingAnchors(el);
    }

    function syncScrollByHeadings(sourceEl, targetEl) {
      if (!prefs.syncScroll) return;
      const now = performance.now();
      if (now < (ignoreScrollUntil.get(sourceEl) || 0)) return;

      ignoreScrollUntil.set(targetEl, now + 90);

      if (sourceEl.scrollTop <= 5) {
        targetEl.scrollTop = 0;
        return;
      }

      const srcAnchors = getAnchorsForPane(sourceEl);
      const tgtAnchors = getAnchorsForPane(targetEl);
      targetEl.scrollTop = interpolateAnchoredScroll(sourceEl.scrollTop, srcAnchors, tgtAnchors);
    }

    els.leftRendered.addEventListener("scroll", () => {
      syncScrollByHeadings(els.leftRendered, getActiveRightScrollEl());
    });
    els.rightPreview.addEventListener("click", (e) => {
      const link = e.target.closest("a[data-footnote-ref], a[data-footnote-backref]");
      if (!link) return;
      const href = link.getAttribute("href") || "";
      if (!href.startsWith("#")) return;
      const target = els.rightPreview.querySelector(`[id="${CSS.escape(href.slice(1))}"]`);
      if (target) {
        e.preventDefault();
        target.scrollIntoView({ behavior: "smooth", block: "center" });
      }
    });

    els.rightPreview.addEventListener("scroll", () => {
      if (!els.leftRendered.hidden) {
        syncScrollByHeadings(els.rightPreview, els.leftRendered);
      }
    });
    els.rightMarkdown.addEventListener("scroll", () => {
      if (!els.leftRendered.hidden) {
        syncScrollByHeadings(els.rightMarkdown, els.leftRendered);
      }
    });

    // ── Scoped Ctrl/Cmd+A in Raw Code Views ─────────────────────
    [els.leftHtml, els.rightMarkdown].forEach((codeEl) => {
      codeEl.addEventListener("keydown", (e) => {
        if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "a") {
          e.preventDefault();
          const range = document.createRange();
          range.selectNodeContents(codeEl);
          const sel = window.getSelection();
          sel.removeAllRanges();
          sel.addRange(range);
        }
      });
    });

    // ── Dropdowns & Outside Click ────────────────────────────────
    function closeAllDropdowns() {
      els.langMenu.hidden = true;
      els.btnLang.setAttribute("aria-expanded", "false");
      els.themeMenu.hidden = true;
      els.btnTheme.setAttribute("aria-expanded", "false");
      setSettingsOpen(false);
    }

    els.btnLang.addEventListener("click", (e) => {
      e.stopPropagation();
      const willOpen = els.langMenu.hidden;
      closeAllDropdowns();
      els.langMenu.hidden = !willOpen;
      els.btnLang.setAttribute("aria-expanded", String(willOpen));
    });

    els.btnTheme.addEventListener("click", (e) => {
      e.stopPropagation();
      const willOpen = els.themeMenu.hidden;
      closeAllDropdowns();
      els.themeMenu.hidden = !willOpen;
      els.btnTheme.setAttribute("aria-expanded", String(willOpen));
    });

    els.langMenu.addEventListener("click", (e) => {
      const btn = e.target.closest("[data-lang]");
      if (!btn) return;
      prefs.language = btn.dataset.lang;
      savePrefs();
      applyTranslations();
      closeAllDropdowns();
    });

    els.themeMenu.addEventListener("click", (e) => {
      const btn = e.target.closest("[data-theme-choice]");
      if (!btn) return;
      prefs.theme = btn.dataset.themeChoice;
      savePrefs();
      applyTheme();
      closeAllDropdowns();
    });

    document.addEventListener("click", (e) => {
      if (!e.target.closest(".dropdown")) closeAllDropdowns();
    });
    document.addEventListener("keydown", (e) => {
      if (e.key === "Escape") closeAllDropdowns();
    });

    // ── Settings Dropdown Toggle & Collapsibles ──────────────────
    function setSettingsOpen(open) {
      els.settingsPanel.hidden = !open;
      els.btnSettings.setAttribute("aria-expanded", String(open));
      els.btnSettings.classList.toggle("is-active", open);
    }

    els.btnSettings.addEventListener("click", (e) => {
      e.stopPropagation();
      const willOpen = els.settingsPanel.hidden;
      closeAllDropdowns();
      setSettingsOpen(willOpen);
    });
    els.btnSettingsClose.addEventListener("click", () => {
      setSettingsOpen(false);
    });

    document.querySelectorAll(".section-card-header").forEach((hdr) => {
      hdr.addEventListener("click", () => {
        const card = hdr.closest(".section-card");
        const collapsed = card.classList.toggle("collapsed");
        hdr.setAttribute("aria-expanded", String(!collapsed));
      });
    });

    // ── Segmented View Toggles ───────────────────────────────────
    document.querySelectorAll(".segmented[role='tablist'] .seg-btn").forEach((btn) => {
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

    // ── Settings Bindings ────────────────────────────────────────
    const bindChange = (el, fn) => {
      el.addEventListener("change", () => {
        fn();
        savePrefs();
        updateSettingsUiState();
        recomputeOutput();
      });
    };

    bindChange(els.optSources, () => { prefs.includeSources = els.optSources.checked; });
    bindChange(els.optCitations, () => { prefs.includeCitations = els.optCitations.checked; });
    bindChange(els.optToc, () => { prefs.includeToc = els.optToc.checked; });
    bindChange(els.optTocLinks, () => { prefs.tocLinks = els.optTocLinks.checked; });
    bindChange(els.optFmEnabled, () => { prefs.frontmatter.enabled = els.optFmEnabled.checked; });
    bindChange(els.optFmTitle, () => { prefs.frontmatter.fields.title = els.optFmTitle.checked; });
    bindChange(els.optFmSource, () => { prefs.frontmatter.fields.source = els.optFmSource.checked; });
    bindChange(els.optFmPlatform, () => { prefs.frontmatter.fields.platform = els.optFmPlatform.checked; });
    bindChange(els.optFmAccount, () => { prefs.frontmatter.fields.account = els.optFmAccount.checked; });
    bindChange(els.optFmExportedAt, () => { prefs.frontmatter.fields.exportedAt = els.optFmExportedAt.checked; });
    bindChange(els.optFmExporter, () => { prefs.frontmatter.fields.exporter = els.optFmExporter.checked; });

    els.segVisualMode.addEventListener("click", (e) => {
      const btn = e.target.closest("[data-value]");
      if (!btn) return;
      prefs.visualMode = btn.dataset.value;
      savePrefs();
      updateSettingsUiState();
      recomputeOutput();
    });

    els.segImageMode.addEventListener("click", (e) => {
      const btn = e.target.closest("[data-value]");
      if (!btn) return;
      prefs.imageMode = btn.dataset.value;
      savePrefs();
      updateSettingsUiState();
      recomputeOutput();
    });

    els.btnSyncScroll.addEventListener("click", () => {
      prefs.syncScroll = !prefs.syncScroll;
      savePrefs();
      updateSettingsUiState();
    });

    els.btnResetPrefs.addEventListener("click", () => {
      prefs = cloneDefaultPrefs();
      savePrefs();
      applyTheme();
      applyTranslations();
      updateSettingsUiState();
      recomputeOutput();
    });

    els.filenameInput.addEventListener("blur", () => {
      recomputeOutput();
    });

    els.btnCopy.addEventListener("click", async () => {
      try {
        await navigator.clipboard.writeText(currentMarkdown);
        showToast(t("copiedToast"));
      } catch {
        showToast("Clipboard unavailable");
      }
    });

    els.btnDownload.addEventListener("click", () => {
      const artifact = buildDownloadArtifact({
        markdown: currentMarkdown,
        images: currentImages,
        baseFilename: els.filenameInput.value.trim() || "gemini-report",
        imageMode: prefs.visualMode === "compact" ? prefs.imageMode : "off",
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
      showToast(`${t("downloadedPrefix")}${artifact.filename}`);
    });

    window.addEventListener("message", (event) => {
      const data = event && event.data;
      if (!data || data.type !== "VISUAL_HEIGHT" || !data.id) return;
      const frame = sandboxFrames.get(data.id);
      if (frame && typeof data.height === "number") {
        frame.style.height = `${Math.max(120, Math.ceil(data.height))}px`;
      }
    });

    applyTheme();
    applyTranslations();
    updateSettingsUiState();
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
    prepareLeftPaneHtmlWithMath,
    renderMarkdownToHtmlWithMath,
    buildDownloadArtifact,
    computeDocumentStats,
    interpolateAnchoredScroll
  };

  if (typeof module !== "undefined" && module.exports) {
    module.exports = api;
  }
  if (root) {
    root.DeepResearchPreview = api;
  }
})(typeof globalThis !== "undefined" ? globalThis : this);
