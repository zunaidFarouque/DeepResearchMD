(function () {
  "use strict";

  const sentKeys = new Set();

  function hashPayload(frameUrl, rawHtml) {
    let h = 2166136261;
    for (let i = 0; i < rawHtml.length; i++) {
      h ^= rawHtml.charCodeAt(i);
      h = Math.imul(h, 16777619);
    }
    return `${frameUrl}::${rawHtml.length}::${h >>> 0}`;
  }

  function sendToBackground(frameUrl, origin, rawHtml, via) {
    try {
      console.debug("[DeepResearchMD] shim-bridge sending:", via, frameUrl, rawHtml.length);
      chrome.runtime.sendMessage({
        type: "CACHE_VISUAL_SOURCE",
        frameUrl,
        origin,
        rawHtml
      });
    } catch {
      // Ignore if extension context is unavailable
    }
  }

  window.addEventListener("DRM_VISUAL_SOURCE", (event) => {
    const detail = event && event.detail;
    if (!detail || typeof detail.rawHtml !== "string" || !detail.rawHtml) {
      return;
    }

    const frameUrl = detail.frameUrl || window.location.href;
    const origin = detail.origin || window.location.origin || "";
    const key = hashPayload(frameUrl, detail.rawHtml);
    const force = Boolean(detail.forceRebroadcast);
    if (!force && sentKeys.has(key)) {
      return;
    }
    sentKeys.add(key);

    sendToBackground(frameUrl, origin, detail.rawHtml, force ? "DRM_VISUAL_SOURCE_REBROADCAST" : "DRM_VISUAL_SOURCE");
  });

  function sendDomFallback(via, force = false) {
    if (typeof document === "undefined" || !document.body) return;
    const hasRenderedVisual = Boolean(document.body.querySelector("img[src], svg"));
    if (!hasRenderedVisual) return;
    const rawHtml = document.documentElement ? document.documentElement.outerHTML : "";
    if (!rawHtml) return;
    const frameUrl = window.location.href;
    const origin = window.location.origin || "";
    const key = hashPayload(frameUrl, rawHtml);
    if (!force && sentKeys.has(key)) return;
    sentKeys.add(key);
    sendToBackground(frameUrl, origin, rawHtml, via);
  }

  window.addEventListener("DRM_VISUAL_REBROADCAST_EMPTY", () => {
    sendDomFallback("rebroadcast-dom-fallback", true);
  });

  window.dispatchEvent(new CustomEvent("DRM_BRIDGE_READY"));

  // Fallback for shim frames that render <img>/<svg> directly into DOM without URL.createObjectURL(blob)
  if (typeof document !== "undefined") {
    window.addEventListener("load", () => {
      setTimeout(() => {
        if (sentKeys.size > 0) return;
        sendDomFallback("load-fallback", false);
      }, 800);
    });
  }
})();
