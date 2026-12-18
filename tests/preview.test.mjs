import test from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const { marked } = require("../vendor/marked/marked.umd.js");
const katex = require("../vendor/katex/katex.min.js");
const MarkdownGuards = require("../src/modules/markdown-guards.js");
const VisualCleaner = require("../src/modules/visual-cleaner.js");
const {
  renderMarkdownToHtmlWithMath,
  buildDownloadArtifact
} = require("../src/preview.js");

test("renderMarkdownToHtmlWithMath renders real LaTeX with KaTeX while leaving escaped \\$ currency untouched", () => {
  const md = [
    "Levelized cost (\\$/MWh) including O&M (\\$91.86/MWh) and capex (\\$656/kW).",
    "",
    "Inline $\\alpha + \\beta$ and display:",
    "",
    "$$",
    "E = mc^2",
    "$$"
  ].join("\n");

  const html = renderMarkdownToHtmlWithMath(md, {
    MarkdownGuards,
    marked,
    katex
  });

  assert.match(html, /class="katex"/);
  assert.match(html, /class="katex-display"/);
  assert.match(html, /O&amp;M \(\$91\.86\/MWh\)/);
  assert.match(html, /\(\$656\/kW\)/);
  assert.doesNotMatch(html, /katex-error/);
});

test("buildDownloadArtifact packages ZIP when imageMode is zip and images exist, otherwise .md", () => {
  const png = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=";
  const zipArtifact = buildDownloadArtifact({
    markdown: "# Report\n\n![Chart](assets/report_chart.png)",
    images: [{ path: "assets/report_chart.png", src: png }],
    baseFilename: "my-report",
    imageMode: "zip",
    visualCleaner: VisualCleaner
  });

  assert.equal(zipArtifact.isZip, true);
  assert.equal(zipArtifact.filename, "my-report.zip");
  assert.equal(zipArtifact.mimeType, "application/zip");
  assert.equal(zipArtifact.content[0], 0x50);
  assert.equal(zipArtifact.content[1], 0x4b);

  const mdArtifact = buildDownloadArtifact({
    markdown: "# Report",
    images: [],
    baseFilename: "my-report.md",
    imageMode: "zip",
    visualCleaner: VisualCleaner
  });

  assert.equal(mdArtifact.isZip, false);
  assert.equal(mdArtifact.filename, "my-report.md");
  assert.equal(mdArtifact.content, "# Report");
});
