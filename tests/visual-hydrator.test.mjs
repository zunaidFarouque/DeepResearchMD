import test from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const { hydrateVisualReports, inspectVisualLoadingState, requestFrameRebroadcast } = require("../src/visual-hydrator.js");
const { matchVisualSource } = require("../src/modules/visual-cleaner.js");

function makeMockPanel(srcs = []) {
  const previews = srcs.map((src) => {
    const iframe = {
      getAttribute: (name) => (name === "src" ? src : null),
      src
    };
    return {
      querySelector(inner) {
        if (inner === "iframe" || inner.includes("iframe")) return iframe;
        return null;
      },
      querySelectorAll(inner) {
        if (inner === "iframe" || inner.includes("iframe")) return [iframe];
        return [];
      }
    };
  });

  return {
    querySelectorAll(sel) {
      if (sel === "web-preview") return previews;
      return [];
    }
  };
}

test("step-scrolling walks from 0 to dynamic maxScroll and restores originalScrollTop", async () => {
  const scrollHistory = [];
  let scrollTopVal = 420;
  let dynamicHeight = 1600;

  const scroller = {
    clientHeight: 500,
    get scrollHeight() {
      return dynamicHeight;
    },
    get scrollTop() {
      return scrollTopVal;
    },
    set scrollTop(v) {
      scrollTopVal = v;
      scrollHistory.push(v);
      // Simulate lazy chart expanding scrollHeight when scrolled past 300
      if (v >= 300 && dynamicHeight === 1600) {
        dynamicHeight = 2200;
      }
    }
  };

  const scannedUrls = new Set();
  const progressEvents = [];
  const res = await hydrateVisualReports({
    panelEl: makeMockPanel(["https://a.scf.usercontent.goog/shim.html"]),
    reportUrl: "https://gemini.google.com/app/123",
    scannedUrls,
    requestVisualSources: async () => ({ "https://a.scf.usercontent.goog": "<html/>" }),
    matchVisualSource,
    findScroller: () => scroller,
    stepWaitMs: 5,
    pollIntervalMs: 5,
    pollTimeoutMs: 50,
    onProgress: (p) => progressEvents.push(p)
  });

  assert.equal(res.fastPath, false);
  assert.equal(scrollHistory[0], 0);
  // Reached the expanded bottom (2200 - 500 = 1700)
  assert.equal(scrollHistory[scrollHistory.length - 2], 1700);
  // Restored originalScrollTop in finally
  assert.equal(scroller.scrollTop, 420);
  assert.equal(scannedUrls.has("https://gemini.google.com/app/123"), true);
  assert.ok(progressEvents.some((p) => p.phase === "scanning"));
});

test("aborting via AbortSignal mid-scroll stops immediately, restores scrollTop, and does not mark scanned", async () => {
  let scrollTopVal = 250;
  const scroller = {
    clientHeight: 400,
    scrollHeight: 3000,
    get scrollTop() {
      return scrollTopVal;
    },
    set scrollTop(v) {
      scrollTopVal = v;
    }
  };

  const controller = new AbortController();
  const scannedUrls = new Set();
  let steps = 0;

  await assert.rejects(
    hydrateVisualReports({
      panelEl: makeMockPanel([]),
      reportUrl: "https://gemini.google.com/app/cancel",
      scannedUrls,
      requestVisualSources: async () => ({}),
      matchVisualSource,
      findScroller: () => scroller,
      signal: controller.signal,
      stepWaitMs: 10,
      onProgress: () => {
        steps++;
        if (steps === 2) controller.abort();
      }
    }),
    (err) => err && err.name === "AbortError"
  );

  assert.equal(scroller.scrollTop, 250);
  assert.equal(scannedUrls.has("https://gemini.google.com/app/cancel"), false);
});

