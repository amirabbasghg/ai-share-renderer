import { escapeAttribute, escapeHtml } from "../utils/escape.js";

export const MATHJAX_SCRIPT_URL =
  "https://cdn.jsdelivr.net/npm/mathjax@3/es5/tex-svg.js";

function unescapeHtmlAttribute(value) {
  return String(value || "")
    .replace(/&#0*39;|&#x0*27;/gi, "'")
    .replace(/&quot;/gi, '"')
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&amp;/gi, "&");
}

const TAG_REGEX_CACHE = new Map();

function getTagRegex(tagName) {
  let re = TAG_REGEX_CACHE.get(tagName);
  if (!re) {
    re = new RegExp(`<(\\/)?${tagName}\\b[^>]*>`, "gi");
    TAG_REGEX_CACHE.set(tagName, re);
  }
  return re;
}

function findClosingTagIndex(html, tagName, searchStart) {
  const tokenRe = getTagRegex(tagName);
  tokenRe.lastIndex = searchStart;
  let depth = 1;
  let match;

  while ((match = tokenRe.exec(html)) !== null) {
    if (match[1]) {
      depth -= 1;
      if (depth === 0) {
        return {
          innerEnd: match.index,
          outerEnd: tokenRe.lastIndex,
        };
      }
    } else if (!match[0].endsWith("/>")) {
      depth += 1;
    }
  }

  return null;
}

export function extractTitleFromHtml(html) {
  const match = String(html || "").match(/<title>([\s\S]*?)<\/title>/i);
  if (!match || !match[1]) return "";
  return match[1]
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/\s+/g, " ")
    .trim();
}

function extractSourceLink(html) {
  const sourceBlockMatch = String(html || "").match(
    /<div\s+class="source"[^>]*>([\s\S]*?)<\/div>/i
  );
  if (!sourceBlockMatch) {
    return null;
  }
  const anchorMatch = sourceBlockMatch[1].match(
    /<a\b[^>]*href="([^"]*)"[^>]*>([\s\S]*?)<\/a>/i
  );
  if (!anchorMatch) {
    return null;
  }
  const href = anchorMatch[1].trim();
  const label = anchorMatch[2].replace(/<[^>]+>/g, "").trim();
  if (!/^https?:\/\//i.test(href)) {
    return null;
  }
  return {
    href,
    label: label || "Original conversation",
  };
}

function extractMainContent(html) {
  const source = String(html || "");
  const mainOpen = source.match(/<main\b[^>]*>/i);
  if (mainOpen && mainOpen.index !== undefined) {
    const start = mainOpen.index + mainOpen[0].length;
    const close = findClosingTagIndex(source, "main", start);
    if (close) {
      return source.slice(start, close.innerEnd).trim();
    }
  }

  const bodyOpen = source.match(/<body\b[^>]*>/i);
  if (bodyOpen && bodyOpen.index !== undefined) {
    const start = bodyOpen.index + bodyOpen[0].length;
    const close = findClosingTagIndex(source, "body", start);
    if (close) {
      return source
        .slice(start, close.innerEnd)
        .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, "")
        .replace(/<div\s+id="copy-toast"[^>]*>[\s\S]*?<\/div>/gi, "")
        .trim();
    }
  }

  return source
    .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, "")
    .trim();
}

