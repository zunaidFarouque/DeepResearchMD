import test from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import fs from "node:fs";
import vm from "node:vm";

const require = createRequire(import.meta.url);
const {
  slugifySegment,
  cleanVisualReportHtml,
  distillVisualReportDetails,
  distillVisualReportHtml,
  buildZipArchive,
  dataUrlToUint8Array,
  matchVisualSource,
  replaceWebPreviewsWithVisualMarkers
} = require("../src/modules/visual-cleaner.js");

function createMiniDom() {
  const ELEMENT_NODE = 1;
  const TEXT_NODE = 3;

  function decodeEntities(str) {
    return str
      .replace(/&quot;/g, '"')
      .replace(/&#39;/g, "'")
      .replace(/&lt;/g, "<")
      .replace(/&gt;/g, ">")
      .replace(/&amp;/g, "&");
  }

  function encodeAttr(str) {
    return String(str)
      .replace(/&/g, "&amp;")
      .replace(/"/g, "&quot;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;");
  }

  class MiniClassList {
    constructor(el) {
      this.el = el;
    }
    _list() {
      return (this.el.getAttribute("class") || "").split(/\s+/).filter(Boolean);
    }
    contains(name) {
      return this._list().includes(name);
    }
    [Symbol.iterator]() {
      return this._list()[Symbol.iterator]();
    }
  }

  class MiniNode {
    constructor(nodeType) {
      this.nodeType = nodeType;
      this.childNodes = [];
      this.parentNode = null;
    }
  }

  class MiniText extends MiniNode {
    constructor(text, ownerDocument) {
      super(TEXT_NODE);
      this.textContent = text;
      this.ownerDocument = ownerDocument;
    }
  }

  class MiniElement extends MiniNode {
    constructor(tagName, ownerDocument) {
      super(ELEMENT_NODE);
      this.tagName = tagName.toUpperCase();
      this.ownerDocument = ownerDocument;
      this._attrs = new Map();
      this.classList = new MiniClassList(this);
    }
    set className(val) {
      this.setAttribute("class", val);
    }
    get className() {
      return this.getAttribute("class") || "";
    }
    setAttribute(name, value) {
      this._attrs.set(name.toLowerCase(), String(value));
    }
    getAttribute(name) {
      const v = this._attrs.get(name.toLowerCase());
      return v === undefined ? null : v;
    }
    hasAttribute(name) {
      return this._attrs.has(name.toLowerCase());
    }
    appendChild(child) {
      child.parentNode = this;
      this.childNodes.push(child);
      return child;
    }
    replaceChild(newChild, oldChild) {
      const idx = this.childNodes.indexOf(oldChild);
      if (idx !== -1) {
        newChild.parentNode = this;
        oldChild.parentNode = null;
        this.childNodes[idx] = newChild;
      }
      return oldChild;
    }
    set textContent(val) {
      this.childNodes = [new MiniText(String(val), this.ownerDocument)];
    }
    get textContent() {
      return this.childNodes.map((c) => c.textContent || "").join("");
    }
    get children() {
      return this.childNodes.filter((c) => c.nodeType === ELEMENT_NODE);
    }
    querySelectorAll(selector) {
      const selectors = selector.split(",").map((s) => s.trim());
      const results = [];
      const visit = (node) => {
        for (const child of node.childNodes) {
          if (child.nodeType === ELEMENT_NODE) {
            if (selectors.some((sel) => matchesSelector(child, sel))) {
              results.push(child);
            }
            visit(child);
          }
        }
      };
      visit(this);
      return results;
    }
    querySelector(selector) {
      return this.querySelectorAll(selector)[0] || null;
    }
    get innerHTML() {
      return this.childNodes
        .map((c) => (c.nodeType === TEXT_NODE ? c.textContent : c.outerHTML))
        .join("");
    }
    get outerHTML() {
      const tag = this.tagName.toLowerCase();
      const attrs = Array.from(this._attrs.entries())
        .map(([k, v]) => ` ${k}="${encodeAttr(v)}"`)
        .join("");
      return `<${tag}${attrs}>${this.innerHTML}</${tag}>`;
    }
  }

  function matchesSelector(el, sel) {
    if (sel.startsWith(".")) return el.classList.contains(sel.slice(1));
    return el.tagName.toLowerCase() === sel.toLowerCase();
  }

  function parseHtmlInto(container, html, doc) {
    const tokenRe = /<(\/?)([a-zA-Z0-9-]+)([^>]*)>|([^<]+)/g;
    const stack = [container];
    let match;
    while ((match = tokenRe.exec(html)) !== null) {
      if (match[4] !== undefined) {
        stack[stack.length - 1].appendChild(new MiniText(decodeEntities(match[4]), doc));
      } else {
        const isClose = match[1] === "/";
        const tag = match[2].toLowerCase();
        const attrStr = match[3] || "";
        if (isClose) {
          if (stack.length > 1) stack.pop();
        } else {
          const el = new MiniElement(tag, doc);
          const attrRe = /([a-zA-Z0-9_-]+)(?:="([^"]*)")?/g;
          let am;
          while ((am = attrRe.exec(attrStr)) !== null) {
            el.setAttribute(am[1], decodeEntities(am[2] || ""));
          }
          stack[stack.length - 1].appendChild(el);
          if (!attrStr.trim().endsWith("/") && tag !== "br" && tag !== "hr") {
            stack.push(el);
          }
        }
      }
    }
  }

  class MiniDocument {
    constructor(html) {
      this.body = new MiniElement("body", this);
      parseHtmlInto(this.body, html, this);
    }
    createElement(tag) {
      return new MiniElement(tag, this);
    }
    querySelector(sel) {
      return this.body.querySelector(sel);
    }
    querySelectorAll(sel) {
      return this.body.querySelectorAll(sel);
    }
  }

  return { MiniDocument };
}

test("cleanVisualReportHtml strips data-bard-client-injected and shim scripts while keeping chart scripts", () => {
  const raw = `<!DOCTYPE html>
<html>
<head>
  <style>.chart { color: #333; }</style>
  <script>window.SUPPLEMENTAL_DATA_UPDATE = {};</script>
  <script>const OVERLAY_SELECTOR = ".overlay";</script>
  <script data-bard-client-injected="true">console.log("injected");</script>
</head>
<body>
  <div id="chart"></div>
  <script>
    /* Theme synchronization with host page */
    const data = [1, 2, 3];
    render(data);
  </script>
</body>
</html>`;

  const cleaned = cleanVisualReportHtml(raw);
  assert.doesNotMatch(cleaned, /SUPPLEMENTAL_DATA_UPDATE/);
  assert.doesNotMatch(cleaned, /OVERLAY_SELECTOR/);
  assert.doesNotMatch(cleaned, /data-bard-client-injected/);
  assert.match(cleaned, /Theme synchronization with host page/);
  assert.match(cleaned, /render\(data\)/);
});

test("distillVisualReportHtml extracts semantic text, escapes $ in prose, and filters layout/UI JS noise", () => {
  const html = `<!DOCTYPE html>
<html>
<head><style>* { box-sizing: border-box; }</style></head>
<body>
  <h1>LCOS (<b>$/MWh</b>) for <i>z<sub>0</sub></i></h1>
  <h2>Panel A: Cost Breakdown</h2>
  <div class="caption">Levelized cost ($/MWh) including O&amp;M ($91.86/MWh).</div>
  <div class="sources">Sources: Lazard v10</div>
  <script>
    const SVG_NS = "http://www.w3.org/2000/svg";
    const m = { top: 20, right: 30, bottom: 40, left: 50 };
    const layoutMetrics = { marginLeft: 50, plotW: 600, compact: false };
    const strokeAttrs = { stroke: "#3b82f6", fill: "none", d: pathD };
    const labelOffsets = { dx: 4, dy: -6, anchor: "start" };
    const visibleSeries = ["lazard", "modeled"];
    const segments = [compact ? 10 : 20];
    const negPts = [[xScale(0), yScale(0)]];
    const MODEL_DATA = [
      { tech: "LFP", params: '$125/kWh', lcos: 91.86 },
      { tech: "PSH", params: '$76/kWh', lcos: 84.10 }
    ];
  </script>
</body>
</html>`;

  const distilled = distillVisualReportHtml(html);
  assert.match(distilled, /\*\*Visual Report: LCOS \(\\\$\/MWh\) for z0\*\*/);
  assert.match(distilled, /\*\*Panels:\*\* Panel A: Cost Breakdown/);
  assert.match(distilled, /\*\*Caption:\*\* Levelized cost \(\\\$\/MWh\) including O&M \(\\\$91\.86\/MWh\)\./);
  assert.match(distilled, /\*\*Sources:\*\* Lazard v10/);
  assert.match(distilled, /const MODEL_DATA = \[/);
  assert.match(distilled, /params: '\$125\/kWh'/);

  for (const noise of [
    "SVG_NS",
    "layoutMetrics",
    "strokeAttrs",
    "labelOffsets",
    "visibleSeries",
    "segments",
    "negPts",
    "box-sizing"
  ]) {
    assert.doesNotMatch(distilled, new RegExp(noise));
  }
});

test("distillVisualReportHtml extracts static HTML/SVG workflow diagrams and omits theme-sync script", () => {
  const workflowHtml = `<!DOCTYPE html>
<html>
<body>
  <h1>Data Ingestion Pipeline</h1>
  <h2>Data Ingestion Pipeline</h2>
  <div id="tooltip">Hover tooltip noise</div>
  <div class="step"><h3>Stage 1: Fetch</h3><p>Pull raw tiles</p></div>
  <svg><g><text x="10" y="10">Raw Input</text><text x="20" y="20">100m Grid</text></g></svg>
  <script>
    window.addEventListener("message", (e) => {
      if (e.data && e.data.type === "APPLY_THEME") {
        document.documentElement.setAttribute("data-theme", e.data.theme);
      }
    });
  </script>
</body>
</html>`;

  const distilled = distillVisualReportHtml(workflowHtml);
  assert.doesNotMatch(distilled, /APPLY_THEME/);
  assert.doesNotMatch(distilled, /Hover tooltip noise/);
  assert.doesNotMatch(distilled, /\*\*Panels:\*\*.*Data Ingestion Pipeline/);
  assert.match(distilled, /Stage 1: Fetch/);
  assert.match(distilled, /Pull raw tiles/);
  assert.match(distilled, /Raw Input — 100m Grid/);
});

test("slugifySegment, image-mode formatting, deduplication, and ZIP builder work end-to-end", () => {
  const reportTitle =
    "Grid-Scale Energy Storage Technologies (2015–2026): Comparative Technical and Economic Analysis";
  const figureTitle =
    "Reproducible Five-City Workflow Linking Open Elevation Portals to JOSS Impact Artifacts";

  assert.equal(slugifySegment(reportTitle, 32), "grid-scale-energy-storage");
  assert.equal(slugifySegment(figureTitle, 36), "reproducible-five-city-workflow");

  const pngDataUrl =
    "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=";
  const imgHtml = `<!DOCTYPE html><html><body><h1>${figureTitle}</h1><img src="${pngDataUrl}"></body></html>`;
  const used = new Set();
  const counter = { count: 0 };

  const d1 = distillVisualReportDetails(imgHtml, {
    imageMode: "zip",
    reportTitle,
    usedImageFilenames: used,
    imageCounterRef: counter
  });
  const d2 = distillVisualReportDetails(imgHtml, {
    imageMode: "zip",
    reportTitle,
    usedImageFilenames: used,
    imageCounterRef: counter
  });

  assert.equal(
    d1.images[0].path,
    "assets/grid-scale-energy-storage_reproducible-five-city-workflow.png"
  );
  assert.equal(
    d2.images[0].path,
    "assets/grid-scale-energy-storage_reproducible-five-city-workflow-2.png"
  );

  const offMd = distillVisualReportHtml(imgHtml, { imageMode: "off", reportTitle });
  assert.match(offMd, /\*\(Image omitted\)\*/);
  assert.doesNotMatch(offMd, /!\[/);

  const zip = buildZipArchive([
    { name: "report.md", data: d1.markdown },
    { name: d1.images[0].path, data: dataUrlToUint8Array(d1.images[0].src) }
  ]);
  assert.equal(zip[0], 0x50);
  assert.equal(zip[1], 0x4b);
  assert.equal(zip[2], 0x03);
  assert.equal(zip[3], 0x04);
  const eocdOffset = zip.length - 22;
  assert.equal(zip[eocdOffset], 0x50);
  assert.equal(zip[eocdOffset + 1], 0x4b);
  assert.equal(zip[eocdOffset + 2], 0x05);
  assert.equal(zip[eocdOffset + 3], 0x06);
});

test("shim-hook and shim-bridge two-way handshake captures multi-MB empty-MIME blob in both mount orders", async () => {
  const hookCode = fs.readFileSync(new URL("../src/modules/shim-hook.js", import.meta.url), "utf8");
  const bridgeCode = fs.readFileSync(new URL("../src/modules/shim-bridge.js", import.meta.url), "utf8");

  async function runScenario(order, payloadHtml, mime) {
    const listeners = new Map();
    const sentMessages = [];
    const win = {
      location: {
        href: "https://abc123.scf.usercontent.goog/gemini-code-immersive/shim.html?origin=gemini",
        origin: "https://abc123.scf.usercontent.goog"
      },
      addEventListener(type, fn) {
        if (!listeners.has(type)) listeners.set(type, []);
        listeners.get(type).push(fn);
      },
      dispatchEvent(ev) {
        for (const fn of listeners.get(ev.type) || []) fn(ev);
      }
    };
    class FakeBlob {
      constructor(parts, opts) {
        this._text = parts.join("");
        this.type = opts?.type || "";
      }
      async text() {
        return this._text;
      }
    }
    const FakeURL = { createObjectURL: () => "blob:https://abc123.scf.usercontent.goog/uuid" };
    class FakeCustomEvent {
      constructor(type, init) {
        this.type = type;
        this.detail = init?.detail;
      }
    }
    const ctx = {
      window: win,
      URL: FakeURL,
      Blob: FakeBlob,
      CustomEvent: FakeCustomEvent,
      chrome: { runtime: { sendMessage: (m) => sentMessages.push(m) } },
      Math,
      Set
    };

    if (order === "hook-first") {
      vm.runInNewContext(hookCode, ctx);
      FakeURL.createObjectURL(new FakeBlob([payloadHtml], { type: mime }));
      await new Promise((r) => setTimeout(r, 15));
      vm.runInNewContext(bridgeCode, ctx);
    } else {
      vm.runInNewContext(bridgeCode, ctx);
      vm.runInNewContext(hookCode, ctx);
      FakeURL.createObjectURL(new FakeBlob([payloadHtml], { type: mime }));
      await new Promise((r) => setTimeout(r, 15));
    }

    assert.equal(sentMessages.length, 1);
    assert.equal(sentMessages[0].type, "CACHE_VISUAL_SOURCE");
    assert.equal(sentMessages[0].rawHtml.length, payloadHtml.length);
  }

  await runScenario("hook-first", "<!DOCTYPE html><html><body><h1>Hi</h1></body></html>", "text/html");
  const largeImg = `<!DOCTYPE html><html><body><h1>Img</h1><img src="data:image/png;base64,${"A".repeat(2_200_000)}"></body></html>`;
  await runScenario("bridge-first", largeImg, "");
});

test("matchVisualSource and replaceWebPreviewsWithVisualMarkers match by origin and ignore button aria-labels", () => {
  const { MiniDocument } = createMiniDom();
  const doc = new MiniDocument(`
    <div class="markdown-main-panel">
      <web-preview>
        <button aria-label="Good response">Thumbs Up</button>
        <iframe src="https://hash1.scf.usercontent.goog/shim.html?origin=gemini&cache=1"></iframe>
      </web-preview>
      <web-preview>
        <button aria-label="Good response">Thumbs Up</button>
        <iframe src="https://hash2.scf.usercontent.goog/shim.html?origin=gemini"></iframe>
      </web-preview>
    </div>
  `);

  const sources = {
    "https://hash1.scf.usercontent.goog/shim.html?origin=gemini":
      "<!DOCTYPE html><html><body><h1>Actual Chart Heading</h1></body></html>"
  };

  assert.ok(matchVisualSource("https://hash1.scf.usercontent.goog/shim.html?cache=9", sources));

  replaceWebPreviewsWithVisualMarkers(doc.body, sources);
  const markers = doc.querySelectorAll(".drm-visual-report");
  assert.equal(markers.length, 2);
  assert.equal(markers[0].getAttribute("data-visual-title"), "Actual Chart Heading");
  assert.equal(markers[1].getAttribute("data-visual-title"), "Visual Report");
});

test("shim-hook captures synchronously from Gemini postMessage body and deduplicates createObjectURL", async () => {
  const hookCode = fs.readFileSync(new URL("../src/modules/shim-hook.js", import.meta.url), "utf8");
  const bridgeCode = fs.readFileSync(new URL("../src/modules/shim-bridge.js", import.meta.url), "utf8");

  const listeners = new Map();
  const sentMessages = [];
  const win = {
    location: {
      href: "https://pm1.scf.usercontent.goog/gemini-code-immersive/shim.html?origin=gemini",
      origin: "https://pm1.scf.usercontent.goog"
    },
    addEventListener(type, fn) {
      if (!listeners.has(type)) listeners.set(type, []);
      listeners.get(type).push(fn);
    },
    dispatchEvent(ev) {
      for (const fn of listeners.get(ev.type) || []) fn(ev);
    }
  };
  class FakeBlob {
    constructor(parts, opts) {
      this._text = parts.join("");
      this.type = opts?.type || "";
    }
    async text() {
      return this._text;
    }
  }
  const FakeURL = { createObjectURL: () => "blob:https://pm1.scf.usercontent.goog/uuid" };
  class FakeCustomEvent {
    constructor(type, init) {
      this.type = type;
      this.detail = init?.detail;
    }
  }
  const ctx = {
    window: win,
    URL: FakeURL,
    Blob: FakeBlob,
    CustomEvent: FakeCustomEvent,
    chrome: { runtime: { sendMessage: (m) => sentMessages.push(m) } },
    Math,
    Set,
    setTimeout,
    clearTimeout
  };

  vm.runInNewContext(bridgeCode, ctx);
  vm.runInNewContext(hookCode, ctx);

  const html = "<!DOCTYPE html><html><body><h1>Chart From postMessage</h1></body></html>";
  // Untrusted origin should be ignored
  win.dispatchEvent({
    type: "message",
    origin: "https://evil.example.com",
    data: { body: html, mimeType: "text/html; charset=utf-8" }
  });
  assert.equal(sentMessages.length, 0);

  // Trusted Gemini origin captures synchronously without createObjectURL
  win.dispatchEvent({
    type: "message",
    origin: "https://gemini.google.com",
    data: { body: html, mimeType: "text/html; charset=utf-8" }
  });
  assert.equal(sentMessages.length, 1);
  assert.equal(sentMessages[0].rawHtml, html);

  // Subsequent createObjectURL with the same HTML must be deduplicated
  FakeURL.createObjectURL(new FakeBlob([html], { type: "text/html; charset=utf-8" }));
  await new Promise((r) => setTimeout(r, 20));
  assert.equal(sentMessages.length, 1);
});

test("shim-hook falls back to obj.text() when FileReader hangs silently", async () => {
  const hookCode = fs.readFileSync(new URL("../src/modules/shim-hook.js", import.meta.url), "utf8");
  const bridgeCode = fs.readFileSync(new URL("../src/modules/shim-bridge.js", import.meta.url), "utf8");

  const listeners = new Map();
  const sentMessages = [];
  const win = {
    location: {
      href: "https://hang1.scf.usercontent.goog/gemini-code-immersive/shim.html?origin=gemini",
      origin: "https://hang1.scf.usercontent.goog"
    },
    addEventListener(type, fn) {
      if (!listeners.has(type)) listeners.set(type, []);
      listeners.get(type).push(fn);
    },
    dispatchEvent(ev) {
      for (const fn of listeners.get(ev.type) || []) fn(ev);
    }
  };
  class FakeBlob {
    constructor(parts, opts) {
      this._text = parts.join("");
      this.type = opts?.type || "";
    }
    async text() {
      return this._text;
    }
  }
  // Simulate Chrome silent FileReader stall: never invokes onload, onerror, or onabort
  class HangingFileReader {
    readAsText() {}
  }
  const FakeURL = { createObjectURL: () => "blob:https://hang1.scf.usercontent.goog/uuid" };
  class FakeCustomEvent {
    constructor(type, init) {
      this.type = type;
      this.detail = init?.detail;
    }
  }
  const ctx = {
    window: win,
    URL: FakeURL,
    Blob: FakeBlob,
    FileReader: HangingFileReader,
    CustomEvent: FakeCustomEvent,
    chrome: { runtime: { sendMessage: (m) => sentMessages.push(m) } },
    Math,
    Set,
    setTimeout,
    clearTimeout
  };

  vm.runInNewContext(bridgeCode, ctx);
  vm.runInNewContext(hookCode, ctx);

  const html = "<!DOCTYPE html><html><body><h1>Recovered After FileReader Hang</h1></body></html>";
  FakeURL.createObjectURL(new FakeBlob([html], { type: "text/html; charset=utf-8" }));

  // Not yet fired immediately (FileReader is hanging)
  assert.equal(sentMessages.length, 0);
  // Watchdog fires at 250ms and recovers via obj.text()
  await new Promise((r) => setTimeout(r, 320));
  assert.equal(sentMessages.length, 1);
  assert.equal(sentMessages[0].rawHtml, html);
});

test("shim-hook and shim-bridge re-send cached HTML on DRM_REQUEST_REBROADCAST bypassing dedup", () => {
  const hookCode = fs.readFileSync(new URL("../src/modules/shim-hook.js", import.meta.url), "utf8");
  const bridgeCode = fs.readFileSync(new URL("../src/modules/shim-bridge.js", import.meta.url), "utf8");

  const listeners = new Map();
  const sentMessages = [];
  const win = {
    location: {
      href: "https://rebroad.scf.usercontent.goog/gemini-code-immersive/shim.html?origin=gemini",
      origin: "https://rebroad.scf.usercontent.goog"
    },
    addEventListener(type, fn) {
      if (!listeners.has(type)) listeners.set(type, []);
      listeners.get(type).push(fn);
    },
    dispatchEvent(ev) {
      for (const fn of listeners.get(ev.type) || []) fn(ev);
    }
  };
  const FakeURL = { createObjectURL: () => "blob:https://rebroad.scf.usercontent.goog/uuid" };
  class FakeCustomEvent {
    constructor(type, init) {
      this.type = type;
      this.detail = init?.detail;
    }
  }
  const ctx = {
    window: win,
    URL: FakeURL,
    CustomEvent: FakeCustomEvent,
    chrome: { runtime: { sendMessage: (m) => sentMessages.push(m) } },
    Math,
    Set,
    setTimeout,
    clearTimeout
  };

  vm.runInNewContext(bridgeCode, ctx);
  vm.runInNewContext(hookCode, ctx);

  const html = "<!DOCTYPE html><html><body><h1>Live Visual</h1></body></html>";
  win.dispatchEvent({
    type: "message",
    origin: "https://gemini.google.com",
    data: { body: html, mimeType: "text/html; charset=utf-8" }
  });
  assert.equal(sentMessages.length, 1);

  // Untrusted origin rebroadcast request must be ignored
  win.dispatchEvent({
    type: "message",
    origin: "https://evil.example.com",
    data: { type: "DRM_REQUEST_REBROADCAST" }
  });
  assert.equal(sentMessages.length, 1);

  // Trusted rebroadcast bypasses shim-bridge sentKeys dedup and re-sends to background
  win.dispatchEvent({
    type: "message",
    origin: "https://gemini.google.com",
    data: { type: "DRM_REQUEST_REBROADCAST" }
  });
  assert.equal(sentMessages.length, 2);
  assert.equal(sentMessages[1].rawHtml, html);
});
