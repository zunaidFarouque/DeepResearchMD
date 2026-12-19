import test from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const {
  VISUAL_PREFIX,
  cacheVisualSource,
  getVisualSourcesForTab,
  sweepStaleVisualSources,
  handleTabUpdated,
  handleTabRemoved,
  handleMessage
} = require("../src/background.js");

function createMemoryStorage(initial = {}) {
  const store = { ...initial };
  return {
    store,
    async get(keys) {
      if (keys === null || keys === undefined) return { ...store };
      const list = Array.isArray(keys) ? keys : [keys];
      const out = {};
      for (const k of list) {
        if (k in store) out[k] = store[k];
      }
      return out;
    },
    async set(obj) {
      Object.assign(store, obj);
    },
    async remove(keys) {
      const list = Array.isArray(keys) ? keys : [keys];
      for (const k of list) delete store[k];
    }
  };
}

test("background stores per-frame visual sources atomically without overwriting parallel frames", async () => {
  const storage = createMemoryStorage();
  await cacheVisualSource(storage, { tab: { id: 42 }, frameId: 10 }, {
    frameUrl: "https://a.scf.usercontent.goog/shim.html",
    origin: "https://a.scf.usercontent.goog",
    rawHtml: "<h1>Chart 1</h1>"
  });
  await cacheVisualSource(storage, { tab: { id: 42 }, frameId: 20 }, {
    frameUrl: "https://b.scf.usercontent.goog/shim.html",
    origin: "https://b.scf.usercontent.goog",
    rawHtml: "<h1>Chart 2</h1>"
  });
  await cacheVisualSource(storage, { tab: { id: 99 }, frameId: 10 }, {
    frameUrl: "https://c.scf.usercontent.goog/shim.html",
    origin: "https://c.scf.usercontent.goog",
    rawHtml: "<h1>Other Tab</h1>"
  });

  const tab42 = await getVisualSourcesForTab(storage, 42);
  assert.equal(Object.keys(tab42).length, 2);
  assert.equal(tab42["https://a.scf.usercontent.goog/shim.html"], "<h1>Chart 1</h1>");
  assert.equal(tab42["https://b.scf.usercontent.goog/shim.html"], "<h1>Chart 2</h1>");

  // minTimestamp filters out stale entries from before the current page load
  const futureCutoff = Date.now() + 10_000;
  const filtered = await getVisualSourcesForTab(storage, 42, futureCutoff);
  assert.equal(Object.keys(filtered).length, 0);
});

test("background cleans up visual sources on tab navigation, tab close, and stale sweep", async () => {
  const now = 1_000_000_000;
  const storage = createMemoryStorage({
    [`${VISUAL_PREFIX}10_1`]: { frameUrl: "https://a.scf.usercontent.goog/1", rawHtml: "old", timestamp: now - 4_000_000 },
    [`${VISUAL_PREFIX}10_2`]: { frameUrl: "https://b.scf.usercontent.goog/2", rawHtml: "fresh", timestamp: now - 10_000 },
    [`${VISUAL_PREFIX}20_1`]: { frameUrl: "https://c.scf.usercontent.goog/3", rawHtml: "tab20", timestamp: now - 10_000 },
    prefs: { theme: "dark" }
  });

  const swept = await sweepStaleVisualSources(storage, now, 3_600_000);
  assert.equal(swept, 1);
  assert.equal(`${VISUAL_PREFIX}10_1` in storage.store, false);
  assert.equal(`${VISUAL_PREFIX}10_2` in storage.store, true);

  await handleTabUpdated(storage, 10, { status: "loading", url: "https://gemini.google.com/app/chat1#sec" });
  await handleTabUpdated(storage, 10, { status: "loading", url: "https://gemini.google.com/app/chat1?hl=en" });
  // First navigation sets prevBase and clears any prior cache; same-base query/hash updates do NOT clear
  storage.store[`${VISUAL_PREFIX}10_2`] = { frameUrl: "https://b.scf.usercontent.goog/2", rawHtml: "fresh", timestamp: now };
  await handleTabUpdated(storage, 10, { status: "loading", url: "https://gemini.google.com/app/chat1?hl=fr" });
  assert.equal(`${VISUAL_PREFIX}10_2` in storage.store, true);

  // SPA route change without status: "loading" must NOT wipe cached visuals
  await handleTabUpdated(storage, 10, { url: "https://gemini.google.com/app/chat2" });
  assert.equal(`${VISUAL_PREFIX}10_2` in storage.store, true);

  // Full page navigation with status: "loading" and different base URL DOES clear
  await handleTabUpdated(storage, 10, { status: "loading", url: "https://gemini.google.com/app/chat2" });
  assert.equal(`${VISUAL_PREFIX}10_2` in storage.store, false);

  // Mid-load status: "loading" without url must NOT wipe cached visuals
  storage.store[`${VISUAL_PREFIX}10_3`] = { frameUrl: "https://b.scf.usercontent.goog/3", rawHtml: "active", timestamp: now };
  await handleTabUpdated(storage, 10, { status: "loading" });
  assert.equal(`${VISUAL_PREFIX}10_3` in storage.store, true);

  await handleTabRemoved(storage, 20);
  assert.equal(`${VISUAL_PREFIX}20_1` in storage.store, false);
  assert.deepEqual(storage.store.prefs, { theme: "dark" });
});

test("STORE_PREVIEW_DATA persists previewData and opens preview tab", async () => {
  const storage = createMemoryStorage();
  let opened = false;
  const res = await handleMessage(
    { type: "STORE_PREVIEW_DATA", data: { title: "Test" } },
    {},
    {
      storage,
      openPreview: async () => { opened = true; }
    }
  );
  assert.deepEqual(res, { ok: true });
  assert.equal(opened, true);
  assert.deepEqual(storage.store.previewData, { title: "Test" });
});

test("sweepStaleVisualSources preserves entries belonging to currently open tabs", async () => {
  const now = 5_000_000_000;
  const storage = createMemoryStorage({
    [`${VISUAL_PREFIX}101_1`]: { frameUrl: "https://a.scf.usercontent.goog/1", rawHtml: "openTab", timestamp: now - 10_000_000 },
    [`${VISUAL_PREFIX}202_1`]: { frameUrl: "https://b.scf.usercontent.goog/2", rawHtml: "closedTab", timestamp: now - 10_000_000 },
    [`${VISUAL_PREFIX}303_1`]: { frameUrl: "https://c.scf.usercontent.goog/3", rawHtml: "freshClosed", timestamp: now - 1_000 }
  });

  const swept = await sweepStaleVisualSources(storage, now, 3_600_000, new Set(["101"]));
  assert.equal(swept, 1);
  assert.equal(`${VISUAL_PREFIX}101_1` in storage.store, true);
  assert.equal(`${VISUAL_PREFIX}202_1` in storage.store, false);
  assert.equal(`${VISUAL_PREFIX}303_1` in storage.store, true);
});