export function renderMathBlocksForOffline(contentHtml) {
  const html = String(contentHtml || "");
  const openTagRe =
    /<(span|div)\b([^>]*\bclass="[^"]*\bmath-(inline|display)\b[^"]*"[^>]*\bdata-latex="([^"]*)"[^>]*)>/gi;

  let output = "";
  let cursor = 0;
  let match;

  while ((match = openTagRe.exec(html)) !== null) {
    const [, rawTag, , mathKind, encodedLatex] = match;
    const tag = rawTag.toLowerCase();
    const closeInfo = findClosingTagIndex(html, tag, openTagRe.lastIndex);
    if (!closeInfo) {
      continue;
    }

    output += html.slice(cursor, match.index);
    const innerFallback = html.slice(openTagRe.lastIndex, closeInfo.innerEnd);
    cursor = closeInfo.outerEnd;
    openTagRe.lastIndex = closeInfo.outerEnd;

    let latex;
    try {
      latex = decodeURIComponent(unescapeHtmlAttribute(encodedLatex));
    } catch {
      output += html.slice(match.index, closeInfo.outerEnd);
      continue;
    }

    const isDisplay = mathKind.toLowerCase() === "display" || tag === "div";
    const safeEncoded = escapeAttribute(
      encodeURIComponent(latex).replace(/'/g, "%27")
    );

    // Keep lightweight pre-rendered fallback inside the container so the file
    // stays readable even with zero internet, while MathJax upgrades it to full
    // vector SVG typesetting in the browser with 0ms Worker CPU cost.
    if (isDisplay) {
      output += `<div class="math-display" dir="ltr" data-latex="${safeEncoded}" role="button" tabindex="0" title="Tap to copy LaTeX" aria-label="Copy LaTeX equation">${innerFallback}</div>`;
    } else {
      output += `<span class="math-inline" dir="ltr" data-latex="${safeEncoded}" role="button" tabindex="0" title="Tap to copy LaTeX" aria-label="Copy LaTeX expression">${innerFallback}</span>`;
    }
  }

  output += html.slice(cursor);
  return output;
}

function ensureOfflineCodeAndTableMarkup(contentHtml) {
  let out = String(contentHtml || "");

  // Strip any stray scripts or external stylesheets inside content
  out = out
    .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, "")
    .replace(/<link\b[^>]*>/gi, "");

  // Ensure legacy stored <pre><code> blocks without .code-block get a copy button & LTR
  out = out.replace(
    /<pre(\s[^>]*)?>\s*<code(\s[^>]*)?>([\s\S]*?)<\/code>\s*<\/pre>/gi,
    (full, preAttrs = "", codeAttrs = "", codeContent = "", offset, whole) => {
      const before = whole.slice(Math.max(0, offset - 160), offset);
      if (before.includes("code-block-header")) {
        return full;
      }
      const langMatch = String(codeAttrs).match(
        /class\s*=\s*["'][^"']*\blanguage-([a-z0-9_+#.-]+)/i
      );
      const lang = langMatch ? langMatch[1].toLowerCase() : "code";
      const safePreAttrs = /\bdir\s*=/i.test(preAttrs)
        ? preAttrs
        : ` dir="ltr"${preAttrs}`;
      const safeCodeAttrs = /\bdir\s*=/i.test(codeAttrs)
        ? codeAttrs
        : ` dir="ltr"${codeAttrs}`;

      return (
        `<div class="code-block" dir="ltr">` +
        `<div class="code-block-header">` +
        `<span class="code-lang">${escapeHtml(lang)}</span>` +
        `<button type="button" class="code-copy-btn" aria-label="کپی کد">کپی کد</button>` +
        `</div>` +
        `<pre${safePreAttrs}><code${safeCodeAttrs}>${codeContent}</code></pre>` +
        `</div>`
      );
    }
  );

  // Neutralize relative /image?url=... proxy paths that cannot resolve offline from file://
  out = out.replace(
    /<img\b([^>]*?)\bsrc="\/image\?url=([^"]*)"([^>]*)>/gi,
    (_, before, encodedUrl, after) => {
      let decoded = "";
      try {
        decoded = decodeURIComponent(encodedUrl);
      } catch {
        decoded = "";
      }
      const safeAlt = escapeAttribute(decoded || "External image (offline unavailable)");
      return `<div class="offline-media-note" dir="auto">تصویر خارجی در حالت آفلاین در دسترس نیست (${escapeHtml(safeAlt)})</div>`;
    }
  );

  return out;
}

