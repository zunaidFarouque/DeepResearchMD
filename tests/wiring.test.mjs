import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const ROOT = path.resolve(import.meta.dirname, "..");

const { handleMessage } = require("../src/background.js");
const VisualCleaner = require("../src/modules/visual-cleaner.js");
const { convertHtmlToMarkdown } = require("../src/parser.js");

test("manifest.json paths exist and cross-file event/message/storage/marker contracts match", () => {
  const manifest = JSON.parse(fs.readFileSync(path.join(ROOT, "manifest.json"), "utf8"));
  const paths = [
    ...Object.values(manifest.icons || {}),
    manifest.background?.service_worker,
    ...(manifest.sandbox?.pages || []),
    ...(manifest.content_scripts || []).flatMap((cs) => cs.js || [])
  ].filter(Boolean);

  for (const p of paths) {
    assert.equal(fs.existsSync(path.join(ROOT, p)), true, `Missing manifest path: ${p}`);
  }

  const hookSrc = fs.readFileSync(path.join(ROOT, "src/modules/shim-hook.js"), "utf8");
  const bridgeSrc = fs.readFileSync(path.join(ROOT, "src/modules/shim-bridge.js"), "utf8");
  const bgSrc = fs.readFileSync(path.join(ROOT, "src/background.js"), "utf8");
  const contentSrc = fs.readFileSync(path.join(ROOT, "src/content.js"), "utf8");
  const cleanerSrc = fs.readFileSync(path.join(ROOT, "src/modules/visual-cleaner.js"), "utf8");
  const parserSrc = fs.readFileSync(path.join(ROOT, "src/parser.js"), "utf8");
  const previewSrc = fs.readFileSync(path.join(ROOT, "src/preview.js"), "utf8");

  // Event handshake parity
  assert.match(hookSrc, /"DRM_VISUAL_SOURCE"/);
  assert.match(bridgeSrc, /"DRM_VISUAL_SOURCE"/);
  assert.match(hookSrc, /"DRM_BRIDGE_READY"/);
  assert.match(bridgeSrc, /"DRM_BRIDGE_READY"/);

  // Message parity
  assert.match(bridgeSrc, /"CACHE_VISUAL_SOURCE"/);
  assert.match(bgSrc, /"CACHE_VISUAL_SOURCE"/);
  assert.match(contentSrc, /"GET_VISUAL_SOURCES"/);
  assert.match(bgSrc, /"GET_VISUAL_SOURCES"/);

  // Storage key prefix parity
  assert.match(bgSrc, /"drm_visual_"/);

  // Marker class & attribute parity
  assert.match(cleanerSrc, /"drm-visual-report"/);
  assert.match(parserSrc, /"drm-visual-report"/);
  assert.match(previewSrc, /\.drm-visual-report/);
  assert.match(cleanerSrc, /"data-visual-title"/);
  assert.match(parserSrc, /"data-visual-title"/);
  assert.match(previewSrc, /"data-visual-title"/);
  assert.match(cleanerSrc, /"data-visual-html"/);
  assert.match(parserSrc, /"data-visual-html"/);
  assert.match(previewSrc, /data-visual-html/);
});

