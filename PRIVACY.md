# Privacy Policy for DeepResearchMD

**Effective Date:** December 18, 2026  
**Author:** Md Zunaid Farouque ([GitHub](https://github.com/zunaidFarouque))

DeepResearchMD is a 100% local, privacy-first Chrome extension.

## Data Collection & Network Activity
- **Zero Analytics or Telemetry:** DeepResearchMD does not collect usage metrics, crash reports, behavioral analytics, or personal identifiers.
- **Zero Remote Servers:** 100% of HTML extraction, LaTeX/math protection, Visual Report distillation, Markdown conversion, preview rendering, and `.zip` archive creation runs locally inside your browser. No report content, prompts, URLs, or account metadata ever leaves your device.
- **No Third-Party Network Requests:** All libraries (`marked` and `KaTeX` + fonts) are bundled locally inside `vendor/`.

## Why Each Permission in `manifest.json` Is Required

- **`host_permissions` (`https://gemini.google.com/*` and `https://*.scf.usercontent.goog/*`):**
  - `https://gemini.google.com/*`: Required so the content script can add the **Export to Markdown** button to Gemini's Share & Export menu and extract the active Deep Research report DOM when you click export.
  - `https://*.scf.usercontent.goog/*`: Gemini renders interactive Visual Reports inside sandboxed cross-origin `scf.usercontent.goog` iframes. This permission allows `shim-hook.js` and `shim-bridge.js` to capture the generated Visual Report HTML/blob locally in memory so it can be distilled into Markdown tables/data and rendered in the preview pane.
- **`storage`:**
  - Used exclusively with `chrome.storage.local` to temporarily hand off the exported report payload between the Gemini tab and the local `preview.html` tab, and to persist your local UI/export preferences (theme, frontmatter fields, TOC, citation toggles, visual/image modes).
- **`unlimitedStorage`:**
  - Deep Research reports containing multiple interactive Visual Reports and high-resolution rasterized PNGs can exceed Chrome's default 10 MB `chrome.storage.local` quota. `unlimitedStorage` ensures large reports can be handed off to the preview tab reliably without failing.
  - Temporary per-frame visual caches are automatically cleared on tab navigation, tab close, and via a 1-hour stale-entry sweep on extension startup.