const OFFLINE_STYLES = `
    :root {
      color-scheme: light dark;
      --bg-color: #ffffff;
      --text-color: #111827;
      --secondary-bg: #f4f6f8;
      --hint-color: #6b7280;
      --link-color: #2563eb;
      --button-text-color: #ffffff;
      --border-color: rgba(17, 24, 39, 0.12);
      --border-subtle: rgba(17, 24, 39, 0.08);
      --user-surface: #edf3fe;
      --user-border: rgba(37, 99, 235, 0.24);
      --assistant-surface: #f8fafc;
      --assistant-border: rgba(17, 24, 39, 0.11);
      --code-bg: #f1f5f9;
      --code-header-bg: #e8eef5;
      --inline-code-bg: rgba(17, 24, 39, 0.07);
      --math-hover-bg: rgba(37, 99, 235, 0.10);
      --toast-bg: #111827;
      --toast-text: #ffffff;
      --toggle-bg: #f8fafc;
      --toggle-hover-bg: #eef2f6;
    }

    @media (prefers-color-scheme: dark) {
      :root:not([data-theme="light"]) {
        --bg-color: #0f172a;
        --text-color: #f1f5f9;
        --secondary-bg: #1e293b;
        --hint-color: #94a3b8;
        --link-color: #60a5fa;
        --button-text-color: #0f172a;
        --border-color: rgba(241, 245, 249, 0.14);
        --border-subtle: rgba(241, 245, 249, 0.09);
        --user-surface: #172554;
        --user-border: rgba(96, 165, 250, 0.30);
        --assistant-surface: #1e293b;
        --assistant-border: rgba(241, 245, 249, 0.12);
        --code-bg: #0b1220;
        --code-header-bg: #162033;
        --inline-code-bg: rgba(241, 245, 249, 0.10);
        --math-hover-bg: rgba(96, 165, 250, 0.16);
        --toast-bg: #f8fafc;
        --toast-text: #0f172a;
        --toggle-bg: #1e293b;
        --toggle-hover-bg: #293548;
      }
    }

    :root[data-theme="dark"] {
      --bg-color: #0f172a;
      --text-color: #f1f5f9;
      --secondary-bg: #1e293b;
      --hint-color: #94a3b8;
      --link-color: #60a5fa;
      --button-text-color: #0f172a;
      --border-color: rgba(241, 245, 249, 0.14);
      --border-subtle: rgba(241, 245, 249, 0.09);
      --user-surface: #172554;
      --user-border: rgba(96, 165, 250, 0.30);
      --assistant-surface: #1e293b;
      --assistant-border: rgba(241, 245, 249, 0.12);
      --code-bg: #0b1220;
      --code-header-bg: #162033;
      --inline-code-bg: rgba(241, 245, 249, 0.10);
      --math-hover-bg: rgba(96, 165, 250, 0.16);
      --toast-bg: #f8fafc;
      --toast-text: #0f172a;
      --toggle-bg: #1e293b;
      --toggle-hover-bg: #293548;
    }

    * {
      box-sizing: border-box;
    }

    html {
      background: var(--bg-color);
      color: var(--text-color);
      max-width: 100%;
      overflow-x: clip;
      -webkit-font-smoothing: antialiased;
      -moz-osx-font-smoothing: grayscale;
      text-rendering: optimizeLegibility;
    }

    body {
      margin: 0;
      padding: 0;
      min-height: 100vh;
      max-width: 100%;
      overflow-x: clip;
      background: var(--bg-color);
      color: var(--text-color);
      font-family:
        "Vazirmatn",
        "IRANSans",
        system-ui,
        -apple-system,
        BlinkMacSystemFont,
        "Segoe UI",
        "Tahoma",
        "Noto Naskh Arabic",
        sans-serif;
      font-size: 15.5px;
      line-height: 1.75;
      font-weight: 400;
      transition: background-color 160ms ease, color 160ms ease;
    }

    article {
      width: min(860px, 100%);
      margin: 0 auto;
      padding:
        max(24px, env(safe-area-inset-top))
        20px
        max(72px, env(safe-area-inset-bottom));
    }

    header.doc-header {
      display: flex;
      align-items: flex-start;
      justify-content: space-between;
      gap: 16px;
      margin-bottom: 24px;
      padding-bottom: 16px;
      border-bottom: 1px solid var(--border-color);
    }

    .doc-header-main {
      min-width: 0;
      flex: 1 1 auto;
    }

    h1 {
      margin: 0 0 8px;
      font-size: clamp(1.35rem, 3.2vw, 1.85rem);
      font-weight: 700;
      line-height: 1.45;
      text-wrap: balance;
      color: var(--text-color);
    }

    .doc-meta {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 8px;
      font-size: 0.84rem;
      color: var(--hint-color);
      overflow-wrap: anywhere;
    }

    .doc-meta a {
      color: var(--link-color);
      text-decoration: none;
      direction: ltr;
      unicode-bidi: isolate;
    }

    .doc-meta a:hover {
      text-decoration: underline;
    }

    .theme-toggle-btn {
      appearance: none;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      gap: 6px;
      min-height: 40px;
      padding: 8px 14px;
      border-radius: 10px;
      border: 1px solid var(--border-color);
      background: var(--toggle-bg);
      color: var(--text-color);
      font-family: inherit;
      font-size: 0.84rem;
      font-weight: 600;
      line-height: 1;
      white-space: nowrap;
      flex-shrink: 0;
      cursor: pointer;
      transition: background-color 150ms ease, border-color 150ms ease, transform 120ms ease;
    }

    .theme-toggle-btn:hover {
      background: var(--toggle-hover-bg);
      border-color: var(--link-color);
    }

    .theme-toggle-btn:active {
      transform: scale(0.97);
    }

    .theme-toggle-btn:focus-visible {
      outline: 2px solid var(--link-color);
      outline-offset: 2px;
    }

    /* =========================================
     * Conversation Messages
     * ========================================= */

    .message {
      position: relative;
      margin: 18px 0;
      padding: 0;
      max-width: 100%;
    }

    .message-label {
      display: flex;
      align-items: center;
      gap: 6px;
      margin-bottom: 6px;
      padding: 0 4px;
      font-size: 0.82rem;
      font-weight: 600;
      line-height: 1.4;
      color: var(--hint-color);
    }

    .message.user .message-label {
      color: var(--link-color);
    }

    .message-content {
      padding: 16px 18px;
      border-radius: 16px;
      max-width: 100%;
      overflow-wrap: anywhere;
      line-height: 1.75;
    }

    .message.user .message-content {
      background: var(--user-surface);
      border: 1px solid var(--user-border);
    }

    .message.assistant .message-content {
      background: var(--assistant-surface);
      border: 1px solid var(--assistant-border);
    }

    .message-content > :first-child {
      margin-top: 0;
    }

    .message-content > :last-child {
      margin-bottom: 0;
    }

    h2,
    h3,
    h4 {
      color: var(--text-color);
      line-height: 1.5;
      margin: 1.35em 0 0.55em;
      font-weight: 700;
    }

    p {
      margin: 0 0 0.75em;
      unicode-bidi: plaintext;
    }

    ul,
    ol {
      padding-inline-start: 1.6em;
      margin: 0.45em 0 0.8em;
    }

    li {
      margin-bottom: 0.3em;
    }

    blockquote {
      margin: 1em 0;
      padding: 10px 16px;
      border: 1px solid var(--border-color);
      border-radius: 12px;
      background: var(--bg-color);
      color: var(--hint-color);
    }

    a {
      color: var(--link-color);
      text-decoration: none;
    }

    a:hover {
      text-decoration: underline;
    }

    /* =========================================
     * Code Blocks & Inline Code (Strict LTR)
     * ========================================= */

    code {
      direction: ltr;
      unicode-bidi: isolate;
      font-family:
        "Fira Code",
        ui-monospace,
        "SFMono-Regular",
        Menlo,
        Monaco,
        Consolas,
        "Liberation Mono",
        monospace;
      background: var(--inline-code-bg);
      color: var(--text-color);
      padding: 2px 6px;
      border-radius: 6px;
      font-size: 0.88em;
    }

    .code-block {
      direction: ltr;
      text-align: left;
      max-width: 100%;
      margin: 16px 0;
      border-radius: 12px;
      border: 1px solid var(--border-color);
      background: var(--code-bg);
      overflow: hidden;
    }

    .code-block-header {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 12px;
      padding: 6px 12px;
      background: var(--code-header-bg);
      border-bottom: 1px solid var(--border-subtle);
      direction: ltr;
    }

    .code-lang {
      font-family: "Fira Code", ui-monospace, Menlo, Consolas, monospace;
      font-size: 0.78rem;
      font-weight: 500;
      color: var(--hint-color);
      text-transform: lowercase;
    }

    .code-copy-btn {
      appearance: none;
      border: 1px solid var(--border-color);
      background: var(--bg-color);
      color: var(--text-color);
      font-family: inherit;
      font-size: 0.78rem;
      font-weight: 600;
      line-height: 1;
      min-height: 32px;
      padding: 6px 12px;
      border-radius: 8px;
      cursor: pointer;
      white-space: nowrap;
      flex-shrink: 0;
      transition: background-color 150ms ease, border-color 150ms ease, transform 120ms ease;
    }

    .code-copy-btn:hover {
      border-color: var(--link-color);
      color: var(--link-color);
    }

    .code-copy-btn:active {
      transform: scale(0.97);
    }

    .code-copy-btn:focus-visible {
      outline: 2px solid var(--link-color);
      outline-offset: 2px;
    }

    .code-copy-btn.copied {
      background: var(--link-color);
      border-color: var(--link-color);
      color: var(--button-text-color);
    }

    pre {
      direction: ltr;
      text-align: left;
      overflow-x: auto;
      max-width: 100%;
      -webkit-overflow-scrolling: touch;
      padding: 14px 16px;
      margin: 16px 0;
      background: var(--code-bg);
      border: 1px solid var(--border-color);
      border-radius: 12px;
      line-height: 1.6;
    }

    .code-block pre {
      margin: 0;
      border: 0;
      border-radius: 0;
      background: transparent;
    }

    pre code {
      background: transparent;
      padding: 0;
      border-radius: 0;
      font-size: 0.87rem;
      display: block;
      white-space: pre;
    }

    /* =========================================
     * Responsive Tables (Horizontal Scroll)
     * ========================================= */

    .table-wrap {
      overflow-x: auto;
      max-width: 100%;
      -webkit-overflow-scrolling: touch;
      margin: 18px 0;
      border-radius: 12px;
      border: 1px solid var(--border-color);
      background: var(--bg-color);
    }

    .table-wrap table {
      width: 100%;
      min-width: max-content;
      border-collapse: collapse;
      margin: 0;
      font-variant-numeric: tabular-nums;
    }

    th,
    td {
      border-bottom: 1px solid var(--border-subtle);
      border-inline-end: 1px solid var(--border-subtle);
      padding: 10px 14px;
      text-align: start;
      vertical-align: top;
    }

    tr:last-child td {
      border-bottom: 0;
    }

    th:last-child,
    td:last-child {
      border-inline-end: 0;
    }

    th {
      background: var(--code-header-bg);
      font-weight: 700;
      color: var(--text-color);
    }

    /* =========================================
     * MathJax SVG & Fallback Math Styling
     * ========================================= */

    .math-display {
      direction: ltr;
      unicode-bidi: isolate;
      text-align: center;
      overflow-x: auto;
      overflow-y: hidden;
      max-width: 100%;
      -webkit-overflow-scrolling: touch;
      margin: 1.15em 0;
      padding: 10px 12px;
      border-radius: 10px;
      cursor: pointer;
      transition: background-color 150ms ease;
    }

    .math-display:hover,
    .math-display:focus-visible {
      background: var(--math-hover-bg);
      outline: none;
    }

    .math-display:focus-visible {
      box-shadow: 0 0 0 2px var(--link-color);
    }

    .math-inline {
      direction: ltr;
      unicode-bidi: isolate;
      display: inline-block;
      max-width: 100%;
      overflow-x: auto;
      vertical-align: middle;
      padding: 1px 4px;
      border-radius: 6px;
      cursor: pointer;
      transition: background-color 150ms ease;
    }

    .math-inline:hover,
    .math-inline:focus-visible {
      background: var(--math-hover-bg);
      outline: none;
    }

    .math-inline:focus-visible {
      box-shadow: 0 0 0 2px var(--link-color);
    }

    mjx-container,
    mjx-container[jax="SVG"],
    .MathJax {
      direction: ltr !important;
      unicode-bidi: isolate;
      color: var(--text-color);
    }

    .math-display mjx-container[jax="SVG"][display="true"] {
      display: inline-block !important;
      margin: 0 !important;
      min-width: max-content;
      text-align: center;
    }

    .math-inline mjx-container[jax="SVG"] {
      display: inline-block !important;
      margin: 0 !important;
      vertical-align: middle;
    }

    mjx-container[jax="SVG"] > svg {
      color: var(--text-color);
      max-width: none;
      vertical-align: middle;
    }

    .katex {
      direction: ltr;
      unicode-bidi: isolate;
      font-size: 1.06em;
      line-height: 1.3;
      color: var(--text-color);
    }

    .katex-display {
      direction: ltr;
      unicode-bidi: isolate;
      display: block;
      margin: 0;
      padding: 2px 4px;
      overflow: visible;
      max-width: none;
      width: max-content;
      min-width: 100%;
      text-align: center;
    }

    .katex-display > .katex {
      display: inline-block;
      white-space: nowrap;
    }

    .offline-media-note {
      margin: 12px 0;
      padding: 10px 14px;
      border-radius: 10px;
      border: 1px dashed var(--border-color);
      background: var(--bg-color);
      color: var(--hint-color);
      font-size: 0.85rem;
    }

    /* =========================================
     * Copy Toast Notification
     * ========================================= */

    .copy-toast {
      position: fixed;
      left: 50%;
      bottom: max(20px, env(safe-area-inset-bottom));
      transform: translate(-50%, 16px);
      opacity: 0;
      pointer-events: none;
      z-index: 100;
      padding: 10px 16px;
      border-radius: 10px;
      background: var(--toast-bg);
      color: var(--toast-text);
      font-size: 0.85rem;
      font-weight: 600;
      direction: ltr;
      box-shadow: 0 8px 24px rgba(0, 0, 0, 0.22);
      transition: opacity 160ms ease, transform 180ms cubic-bezier(0.16, 1, 0.3, 1);
    }

    .copy-toast.visible {
      opacity: 1;
      transform: translate(-50%, 0);
    }

    @media (max-width: 600px) {
      article {
        padding:
          max(16px, env(safe-area-inset-top))
          14px
          max(64px, env(safe-area-inset-bottom));
      }

      header.doc-header {
        flex-wrap: wrap;
        gap: 12px;
      }

      .theme-toggle-btn {
        min-height: 44px;
        padding: 10px 14px;
      }

      .message-content {
        padding: 14px 14px;
        border-radius: 14px;
      }

      .code-copy-btn {
        min-height: 40px;
        padding: 8px 14px;
      }
    }

    @media (prefers-reduced-motion: reduce) {
      body,
      .copy-toast,
      .code-copy-btn,
      .theme-toggle-btn,
      .math-inline,
      .math-display {
        transition: none;
      }
    }

    @media print {
      :root,
      :root[data-theme="dark"] {
        --bg-color: #ffffff;
        --text-color: #111827;
        --secondary-bg: #f8fafc;
        --hint-color: #4b5563;
        --link-color: #1d4ed8;
        --border-color: #d1d5db;
        --border-subtle: #e5e7eb;
        --code-bg: #f8fafc;
        --code-header-bg: #f1f5f9;
        --user-surface: #eef2ff;
        --assistant-surface: #f8fafc;
      }

      .theme-toggle-btn,
      .code-copy-btn,
      .copy-toast {
        display: none !important;
      }
    }
`;

