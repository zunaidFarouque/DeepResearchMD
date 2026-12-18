(function () {
  "use strict";

  if (typeof URL === "undefined" || typeof URL.createObjectURL !== "function") {
    return;
  }
  if (URL.createObjectURL.__drmVisualPatched) {
    return;
  }

  const origCreateObjectURL = URL.createObjectURL.bind(URL);
  const captured = [];

  function dispatchPayload(payload) {
    window.dispatchEvent(
      new CustomEvent("DRM_VISUAL_SOURCE", {
        detail: payload
      })
    );
  }

  window.addEventListener("DRM_BRIDGE_READY", () => {
    for (let i = 0; i < captured.length; i++) {
      dispatchPayload(captured[i]);
    }
  });

  function patchedCreateObjectURL(obj) {
    const blobUrl = origCreateObjectURL(obj);

    try {
      if (
        obj &&
        typeof Blob !== "undefined" &&
        obj instanceof Blob &&
        typeof obj.text === "function"
      ) {
        const mime = (obj.type || "").toLowerCase();
        const frameUrl = window.location.href;
        const origin = window.location.origin || "";

        obj
          .text()
          .then((text) => {
            if (typeof text !== "string" || !text) return;
            const head = text.slice(0, 512);
            const looksLikeHtml =
              mime.includes("text/html") ||
              /<!doctype\s+html|<html[\s>]|<div[\s>]|<img[\s>]/i.test(head) ||
              /<img[\s>]/i.test(text);
            if (!looksLikeHtml) return;

            const payload = {
              frameUrl,
              origin,
              rawHtml: text
            };
            captured.push(payload);
            dispatchPayload(payload);
          })
          .catch(() => {
            // Ignore blob read errors so host execution is never disrupted
          });
      }
    } catch {
      // Never break URL.createObjectURL return value
    }

    return blobUrl;
  }

  patchedCreateObjectURL.__drmVisualPatched = true;
  URL.createObjectURL = patchedCreateObjectURL;
})();
