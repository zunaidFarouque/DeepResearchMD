(function (root) {
  "use strict";

  function getDependencies() {
    let guards = root.MarkdownGuards;
    let cleaner = root.VisualCleaner;
    if ((!guards || !cleaner) && typeof require === "function") {
      if (!guards) guards = require("./modules/markdown-guards.js");
      if (!cleaner) cleaner = require("./modules/visual-cleaner.js");
    }
    return { guards, cleaner };
  }

  const SAFE_PROTOCOLS = new Set(["http:", "https:", "mailto:", "tel:"]);
  const IGNORED_TAGS = new Set([
    "button",
    "mat-icon",
    "script",
    "style",
    "sources-carousel",
    "sources-carousel-inline",
    "deep-research-source-lists"
  ]);

  function isSafeHref(rawHref) {
    if (!rawHref || typeof rawHref !== "string") return false;
    const trimmed = rawHref.trim();
    if (!trimmed) return false;
    if (trimmed.startsWith("#") || trimmed.startsWith("/")) return true;
    try {
      const parsed = new URL(trimmed, "https://gemini.google.com");
      return SAFE_PROTOCOLS.has(parsed.protocol);
    } catch {
      return false;
    }
  }

  function slugifyHeading(text) {
    return String(text || "")
      .toLowerCase()
      .trim()
      .replace(/[^\w\s\u4e00-\u9fff-]/g, "")
      .replace(/\s+/g, "-")
      .replace(/-+/g, "-")
      .replace(/^-|-$/g, "");
  }

  function formatLocalTimestamp(raw) {
    const d = raw ? new Date(raw) : new Date();
    if (Number.isNaN(d.getTime())) return String(raw || "");
    const pad = (n) => String(n).padStart(2, "0");
    const yyyy = d.getFullYear();
    const mm = pad(d.getMonth() + 1);
    const dd = pad(d.getDate());
    const hh = pad(d.getHours());
    const min = pad(d.getMinutes());
    const ss = pad(d.getSeconds());
    const offsetMin = -d.getTimezoneOffset();
    const sign = offsetMin >= 0 ? "+" : "-";
    const absMin = Math.abs(offsetMin);
    const offH = pad(Math.floor(absMin / 60));
    const offM = pad(absMin % 60);
    return `${yyyy}-${mm}-${dd} ${hh}:${min}:${ss} ${sign}${offH}:${offM}`;
  }

  function escapeMarkdownLinkText(text) {
    return String(text || "").replace(/[\\[\]]/g, "\\$&");
  }

  function formatMarkdownLinkUrl(rawUrl) {
    const url = String(rawUrl || "").trim();
    if (/[\s()]/.test(url)) {
      return `<${url.replace(/>/g, "%3E")}>`;
    }
    return url;
  }

  function getFenceForContent(content) {
    const matches = String(content || "").match(/`{3,}/g) || [];
    let maxLen = 2;
    for (let i = 0; i < matches.length; i++) {
      if (matches[i].length > maxLen) maxLen = matches[i].length;
    }
    return "`".repeat(Math.max(3, maxLen + 1));
  }

  function extractCodeLanguage(el) {
    const dec = el.querySelector && el.querySelector(".code-block-decoration span");
    if (dec && dec.textContent && dec.textContent.trim()) {
      return dec.textContent.trim().toLowerCase();
    }
    const codeEl = el.querySelector ? el.querySelector("pre code, code") : null;
    const target = codeEl || el;
    const cls = (target.getAttribute && target.getAttribute("class")) || target.className || "";
    const match = cls.match(/language-([a-zA-Z0-9_+-]+)/);
    return match ? match[1].toLowerCase() : "";
  }

  function isIgnoredElement(el) {
    if (!el || el.nodeType !== 1) return false;
    const tag = el.tagName.toLowerCase();
    if (IGNORED_TAGS.has(tag)) return true;
    if (el.classList && el.classList.contains("button")) return true;
    if (el.classList && el.classList.contains("deep-research-source-lists")) return true;
    return false;
  }

  function escapeYamlString(val) {
    const str = String(val ?? "").replace(/\r?\n/g, " ");
    return `"${str.replace(/\\/g, "\\\\").replace(/"/g, '\\"')}"`;
  }

  function buildFrontmatter(meta, fmConfig) {
    if (!fmConfig || !fmConfig.enabled) return "";
    const fields = fmConfig.fields || {};
    const lines = ["---"];

    if (fields.title !== false && meta.title) {
      lines.push(`title: ${escapeYamlString(meta.title)}`);
    }
    if (fields.source !== false && meta.url) {
      lines.push(`source: ${escapeYamlString(meta.url)}`);
    }
    if (fields.platform !== false) {
      lines.push(`platform: ${escapeYamlString(meta.platform || "Gemini Deep Research")}`);
    }
    if (fields.account && meta.account) {
      lines.push(`account: ${escapeYamlString(meta.account)}`);
    }
    if (fields.exportedAt !== false && meta.exportedAt) {
      lines.push(`exportedAt: ${escapeYamlString(formatLocalTimestamp(meta.exportedAt))}`);
    }
    if (fields.exporter !== false) {
      lines.push(`exporter: ${escapeYamlString("DeepResearchMD 1.0")}`);
    }

    if (lines.length === 1) return "";
    lines.push("---");
    return lines.join("\n") + "\n\n";
  }

  function buildSourcesFooter(sources, sourcesTitle) {
    if (!Array.isArray(sources) || sources.length === 0) return "";
    const lines = [`### ${sourcesTitle || "Sources"}`, ""];
    for (let i = 0; i < sources.length; i++) {
      const s = sources[i];
      const idx = s.index != null ? s.index : i + 1;
      const title = s.title || "Unknown";
      const domainSuffix = s.domain ? ` - ${s.domain}` : "";
      if (s.type !== "file" && s.url && isSafeHref(s.url)) {
        const escapedTitle = escapeMarkdownLinkText(title);
        const formattedUrl = formatMarkdownLinkUrl(s.url);
        lines.push(`[^${idx}]: [${escapedTitle}](${formattedUrl})${domainSuffix}`);
      } else if (s.type !== "file") {
        lines.push(`[^${idx}]: ${title}${domainSuffix}`);
      } else {
        lines.push(`[^${idx}]: ${title}`);
      }
    }
    return lines.join("\n");
  }

  function buildTocMarkdown(headings, tocLinks) {
    const entries = headings.filter((h) => h.level >= 2);
    if (entries.length === 0) return "";
    const minLevel = Math.min(...entries.map((h) => h.level));
    const lines = ["## Table of Contents", ""];
    for (let i = 0; i < entries.length; i++) {
      const h = entries[i];
      const indent = "  ".repeat(Math.max(0, h.level - minLevel));
      const label = tocLinks ? `[${h.text}](#${slugifyHeading(h.text)})` : h.text;
      lines.push(`${indent}- ${label}`);
    }
    return lines.join("\n");
  }

  function convertHtmlToMarkdown(input, options = {}) {
    const { guards, cleaner } = getDependencies();
    const escapeCurrencyDollars = guards.escapeCurrencyDollars;
    const escapeSingleTildes =
      typeof guards.escapeSingleTildes === "function"
        ? guards.escapeSingleTildes
        : (t) => String(t || "").replace(/(?<!\\)(?<!~)~(?!~)/g, "\\~");
    const normalizeMarkdownOutsideFences = guards.normalizeMarkdownOutsideFences;

    const opts = {
      includeCitations: options.includeCitations !== false,
      includeSources: options.includeSources !== false,
      includeToc: Boolean(options.includeToc),
      tocLinks: options.tocLinks !== false,
      visualMode: options.visualMode || "compact",
      imageMode: options.imageMode || "zip",
      frontmatter: options.frontmatter || { enabled: false },
      meta: options.meta || {},
      sources: options.sources || [],
      sourcesTitle: options.sourcesTitle || "Sources"
    };

    let rootEl = null;
    if (typeof input === "string") {
      if (typeof DOMParser !== "undefined") {
        const doc = new DOMParser().parseFromString(`<body>${input}</body>`, "text/html");
        rootEl = doc.body;
      } else {
        throw new Error("DOMParser is unavailable; pass a DOM element in Node environments.");
      }
    } else if (input && typeof input.childNodes !== "undefined") {
      rootEl = input;
    } else {
      return { markdown: "", images: [] };
    }

    const reportTitle =
      (opts.meta && opts.meta.title) ||
      options.reportTitle ||
      "Gemini Report";
    const collectedImages = [];
    const usedImageFilenames = new Set();
    const imageCounterRef = { count: 0 };
    const headings = [];

    function renderChildren(node, ctx) {
      let out = "";
      const children = node.childNodes || [];
      for (let i = 0; i < children.length; i++) {
        const child = children[i];
        if (child.nodeType === 3 && !ctx.inCode && !ctx.inMath) {
          const raw = child.textContent || "";
          if (!/\S/.test(raw) && raw.includes("\n")) {
            continue;
          }
        }
        out += renderNode(child, ctx);
      }
      return out;
    }

    function renderInlineText(text, ctx) {
      if (!text) return "";
      if (ctx.inCode || ctx.inMath) return text;
      return escapeSingleTildes(escapeCurrencyDollars(text));
    }

    function renderTable(tableEl, ctx) {
      const allRows = Array.from(tableEl.querySelectorAll("tr"));
      if (allRows.length === 0) return "";

      const theadRow = tableEl.querySelector("thead tr");
      const headerTr = theadRow || allRows[0];
      const tbodyRows = Array.from(tableEl.querySelectorAll("tbody tr"));
      const rawBodyTrs =
        tbodyRows.length > 0
          ? tbodyRows
          : allRows.filter((tr) => tr !== headerTr);

      const getCells = (tr) =>
        Array.from(tr.children).filter(
          (c) => c.tagName && (c.tagName.toLowerCase() === "th" || c.tagName.toLowerCase() === "td")
        );

      const formatCell = (cell, isHeader) => {
        const paragraphs = Array.from(cell.children).filter(
          (c) => c.tagName && c.tagName.toLowerCase() === "p"
        );
        let cellText = "";
        if (paragraphs.length > 1) {
          cellText = paragraphs
            .map((p) => renderChildren(p, { ...ctx, inTableCell: true }).trim())
            .filter(Boolean)
            .join(isHeader ? " " : "<br>");
        } else {
          cellText = renderChildren(cell, { ...ctx, inTableCell: true }).trim();
          if (isHeader) {
            cellText = cellText.replace(/\s*\n+\s*/g, " ");
          } else {
            cellText = cellText.replace(/\n{2,}/g, "<br>").replace(/\n/g, "<br>");
          }
        }
        return cellText.replace(/\|/g, "\\|");
      };

      const headerCells = getCells(headerTr).map((c) => formatCell(c, true));
      const bodyParsed = [];
      for (let i = 0; i < rawBodyTrs.length; i++) {
        const cells = getCells(rawBodyTrs[i]);
        if (cells.length === 0) continue;
        bodyParsed.push(cells.map((c) => formatCell(c, false)));
      }

      const colCount = Math.max(headerCells.length, ...bodyParsed.map((r) => r.length), 0);
      if (colCount === 0) return "";

      const padRow = (r) => {
        const copy = r.slice();
        while (copy.length < colCount) copy.push("");
        return `| ${copy.join(" | ")} |`;
      };

      const headerRow = padRow(headerCells);
      const sepRow = `| ${Array(colCount).fill("---").join(" | ")} |`;
      const bodyRows = bodyParsed.map(padRow);

      return `\n\n${[headerRow, sepRow, ...bodyRows].join("\n")}\n\n`;
    }

    function renderList(listEl, ordered, ctx) {
      const items = Array.from(listEl.children).filter(
        (c) => c.tagName && c.tagName.toLowerCase() === "li"
      );
      if (items.length === 0) return "";

      const startAttr = ordered ? parseInt(listEl.getAttribute("start") || "1", 10) : 1;
      let num = Number.isFinite(startAttr) ? startAttr : 1;
      const indent = "  ".repeat(ctx.listDepth || 0);
      const lines = [];

      for (let i = 0; i < items.length; i++) {
        const li = items[i];
        const prefix = ordered ? `${num++}. ` : "- ";
        const rawContent = renderChildren(li, {
          ...ctx,
          listDepth: (ctx.listDepth || 0) + 1
        }).trim();

        const subLines = rawContent.split("\n").filter((line, idx) => idx === 0 || line.trim().length > 0);
        const firstLine = `${indent}${prefix}${subLines[0] || ""}`;
        const childIndent = `${indent}  `;
        const rest = subLines.slice(1).map((line) =>
          line.startsWith(childIndent) ? line : `${childIndent}${line}`
        );
        lines.push([firstLine, ...rest].join("\n"));
      }

      const hasMultiline = lines.some((l) => l.includes("\n"));
      const block = lines.join(hasMultiline && lines.length > 1 ? "\n\n" : "\n");
      return ctx.listDepth > 0 ? `\n${block}` : `\n\n${block}\n\n`;
    }

    function renderVisualMarker(el) {
      if (opts.visualMode === "off") return "";
      const encoded = el.getAttribute("data-visual-html");
      const title = el.getAttribute("data-visual-title") || "Visual Report";
      if (!encoded) {
        return `\n\n*[Interactive Visual Report: ${escapeCurrencyDollars(title)}]*\n\n`;
      }
      let rawHtml = "";
      try {
        rawHtml = decodeURIComponent(encoded);
      } catch {
        rawHtml = encoded;
      }

      if (opts.visualMode === "raw") {
        const cleaned = cleaner ? cleaner.cleanVisualReportHtml(rawHtml) : rawHtml;
        const fence = getFenceForContent(cleaned);
        return `\n\n${fence}html\n${cleaned.trim()}\n${fence}\n\n`;
      }

      if (cleaner && typeof cleaner.distillVisualReportDetails === "function") {
        const details = cleaner.distillVisualReportDetails(rawHtml, {
          imageMode: opts.imageMode,
          reportTitle,
          usedImageFilenames,
          imageCounterRef
        });
        if (Array.isArray(details.images) && details.images.length > 0) {
          collectedImages.push(...details.images);
        }
        return details.markdown ? `\n\n${details.markdown}\n\n` : "";
      }

      return `\n\n*[Interactive Visual Report: ${escapeCurrencyDollars(title)}]*\n\n`;
    }

    function renderNode(node, ctx = { listDepth: 0, inCode: false, inMath: false }) {
      if (!node) return "";

      if (node.nodeType === 3) {
        return renderInlineText(node.textContent || "", ctx);
      }
      if (node.nodeType !== 1) return "";
      if (isIgnoredElement(node)) return "";

      const tag = node.tagName.toLowerCase();

      if (node.classList && node.classList.contains("drm-visual-report")) {
        return renderVisualMarker(node);
      }

      if (node.hasAttribute && node.hasAttribute("data-math")) {
        const latex = (node.getAttribute("data-math") || node.textContent || "").trim();
        if (!latex) return "";
        const isBlock =
          tag === "div" || (node.classList && node.classList.contains("math-block"));
        return isBlock ? `\n\n$$\n${latex}\n$$\n\n` : `$${latex}$`;
      }

      if (tag === "source-footnote" || (node.classList && node.classList.contains("source-footnote"))) {
        if (!opts.includeCitations) return "";
        const sup = node.querySelector && node.querySelector("sup");
        const target = sup || node;
        const idxAttr = target.getAttribute && target.getAttribute("data-turn-source-index");
        const rawIdx = (idxAttr != null ? idxAttr : target.textContent || "").trim();
        return /^[1-9]\d*$/.test(rawIdx) ? `[^${rawIdx}]` : "";
      }

      if (tag === "code-block" || (node.classList && node.classList.contains("code-block"))) {
        const lang = extractCodeLanguage(node);
        const pre = node.querySelector ? node.querySelector("pre") : null;
        const codeText = (pre ? pre.textContent : node.textContent || "").replace(/\n+$/, "");
        const fence = getFenceForContent(codeText);
        return `\n\n${fence}${lang}\n${codeText}\n${fence}\n\n`;
      }

      if (tag === "pre") {
        const lang = extractCodeLanguage(node);
        const codeText = (node.textContent || "").replace(/\n+$/, "");
        const fence = getFenceForContent(codeText);
        return `\n\n${fence}${lang}\n${codeText}\n${fence}\n\n`;
      }

      if (tag === "code") {
        const raw = node.textContent || "";
        const ticks = raw.includes("`") ? "``" : "`";
        return `${ticks}${raw}${ticks}`;
      }

      if (/^h[1-6]$/.test(tag)) {
        const level = Number(tag[1]);
        const text = renderChildren(node, ctx).replace(/\s+/g, " ").trim();
        if (!text) return "";
        headings.push({ level, text });
        return `\n\n${"#".repeat(level)} ${text}\n\n`;
      }

      if (tag === "p") {
        const text = renderChildren(node, ctx).trim();
        return text ? `\n\n${text}\n\n` : "";
      }

      if (tag === "hr") return "\n\n---\n\n";
      if (tag === "br") return ctx.inTableCell ? "<br>" : "  \n";

      if (tag === "blockquote") {
        const inner = renderChildren(node, ctx).trim();
        if (!inner) return "";
        const quoted = inner
          .split("\n")
          .map((line) => (line ? `> ${line}` : ">"))
          .join("\n");
        return `\n\n${quoted}\n\n`;
      }

      if (tag === "strong" || tag === "b") {
        const inner = renderChildren(node, ctx);
        return inner.trim() ? `**${inner.trim()}**` : "";
      }

      if (tag === "em" || tag === "i") {
        const inner = renderChildren(node, ctx);
        return inner.trim() ? `*${inner.trim()}*` : "";
      }

      if (tag === "del" || tag === "s") {
        const inner = renderChildren(node, ctx);
        return inner.trim() ? `~~${inner.trim()}~~` : "";
      }

      if (tag === "a") {
        const href = node.getAttribute ? node.getAttribute("href") || "" : "";
        const inner = renderChildren(node, ctx).trim() || href;
        if (!href || !isSafeHref(href)) return inner;
        return `[${inner}](${href.trim()})`;
      }

      if (tag === "img") {
        const src = (node.getAttribute && node.getAttribute("src")) || "";
        const alt = (node.getAttribute && node.getAttribute("alt")) || "Image";
        return src ? `![${alt}](${src})` : "";
      }

      if (tag === "ul") return renderList(node, false, ctx);
      if (tag === "ol") return renderList(node, true, ctx);
      if (tag === "table") return renderTable(node, ctx);

      return renderChildren(node, ctx);
    }

    let bodyMd = renderChildren(rootEl, { listDepth: 0, inCode: false, inMath: false });
    bodyMd = normalizeMarkdownOutsideFences(bodyMd);

    if (opts.includeToc) {
      const toc = buildTocMarkdown(headings, opts.tocLinks);
      if (toc) {
        const h1Match = bodyMd.match(/^#\s+.+$/m);
        if (h1Match) {
          const idx = h1Match.index + h1Match[0].length;
          bodyMd = `${bodyMd.slice(0, idx)}\n\n${toc}${bodyMd.slice(idx)}`;
        } else {
          bodyMd = `${toc}\n\n${bodyMd}`;
        }
      }
    }

    if (opts.includeSources && opts.sources.length > 0) {
      const footer = buildSourcesFooter(opts.sources, opts.sourcesTitle);
      if (footer) {
        bodyMd = `${bodyMd}\n\n${footer}`;
      }
    }

    const frontmatter = buildFrontmatter(opts.meta, opts.frontmatter);
    const finalMd = frontmatter + normalizeMarkdownOutsideFences(bodyMd);

    return {
      markdown: finalMd,
      images: collectedImages
    };
  }

  const api = {
    convertHtmlToMarkdown,
    slugifyHeading,
    buildFrontmatter,
    buildSourcesFooter,
    buildTocMarkdown,
    isSafeHref
  };

  if (typeof module !== "undefined" && module.exports) {
    module.exports = api;
  }
  if (root) {
    root.DeepResearchParser = api;
  }
})(typeof globalThis !== "undefined" ? globalThis : this);
