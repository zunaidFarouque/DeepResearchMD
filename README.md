<div align="center">
  <img src="icons/icon-128.png" alt="DeepResearchMD Icon" width="84" height="84" />
  <h1>DeepResearchMD</h1>
  <p><strong>Export Gemini Deep Research reports to clean Markdown and ZIP. Charts, diagrams, LaTeX math, and citations come along intact.</strong></p>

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

![DeepResearchMD — Export Gemini Deep Research to clean, math-safe Markdown](docs/assets/banner.png)

---

## Why This Extension?

- **Visual Reports & Charts:** Grabs Gemini's sandboxed charts (`scf.usercontent.goog`) and distills them into compact tables and data blocks. That cuts roughly 4,000+ tokens of layout HTML noise before you paste into Obsidian or another LLM. Switch to **Raw HTML** if you want the full widget source.
- **Diagrams & Assets:** Saves diagram PNGs into a `.zip` with readable filenames (`assets/<report-slug>_<figure-slug>.png`). You can also inline them as `Base64` or drop the images (`Off`).
- **Math & Currency Safe:** Keeps Gemini's `data-math` LaTeX (`$...$` / `$$...$$`). Escapes stray `$` signs (`\$`) and single `~` tildes (`\~`) in prose so prices and ranges never break KaTeX or turn into strikethrough.
- **Split-Pane Preview:** Shows Gemini's sanitized HTML and live charts on the left, Markdown on the right. Scroll sync anchors to headings so both panes stay lined up.
- **Citations, Tables & Code:** Turns `source-footnote` chips and `deep-research-source-lists` into `[^n]` footnotes. Preserves GFM pipe tables, fenced code blocks (` ``` ` and `~~~`), optional YAML frontmatter, and a CJK-safe table of contents.

---

## How to Install

### Option A (Recommended — From GitHub Releases)
1. Download `deepresearchmd-v1.0.1.zip` from [**Latest Releases**](https://github.com/zunaidFarouque/DeepResearchMD/releases/latest).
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

- **Local Processing:** Parsing, math handling, chart distillation, and ZIP packaging all run in your browser.
- **No Servers or Tracking:** There are no analytics and no outbound requests. `marked` and `KaTeX` are bundled offline under `vendor/`.
- **Minimal Permissions:** `host_permissions` (`gemini.google.com`, `*.scf.usercontent.goog`), `storage`, and `unlimitedStorage` only support local extraction and handing off the export to the preview tab. See [PRIVACY.md](PRIVACY.md) for details.

---

## Development & Testing

```bash
# Run the full unit test suite (Node.js 20+ / 22+, zero test dependencies)
node --test tests/*.test.mjs
```

### Project Layout
```text
├── manifest.json               # Chrome Extension Manifest V3 configuration
├── icons/                      # Extension icons (SVG + 16/48/128 PNG)
├── src/
│   ├── background.js           # MV3 service worker (per-frame visual cache & cleanup)
│   ├── content.js              # Gemini menu injection, DOM & source extraction
│   ├── visual-hydrator.js      # Lazy-iframe scroll, stall handling & rebroadcast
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