test("post-scroll polling resolves immediately when all origins appear, and times out gracefully when one is missing", async () => {
  const scroller = { clientHeight: 500, scrollHeight: 500, scrollTop: 0 };
  let pollCalls = 0;

  // Case A: 2nd poll returns all origins
  const resOk = await hydrateVisualReports({
    panelEl: makeMockPanel([
      "https://one.scf.usercontent.goog/shim.html",
      "https://two.scf.usercontent.goog/shim.html"
    ]),
    reportUrl: "https://gemini.google.com/app/poll-ok",
    requestVisualSources: async () => {
      pollCalls++;
      if (pollCalls < 3) {
        return { "https://one.scf.usercontent.goog": "<html/>" };
      }
      return {
        "https://one.scf.usercontent.goog": "<html/>",
        "https://two.scf.usercontent.goog": "<html/>"
      };
    },
    matchVisualSource,
    findScroller: () => scroller,
    stepWaitMs: 2,
    pollIntervalMs: 5,
    stallTimeoutMs: 500,
    quiescenceMs: 5
  });
  assert.ok(resOk.sources["https://two.scf.usercontent.goog"]);

  // Case B: missing iframe times out gracefully without throwing
  const originalDebug = console.debug;
  const debugLogs = [];
  console.debug = (...args) => debugLogs.push(args.join(" "));
  try {
    const resTimeout = await hydrateVisualReports({
      panelEl: makeMockPanel([
        "https://one.scf.usercontent.goog/shim.html",
        "https://never.scf.usercontent.goog/shim.html"
      ]),
      reportUrl: "https://gemini.google.com/app/poll-timeout",
      requestVisualSources: async () => ({
        "https://one.scf.usercontent.goog": "<html/>"
      }),
      matchVisualSource,
      findScroller: () => scroller,
      stepWaitMs: 2,
      pollIntervalMs: 5,
      stallTimeoutMs: 20,
      quiescenceMs: 5
    });
    assert.ok(resTimeout.sources["https://one.scf.usercontent.goog"]);
    assert.ok(debugLogs.some((w) => w.includes("Visual wait ended")));
  } finally {
    console.debug = originalDebug;
  }
});

test("fast-path skips step-scrolling when URL already scanned and all iframe origins are cached", async () => {
  let scrollerCalled = false;
  const scannedUrls = new Set(["https://gemini.google.com/app/fast"]);

  const res = await hydrateVisualReports({
    panelEl: makeMockPanel(["https://cached.scf.usercontent.goog/shim.html"]),
    reportUrl: "https://gemini.google.com/app/fast",
    scannedUrls,
    requestVisualSources: async () => ({
      "https://cached.scf.usercontent.goog": "<html/>"
    }),
    matchVisualSource,
    findScroller: () => {
      scrollerCalled = true;
      return { clientHeight: 500, scrollHeight: 2000, scrollTop: 0 };
    }
  });

  assert.equal(res.fastPath, true);
  assert.equal(scrollerCalled, false);
});

test("inspectVisualLoadingState detects active loaders, unmounted containers, uncached iframes, and ready state", () => {
  const makeContainer = ({ hasLoader = false, busy = false, iframeSrc = "" }) => ({
    children: [{}],
    getAttribute: (a) => (a === "aria-busy" && busy ? "true" : null),
    querySelector: (sel) => {
      if (sel === "web-preview") return {};
      if (sel.includes("iframe")) {
        return iframeSrc ? { getAttribute: (a) => (a === "src" ? iframeSrc : null), src: iframeSrc } : null;
      }
      if (sel.includes("mat-progress-spinner")) return hasLoader ? {} : null;
      return null;
    },
    querySelectorAll: (sel) => {
      if (sel.includes("iframe")) {
        return iframeSrc ? [{ getAttribute: (a) => (a === "src" ? iframeSrc : null), src: iframeSrc }] : [];
      }
      if (sel.includes("mat-progress-spinner")) {
        return hasLoader ? [{}] : [];
      }
      return [];
    }
  });

  const makeMockRoot = (containers) => ({
    querySelectorAll: (sel) => (sel === ".attachment-container.model-assisted-ui" ? containers : [])
  });

  // 1. Active spinner / aria-busy
  const s1 = inspectVisualLoadingState(
    makeMockRoot([makeContainer({ hasLoader: true, busy: true, iframeSrc: "https://a.scf.usercontent.goog/shim.html" })]),
    { "https://a.scf.usercontent.goog": "<html/>" },
    matchVisualSource
  );
  assert.equal(s1.isReady, false);
  assert.equal(s1.activeLoaders, 2);

  // 2. Unmounted container
  const s2 = inspectVisualLoadingState(
    makeMockRoot([makeContainer({ iframeSrc: "" })]),
    {},
    matchVisualSource
  );
  assert.equal(s2.isReady, false);
  assert.equal(s2.unmountedCount, 1);

  // 3. Mounted iframe not yet cached
  const s3 = inspectVisualLoadingState(
    makeMockRoot([makeContainer({ iframeSrc: "https://a.scf.usercontent.goog/shim.html" })]),
    {},
    matchVisualSource
  );
  assert.equal(s3.isReady, false);
  assert.equal(s3.matchedCount, 0);

  // 4. All clear -> isReady: true
  const s4 = inspectVisualLoadingState(
    makeMockRoot([makeContainer({ iframeSrc: "https://a.scf.usercontent.goog/shim.html" })]),
    { "https://a.scf.usercontent.goog": "<html/>" },
    matchVisualSource
  );
  assert.equal(s4.isReady, true);
  assert.equal(s4.matchedCount, 1);
});