const OFFLINE_SCRIPT = `
(function () {
  var root = document.documentElement;
  var themeBtn = document.getElementById("theme-toggle");
  var STORAGE_KEY = "offline-chat-theme";

  function readSavedTheme() {
    try {
      var v = window.localStorage && window.localStorage.getItem(STORAGE_KEY);
      return v === "dark" || v === "light" ? v : null;
    } catch (e) {
      return null;
    }
  }

  function saveTheme(theme) {
    try {
      if (window.localStorage) {
        window.localStorage.setItem(STORAGE_KEY, theme);
      }
    } catch (e) {}
  }

  function getActiveTheme() {
    var explicit = root.getAttribute("data-theme");
    if (explicit === "dark" || explicit === "light") return explicit;
    if (window.matchMedia && window.matchMedia("(prefers-color-scheme: dark)").matches) {
      return "dark";
    }
    return "light";
  }

  function applyTheme(theme, persist) {
    root.setAttribute("data-theme", theme);
    if (persist) saveTheme(theme);
    if (themeBtn) {
      var isDark = theme === "dark";
      themeBtn.setAttribute("aria-pressed", isDark ? "true" : "false");
      themeBtn.textContent = isDark ? "☀️ حالت روشن" : "🌙 حالت تیره";
    }
  }

  applyTheme(readSavedTheme() || getActiveTheme(), false);

  if (themeBtn) {
    themeBtn.addEventListener("click", function () {
      var next = getActiveTheme() === "dark" ? "light" : "dark";
      applyTheme(next, true);
    });
  }

  var toastEl = document.getElementById("copy-toast");
  var toastTimer = null;

  function showToast(message) {
    if (!toastEl) return;
    toastEl.textContent = message;
    toastEl.classList.add("visible");
    if (toastTimer) clearTimeout(toastTimer);
    toastTimer = setTimeout(function () {
      toastEl.classList.remove("visible");
    }, 2000);
  }

  function legacyCopy(text) {
    var textarea = document.createElement("textarea");
    textarea.value = text;
    textarea.setAttribute("readonly", "");
    textarea.style.position = "fixed";
    textarea.style.opacity = "0";
    textarea.style.pointerEvents = "none";
    document.body.appendChild(textarea);
    textarea.select();
    try {
      document.execCommand("copy");
    } catch (e) {}
    document.body.removeChild(textarea);
  }

  function copyToClipboard(text) {
    if (navigator.clipboard && typeof navigator.clipboard.writeText === "function") {
      return navigator.clipboard.writeText(text).catch(function () {
        legacyCopy(text);
      });
    }
    legacyCopy(text);
    return Promise.resolve();
  }

  function handleMathCopy(target) {
    var encoded = target.getAttribute("data-latex");
    if (!encoded) return;
    var rawLatex = encoded;
    try {
      rawLatex = decodeURIComponent(encoded);
    } catch (e) {}
    copyToClipboard(rawLatex).then(function () {
      showToast("LaTeX copied");
    });
  }

  function handleCodeCopy(button) {
    var container = button.closest(".code-block");
    var codeEl = container && container.querySelector("pre code");
    if (!codeEl) return;
    var codeText = codeEl.textContent || "";
    copyToClipboard(codeText).then(function () {
      var prevText = button.getAttribute("data-prev-label") || button.textContent;
      button.setAttribute("data-prev-label", prevText);
      button.textContent = "کپی شد ✓";
      button.classList.add("copied");
      showToast("Code copied");
      setTimeout(function () {
        button.textContent = prevText;
        button.classList.remove("copied");
      }, 1800);
    });
  }

  function hydrateMathJax() {
    if (!window.MathJax || typeof window.MathJax.tex2svg !== "function") {
      return;
    }
    var nodes = document.querySelectorAll("[data-latex]");
    for (var i = 0; i < nodes.length; i++) {
      var el = nodes[i];
      if (el.getAttribute("data-mathjax-hydrated") === "1") continue;
      var encoded = el.getAttribute("data-latex");
      if (!encoded) continue;
      var rawLatex = encoded;
      try {
        rawLatex = decodeURIComponent(encoded);
      } catch (e) {}
      var isDisplay =
        el.classList.contains("math-display") || el.tagName === "DIV";
      try {
        var renderedNode = window.MathJax.tex2svg(rawLatex, {
          display: isDisplay
        });
        if (renderedNode) {
          renderedNode.setAttribute("dir", "ltr");
          el.innerHTML = "";
          el.appendChild(renderedNode);
          el.setAttribute("data-mathjax-hydrated", "1");
        }
      } catch (e) {
        // Keep lightweight pre-rendered fallback when MathJax rejects an expression
      }
    }
    if (
      window.MathJax.startup &&
      window.MathJax.startup.document &&
      typeof window.MathJax.startup.document.updateDocument === "function"
    ) {
      try {
        window.MathJax.startup.document.updateDocument();
      } catch (e) {}
    }
  }

  window.__hydrateMathJax = hydrateMathJax;

  if (window.MathJax && typeof window.MathJax.tex2svg === "function") {
    hydrateMathJax();
  }

  document.addEventListener("click", function (event) {
    var copyBtn = event.target.closest && event.target.closest(".code-copy-btn");
    if (copyBtn) {
      handleCodeCopy(copyBtn);
      return;
    }
    var mathEl = event.target.closest && event.target.closest("[data-latex]");
    if (mathEl) {
      handleMathCopy(mathEl);
    }
  });

  document.addEventListener("keydown", function (event) {
    if (event.key !== "Enter" && event.key !== " ") return;
    var mathEl = event.target.closest && event.target.closest("[data-latex]");
    if (mathEl) {
      event.preventDefault();
      handleMathCopy(mathEl);
    }
  });
})();
`;

