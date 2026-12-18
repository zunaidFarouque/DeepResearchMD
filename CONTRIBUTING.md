# Contributing to DeepResearchMD

Thank you for your interest in contributing to **DeepResearchMD**!

## Local Development Setup

1. Clone this repository:
   ```bash
   git clone https://github.com/zunaidFarouque/DeepResearchMD.git
   cd DeepResearchMD
   ```
2. **Load the unpacked extension in Chrome:**
   - Open `chrome://extensions` in Chrome.
   - Enable **Developer mode** (top-right toggle).
   - Click **Load unpacked** and select the repository root folder (`DeepResearchMD/`).
3. After editing any file under `src/`, click the **Reload** icon on the DeepResearchMD card in `chrome://extensions` and refresh your Gemini tab.

## Running Tests

DeepResearchMD uses Node.js's built-in test runner (`node:test`, Node 20+ / 22+ recommended) with zero runtime dependencies required for tests:

```bash
node --test tests/
```

All tests must pass before submitting a pull request.

## Reporting Broken Gemini DOM Selectors

Gemini updates its web UI periodically. If export stops working or misses elements (menu button, report body, citations, sources list, or visual frames):

1. Open a [Bug Report](.github/ISSUE_TEMPLATE/bug_report.md).
2. Include your **Chrome version**, **extension version**, and note whether **Gemini changed its UI/selectors**.
3. If possible, inspect the relevant element in Chrome DevTools (`Elements` tab) and paste the anonymized outer HTML tag/class structure (e.g., `deep-research-immersive-panel`, `deep-research-source-lists`, `source-footnote`, `web-preview`, `[data-test-id="export-menu-button"]`).

## Pull Request Guidelines

- Keep changes focused, modular, and free of external runtime network calls.
- Add or update `node:test` unit tests in `tests/` for any parser, storage, or preview behavior changes.
- Ensure `manifest.json` remains valid JSON and all referenced paths exist.
