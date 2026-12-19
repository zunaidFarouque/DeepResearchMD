(function (root) {
  "use strict";

  /**
   * Escape literal currency `$` signs in plain prose as `\$` without double-escaping.
   * Never call this on code blocks or `data-math` equations.
   *
   * @param {string} text
   * @returns {string}
   */
  function escapeCurrencyDollars(text) {
    if (typeof text !== "string" || !text) return "";
    return text.replace(/(?<!\\)\$/g, "\\$");
  }

  /**
   * Escape single literal `~` characters (e.g. `~$292/kWh` ... `~$2.6B`) as `\~`
   * so GFM/marked never treats a pair of approximation tildes as `<del>` strikethrough.
   * Leaves double-tilde `~~strikethrough~~` and already-escaped `\~` untouched.
   *
   * @param {string} text
   * @returns {string}
   */
  function escapeSingleTildes(text) {
    if (typeof text !== "string" || !text) return "";
    return text.replace(/(?<!\\)(?<!~)~(?!~)/g, "\\~");
  }

  /**
   * Split Markdown into fenced code blocks (` ``` ` / ` ~~~ `, any leading indentation)
   * and non-fence chunks, applying `transformFn` strictly to non-fence chunks.
   *
   * @param {string} md
   * @param {(chunk: string) => string} transformFn
   * @returns {string}
   */
  function protectFencedCodeBlocks(md, transformFn) {
    if (typeof md !== "string" || !md) return "";
    const lines = md.split("\n");
    const out = [];
    let inFence = false;
    let fenceChar = "";
    let fenceLen = 0;
    let nonFenceBuf = [];

    const flushNonFence = () => {
      if (nonFenceBuf.length === 0) return;
      out.push(transformFn(nonFenceBuf.join("\n")));
      nonFenceBuf = [];
    };

    for (let i = 0; i < lines.length; i++) {
      const line = lines[i];
      const fenceMatch = line.match(/^(?:[ \t]*|> ?)(`{3,}|~{3,})(.*)$/);
      if (!inFence) {
        if (fenceMatch) {
          flushNonFence();
          inFence = true;
          fenceChar = fenceMatch[1][0];
          fenceLen = fenceMatch[1].length;
          out.push(line);
        } else {
          nonFenceBuf.push(line);
        }
      } else {
        out.push(line);
        const closeMatch = line.match(/^(?:[ \t]*|> ?)(`{3,}|~{3,})\s*$/);
        if (
          closeMatch &&
          closeMatch[1][0] === fenceChar &&
          closeMatch[1].length >= fenceLen
        ) {
          inFence = false;
          fenceChar = "";
          fenceLen = 0;
        }
      }
    }
    flushNonFence();
    return out.join("\n");
  }

  /**
   * Normalize blank lines and `* ` list bullets strictly outside fenced code blocks.
   *
   * @param {string} md
   * @returns {string}
   */
  function normalizeMarkdownOutsideFences(md) {
    return protectFencedCodeBlocks(md, (chunk) =>
      chunk.replace(/\n{3,}/g, "\n\n").replace(/^([ \t]*)\* (?=\S)/gm, "$1- ")
    ).trim();
  }

  /**
   * Extract display (`$$...$$`) and inline (`$...$`) LaTeX math placeholders before
   * Markdown rendering, ignoring escaped `\$` currency signs and code blocks.
   *
   * @param {string} md
   * @returns {{ text: string, math: Map<string, { latex: string, display: boolean }> }}
   */
  function extractProtectedMath(md) {
    const math = new Map();
    const codePlaceholders = [];
    let idCounter = 0;

    const saveCode = (s) => `\0DRMCODE${codePlaceholders.push(s) - 1}\0`;
    let text = String(md || "").replace(/```[\s\S]*?```|~~~[\s\S]*?~~~/g, saveCode);
    text = text.replace(/`[^`\n]*`/g, saveCode);

    const makePlaceholder = (latex, display) => {
      const id = String(++idCounter);
      math.set(id, { latex, display });
      return `<span data-drm-math="${id}" data-display="${display ? 1 : 0}"></span>`;
    };

    text = text.replace(/(?<!\\)\$\$([\s\S]+?)(?<!\\)\$\$/g, (_, body) =>
      makePlaceholder(body.trim(), true)
    );
    text = text.replace(
      /(?<!\\)\$([^\s$](?:[^$\n]|\\\$)*?[^\s$\\]|[^\s$\\])(?<!\\)\$/g,
      (_, body) => makePlaceholder(body, false)
    );
    text = text.replace(/\u0000DRMCODE(\d+)\u0000/g, (_, idx) => codePlaceholders[Number(idx)]);

    return { text, math };
  }

  const api = {
    escapeCurrencyDollars,
    escapeSingleTildes,
    protectFencedCodeBlocks,
    normalizeMarkdownOutsideFences,
    extractProtectedMath
  };

  if (typeof module !== "undefined" && module.exports) {
    module.exports = api;
  }
  if (root) {
    root.MarkdownGuards = api;
  }
})(typeof globalThis !== "undefined" ? globalThis : this);
