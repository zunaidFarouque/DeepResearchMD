(function (root) {
  "use strict";

  const VISUAL_PREFIX = "drm_visual_";
  const STALE_TTL_MS = 60 * 60 * 1000; // 1 hour
  const tabBaseUrls = new Map();

  function visualKey(tabId, frameId) {
    return `${VISUAL_PREFIX}${tabId}_${frameId}`;
  }

  function getBaseUrl(rawUrl) {
    if (!rawUrl || typeof rawUrl !== "string") return "";
    try {
      const u = new URL(rawUrl);
      return `${u.origin}${u.pathname}`;
    } catch {
      return rawUrl.split("#")[0].split("?")[0];
    }
  }

  async function cacheVisualSource(storage, sender, message) {
    const tabId = sender && sender.tab && sender.tab.id != null ? sender.tab.id : "unknown";
    const frameId = sender && sender.frameId != null ? sender.frameId : 0;
    const key = visualKey(tabId, frameId);

    await storage.set({
      [key]: {
        frameUrl: message.frameUrl || "",
        origin: message.origin || "",
        rawHtml: message.rawHtml || "",
        timestamp: Date.now()
      }
    });
    console.debug("[DeepResearchMD] background cached:", key, message.origin || "");
    return { ok: true, key };
  }

  async function getVisualSourcesForTab(storage, tabId, minTimestamp = 0) {
    const prefix = `${VISUAL_PREFIX}${tabId}_`;
    const all = await storage.get(null);
    const sources = {};

    for (const [key, entry] of Object.entries(all || {})) {
      if (!key.startsWith(prefix) || !entry || typeof entry.rawHtml !== "string") {
        continue;
      }
      if (minTimestamp > 0 && typeof entry.timestamp === "number" && entry.timestamp < minTimestamp) {
        continue;
      }
      const sourceKey = entry.frameUrl || entry.origin || key;
      sources[sourceKey] = entry.rawHtml;
    }

    return sources;
  }

  async function clearTabVisualSources(storage, tabId) {
    const prefix = `${VISUAL_PREFIX}${tabId}_`;
    const all = await storage.get(null);
    const keysToRemove = Object.keys(all || {}).filter((k) => k.startsWith(prefix));
    if (keysToRemove.length > 0) {
      await storage.remove(keysToRemove);
    }
    return keysToRemove.length;
  }

  async function sweepStaleVisualSources(storage, now = Date.now(), ttlMs = STALE_TTL_MS, activeTabIds = null) {
    const all = await storage.get(null);
    const staleKeys = [];
    const activeSet =
      activeTabIds instanceof Set
        ? activeTabIds
        : Array.isArray(activeTabIds)
          ? new Set(activeTabIds.map(String))
          : null;

    for (const [key, entry] of Object.entries(all || {})) {
      if (!key.startsWith(VISUAL_PREFIX)) continue;
      // Preserve visual cache for tabs that are still open so long sessions never lose exports
      if (activeSet) {
        const rest = key.slice(VISUAL_PREFIX.length);
        const sep = rest.indexOf("_");
        const tabIdStr = sep > 0 ? rest.slice(0, sep) : rest;
        if (activeSet.has(tabIdStr)) continue;
      }
      const ts = entry && typeof entry.timestamp === "number" ? entry.timestamp : 0;
      if (!ts || now - ts > ttlMs) {
        staleKeys.push(key);
      }
    }

    if (staleKeys.length > 0) {
      await storage.remove(staleKeys);
    }
    return staleKeys.length;
  }

  async function handleTabUpdated(storage, tabId, changeInfo) {
    if (!changeInfo || changeInfo.status !== "loading" || !changeInfo.url) return 0;

    const nextBase = getBaseUrl(changeInfo.url);
    const prevBase = tabBaseUrls.get(tabId);
    tabBaseUrls.set(tabId, nextBase);

    if (prevBase && prevBase !== nextBase) {
      return clearTabVisualSources(storage, tabId);
    }
    return 0;
  }

  async function handleTabRemoved(storage, tabId) {
    tabBaseUrls.delete(tabId);
    return clearTabVisualSources(storage, tabId);
  }

  async function handleMessage(message, sender, deps) {
    const storage = deps.storage;
    const openPreview = deps.openPreview;

    if (!message || typeof message !== "object") {
      return { ok: false, error: "Invalid message" };
    }

    if (message.type === "STORE_PREVIEW_DATA") {
      try {
        await storage.set({ previewData: message.data || null });
        if (typeof openPreview === "function") {
          await openPreview();
        }
        return { ok: true };
      } catch (err) {
        const msg = err && err.message ? err.message : String(err);
        if (/quota/i.test(msg)) {
          const payloadSize = new Blob([JSON.stringify(message.data || {})]).size;
          if (typeof openPreview === "function") {
            await openPreview(`?error=quota&size=${payloadSize}`);
          }
          return { ok: false, error: msg, quotaExceeded: true };
        }
        throw err;
      }
    }

    if (message.type === "CACHE_VISUAL_SOURCE") {
      return cacheVisualSource(storage, sender, message);
    }

    if (message.type === "GET_VISUAL_SOURCES") {
      const tabId = sender && sender.tab && sender.tab.id != null ? sender.tab.id : "unknown";
      const minTimestamp = typeof message.minTimestamp === "number" ? message.minTimestamp : 0;
      const sources = await getVisualSourcesForTab(storage, tabId, minTimestamp);
      console.debug("[DeepResearchMD] background returning sources:", Object.keys(sources).length);
      return { ok: true, sources };
    }

    return { ok: false, error: "Unknown message type" };
  }

  if (typeof chrome !== "undefined" && chrome.runtime && chrome.storage) {
    const storage = chrome.storage.local;
    const openPreview = async (query = "") => {
      await chrome.tabs.create({ url: chrome.runtime.getURL(`src/preview.html${query}`) });
    };

    chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
      (async () => {
        try {
          const result = await handleMessage(message, sender, { storage, openPreview });
          sendResponse(result);
        } catch (err) {
          sendResponse({ ok: false, error: err && err.message ? err.message : String(err) });
        }
      })();
      return true;
    });

    if (chrome.tabs) {
      chrome.tabs.onRemoved.addListener((tabId) => {
        handleTabRemoved(storage, tabId).catch(() => {});
      });

      chrome.tabs.onUpdated.addListener((tabId, changeInfo) => {
        handleTabUpdated(storage, tabId, changeInfo).catch(() => {});
      });
    }

    const sweepWithOpenTabs = async () => {
      let openIds = null;
      if (chrome.tabs && typeof chrome.tabs.query === "function") {
        try {
          const tabs = await chrome.tabs.query({});
          openIds = new Set(tabs.filter((t) => t && t.id != null).map((t) => String(t.id)));
        } catch {
          openIds = null;
        }
      }
      await sweepStaleVisualSources(storage, Date.now(), STALE_TTL_MS, openIds);
    };

    if (chrome.runtime.onStartup) {
      chrome.runtime.onStartup.addListener(() => {
        sweepWithOpenTabs().catch(() => {});
      });
    }

    sweepWithOpenTabs().catch(() => {});
  }

  const api = {
    VISUAL_PREFIX,
    STALE_TTL_MS,
    visualKey,
    getBaseUrl,
    cacheVisualSource,
    getVisualSourcesForTab,
    clearTabVisualSources,
    sweepStaleVisualSources,
    handleTabUpdated,
    handleTabRemoved,
    handleMessage
  };

  if (typeof module !== "undefined" && module.exports) {
    module.exports = api;
  }
  if (root) {
    root.DeepResearchBackground = api;
  }
})(typeof globalThis !== "undefined" ? globalThis : this);