test("activity-based stall timer resets on progress and resolves slow 2s/5s/8s visuals without timing out at 6s", async () => {
  let fakeTime = 0;
  const scroller = { clientHeight: 500, scrollHeight: 500, scrollTop: 0 };

  const panel = makeMockPanel([
    "https://v1.scf.usercontent.goog/shim.html",
    "https://v2.scf.usercontent.goog/shim.html",
    "https://v3.scf.usercontent.goog/shim.html"
  ]);

  const res = await hydrateVisualReports({
    panelEl: panel,
    reportUrl: "https://gemini.google.com/app/slow-net",
    now: () => fakeTime,
    sleep: async (ms) => {
      fakeTime += ms;
    },
    requestVisualSources: async () => {
      const out = {};
      if (fakeTime >= 2000) out["https://v1.scf.usercontent.goog"] = "<html/>";
      if (fakeTime >= 5000) out["https://v2.scf.usercontent.goog"] = "<html/>";
      if (fakeTime >= 8000) out["https://v3.scf.usercontent.goog"] = "<html/>";
      return out;
    },
    matchVisualSource,
    findScroller: () => scroller,
    stepWaitMs: 100,
    pollIntervalMs: 500,
    stallTimeoutMs: 6000,
    maxWaitMs: 25000,
    quiescenceMs: 400
  });

  assert.ok(fakeTime >= 8400);
  assert.ok(res.sources["https://v1.scf.usercontent.goog"]);
  assert.ok(res.sources["https://v2.scf.usercontent.goog"]);
  assert.ok(res.sources["https://v3.scf.usercontent.goog"]);
});

test("stall timeout ends gracefully after stallTimeoutMs on permanently broken visual", async () => {
  let fakeTime = 0;
  const scroller = { clientHeight: 500, scrollHeight: 500, scrollTop: 0 };
  const originalDebug = console.debug;
  const debugLogs = [];
  console.debug = (...args) => debugLogs.push(args.join(" "));

  try {
    const res = await hydrateVisualReports({
      panelEl: makeMockPanel([
        "https://ok.scf.usercontent.goog/shim.html",
        "https://broken.scf.usercontent.goog/shim.html"
      ]),
      reportUrl: "https://gemini.google.com/app/broken",
      now: () => fakeTime,
      sleep: async (ms) => {
        fakeTime += ms;
      },
      requestVisualSources: async () => ({
        "https://ok.scf.usercontent.goog": "<html/>"
      }),
      matchVisualSource,
      findScroller: () => scroller,
      pollIntervalMs: 1000,
      stallTimeoutMs: 6000,
      maxWaitMs: 25000
    });

    assert.equal(fakeTime, 6000);
    assert.ok(res.sources["https://ok.scf.usercontent.goog"]);
    assert.ok(debugLogs.some((w) => w.includes("stall")));
  } finally {
    console.debug = originalDebug;
  }
});

test("Export Now (skipSignal) resolves wait immediately and proceeds with captured visuals", async () => {
  const scroller = { clientHeight: 500, scrollHeight: 500, scrollTop: 200 };
  const skipController = new AbortController();
  const abortController = new AbortController();

  const res = await hydrateVisualReports({
    panelEl: makeMockPanel([
      "https://ok.scf.usercontent.goog/shim.html",
      "https://slow.scf.usercontent.goog/shim.html"
    ]),
    reportUrl: "https://gemini.google.com/app/skip",
    requestVisualSources: async () => ({
      "https://ok.scf.usercontent.goog": "<html/>"
    }),
    matchVisualSource,
    findScroller: () => scroller,
    signal: abortController.signal,
    skipSignal: skipController.signal,
    pollIntervalMs: 50,
    stallTimeoutMs: 6000,
    onProgress: (info) => {
      if (info.phase === "waiting") {
        skipController.abort();
      }
    }
  });

  assert.ok(res.sources["https://ok.scf.usercontent.goog"]);
  assert.equal(scroller.scrollTop, 200);
});

