# DeepResearchMD

A clean, MIT-licensed Manifest V3 Chrome extension that exports **Gemini Deep Research** reports into math-safe, publication-ready **Markdown** with sandboxed Visual Report capture, GFM tables, citations, YAML frontmatter, and a split-pane live preview.

## Features

- **Gemini Deep Research Menu Integration:** Injects **Export to Markdown** directly into the Deep Research export/share menu.
- **Visual Report Capture & Distillation:** Intercepts `<web-preview>` blob HTML via `MAIN`-world + isolated-world shims, stores per-frame payloads atomically, and supports **AI-Compact**, **Raw HTML**, or **Off** modes.
- **Math & Currency Safety:** Converts `data-math` elements to `$...$` / `$$...$$` while escaping literal `$` currency signs (`\$`) outside math and code blocks.
- **Fence-Protected Post-Processing:** Normalizes Markdown outside fenced code blocks (` ``` ` / ` ~~~ `) without corrupting indented code inside lists.
- **Split-Pane Preview & Export:** Live HTML vs. Markdown/KaTeX preview with dark/light theme, editable filename, YAML frontmatter toggles, and dynamic `.md` or `.zip` (with `assets/`) download.

## Installation (Load Unpacked)

1. Open `chrome://extensions` in Chrome or any Chromium-based browser.
2. Enable **Developer mode** (top-right toggle).
3. Click **Load unpacked** and select the `DeepResearchMD` repository folder.
4. Open a Gemini Deep Research report at `https://gemini.google.com/`, open its **Export / Share** menu, and click **Export to Markdown**.

## Development & Testing

Run the full `node:test` suite:

```bash
node --test
```

## License

MIT — see [LICENSE](LICENSE) and [THIRD_PARTY_LICENSES.md](THIRD_PARTY_LICENSES.md).
