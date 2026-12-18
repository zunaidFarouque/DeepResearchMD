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

  window.addEventListener("DRM_VISUAL_SOURCE", (event) => {
    const detail = event && event.detail;
    if (!detail || typeof detail.rawHtml !== "string" || !detail.rawHtml) {
      return;
    }

    const frameUrl = detail.frameUrl || window.location.href;
    const origin = detail.origin || window.location.origin || "";
    const key = hashPayload(frameUrl, detail.rawHtml);
    if (sentKeys.has(key)) {
      return;
    }
    sentKeys.add(key);

    try {
      chrome.runtime.sendMessage({
        type: "CACHE_VISUAL_SOURCE",
        frameUrl,
        origin,
        rawHtml: detail.rawHtml
      });
    } catch {
      // Ignore if extension context is unavailable
    }
  });

  window.dispatchEvent(new CustomEvent("DRM_BRIDGE_READY"));
})();
