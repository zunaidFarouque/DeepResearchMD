# Changelog

All notable changes to **DeepResearchMD** will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [1.0.1] - 2026-12-18

### Fixed
- **Visual Report Capture Under Slow Networks (`src/modules/shim-hook.js`, `src/visual-hydrator.js`)**:
  - Added synchronous capture from Gemini's `postMessage` (`data.body`) payload (immune to silent `FileReader` stalls in sandboxed iframes).
  - Kept strong references to active `FileReader` instances and added a `250ms` watchdog fallback to `Blob.text()`.
  - Replaced `1.5s` round-robin scrolling with index-based **park-and-dwell** scrolling so slow-loading charts finish hydrating without being virtualized mid-load.
- **Re-Exporting Already-Loaded Visuals After Idle Sessions (`src/modules/shim-hook.js`, `src/modules/shim-bridge.js`, `src/visual-hydrator.js`, `src/background.js`)**:
  - Added on-demand `DRM_REQUEST_REBROADCAST` handshake so live iframes immediately re-send cached HTML (or fall back to live DOM) when the background cache is missing.
  - Updated `sweepStaleVisualSources()` to preserve entries for currently open tabs (`chrome.tabs.query({})`).
- **Accidental GFM Strikethrough on Approximation Tildes (`src/modules/markdown-guards.js`, `src/parser.js`)**:
  - Added `escapeSingleTildes()` to escape single literal `~` (e.g., `~$292/kWh` … `~$2.6–$2.7 billion`) as `\~` outside code and math while preserving `~~strikethrough~~`.

### Docs
- Added the `DeepResearchMD` Bento showcase banner (`docs/assets/banner.png`) to `README.md`.

### Tests
- Expanded automated `node:test` coverage from 35 to 40 passing tests.

## [1.0.0] - 2026-12-18

### Added
- **Gemini Deep Research Menu Integration (`src/content.js`)**: Injects an **Export to Markdown** action into Gemini's Share & Export menu with lazy-iframe scroll/poll resolution for Visual Reports.
- **Visual Report Capture & Distillation (`src/modules/shim-hook.js`, `src/modules/shim-bridge.js`, `src/modules/visual-cleaner.js`)**: Two-way handshake across `scf.usercontent.goog` iframes to capture, clean, and distill interactive charts, tables, datasets, and diagrams into AI-compact Markdown or Raw HTML, with optional PNG extraction (`ZIP`, `Base64`, or `Off`).
- **Math-Safe HTML → Markdown Converter (`src/parser.js`, `src/modules/markdown-guards.js`)**: Preserves inline `$...$` and display `$$...$$` LaTeX from `data-math`, escapes literal currency `$` → `\$` outside math/code, protects fenced code blocks (` ``` ` and `~~~`), converts GFM tables and nested lists, and generates optional CJK-safe Table of Contents and YAML frontmatter.
- **Citations & Sources**: Extracts `deep-research-source-lists` and `source-footnote` chips into `[^n]` inline markers and `### Sources` footnote definitions, with interactive jump/backref navigation in the preview pane.
- **Split-Pane Export Preview (`src/preview.html`, `src/preview.css`, `src/preview.js`)**:
  - Minimalist dark/light/system UI with bundled `marked` + `KaTeX` rendering and sandboxed `visual-sandbox.html` left-pane previews.
  - Heading-anchored bidirectional smooth scroll sync and view-switch scroll preservation (`Rendered`/`HTML` ↔ `Preview`/`Markdown`).
  - Anchored Settings dropdown, editable filename, live CJK-aware stats footer, one-click **Copy**, and dynamic `.md` / `.zip` download.
- **Automated Test Suite (`tests/`)**: Comprehensive `node:test` unit tests covering background storage/cleanup, markdown guards, parser, preview helpers, visual cleaner, and shim handshake.
