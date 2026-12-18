import test from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const { convertHtmlToMarkdown } = require("../src/parser.js");

function createMiniDom(html) {
  const ELEMENT_NODE = 1;
  const TEXT_NODE = 3;

  function decodeEntities(str) {
    return str
      .replace(/&quot;/g, '"')
      .replace(/&#39;/g, "'")
      .replace(/&lt;/g, "<")
      .replace(/&gt;/g, ">")
      .replace(/&amp;/g, "&");
  }

  class MiniClassList {
    constructor(el) { this.el = el; }
    _list() { return (this.el.getAttribute("class") || "").split(/\s+/).filter(Boolean); }
    contains(name) { return this._list().includes(name); }
  }

  class MiniNode {
    constructor(nodeType) {
      this.nodeType = nodeType;
      this.childNodes = [];
      this.parentNode = null;
    }
  }

  class MiniText extends MiniNode {
    constructor(text) {
      super(TEXT_NODE);
      this.textContent = text;
    }
  }

  class MiniElement extends MiniNode {
    constructor(tagName) {
      super(ELEMENT_NODE);
      this.tagName = tagName.toUpperCase();
      this._attrs = new Map();
      this.classList = new MiniClassList(this);
    }
    setAttribute(name, value) { this._attrs.set(name.toLowerCase(), String(value)); }
    getAttribute(name) { const v = this._attrs.get(name.toLowerCase()); return v === undefined ? null : v; }
    hasAttribute(name) { return this._attrs.has(name.toLowerCase()); }
    appendChild(child) { child.parentNode = this; this.childNodes.push(child); return child; }
    get textContent() { return this.childNodes.map((c) => c.textContent || "").join(""); }
    get children() { return this.childNodes.filter((c) => c.nodeType === ELEMENT_NODE); }
    querySelectorAll(selector) {
      const selectors = selector.split(",").map((s) => s.trim());
      const results = [];
      const visit = (node) => {
        for (const child of node.childNodes) {
          if (child.nodeType === ELEMENT_NODE) {
            if (selectors.some((sel) => matchesSelector(child, sel))) results.push(child);
            visit(child);
          }
        }
      };
      visit(this);
      return results;
    }
    querySelector(selector) { return this.querySelectorAll(selector)[0] || null; }
  }

  function matchesSelector(el, sel) {
    if (sel.includes(" ")) {
      const parts = sel.split(/\s+/);
      if (parts.length === 2 && el.tagName.toLowerCase() === parts[1].toLowerCase()) {
        let p = el.parentNode;
        while (p && p.nodeType === ELEMENT_NODE) {
          if (matchesSelector(p, parts[0])) return true;
          p = p.parentNode;
        }
      }
      return false;
    }
    if (sel.startsWith(".")) return el.classList.contains(sel.slice(1));
    return el.tagName.toLowerCase() === sel.toLowerCase();
  }

  const root = new MiniElement("body");
  const tokenRe = /<(\/?)([a-zA-Z0-9-]+)([^>]*)>|([^<]+)/g;
  const stack = [root];
  const voidTags = new Set(["br", "hr", "img"]);
  let match;
  while ((match = tokenRe.exec(html)) !== null) {
    if (match[4] !== undefined) {
      stack[stack.length - 1].appendChild(new MiniText(decodeEntities(match[4])));
    } else {
      const isClose = match[1] === "/";
      const tag = match[2].toLowerCase();
      const attrStr = match[3] || "";
      if (isClose) {
        if (stack.length > 1) stack.pop();
      } else {
        const el = new MiniElement(tag);
        const attrRe = /([a-zA-Z0-9_-]+)(?:="([^"]*)")?/g;
        let am;
        while ((am = attrRe.exec(attrStr)) !== null) {
          el.setAttribute(am[1], decodeEntities(am[2] || ""));
        }
        stack[stack.length - 1].appendChild(el);
        if (!attrStr.trim().endsWith("/") && !voidTags.has(tag)) {
          stack.push(el);
        }
      }
    }
  }
  return root;
}

