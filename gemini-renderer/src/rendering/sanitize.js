import { escapeAttribute, escapeHtml } from "../utils/escape.js";

function extractCodeLanguage(codeAttrs) {
  const match = String(codeAttrs || "").match(
    /class\s*=\s*["'][^"']*\blanguage-([a-z0-9_+#.-]+)/i
  );
  return match ? match[1].toLowerCase() : "";
}

function addDirAutoToProse(html) {
  return html.replace(
    /<(p|li|blockquote|h[1-6])(\s[^>]*)?>/gi,
    (full, tag, attrs = "") => {
      if (/\bdir\s*=/i.test(attrs)) {
        return full;
      }
      return `<${tag} dir="auto"${attrs}>`;
    }
  );
}

function enhanceCodeBlocks(html) {
  return html.replace(
    /<pre(\s[^>]*)?>\s*<code(\s[^>]*)?>([\s\S]*?)<\/code>\s*<\/pre>/gi,
    (_, preAttrs = "", codeAttrs = "", codeContent = "") => {
      const lang = extractCodeLanguage(codeAttrs);
      const langLabel = lang
        ? `<span class="code-lang">${escapeHtml(lang)}</span>`
        : `<span class="code-lang">code</span>`;

      const safePreAttrs = /\bdir\s*=/i.test(preAttrs)
        ? preAttrs
        : ` dir="ltr"${preAttrs}`;
      const safeCodeAttrs = /\bdir\s*=/i.test(codeAttrs)
        ? codeAttrs
        : ` dir="ltr"${codeAttrs}`;

      return (
        `<div class="code-block" dir="ltr">` +
        `<div class="code-block-header">` +
        langLabel +
        `<button type="button" class="code-copy-btn" aria-label="کپی کد">کپی کد</button>` +
        `</div>` +
        `<pre${safePreAttrs}><code${safeCodeAttrs}>${codeContent}</code></pre>` +
        `</div>`
      );
    }
  );
}

function ensureInlineCodeLtr(html) {
  return html.replace(/<code(\s[^>]*)?>/gi, (full, attrs = "") => {
    if (/\bdir\s*=/i.test(attrs)) {
      return full;
    }
    return `<code dir="ltr"${attrs}>`;
  });
}

function wrapTables(html) {
  return html.replace(
    /<table(\s[^>]*)?>([\s\S]*?)<\/table>/gi,
    (full, attrs = "") => {
      // Do not double-wrap fallback matrix tables inside math containers
      if (/inline-table/i.test(attrs)) {
        return full;
      }
      return `<div class="table-wrap">${full}</div>`;
    }
  );
}

export function sanitizeGeneratedHtml(html) {
  let safe = String(html || "");

  /*
   * Strip dangerous executable tags and inline event handlers
   */
  safe = safe
    .replace(/<(script|iframe|object|embed|form)\b[^>]*>[\s\S]*?<\/\1>/gi, "")
    .replace(/<(script|iframe|object|embed)\b[^>]*\/?>/gi, "")
    .replace(/\son[a-z]+\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, "");

  /*
   * Sanitize href links
   */
  safe = safe.replace(
    /href\s*=\s*["']([^"']*)["']/gi,
    (_, href) => {
      if (
        /^https?:\/\//i.test(href) ||
        /^mailto:/i.test(href) ||
        href.startsWith("#")
      ) {
        return `href="${escapeAttribute(href)}"`;
      }

      return 'href="#"';
    }
  );

  /*
   * Sanitize and proxy image src URLs
   */
  safe = safe.replace(
    /src\s*=\s*["']([^"']*)["']/gi,
    (_, src) => {
      if (/^\/image\?url=/i.test(src)) {
        return `src="${escapeAttribute(src)}"`;
      }

      if (src.startsWith("/")) {
        return `src="${escapeAttribute(src)}"`;
      }

      if (!/^https?:\/\//i.test(src)) {
        return 'src=""';
      }

      const proxyUrl = `/image?url=${encodeURIComponent(src)}`;
      return `src="${escapeAttribute(proxyUrl)}"`;
    }
  );

  /*
   * Enforce RTL/LTR directionality and mobile horizontal scroll wrappers
   */
  safe = addDirAutoToProse(safe);
  safe = enhanceCodeBlocks(safe);
  safe = ensureInlineCodeLtr(safe);
  safe = wrapTables(safe);

  return safe;
}
