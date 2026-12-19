# Privacy Policy for DeepResearchMD

**Effective Date:** December 18, 2026  
**Author:** Md Zunaid Farouque ([GitHub](https://github.com/zunaidFarouque))

DeepResearchMD runs locally in your browser. It collects no analytics, crash reports, or personal data.

## Data Collection & Network Activity
- **No Analytics or Telemetry:** The extension does not track usage, clicks, errors, or identity.
- **No Remote Servers:** Extraction, math protection, chart distillation, preview rendering, and `.zip` creation all run on your device. Your reports, prompts, URLs, and account details never leave your browser.
- **No External Requests:** `marked`, `KaTeX`, and its fonts are bundled offline inside `vendor/`.

## Why Each Permission in `manifest.json` Is Required

- **`host_permissions` (`https://gemini.google.com/*` and `https://*.scf.usercontent.goog/*`):**
  - `https://gemini.google.com/*`: Adds the **Export to Markdown** button to Gemini's Share & Export menu. Reads the active Deep Research report DOM when you export.
  - `https://*.scf.usercontent.goog/*`: Gemini renders interactive Visual Reports inside sandboxed `scf.usercontent.goog` iframes. This lets `shim-hook.js` and `shim-bridge.js` grab that frame HTML locally so it can be distilled and previewed.
- **`storage`:**
  - Uses `chrome.storage.local` to pass the exported report to the local `preview.html` tab. Also saves your UI preferences (theme, frontmatter fields, TOC, citation, visual, and image modes).
- **`unlimitedStorage`:**
  - Reports with several Visual Reports and rasterized PNGs can pass Chrome's default 10 MB `chrome.storage.local` quota. `unlimitedStorage` keeps large exports from failing during handoff.
  - Temporary visual caches clear automatically when you close a tab or navigate to a new page. A startup sweep removes orphaned entries older than one hour while keeping cache for open tabs.
