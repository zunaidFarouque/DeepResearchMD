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
  const activeReaders = new Set(); // Keep strong refs so V8/Chrome cannot GC pending FileReaders
  const capturedHashes = new Set();

  function isHtmlPayload(text, mime) {
    if (typeof text !== "string" || !text) return false;
    const head = text.slice(0, 512);
    return (
      (mime && mime.includes("text/html")) ||
      /<!doctype\s+html|<html[\s>]|<div[\s>]|<img[\s>]/i.test(head) ||
      /<img[\s>]/i.test(text)
    );
  }

  function recordAndDispatch(text, mime, via) {
    if (!isHtmlPayload(text, mime)) {
      return false;
    }
    const dedupKey = `${text.length}:${text.slice(0, 64)}:${text.slice(-64)}`;
    if (capturedHashes.has(dedupKey)) {
      return true;
    }
    capturedHashes.add(dedupKey);
    const payload = {
      frameUrl: window.location.href,
      origin: window.location.origin || "",
      rawHtml: text
    };
    captured.push(payload);
    console.debug("[DeepResearchMD] shim-hook captured:", via, payload.frameUrl, text.length);
    dispatchPayload(payload);
    return true;
  }

  window.addEventListener("message", (e) => {
    try {
      const d = e.data;
      if (!d || typeof d !== "object") return;
      if (e.origin && e.origin !== "https://gemini.google.com") return;

      // On-demand rebroadcast when background cache was swept or cleared while iframe stays alive
      if (d.type === "DRM_REQUEST_REBROADCAST") {
        if (captured.length > 0) {
          for (let i = 0; i < captured.length; i++) {
            dispatchPayload({ ...captured[i], forceRebroadcast: true });
          }
        } else {
          window.dispatchEvent(new CustomEvent("DRM_VISUAL_REBROADCAST_EMPTY"));
        }
        return;
      }

      // Primary synchronous capture from Gemini shim postMessage (immune to FileReader/Blob hangs)
      if (typeof d.body === "string" && d.body.length > 0) {
        const mime = typeof d.mimeType === "string" ? d.mimeType.toLowerCase() : "";
        recordAndDispatch(d.body, mime, "postMessage-body");
      }
    } catch {
      // Never break host postMessage handling
    }
  });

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
      const isBlob = typeof Blob !== "undefined" && obj instanceof Blob;
      const mime = obj && typeof obj.type === "string" ? obj.type.toLowerCase() : "";
      const hasText = obj && typeof obj.text === "function";

      if (obj && isBlob && hasText) {
        let settled = false;
        const handleHtmlText = (text, via) => {
          if (settled) return;
          settled = true;
          if (typeof text !== "string" || !text) {
            return;
          }
          recordAndDispatch(text, mime, via);
        };

        const runTextFallback = (via) => {
          if (settled || typeof obj.text !== "function") return;
          obj
            .text()
            .then((t) => handleHtmlText(t, via))
            .catch(() => {});
        };

        if (typeof FileReader === "function") {
          const reader = new FileReader();
          activeReaders.add(reader);
          const release = () => {
            activeReaders.delete(reader);
          };
          const watchdog = setTimeout(() => {
            if (!settled) {
              runTextFallback("obj.text-watchdog");
            }
          }, 250);

          reader.onload = () => {
            clearTimeout(watchdog);
            release();
            handleHtmlText(reader.result, "FileReader");
          };
          reader.onerror = () => {
            clearTimeout(watchdog);
            release();
            runTextFallback("obj.text-fallback");
          };
          reader.onabort = () => {
            clearTimeout(watchdog);
            release();
            runTextFallback("obj.text-onabort");
          };
          reader.readAsText(obj);
        } else {
          runTextFallback("obj.text");
        }
      }
    } catch {
      // Never break URL.createObjectURL return value
    }

    return blobUrl;
  }

  patchedCreateObjectURL.__drmVisualPatched = true;
  URL.createObjectURL = patchedCreateObjectURL;
})();
