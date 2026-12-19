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
  buildDownloadArtifact,
  computeDocumentStats,
  interpolateAnchoredScroll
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

test("escaped single approximation tildes never trigger GFM strikethrough in preview", () => {
  const raw =
    "Rongke Power's RMB 1.958/Wh (~$292/kWh) 4-hour bid and CNY 19.24 billion (~$2.6–$2.7 billion, roughly $720–$750/kW and ~$75/kWh). Also keep ~~real deleted~~.";
  const md = MarkdownGuards.escapeSingleTildes(MarkdownGuards.escapeCurrencyDollars(raw));
  const html = renderMarkdownToHtmlWithMath(md, {
    MarkdownGuards,
    marked,
    katex
  });

  // No accidental paragraph-spanning <del>
  assert.doesNotMatch(html, /<del>[^<]*\$292\/kWh/);
  assert.match(html, /\(~\$292\/kWh\)/);
  assert.match(html, /\(~\$2\.6–\$2\.7 billion/);
  // Intentional double-tilde strikethrough still works
  assert.match(html, /<del>real deleted<\/del>/);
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

test("computeDocumentStats strips markdown syntax and counts CJK + English words, chars, unique citations, and sources", () => {
  const md = "# Title\n\nSome text[^1] and more[^2][^1].\n\n[^1]: One\n[^2]: Two";
  const stats = computeDocumentStats(md, [{ index: 1 }, { index: 2 }], "en-US");
  // Stripped prefixes leave "Title" + "Some text and more." -> 5 words, 21 non-whitespace chars
  assert.equal(stats.words, 5);
  assert.equal(stats.chars, 21);
  assert.equal(stats.citations, 2);
  assert.equal(stats.sources, 2);
  assert.equal(stats.language, "en-US");

  const zhStats = computeDocumentStats("你好世界 test", [], "auto");
  assert.equal(zhStats.words, 5); // 4 CJK chars + 1 English word
  assert.equal(zhStats.language, "zh-CN");
});

test("interpolateAnchoredScroll glides smoothly between matched headings and skips unmatched TOC", () => {
  const srcAnchors = [
    { text: "__start__", y: 0 },
    { text: "intro", y: 100 },
    { text: "methods", y: 500 },
    { text: "__end__", y: 1000 }
  ];
  const tgtAnchors = [
    { text: "__start__", y: 0 },
    { text: "table of contents", y: 80 },
    { text: "intro", y: 200 },
    { text: "methods", y: 1000 },
    { text: "__end__", y: 1500 }
  ];

  // Exactly at 'intro'
  assert.equal(interpolateAnchoredScroll(100, srcAnchors, tgtAnchors), 200);
  // Halfway between 'intro' (100->500) should glide to halfway between (200->1000) = 600
  assert.equal(interpolateAnchoredScroll(300, srcAnchors, tgtAnchors), 600);
  // Quarter of the way between 'methods' (500->1000) should glide to 1000 + 0.25 * 500 = 1125
  assert.equal(interpolateAnchoredScroll(625, srcAnchors, tgtAnchors), 1125);
});

test("renderMarkdownToHtmlWithMath renders interactive footnotes with ref and backref anchors", () => {
  const md = "Claim[^1] here.\n\n[^1]: [Source](https://example.com)";
  const html = renderMarkdownToHtmlWithMath(md, { MarkdownGuards, marked, katex });
  assert.match(html, /data-footnote-ref/);
  assert.match(html, /href="#fn-1"/);
  assert.match(html, /<section class="footnotes">/);
  assert.match(html, /data-footnote-backref/);
  assert.match(html, /href="#fnref-1"/);
});
