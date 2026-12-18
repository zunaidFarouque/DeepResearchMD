(function (root) {
  "use strict";

  const BOILERPLATE_MARKERS = [
    "SUPPLEMENTAL_DATA_UPDATE",
    "realOriginalGetUserMedia",
    "OVERLAY_SELECTOR",
    "normalizeSlug",
    "originalConsoleLog",
    "b/421908508"
  ];

  const INJECTED_ATTR_RE =
    /\bdata-bard-client-injected\s*=\s*(?:"true"|'true'|true\b)/i;

  const IGNORED_DATASET_NAMES = new Set([
    "m",
    "margin",
    "margins",
    "ticks",
    "xticks",
    "yticks",
    "negpts",
    "pospts",
    "colors",
    "palette",
    "visibleseries",
    "layoutmetrics",
    "draworder",
    "strokeattrs",
    "labeloffsets",
    "segments"
  ]);

  const DIMENSION_KEYS = new Set([
    "top",
    "right",
    "bottom",
    "left",
    "width",
    "height",
    "padding",
    "margin"
  ]);

  const INLINE_TAG_RE =
    /<\/?(?:sub|sup|i|b|em|strong|code|span|a|small|mark|u|s|del|ins|abbr|cite|q|var|kbd|samp|tspan)\b[^>]*>/gi;

  const GENERIC_FIGURE_SLUGS = new Set([
    "",
    "visual-report",
    "preview",
    "image"
  ]);

  function decodeHtmlEntities(str) {
    if (!str) return "";
    return str
      .replace(/&nbsp;/gi, " ")
      .replace(/&amp;/gi, "&")
      .replace(/&lt;/gi, "<")
      .replace(/&gt;/gi, ">")
      .replace(/&quot;/gi, '"')
      .replace(/&#39;|&apos;/gi, "'")
      .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Number(n)))
      .replace(/&#x([0-9a-f]+);/gi, (_, h) =>
        String.fromCharCode(parseInt(h, 16))
      );
  }

  function escapeCurrencyDollars(str) {
    if (typeof str !== "string" || !str) return "";
    return str.replace(/(?<!\\)\$/g, "\\$");
  }

  function stripTagsAndNormalize(html) {
    if (!html) return "";
    const withoutInline = html.replace(INLINE_TAG_RE, "");
    return decodeHtmlEntities(withoutInline.replace(/<[^>]+>/g, " "))
      .replace(/\s+/g, " ")
      .trim();
  }

  function slugifySegment(text, maxLen) {
    if (typeof text !== "string" || !text.trim()) return "";
    const slug = text
      .normalize("NFKD")
      .replace(/[\u0300-\u036f]/g, "")
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "");
    if (!slug || !maxLen || slug.length <= maxLen) return slug;
    const cut = slug.slice(0, maxLen);
    const lastHyphen = cut.lastIndexOf("-");
    if (lastHyphen > 0) {
      return cut.slice(0, lastHyphen).replace(/-+$/g, "");
    }
    return cut.replace(/-+$/g, "");
  }

  function cleanVisualReportHtml(rawHtml) {
    if (typeof rawHtml !== "string" || !rawHtml.trim()) {
      return "";
    }

    const cleaned = rawHtml.replace(
      /<script\b([^>]*)>([\s\S]*?)<\/script>/gi,
      (scriptTag, attrs) => {
        if (INJECTED_ATTR_RE.test(attrs)) {
          return "";
        }
        for (let i = 0; i < BOILERPLATE_MARKERS.length; i++) {
          if (scriptTag.includes(BOILERPLATE_MARKERS[i])) {
            return "";
          }
        }
        return scriptTag;
      }
    );

    return cleaned.replace(/\n{3,}/g, "\n\n").trim();
  }

  function extractBalancedLiteral(code, startIdx) {
    const open = code[startIdx];
    const close = open === "[" ? "]" : open === "{" ? "}" : null;
    if (!close) return null;

    let depth = 0;
    let i = startIdx;
    const len = code.length;

    while (i < len) {
      const ch = code[i];
      const next = code[i + 1];

      if (ch === "/" && next === "/") {
        i += 2;
        while (i < len && code[i] !== "\n") i++;
        continue;
      }
      if (ch === "/" && next === "*") {
        i += 2;
        while (i < len && !(code[i] === "*" && code[i + 1] === "/")) i++;
        i += 2;
        continue;
      }
      if (ch === "'" || ch === '"' || ch === "`") {
        const quote = ch;
        i++;
        while (i < len) {
          if (code[i] === "\\") {
            i += 2;
            continue;
          }
          if (quote === "`" && code[i] === "$" && code[i + 1] === "{") {
            i += 2;
            let exprDepth = 1;
            while (i < len && exprDepth > 0) {
              if (code[i] === "\\") {
                i += 2;
                continue;
              }
              if (code[i] === "{") exprDepth++;
              else if (code[i] === "}") exprDepth--;
              i++;
            }
            continue;
          }
          if (code[i] === quote) {
            i++;
            break;
          }
          i++;
        }
        continue;
      }

      if (ch === open) {
        depth++;
      } else if (ch === close) {
        depth--;
        if (depth === 0) {
          return {
            literal: code.slice(startIdx, i + 1),
            endIdx: i + 1
          };
        }
      }
      i++;
    }
    return null;
  }

  function isDimensionObject(rhs) {
    const trimmed = rhs.trim();
    if (!trimmed.startsWith("{") || !trimmed.endsWith("}")) return false;
    const inner = trimmed.slice(1, -1).trim();
    if (!inner) return false;
    const keys = [];
    const pairRe = /(?:^|,)\s*(['"]?)([A-Za-z_$][\w$]*)\1\s*:/g;
    let pm;
    while ((pm = pairRe.exec(inner)) !== null) {
      keys.push(pm[2].toLowerCase());
    }
    if (keys.length === 0) return false;
    return keys.every((k) => DIMENSION_KEYS.has(k));
  }

  function extractDatasetDeclarations(scriptCode) {
    if (!scriptCode || !scriptCode.trim()) return [];

    const results = [];
    const declRe = /\b(const|let|var)\s+([A-Za-z_$][\w$]*)\s*=\s*([[{])/g;
    let match;

    while ((match = declRe.exec(scriptCode)) !== null) {
      const kw = match[1];
      const name = match[2];
      const openIdx = match.index + match[0].length - 1;
      const balanced = extractBalancedLiteral(scriptCode, openIdx);
      if (!balanced) continue;

      const rhs = balanced.literal;
      declRe.lastIndex = balanced.endIdx;

      if (IGNORED_DATASET_NAMES.has(name.toLowerCase())) continue;

      if (/\b(?:document|window|Math)\s*\./.test(rhs)) continue;
      if (/\b(?:xScale|yScale|scaleLinear|scaleBand)\s*\(/.test(rhs)) continue;
      if (/\bfunction\b/.test(rhs) || /=>/.test(rhs)) continue;
      if (/\bd\s*:\s*pathD\b/.test(rhs)) continue;
      if (/\b(?:stroke|fill|anchor|dx|dy)\s*:/.test(rhs)) continue;
      if (/\b(?:marginLeft|marginRight|marginTop|marginBottom|plotW|plotH)\b/.test(rhs)) continue;
      if (/\bcompact\s*\?/.test(rhs)) continue;
      if (isDimensionObject(rhs)) continue;

      const hasNumbersOrNested =
        /\d/.test(rhs) || /\{[\s\S]*\{/.test(rhs) || /\[[\s\S]*\{/.test(rhs);
      if (rhs.length < 40 && !hasNumbersOrNested) continue;

      results.push(`${kw} ${name} = ${rhs};`);
    }

    return results;
  }

  function isThemeSyncScript(code) {
    if (!code || !code.trim()) return true;
    return (
      /data-theme|APPLY_THEME|addEventListener\s*\(\s*["']message["']/i.test(
        code
      ) && extractDatasetDeclarations(code).length === 0
    );
  }

  function extractMarkdownTables(bodyHtml) {
    const tables = [];
    const tableRe = /<table\b[^>]*>([\s\S]*?)<\/table>/gi;
    let tm;
    while ((tm = tableRe.exec(bodyHtml)) !== null) {
      const rows = [];
      const rowRe = /<tr\b[^>]*>([\s\S]*?)<\/tr>/gi;
      let rm;
      while ((rm = rowRe.exec(tm[1])) !== null) {
        const cells = [];
        const cellRe = /<(?:th|td)\b[^>]*>([\s\S]*?)<\/(?:th|td)>/gi;
        let cm;
        while ((cm = cellRe.exec(rm[1])) !== null) {
          cells.push(stripTagsAndNormalize(cm[1]).replace(/\|/g, "\\|"));
        }
        if (cells.length > 0) rows.push(cells);
      }
      if (rows.length > 0) {
        const header = rows[0];
        const lines = [
          `| ${header.join(" | ")} |`,
          `| ${header.map(() => "---").join(" | ")} |`
        ];
        for (let r = 1; r < rows.length; r++) {
          lines.push(`| ${rows[r].join(" | ")} |`);
        }
        tables.push(lines.join("\n"));
      }
    }
    return tables;
  }

  function stripElementByClassOrId(html, attrName, attrVal) {
    const openRe = new RegExp(
      `<([a-z0-9-]+)\\b[^>]*\\b${attrName}\\s*=\\s*["'][^"']*\\b${attrVal}\\b[^"']*["'][^>]*>`,
      "gi"
    );
    let result = html;
    let m;
    const matches = [];
    while ((m = openRe.exec(html)) !== null) {
      matches.push({ index: m.index, tag: m[1].toLowerCase(), len: m[0].length });
    }
    for (let idx = matches.length - 1; idx >= 0; idx--) {
      const start = matches[idx].index;
      const tag = matches[idx].tag;
      const tagScan = new RegExp(`<(\\/?)${tag}\\b[^>]*>`, "gi");
      tagScan.lastIndex = start;
      let depth = 0;
      let end = -1;
      let tm;
      while ((tm = tagScan.exec(result)) !== null) {
        if (tm[1] === "/") {
          depth--;
          if (depth === 0) {
            end = tm.index + tm[0].length;
            break;
          }
        } else {
          depth++;
        }
      }
      if (end !== -1) {
        result = result.slice(0, start) + result.slice(end);
      }
    }
    return result;
  }

  function extractSvgTextLines(html) {
    const lines = [];
    const seen = new Set();
    const svgRe = /<svg\b[^>]*>([\s\S]*?)<\/svg>/gi;
    let sm;
    while ((sm = svgRe.exec(html)) !== null) {
      const svgInner = sm[1];
      const gRe = /<g\b[^>]*>([\s\S]*?)<\/g>/gi;
      let foundGroup = false;
      let gm;
      while ((gm = gRe.exec(svgInner)) !== null) {
        const groupTexts = [];
        const textRe = /<text\b[^>]*>([\s\S]*?)<\/text>/gi;
        let tm;
        while ((tm = textRe.exec(gm[1])) !== null) {
          const t = stripTagsAndNormalize(tm[1]);
          if (t) groupTexts.push(t);
        }
        if (groupTexts.length > 0) {
          foundGroup = true;
          const line = groupTexts.join(" — ");
          if (!seen.has(line)) {
            seen.add(line);
            lines.push(line);
          }
        }
      }
      if (!foundGroup) {
        const flatTexts = [];
        const textRe = /<text\b[^>]*>([\s\S]*?)<\/text>/gi;
        let tm;
        while ((tm = textRe.exec(svgInner)) !== null) {
          const t = stripTagsAndNormalize(tm[1]);
          if (t) flatTexts.push(t);
        }
        if (flatTexts.length > 0) {
          const line = flatTexts.join(" | ");
          if (!seen.has(line)) {
            seen.add(line);
            lines.push(line);
          }
        }
      }
    }
    return lines;
  }

  function extractHtmlDiagramLines(htmlClean, titleLower) {
    const bodyMatch = htmlClean.match(/<body\b[^>]*>([\s\S]*?)<\/body>/i);
    let body = bodyMatch ? bodyMatch[1] : htmlClean;

    body = body.replace(/<h1\b[^>]*>[\s\S]*?<\/h1>/gi, "");
    body = body.replace(/<svg\b[^>]*>[\s\S]*?<\/svg>/gi, "");
    body = body.replace(/<table\b[^>]*>[\s\S]*?<\/table>/gi, "");
    body = stripElementByClassOrId(body, "class", "caption");
    body = stripElementByClassOrId(body, "class", "sources");
    body = stripElementByClassOrId(body, "id", "tooltip");
    body = stripElementByClassOrId(body, "class", "tooltip");

    const lines = [];
    const seen = new Set();
    const blockRe = /<(h[2-4]|li|p|div)\b[^>]*>([\s\S]*?)<\/\1>/gi;
    let bm;
    while ((bm = blockRe.exec(body)) !== null) {
      const tag = bm[1].toLowerCase();
      const inner = bm[2];
      if (tag === "div" && /<(?:h[2-4]|p|li|ul|ol|div)\b/i.test(inner)) {
        blockRe.lastIndex = bm.index + bm[0].indexOf(">") + 1;
        continue;
      }

      const txt = stripTagsAndNormalize(inner);
      if (!txt || txt.toLowerCase() === titleLower) continue;
      if (seen.has(txt)) continue;
      seen.add(txt);

      if (tag === "h2" || tag === "h3" || tag === "h4") {
        lines.push(`**${txt}**`);
      } else if (tag === "li") {
        lines.push(`  - ${txt}`);
      } else {
        lines.push(txt);
      }
    }

    return lines;
  }

  function inferImageExt(src) {
    if (!src) return "png";
    const dataMatch = src.match(/^data:image\/([a-z0-9+.-]+)[;,]/i);
    if (dataMatch) {
      const sub = dataMatch[1].toLowerCase();
      if (sub === "jpeg") return "jpg";
      if (sub === "svg+xml") return "svg";
      return sub;
    }
    const urlMatch = src.split(/[?#]/)[0].match(/\.(png|jpe?g|webp|gif|svg)$/i);
    if (urlMatch) {
      const ext = urlMatch[1].toLowerCase();
      return ext === "jpeg" ? "jpg" : ext;
    }
    return "png";
  }

  function extractVisualReportImages(htmlClean, defaultAlt, counterRef, options) {
    const opts = options || {};
    const reportSlug = slugifySegment(opts.reportTitle || "", 32) || "report";
    const usedFilenames = opts.usedImageFilenames || new Set();
    const images = [];
    const imgRe = /<img\b([^>]*)>/gi;
    let m;
    while ((m = imgRe.exec(htmlClean)) !== null) {
      const attrs = m[1];
      const srcMatch = attrs.match(/\bsrc\s*=\s*(?:"([^"]*)"|'([^']*)')/i);
      const src = srcMatch ? decodeHtmlEntities(srcMatch[1] ?? srcMatch[2] ?? "") : "";
      if (!src) continue;
      const altMatch = attrs.match(/\balt\s*=\s*(?:"([^"]*)"|'([^']*)')/i);
      const alt = altMatch
        ? stripTagsAndNormalize(altMatch[1] ?? altMatch[2] ?? "")
        : "";
      const idx = counterRef ? ++counterRef.count : images.length + 1;
      const ext = inferImageExt(src);

      const defaultSlug = slugifySegment(defaultAlt || "", 36);
      const altSlug = slugifySegment(alt, 36);
      let figureSlug = !GENERIC_FIGURE_SLUGS.has(defaultSlug)
        ? defaultSlug
        : !GENERIC_FIGURE_SLUGS.has(altSlug)
          ? altSlug
          : `fig-${idx}`;

      const baseName = `${reportSlug}_${figureSlug}`;
      let filename = `${baseName}.${ext}`;
      if (usedFilenames.has(filename)) {
        let n = 2;
        while (usedFilenames.has(`${baseName}-${n}.${ext}`)) n++;
        filename = `${baseName}-${n}.${ext}`;
      }
      usedFilenames.add(filename);

      images.push({
        src,
        alt: alt || defaultAlt || "Visual Report",
        filename,
        path: `assets/${filename}`
      });
    }
    return images;
  }

  function distillVisualReportDetails(rawHtml, options) {
    const opts = options || {};
    const imageMode = opts.imageMode || "zip";
    const counterRef = opts.imageCounterRef || { count: 0 };
    const resolvedDataUrls = opts.resolvedDataUrls || {};

    const cleaned = cleanVisualReportHtml(rawHtml);
    if (!cleaned) return { markdown: "", images: [] };

    const scriptBodies = [];
    const htmlWithoutScripts = cleaned.replace(
      /<script\b([^>]*)>([\s\S]*?)<\/script>/gi,
      (_, _attrs, body) => {
        if (body && body.trim() && !isThemeSyncScript(body)) {
          scriptBodies.push(body.trim());
        }
        return "";
      }
    );

    const htmlClean = htmlWithoutScripts.replace(
      /<style\b[^>]*>[\s\S]*?<\/style>/gi,
      ""
    );

    const h1Match = htmlClean.match(/<h1\b[^>]*>([\s\S]*?)<\/h1>/i);
    const titleTagMatch = htmlClean.match(/<title\b[^>]*>([\s\S]*?)<\/title>/i);
    const title =
      (h1Match && stripTagsAndNormalize(h1Match[1])) ||
      (titleTagMatch && stripTagsAndNormalize(titleTagMatch[1])) ||
      "Visual Report";
    const titleLower = title.toLowerCase();

    const panels = [];
    const panelSeen = new Set();
    const headingRe = /<h[23]\b[^>]*>([\s\S]*?)<\/h[23]>/gi;
    let hm;
    while ((hm = headingRe.exec(htmlClean)) !== null) {
      const text = stripTagsAndNormalize(hm[1]);
      if (text && text.toLowerCase() !== titleLower && !panelSeen.has(text)) {
        panelSeen.add(text);
        panels.push(text);
      }
    }

    const extractByClass = (cls) => {
      const re = new RegExp(
        `<([a-z0-9-]+)\\b[^>]*class=["'][^"']*\\b${cls}\\b[^"']*["'][^>]*>([\\s\\S]*?)<\\/\\1>`,
        "gi"
      );
      const parts = [];
      let m;
      while ((m = re.exec(htmlClean)) !== null) {
        const txt = stripTagsAndNormalize(m[2]);
        if (txt) parts.push(txt);
      }
      return parts.join(" ");
    };

    const caption = extractByClass("caption").replace(/^caption:\s*/i, "");
    const sources = extractByClass("sources").replace(/^sources?:\s*/i, "");
    const tables = extractMarkdownTables(htmlClean);

    const datasets = [];
    for (let i = 0; i < scriptBodies.length; i++) {
      const decls = extractDatasetDeclarations(scriptBodies[i]);
      for (let j = 0; j < decls.length; j++) {
        datasets.push(decls[j]);
      }
    }

    const lines = [`> **Visual Report: ${escapeCurrencyDollars(title)}**`];
    if (panels.length > 0) {
      lines.push(
        `> - **Panels:** ${panels.map(escapeCurrencyDollars).join(" · ")}`
      );
    }

    let images = [];
    if (datasets.length === 0) {
      images = extractVisualReportImages(htmlClean, title, counterRef, {
        reportTitle: opts.reportTitle || "",
        usedImageFilenames: opts.usedImageFilenames
      });
    }

    if (images.length > 0) {
      if (imageMode === "zip") {
        for (let i = 0; i < images.length; i++) {
          lines.push(
            `> ![${escapeCurrencyDollars(images[i].alt)}](${images[i].path})`
          );
        }
      } else if (imageMode === "base64") {
        for (let i = 0; i < images.length; i++) {
          const resolved = resolvedDataUrls[images[i].src] || images[i].src;
          lines.push(
            `> ![${escapeCurrencyDollars(images[i].alt)}](${resolved})`
          );
        }
      }
      if (caption) {
        lines.push(`> - **Caption:** ${escapeCurrencyDollars(caption)}`);
      }
      if (sources) {
        lines.push(`> - **Sources:** ${escapeCurrencyDollars(sources)}`);
      }
      if (imageMode === "off") {
        lines.push(`> - *(Image omitted)*`);
      }
      return { markdown: lines.join("\n"), images };
    }

    if (caption) {
      lines.push(`> - **Caption:** ${escapeCurrencyDollars(caption)}`);
    }
    if (sources) {
      lines.push(`> - **Sources:** ${escapeCurrencyDollars(sources)}`);
    }

    let codeBlock = "";
    if (datasets.length > 0) {
      codeBlock = datasets.join("\n");
    } else {
      const svgLines = extractSvgTextLines(htmlClean);
      const htmlLines = extractHtmlDiagramLines(htmlClean, titleLower);

      if (htmlLines.length > 0) {
        lines.push(">");
        for (let i = 0; i < htmlLines.length; i++) {
          const l = escapeCurrencyDollars(htmlLines[i]);
          lines.push(l.startsWith("  - ") ? `>${l}` : `> - ${l}`);
        }
      }
      if (svgLines.length > 0) {
        lines.push(">");
        for (let i = 0; i < svgLines.length; i++) {
          lines.push(`> - **Diagram:** ${escapeCurrencyDollars(svgLines[i])}`);
        }
      }

      if (scriptBodies.length > 0) {
        codeBlock = scriptBodies.join("\n\n");
      }
    }

    if (tables.length > 0) {
      lines.push(">");
      for (let i = 0; i < tables.length; i++) {
        const tLines = tables[i]
          .split("\n")
          .map((l) => `> ${escapeCurrencyDollars(l)}`);
        lines.push(...tLines);
        if (i < tables.length - 1) lines.push(">");
      }
    }

    if (codeBlock) {
      lines.push(">");
      lines.push("> ```js");
      const codeLines = codeBlock.split("\n");
      for (let i = 0; i < codeLines.length; i++) {
        lines.push(`> ${codeLines[i]}`);
      }
      lines.push("> ```");
    }

    return { markdown: lines.join("\n"), images: [] };
  }

  function distillVisualReportHtml(rawHtml, options) {
    return distillVisualReportDetails(rawHtml, options).markdown;
  }

  // --- Pure-JS Store ZIP Writer & Data URL Decoder ---
  const CRC_TABLE = (() => {
    const t = new Uint32Array(256);
    for (let i = 0; i < 256; i++) {
      let c = i;
      for (let k = 0; k < 8; k++) {
        c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
      }
      t[i] = c >>> 0;
    }
    return t;
  })();

  function crc32(bytes) {
    let crc = 0xffffffff;
    for (let i = 0; i < bytes.length; i++) {
      crc = CRC_TABLE[(crc ^ bytes[i]) & 0xff] ^ (crc >>> 8);
    }
    return (crc ^ 0xffffffff) >>> 0;
  }

  function dataUrlToUint8Array(dataUrl) {
    if (typeof dataUrl !== "string") return new Uint8Array(0);
    const commaIdx = dataUrl.indexOf(",");
    if (commaIdx === -1) return new Uint8Array(0);
    const meta = dataUrl.slice(0, commaIdx);
    const payload = dataUrl.slice(commaIdx + 1);
    if (/;base64/i.test(meta)) {
      let bin;
      if (typeof atob === "function") {
        bin = atob(payload);
      } else if (typeof Buffer !== "undefined") {
        return new Uint8Array(Buffer.from(payload, "base64"));
      } else {
        return new Uint8Array(0);
      }
      const out = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) {
        out[i] = bin.charCodeAt(i);
      }
      return out;
    }
    return new TextEncoder().encode(decodeURIComponent(payload));
  }

  function buildZipArchive(entries) {
    const encoder = new TextEncoder();
    const localParts = [];
    const centralParts = [];
    let offset = 0;

    for (let i = 0; i < entries.length; i++) {
      const nameBytes = encoder.encode(entries[i].name);
      const dataBytes =
        entries[i].data instanceof Uint8Array
          ? entries[i].data
          : encoder.encode(String(entries[i].data ?? ""));
      const crc = crc32(dataBytes);
      const size = dataBytes.length;

      const lh = new Uint8Array(30 + nameBytes.length);
      const lv = new DataView(lh.buffer);
      lv.setUint32(0, 0x04034b50, true);
      lv.setUint16(4, 20, true);
      lv.setUint16(6, 0x0800, true);
      lv.setUint16(8, 0, true);
      lv.setUint16(10, 0, true);
      lv.setUint16(12, 0x5421, true);
      lv.setUint32(14, crc, true);
      lv.setUint32(18, size, true);
      lv.setUint32(22, size, true);
      lv.setUint16(26, nameBytes.length, true);
      lv.setUint16(28, 0, true);
      lh.set(nameBytes, 30);

      localParts.push(lh, dataBytes);

      const ch = new Uint8Array(46 + nameBytes.length);
      const cv = new DataView(ch.buffer);
      cv.setUint32(0, 0x02014b50, true);
      cv.setUint16(4, 20, true);
      cv.setUint16(6, 20, true);
      cv.setUint16(8, 0x0800, true);
      cv.setUint16(10, 0, true);
      cv.setUint16(12, 0, true);
      cv.setUint16(14, 0x5421, true);
      cv.setUint32(16, crc, true);
      cv.setUint32(20, size, true);
      cv.setUint32(24, size, true);
      cv.setUint16(28, nameBytes.length, true);
      cv.setUint16(30, 0, true);
      cv.setUint16(32, 0, true);
      cv.setUint16(34, 0, true);
      cv.setUint16(36, 0, true);
      cv.setUint32(38, 0, true);
      cv.setUint32(42, offset, true);
      ch.set(nameBytes, 46);

      centralParts.push(ch);
      offset += lh.length + size;
    }

    let centralSize = 0;
    for (let i = 0; i < centralParts.length; i++) {
      centralSize += centralParts[i].length;
    }

    const eocd = new Uint8Array(22);
    const ev = new DataView(eocd.buffer);
    ev.setUint32(0, 0x06054b50, true);
    ev.setUint16(4, 0, true);
    ev.setUint16(6, 0, true);
    ev.setUint16(8, entries.length, true);
    ev.setUint16(10, entries.length, true);
    ev.setUint32(12, centralSize, true);
    ev.setUint32(16, offset, true);
    ev.setUint16(20, 0, true);

    const totalLen = offset + centralSize + eocd.length;
    const out = new Uint8Array(totalLen);
    let pos = 0;
    for (let i = 0; i < localParts.length; i++) {
      out.set(localParts[i], pos);
      pos += localParts[i].length;
    }
    for (let i = 0; i < centralParts.length; i++) {
      out.set(centralParts[i], pos);
      pos += centralParts[i].length;
    }
    out.set(eocd, pos);
    return out;
  }

  function extractVisualTitle(html) {
    if (typeof html !== "string" || !html.trim()) return "Visual Report";
    const h1Match = html.match(/<h1\b[^>]*>([\s\S]*?)<\/h1>/i);
    if (h1Match) {
      const t = stripTagsAndNormalize(h1Match[1]);
      if (t) return t;
    }
    const titleMatch = html.match(/<title\b[^>]*>([\s\S]*?)<\/title>/i);
    if (titleMatch) {
      const t = stripTagsAndNormalize(titleMatch[1]);
      if (t) return t;
    }
    return "Visual Report";
  }

  function matchVisualSourceEntry(iframeSrc, visualSources, usedKeys) {
    if (!iframeSrc || !visualSources || typeof visualSources !== "object") {
      return null;
    }

    const isAvailable = (k) => !usedKeys || !usedKeys.has(k);

    if (typeof visualSources[iframeSrc] === "string" && isAvailable(iframeSrc)) {
      return { key: iframeSrc, value: visualSources[iframeSrc] };
    }

    const stripHash = (u) => u.split("#")[0];
    const targetNoHash = stripHash(iframeSrc);
    const keys = Object.keys(visualSources);

    for (let i = 0; i < keys.length; i++) {
      const k = keys[i];
      if (isAvailable(k) && stripHash(k) === targetNoHash) {
        return { key: k, value: visualSources[k] };
      }
    }

    let targetOrigin = "";
    try {
      targetOrigin = new URL(iframeSrc).origin;
    } catch {
      targetOrigin = "";
    }

    if (targetOrigin && targetOrigin !== "null") {
      for (let i = 0; i < keys.length; i++) {
        const k = keys[i];
        if (!isAvailable(k)) continue;
        try {
          if (new URL(k).origin === targetOrigin) {
            return { key: k, value: visualSources[k] };
          }
        } catch {
          // Ignore malformed key URLs
        }
      }
    }

    return null;
  }

  function matchVisualSource(iframeSrc, visualSources) {
    const entry = matchVisualSourceEntry(iframeSrc, visualSources);
    return entry ? entry.value : null;
  }

  function replaceWebPreviewsWithVisualMarkers(rootEl, visualSources) {
    if (!rootEl || typeof rootEl.querySelectorAll !== "function") {
      return;
    }

    const doc = rootEl.ownerDocument || document;
    const previews = Array.from(rootEl.querySelectorAll("web-preview"));
    const usedKeys = new Set();

    for (let i = 0; i < previews.length; i++) {
      const wp = previews[i];
      const iframe = wp.querySelector("iframe");
      const src =
        (iframe ? iframe.getAttribute("src") || iframe.src || "" : "") ||
        (wp.getAttribute && wp.getAttribute("data-drm-src")) ||
        "";

      const matched = matchVisualSourceEntry(src, visualSources, usedKeys);
      if (matched) usedKeys.add(matched.key);
      const rawHtml = matched ? matched.value : null;
      const cleaned = rawHtml ? cleanVisualReportHtml(rawHtml) : "";

      let title = cleaned ? extractVisualTitle(cleaned) : "";
      if (!title || title === "Visual Report") {
        const attrTitle = wp.getAttribute("title")?.trim();
        if (attrTitle) {
          title = attrTitle;
        } else {
          const headings = wp.querySelectorAll("h1, h2, h3");
          for (let h = 0; h < headings.length; h++) {
            if (typeof headings[h].closest === "function" && headings[h].closest("button")) {
              continue;
            }
            const ht = headings[h].textContent?.trim();
            if (ht) {
              title = ht;
              break;
            }
          }
        }
      }
      if (!title) title = "Visual Report";

      const marker = doc.createElement("div");
      marker.className = "drm-visual-report";
      marker.setAttribute("data-visual-title", title);

      if (cleaned) {
        marker.setAttribute("data-visual-html", encodeURIComponent(cleaned));
      }

      const placeholder = doc.createElement("p");
      const em = doc.createElement("em");
      em.textContent = `[Interactive Visual Report: ${title}]`;
      placeholder.appendChild(em);
      marker.appendChild(placeholder);

      if (wp.parentNode) {
        wp.parentNode.replaceChild(marker, wp);
      }
    }
  }

  const api = {
    BOILERPLATE_MARKERS,
    slugifySegment,
    cleanVisualReportHtml,
    distillVisualReportDetails,
    distillVisualReportHtml,
    extractVisualReportImages,
    extractVisualTitle,
    buildZipArchive,
    dataUrlToUint8Array,
    matchVisualSource,
    replaceWebPreviewsWithVisualMarkers
  };

  if (typeof module !== "undefined" && module.exports) {
    module.exports = api;
  }
  if (root) {
    root.VisualCleaner = api;
  }
})(typeof globalThis !== "undefined" ? globalThis : this);
