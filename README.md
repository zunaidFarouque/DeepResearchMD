<div align="center">
  <img src="icons/icon-128.png" alt="DeepResearchMD Icon" width="84" height="84" />
  <h1>DeepResearchMD</h1>
  <p><strong>Export Gemini Deep Research reports—including interactive Visual Reports, charts, diagrams, LaTeX math, and citations—to clean, AI-ready Markdown &amp; ZIP.</strong></p>

  <p>
    <a href="LICENSE"><img src="https://img.shields.io/badge/License-MIT-blue.svg" alt="License: MIT" /></a>
    <img src="https://img.shields.io/badge/Manifest-V3-2ea44f.svg" alt="Manifest V3" />
    <a href="https://github.com/zunaidFarouque/DeepResearchMD/actions/workflows/ci.yml"><img src="https://github.com/zunaidFarouque/DeepResearchMD/actions/workflows/ci.yml/badge.svg" alt="CI" /></a>
    <a href="https://github.com/zunaidFarouque/DeepResearchMD/releases/latest"><img src="https://img.shields.io/github/v/release/zunaidFarouque/DeepResearchMD?display_name=tag" alt="Latest Release" /></a>
  </p>

  <p>
    <a href="#why-this-extension">Features</a> ·
    <a href="#how-to-install">Installation</a> ·
    <a href="#how-to-use--export-modes">Export Modes</a> ·
    <a href="#privacy--permissions">Privacy</a> ·
    <a href="https://zunaidfarouque.github.io/DeepResearchMD/">Website</a>
  </p>
</div>

---

<!--
  TODO: Drop 2-3 screenshots into docs/assets/:
  1. docs/assets/preview-screenshot.png  (Split-pane preview with a Visual Report + KaTeX math)
  2. docs/assets/settings-dropdown.png   (Settings dropdown showing Visual/Image/Frontmatter toggles)
  3. docs/assets/gemini-menu.png         (Gemini Share & Export menu with "Export to Markdown")
-->
![Split-Pane Export Preview](docs/assets/preview-screenshot.png)

---

## Why This Extension?

- **Interactive Visual Reports & Charts:** Captures Gemini's sandboxed Generative UI charts (`scf.usercontent.goog` frames) and distills them into **AI-Compact** datasets—stripping ~4,000+ tokens of layout HTML/CSS noise down to clean data for Obsidian or other LLMs—or exports **Raw HTML**.
- **Generated Diagrams & Smart Asset Bundling:** Automatically packages diagram PNGs into a `.zip` with collision-free semantic filenames (`assets/<report-slug>_<figure-slug>.png`), or lets you switch to inline `Base64` or caption-only (`Off`).
- **Math & Currency Safe:** Preserves Gemini's `data-math` LaTeX (`$...$` / `$$...$$`) while escaping literal currency `$` signs (`\$`) outside math and code blocks so financial reports never trigger KaTeX parse errors.
- **Live Split-Pane Preview:** Compare Gemini's sanitized HTML + live sandboxed interactive charts on the left against rendered/raw Markdown on the right, with heading-anchored smooth sync scroll and view-switch scroll preservation.
- **Complete Citations, Tables & Code Protection:** Converts `source-footnote` chips and `deep-research-source-lists` into interactive `[^n]` footnotes, preserves GFM pipe tables, supports optional YAML frontmatter and CJK-safe TOC, and protects fenced code blocks (` ``` ` and `~~~`).

---

## How to Install

### Option A (Recommended — From GitHub Releases)
1. Download `deepresearchmd-v1.0.0.zip` from [**Latest Releases**](https://github.com/zunaidFarouque/DeepResearchMD/releases/latest).
2. Unzip the archive to a permanent folder.
3. Open `chrome://extensions` in Chrome and enable **Developer mode** (top-right).
4. Click **Load unpacked** and select the unzipped folder.

### Option B (From Source)
```bash
git clone https://github.com/zunaidFarouque/DeepResearchMD.git
```
Open `chrome://extensions`, enable **Developer mode**, click **Load unpacked**, and select the cloned `DeepResearchMD` directory.

> **Note:** Refresh any already-open `gemini.google.com` tabs once after installing so the Visual Report capture hook initializes.

---

## How to Use & Export Modes

1. Open any completed report in **Gemini Deep Research**.
2. Click Gemini's **Share & Export** button (`[data-test-id="export-menu-button"]`).
3. Click **Export to Markdown** to open the split-pane preview, adjust settings, and **Copy** or **Download `.md` / `.zip`**.

### Visual Report Modes

| Mode | Output in Markdown | Best For |
| :--- | :--- | :--- |
| **AI-Compact** *(default)* | Distilled callout with title, panel labels, caption, sources, extracted tables/datasets, and diagram image links | Feeding clean data into LLMs, Obsidian, Notion |
| **Raw HTML** | Full sanitized Visual Report HTML inside a fenced ```` ```html ```` block | Archiving complete interactive widget source |
| **Off** | Omits Visual Reports completely | Text-only Markdown exports |

### Image Modes *(active when Visual Reports = AI-Compact)*

| Mode | Behavior | Download Format |
| :--- | :--- | :--- |
| **ZIP** *(default)* | Saves diagram PNGs under `assets/<report-slug>_<figure-slug>.png` and bundles with `.md` | `.zip` *(or `.md` if no images)* |
| **Base64** | Embeds PNGs inline as `data:image/png;base64,...` URIs inside Markdown | `.md` |
| **Off** | Emits caption/alt reference without embedding image binaries | `.md` |

---

## Privacy & Permissions

- **100% Local Processing:** All DOM parsing, LaTeX/math handling, Visual Report distillation, and ZIP packaging run locally in your browser.
- **Zero Telemetry & Zero Servers:** No analytics, no tracking, and no external network requests—`marked` and `KaTeX` are bundled offline in `vendor/`.
- **Minimal Permissions:** `host_permissions` (`gemini.google.com`, `*.scf.usercontent.goog`), `storage`, and `unlimitedStorage` are used solely for local extraction and tab handoff. See [PRIVACY.md](PRIVACY.md) for the full breakdown.

---

## Development & Testing

```bash
# Run the full unit test suite (Node.js 20+ / 22+, zero test dependencies)
node --test tests/
```

### Project Layout
```text
├── manifest.json               # Chrome Extension Manifest V3 configuration
├── icons/                      # Extension icons (SVG + 16/48/128 PNG)
├── src/
│   ├── background.js           # MV3 service worker (per-frame visual cache & cleanup)
│   ├── content.js              # Gemini menu injection, DOM & source extraction
│   ├── parser.js               # HTML -> Markdown converter (math, tables, TOC, YAML)
│   ├── preview.html / .css / .js  # Split-pane preview UI, sync scroll, ZIP/MD export
│   ├── visual-sandbox.html     # Sandboxed iframe renderer for left-pane Visual Reports
│   └── modules/                # shim-hook, shim-bridge, visual-cleaner, markdown-guards
├── vendor/                     # Offline MIT-licensed marked & KaTeX (+ fonts)
└── tests/                      # node:test unit test suite
```

---

## Author & License

Created by **Md Zunaid Farouque** ([@zunaidFarouque](https://github.com/zunaidFarouque)).  
Licensed under the [MIT License](LICENSE). See [THIRD_PARTY_LICENSES.md](THIRD_PARTY_LICENSES.md) for bundled library notices.