test("convertHtmlToMarkdown handles headings, math, literal $ escaping, code blocks, and tables", () => {
  const dom = createMiniDom(`
    <h1>Energy Storage Report</h1>
    <h2>Cost Analysis</h2>
    <p>Capital cost is $656/kW and O&amp;M is $12/kW-yr with inline math <span data-math="\\text{LCOS}"></span>.</p>
    <div class="math-block" data-math="E = mc^2"></div>
    <p>Inline code <code>const price = "$100";</code> keeps raw dollars.</p>
    <code-block>
      <div class="code-block-decoration"><span>python</span></div>
      <pre><code>x = 1 * 2</code></pre>
    </code-block>
    <table>
      <tr><th>Tech</th><th>Cost | Unit</th></tr>
      <tr><td>LFP</td><td><p>$125</p><p>per kWh</p></td></tr>
    </table>
  `);

  const { markdown } = convertHtmlToMarkdown(dom, {
    includeToc: true,
    tocLinks: true
  });

  assert.match(markdown, /^# Energy Storage Report/m);
  assert.match(markdown, /^## Table of Contents\n\n- \[Cost Analysis\]\(#cost-analysis\)/m);
  assert.match(markdown, /\\\$656\/kW and O&M is \\\$12\/kW-yr/);
  assert.match(markdown, /\$\\text\{LCOS\}\$/);
  assert.match(markdown, /\$\$\nE = mc\^2\n\$\$/);
  assert.match(markdown, /`const price = "\$100";`/);
  assert.match(markdown, /```python\nx = 1 \* 2\n```/);
  assert.match(markdown, /\| Tech \| Cost \\\| Unit \|/);
  assert.match(markdown, /\| LFP \| \\\$125<br>per kWh \|/);
});

test("convertHtmlToMarkdown handles nested lists, citations, frontmatter, and sources footer", () => {
  const dom = createMiniDom(`
    <h1>Study</h1>
    <ol start="3">
      <li>First<source-footnote data-turn-source-index="1"></source-footnote>
        <ul><li>Nested item</li></ul>
      </li>
    </ol>
    <button>Copy</button>
  `);

  const { markdown } = convertHtmlToMarkdown(dom, {
    includeCitations: true,
    includeSources: true,
    frontmatter: {
      enabled: true,
      fields: { title: true, source: true, platform: true, exportedAt: false, exporter: true }
    },
    meta: { title: "Study", url: "https://gemini.google.com/app/123", platform: "Gemini Deep Research" },
    sourcesTitle: "References",
    sources: [{ index: 1, title: "NREL Report", domain: "nrel.gov", url: "https://nrel.gov/report" }]
  });

  assert.match(markdown, /^---\ntitle: "Study"\nsource: "https:\/\/gemini\.google\.com\/app\/123"\nplatform: "Gemini Deep Research"\nexporter: "DeepResearchMD 1\.0"\n---/);
  assert.match(markdown, /3\. First\[\^1\]\n  - Nested item/);
  assert.doesNotMatch(markdown, /Copy/);
  assert.match(markdown, /### References\n\n\[\^1\]: \[NREL Report\]\(https:\/\/nrel\.gov\/report\) - nrel\.gov/);
});

test("convertHtmlToMarkdown handles drm-visual-report in compact, raw, and off modes", () => {
  const png = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=";
  const visualHtml = encodeURIComponent(`<!DOCTYPE html><html><body><h1>Chart A</h1><img src="${png}"></body></html>`);
  const dom = createMiniDom(`<div class="drm-visual-report" data-visual-title="Chart A" data-visual-html="${visualHtml}"></div>`);

  const compactRes = convertHtmlToMarkdown(dom, { visualMode: "compact", imageMode: "zip", meta: { title: "My Report" } });
  assert.equal(compactRes.images.length, 1);
  assert.match(compactRes.markdown, /!\[Chart A\]\(assets\/my-report_chart-a\.png\)/);

  const rawRes = convertHtmlToMarkdown(dom, { visualMode: "raw" });
  assert.match(rawRes.markdown, /```html\n<!DOCTYPE html>/);

  const offRes = convertHtmlToMarkdown(dom, { visualMode: "off" });
  assert.equal(offRes.markdown, "");
});

test("convertHtmlToMarkdown handles grouped/duplicate/invalid citations, source escaping, and CJK TOC", () => {
  const dom = createMiniDom(`
    <h1>Main</h1>
    <h2>Sub Section</h2>
    <h3>中文标题</h3>
    <p>Claim<source-footnote><sup data-turn-source-index="1">1</sup></source-footnote><source-footnote><sup data-turn-source-index="3">3</sup></source-footnote> repeated<source-footnote>1</source-footnote> noise<source-footnote><span>?</span></source-footnote>.</p>
  `);

  const { markdown } = convertHtmlToMarkdown(dom, {
    includeCitations: true,
    includeSources: true,
    includeToc: true,
    tocLinks: true,
    sources: [
      { type: "web", index: 1, title: "Report [2025]", domain: "example.com", url: "https://example.com/a (1).pdf" },
      { type: "web", index: 2, title: "Unknown", domain: "bad.org", url: "" },
      { type: "file", index: 3, title: "Local.pdf", domain: "", url: "" }
    ]
  });

  assert.match(markdown, /Claim\[\^1\]\[\^3\] repeated\[\^1\] noise\./);
  assert.match(markdown, /## Table of Contents\n\n- \[Sub Section\]\(#sub-section\)\n  - \[中文标题\]\(#中文标题\)/);
  assert.match(markdown, /\[\^1\]: \[Report \\\[2025\\\]\]\(<https:\/\/example\.com\/a \(1\)\.pdf>\) - example\.com/);
  assert.match(markdown, /\[\^2\]: Unknown - bad\.org/);
  assert.match(markdown, /\[\^3\]: Local\.pdf/);
});
