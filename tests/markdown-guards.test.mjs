import test from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const {
  escapeCurrencyDollars,
  escapeSingleTildes,
  protectFencedCodeBlocks,
  normalizeMarkdownOutsideFences,
  extractProtectedMath
} = require("../src/modules/markdown-guards.js");

test("escapeCurrencyDollars escapes literal $ without double-escaping", () => {
  const input =
    "PSH costs ($742/kW powerhouse, $467/kW electromechanical, and $656/kW contingency) scale to ($76/kWh). Already escaped: \\$100.";
  const escaped = escapeCurrencyDollars(input);
  assert.equal(
    escaped,
    "PSH costs (\\$742/kW powerhouse, \\$467/kW electromechanical, and \\$656/kW contingency) scale to (\\$76/kWh). Already escaped: \\$100."
  );
});

test("escapeSingleTildes escapes single literal ~ without double-escaping or touching ~~strikethrough~~", () => {
  const input = "Bid (~$292/kWh) and capex (~$2.6–$2.7B, ~$75/kWh). Already: \\~50. Keep ~~deleted~~.";
  assert.equal(
    escapeSingleTildes(input),
    "Bid (\\~$292/kWh) and capex (\\~$2.6–$2.7B, \\~$75/kWh). Already: \\~50. Keep ~~deleted~~."
  );
});

test("normalizeMarkdownOutsideFences protects * { and indented python * inside fences while normalizing outside lists", () => {
  const md = [
    "* list item one",
    "  * nested list item",
    "",
    "```html",
    "<style>",
    "* { box-sizing: border-box; }",
    "</style>",
    "```",
    "",
    "- Outer list item:",
    "",
    "    ```python",
    "    e_discharged = (",
    "        annual_cycles * duration_hr * dod",
    "        * ((1.0 - degradation_rate) ** (years - 1.0))",
    "    )",
    "    ```",
    "",
    "* Outside bullet"
  ].join("\n");

  const out = normalizeMarkdownOutsideFences(md);
  assert.match(out, /^- list item one$/m);
  assert.match(out, /^  - nested list item$/m);
  assert.match(out, /^- Outside bullet$/m);
  assert.match(out, /^\* \{ box-sizing: border-box; \}$/m);
  assert.match(out, /^        \* \(\(1\.0 - degradation_rate\) \*\* \(years - 1\.0\)\)$/m);
  assert.doesNotMatch(out, /- \{ box-sizing: border-box; \}/);
  assert.doesNotMatch(out, /- \(\(1\.0 - degradation_rate\)/);
});

test("extractProtectedMath ignores escaped \\$ currency and code blocks while extracting real $...$ and $$...$$", () => {
  const md = [
    "Levelized cost (\\$/MWh) including O&M and augmentation (\\$91.86/MWh).",
    "",
    "Inline $\\text{LCOS}$ and display:",
    "",
    "$$",
    "\\sum_{t=1}^N C_t",
    "$$",
    "",
    "Code `\"LCOS_$/MWh\"` and fenced:",
    "```js",
    "const price = '$125/kWh';",
    "```"
  ].join("\n");

  const { text, math } = extractProtectedMath(md);
  assert.equal(math.size, 2);
  const entries = Array.from(math.values());
  assert.deepEqual(entries[0], { latex: "\\sum_{t=1}^N C_t", display: true });
  assert.deepEqual(entries[1], { latex: "\\text{LCOS}", display: false });
  assert.match(text, /\\\$91\.86\/MWh/);
  assert.match(text, /`"LCOS_\$\/MWh"`/);
  assert.match(text, /const price = '\$125\/kWh';/);
});

test("protectFencedCodeBlocks leaves triple-tilde fences untouched", () => {
  const md = "~~~text\n* keep me\n\n\n\n* keep blank lines\n~~~\n\n\n\n* normalize me";
  const out = protectFencedCodeBlocks(md, (chunk) =>
    chunk.replace(/\n{3,}/g, "\n\n").replace(/^([ \t]*)\* (?=\S)/gm, "$1- ")
  );
  assert.match(out, /^\* keep me\n\n\n\n\* keep blank lines$/m);
  assert.match(out, /^- normalize me$/m);
});