test("end-to-end capture pipeline: shim-hook -> shim-bridge -> background -> visual-cleaner -> parser", async () => {
  const listeners = new Map();
  const dispatchedToBg = [];
  const store = {};
  const storage = {
    async get(keys) {
      if (!keys) return { ...store };
      const out = {};
      for (const k of Array.isArray(keys) ? keys : [keys]) {
        if (k in store) out[k] = store[k];
      }
      return out;
    },
    async set(obj) { Object.assign(store, obj); },
    async remove(keys) {
      for (const k of Array.isArray(keys) ? keys : [keys]) delete store[k];
    }
  };

  class FakeCustomEvent {
    constructor(type, init) {
      this.type = type;
      this.detail = init?.detail;
    }
  }
  class FakeBlob {
    constructor(parts, opts) {
      this._text = parts.join("");
      this.type = opts?.type || "";
    }
    async text() { return this._text; }
  }

  const sandboxWindow = {
    location: {
      href: "https://xyz.scf.usercontent.goog/gemini-code-immersive/shim.html",
      origin: "https://xyz.scf.usercontent.goog"
    },
    addEventListener(type, fn) {
      if (!listeners.has(type)) listeners.set(type, []);
      listeners.get(type).push(fn);
    },
    dispatchEvent(evt) {
      for (const fn of listeners.get(evt.type) || []) fn(evt);
    }
  };

  const sandbox = {
    window: sandboxWindow,
    CustomEvent: FakeCustomEvent,
    Blob: FakeBlob,
    URL: { createObjectURL: () => "blob:https://xyz.scf.usercontent.goog/123" },
    chrome: {
      runtime: {
        sendMessage: (msg) => {
          dispatchedToBg.push(msg);
          return Promise.resolve({ ok: true });
        }
      }
    },
    console: { debug() {}, log() {} }
  };
  vm.createContext(sandbox);
  vm.runInContext(fs.readFileSync(path.join(ROOT, "src/modules/shim-hook.js"), "utf8"), sandbox);
  vm.runInContext(fs.readFileSync(path.join(ROOT, "src/modules/shim-bridge.js"), "utf8"), sandbox);

  const chartHtml = `<!DOCTYPE html><html><body><h1>Storage Cost Curve</h1><p class="caption">CAPEX dropped to $108/kWh.</p><script>const DATA = [{ tech: 'LFP', capex: 108 }];</script></body></html>`;
  sandbox.URL.createObjectURL(new FakeBlob([chartHtml], { type: "" }));
  await new Promise((r) => setTimeout(r, 20));

  assert.equal(dispatchedToBg.length, 1);
  assert.equal(dispatchedToBg[0].type, "CACHE_VISUAL_SOURCE");

  await handleMessage(dispatchedToBg[0], { tab: { id: 7 }, frameId: 3 }, { storage });
  const fetched = await handleMessage({ type: "GET_VISUAL_SOURCES" }, { tab: { id: 7 } }, { storage });
  assert.ok(fetched.sources["https://xyz.scf.usercontent.goog/gemini-code-immersive/shim.html"]);

  // Build minimal DOM for replaceWebPreviewsWithVisualMarkers + parser
  const attrMap = new Map();
  let markerNode = null;
  const wpNode = {
    tagName: "WEB-PREVIEW",
    parentNode: {
      replaceChild(next) { markerNode = next; }
    },
    getAttribute: () => null,
    querySelector(sel) {
      if (sel === "iframe") {
        return { getAttribute: (n) => (n === "src" ? "https://xyz.scf.usercontent.goog/gemini-code-immersive/shim.html?cache=1" : null) };
      }
      return null;
    },
    querySelectorAll: () => []
  };
  const mockDoc = {
    createElement(tag) {
      const attrs = new Map();
      const el = {
        nodeType: 1,
        tagName: tag.toUpperCase(),
        className: "",
        children: [],
        childNodes: [],
        classList: { contains: (c) => el.className.split(/\s+/).includes(c) },
        setAttribute: (k, v) => attrs.set(k, v),
        getAttribute: (k) => attrs.get(k) ?? null,
        hasAttribute: (k) => attrs.has(k),
        appendChild(c) { el.children.push(c); el.childNodes.push(c); }
      };
      return el;
    }
  };
  const rootEl = {
    ownerDocument: mockDoc,
    querySelectorAll(sel) { return sel === "web-preview" ? [wpNode] : []; }
  };

  VisualCleaner.replaceWebPreviewsWithVisualMarkers(rootEl, fetched.sources);
  assert.ok(markerNode);
  assert.equal(markerNode.getAttribute("data-visual-title"), "Storage Cost Curve");

  const { markdown } = convertHtmlToMarkdown(
    { childNodes: [markerNode] },
    { visualMode: "compact" }
  );
  assert.match(markdown, /> \*\*Visual Report: Storage Cost Curve\*\*/);
  assert.match(markdown, /\\\$108\/kWh/);
  assert.doesNotMatch(markdown, /\[Interactive Visual Report: Visual Report\]/);
});