test("park-and-dwell scrolls only to pending containers, stays until loaded or dwell timeout, and advances immediately", async () => {
  let fakeTime = 0;
  const scrolled = [];
  const scroller = { clientHeight: 500, scrollHeight: 500, scrollTop: 0 };

  const makeTrackedPreview = (id, src) => {
    const iframe = { getAttribute: (n) => (n === "src" ? src : null), src };
    return {
      querySelector: (sel) => (sel === "iframe" || sel.includes("iframe") ? iframe : null),
      querySelectorAll: (sel) => (sel === "iframe" || sel.includes("iframe") ? [iframe] : []),
      scrollIntoView: () => scrolled.push({ id, at: fakeTime })
    };
  };

  const previews = [
    makeTrackedPreview("already", "https://already.scf.usercontent.goog/shim.html"),
    makeTrackedPreview("slowA", "https://slowa.scf.usercontent.goog/shim.html"),
    makeTrackedPreview("slowB", "https://slowb.scf.usercontent.goog/shim.html")
  ];
  const panel = {
    querySelectorAll: (sel) => (sel === "web-preview" ? previews : [])
  };

  await hydrateVisualReports({
    panelEl: panel,
    reportUrl: "https://gemini.google.com/app/dwell",
    now: () => fakeTime,
    sleep: async (ms) => {
      fakeTime += ms;
    },
    requestVisualSources: async () => {
      const out = { "https://already.scf.usercontent.goog": "<html/>" };
      // slowA takes 5s to load under Slow 4G (would have been aborted by old 1.5s ping-pong)
      if (fakeTime >= 5000) out["https://slowa.scf.usercontent.goog"] = "<html/>";
      // slowB finishes 3s after advancing
      if (fakeTime >= 8000) out["https://slowb.scf.usercontent.goog"] = "<html/>";
      return out;
    },
    matchVisualSource,
    findScroller: () => scroller,
    pollIntervalMs: 500,
    retriggerAfterMs: 12000,
    stallTimeoutMs: 20000,
    maxWaitMs: 30000,
    quiescenceMs: 100
  });

  // Never scrolled to already-loaded container
  assert.equal(scrolled.some((s) => s.id === "already"), false);
  // Parked on slowA, stayed put without ping-ponging, then advanced immediately to slowB once slowA matched
  assert.deepEqual(scrolled.map((s) => s.id), ["slowA", "slowB"]);
});

test("requestFrameRebroadcast pings only uncached mounted iframes and throttles repeats", () => {
  const pings = [];
  const makeIframe = (src, id) => ({
    src,
    getAttribute: (a) => (a === "src" ? src : null),
    contentWindow: {
      postMessage: (msg, target) => pings.push({ id, msg, target })
    }
  });
  const cached = makeIframe("https://cached.scf.usercontent.goog/shim.html", "cached");
  const missing = makeIframe("https://missing.scf.usercontent.goog/shim.html", "missing");
  const panel = {
    querySelectorAll: (sel) => (sel.includes("iframe") ? [cached, missing] : [])
  };
  const pingedMap = new WeakMap();
  const sources = { "https://cached.scf.usercontent.goog/shim.html": "<html/>" };

  let t = 1000;
  assert.equal(requestFrameRebroadcast(panel, sources, matchVisualSource, pingedMap, 3000, () => t), 1);
  assert.deepEqual(pings, [{ id: "missing", msg: { type: "DRM_REQUEST_REBROADCAST" }, target: "*" }]);

  // Throttled within 3000ms
  t = 2500;
  assert.equal(requestFrameRebroadcast(panel, sources, matchVisualSource, pingedMap, 3000, () => t), 0);

  // Allowed again after 3000ms
  t = 4500;
  assert.equal(requestFrameRebroadcast(panel, sources, matchVisualSource, pingedMap, 3000, () => t), 1);
  assert.equal(pings.length, 2);
});