const MATHJAX_CONFIG_SCRIPT = `
window.MathJax = {
  tex: {
    inlineMath: [["$", "$"], ["\\\\(", "\\\\)"]],
    displayMath: [["$$", "$$"], ["\\\\[", "\\\\]"]],
    processEscapes: true,
    processEnvironments: true
  },
  svg: {
    fontCache: "local"
  },
  options: {
    skipHtmlTags: ["script", "noscript", "style", "textarea", "pre", "code"]
  },
  startup: {
    typeset: false,
    ready: function () {
      window.MathJax.startup.defaultReady();
      if (typeof window.__hydrateMathJax === "function") {
        window.__hydrateMathJax();
      }
    }
  }
};
`;

export function buildOfflineHtml(storedHtml) {
  const rawTitle = extractTitleFromHtml(storedHtml) || "Saved Conversation";
  const safeTitle = escapeHtml(rawTitle);
  const sourceLink = extractSourceLink(storedHtml);
  const rawMain = extractMainContent(storedHtml);

  const mathPrepared = renderMathBlocksForOffline(rawMain);
  const offlineBody = ensureOfflineCodeAndTableMarkup(mathPrepared);

  const sourceMetaHtml = sourceLink
    ? `<a href="${escapeAttribute(sourceLink.href)}" rel="nofollow noopener noreferrer">${escapeHtml(sourceLink.label)}</a><span aria-hidden="true">·</span><span>رندر ریاضی با MathJax</span>`
    : `<span>رندر ریاضی با MathJax</span>`;

  return `<!DOCTYPE html>
<html lang="fa" dir="rtl">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
  <title>${safeTitle}</title>
  <style>${OFFLINE_STYLES}</style>
  <script>${MATHJAX_CONFIG_SCRIPT}</script>
  <script id="MathJax-script" async src="${MATHJAX_SCRIPT_URL}"></script>
</head>
<body>
<article>
  <header class="doc-header">
    <div class="doc-header-main">
      <h1 dir="auto">${safeTitle}</h1>
      <div class="doc-meta">${sourceMetaHtml}</div>
    </div>
    <button type="button" id="theme-toggle" class="theme-toggle-btn" aria-label="تغییر تم روشن و تیره" aria-pressed="false">🌙 حالت تیره</button>
  </header>

  <main>
    ${offlineBody}
  </main>
</article>

<div id="copy-toast" class="copy-toast" role="status" aria-live="polite"></div>

<script>${OFFLINE_SCRIPT}</script>
</body>
</html>`;
}
