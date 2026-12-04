import { renderMessage } from "./message.js";
import { KATEX_VERSION } from "./math.js";
import {
  escapeHtml,
  escapeAttribute,
} from "../utils/escape.js";

export const WEB_VIEW_CSP = [
  "default-src 'self'",
  "script-src 'self' 'unsafe-inline' https://telegram.org https://cdn.jsdelivr.net",
  "style-src 'self' 'unsafe-inline' https://cdn.jsdelivr.net https://fonts.googleapis.com",
  "font-src 'self' https://cdn.jsdelivr.net https://fonts.gstatic.com data:",
  "img-src 'self' https: data: blob:",
  "media-src 'self' https: blob:",
  "connect-src 'self' https://telegram.org",
  "object-src 'none'",
  "base-uri 'self'",
].join("; ");

export function renderConversationHtml(result) {
  const title = escapeHtml(result.title);
  const sourceUrl = escapeAttribute(result.sourceUrl);
  const canonicalUrl = escapeAttribute(result.canonicalUrl);

  const platform =
    result.platform === "chatgpt" ? "chatgpt" : "gemini";

  const sourceLabel =
    platform === "chatgpt"
      ? "ChatGPT shared conversation"
      : "Gemini shared conversation";

  const messagesHtml = result.messages
    .map((message) => renderMessage(message, { platform }))
    .join("\n");

  const katexCssUrl = `https://cdn.jsdelivr.net/npm/katex@${KATEX_VERSION}/dist/katex.min.css`;
  const katexJsUrl = `https://cdn.jsdelivr.net/npm/katex@${KATEX_VERSION}/dist/katex.min.js`;

  return `<!DOCTYPE html>
<html lang="fa" dir="rtl">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
  <title>${title}</title>
  <meta name="description" content="${escapeAttribute(createDescription(result))}">
  <meta property="og:title" content="${title}">
  <meta property="og:type" content="article">
  <meta property="og:url" content="${canonicalUrl}">

  <script src="https://telegram.org/js/telegram-web-app.js"></script>

  <link rel="preconnect" href="https://fonts.googleapis.com">
  <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
  <link rel="preconnect" href="https://cdn.jsdelivr.net" crossorigin>
  <link
    href="https://fonts.googleapis.com/css2?family=Fira+Code:wght@400;500;600;700&family=Vazirmatn:wght@400;500;600;700&display=swap"
    rel="stylesheet"
  >
  <link rel="stylesheet" href="${escapeAttribute(katexCssUrl)}" crossorigin="anonymous">
  <script defer src="${escapeAttribute(katexJsUrl)}" crossorigin="anonymous"></script>

  <style>
    :root {
      color-scheme: light dark;
      --bg-color: var(--tg-theme-bg-color, #ffffff);
      --text-color: var(--tg-theme-text-color, #111827);
      --secondary-bg: var(--tg-theme-secondary-bg-color, #f4f6f8);
      --hint-color: var(--tg-theme-hint-color, #6b7280);
      --link-color: var(--tg-theme-link-color, #2563eb);
      --button-color: var(--tg-theme-button-color, var(--link-color));
      --button-text-color: var(--tg-theme-button-text-color, #ffffff);

      --border-color: color-mix(in srgb, var(--text-color) 12%, transparent);
      --border-subtle: color-mix(in srgb, var(--text-color) 8%, transparent);
      --user-surface: color-mix(in srgb, var(--link-color) 8%, var(--secondary-bg));
      --user-border: color-mix(in srgb, var(--link-color) 24%, transparent);
      --assistant-surface: var(--secondary-bg);
      --assistant-border: var(--border-color);
      --code-bg: color-mix(in srgb, var(--text-color) 4%, var(--secondary-bg));
      --code-header-bg: color-mix(in srgb, var(--text-color) 6%, var(--secondary-bg));
      --inline-code-bg: color-mix(in srgb, var(--text-color) 8%, transparent);
      --math-hover-bg: color-mix(in srgb, var(--link-color) 11%, transparent);
      --toast-bg: color-mix(in srgb, var(--text-color) 92%, var(--bg-color));
      --toast-text: var(--bg-color);
    }

    @media (prefers-color-scheme: dark) {
      :root:not([data-tg-scheme="light"]) {
        --bg-color: var(--tg-theme-bg-color, #17212b);
        --text-color: var(--tg-theme-text-color, #f3f4f6);
        --secondary-bg: var(--tg-theme-secondary-bg-color, #222e3a);
        --hint-color: var(--tg-theme-hint-color, #9aa5b1);
        --link-color: var(--tg-theme-link-color, #64b5f6);
      }
    }

    :root[data-tg-scheme="dark"] {
      --bg-color: var(--tg-theme-bg-color, #17212b);
      --text-color: var(--tg-theme-text-color, #f3f4f6);
      --secondary-bg: var(--tg-theme-secondary-bg-color, #222e3a);
      --hint-color: var(--tg-theme-hint-color, #9aa5b1);
      --link-color: var(--tg-theme-link-color, #64b5f6);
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
        system-ui,
        -apple-system,
        BlinkMacSystemFont,
        "Segoe UI",
        sans-serif;
      font-size: 15.5px;
      line-height: 1.75;
      font-weight: 400;
    }

    article {
      width: min(860px, 100%);
      margin: 0 auto;
      padding:
        max(24px, env(safe-area-inset-top))
        20px
        max(72px, env(safe-area-inset-bottom));
    }

    header {
      margin-bottom: 24px;
      padding-bottom: 16px;
      border-bottom: 1px solid var(--border-color);
    }

    h1 {
      margin: 0 0 8px;
      font-size: clamp(1.35rem, 3.2vw, 1.85rem);
      font-weight: 700;
      line-height: 1.45;
      text-wrap: balance;
      color: var(--text-color);
    }

    .source {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 8px;
      font-size: 0.84rem;
      color: var(--hint-color);
      overflow-wrap: anywhere;
    }

    .source a {
      color: var(--link-color);
      text-decoration: none;
      direction: ltr;
      unicode-bidi: isolate;
    }

    .source a:hover {
      text-decoration: underline;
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
      background: color-mix(in srgb, var(--bg-color) 65%, transparent);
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
        "Cascadia Code",
        Consolas,
        Monaco,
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
      font-family: "Fira Code", monospace;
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
      font-family: "Vazirmatn", system-ui, sans-serif;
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
     * Media
     * ========================================= */

    .media {
      display: block;
      margin: 18px 0 6px;
      padding: 8px;
      text-align: center;
      background: var(--bg-color);
      border: 1px solid var(--border-color);
      border-radius: 14px;
    }

    .media-image,
    .media-video,
    .message-content img {
      display: block;
      max-width: 100%;
      height: auto;
      margin: 0 auto;
      border-radius: 10px;
    }

    .media-video {
      width: 100%;
    }

    .message-content img {
      margin: 16px auto;
    }

    /* =========================================
     * Math / KaTeX (Strict LTR + Scrollable Display + Tap-to-Copy)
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

    .katex {
      direction: ltr;
      unicode-bidi: isolate;
      font-size: 1.04em;
      color: var(--text-color);
    }

    .katex-display {
      direction: ltr;
      unicode-bidi: isolate;
      margin: 0;
      padding: 2px 4px;
      overflow: visible;
      max-width: none;
      width: max-content;
      min-width: 100%;
      text-align: center;
    }

    .katex-display > .katex {
      white-space: nowrap;
      display: inline-block;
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
      .copy-toast,
      .code-copy-btn,
      .math-inline,
      .math-display {
        transition: none;
      }
    }

    /* =========================================
     * Print / PDF
     * ========================================= */

    @media print {
      :root {
        --bg-color: #ffffff;
        --text-color: #111827;
        --secondary-bg: #f8fafc;
        --hint-color: #4b5563;
        --link-color: #1d4ed8;
        --border-color: #d1d5db;
        --border-subtle: #e5e7eb;
        --code-bg: #f8fafc;
        --code-header-bg: #f1f5f9;
      }

      body {
        -webkit-print-color-adjust: exact;
        print-color-adjust: exact;
      }

      .code-copy-btn,
      .copy-toast {
        display: none !important;
      }

      .message {
        margin: 16px 0;
        break-inside: auto;
        page-break-inside: auto;
      }

      .message-label {
        break-after: avoid;
        page-break-after: avoid;
      }

      .code-block,
      pre,
      blockquote,
      .table-wrap,
      table,
      tr,
      .media,
      .pdf-math-display {
        break-inside: avoid;
        page-break-inside: avoid;
      }

      h1,
      h2,
      h3,
      h4 {
        break-after: avoid;
        page-break-after: avoid;
      }
    }
  </style>
</head>
<body>

<article>
  <header>
    <h1 dir="auto">${title}</h1>
    <div class="source">
      <a href="${sourceUrl}" rel="nofollow noopener noreferrer">${sourceLabel}</a>
    </div>
  </header>

  <main>
    ${messagesHtml}
  </main>
</article>

<div id="copy-toast" class="copy-toast" role="status" aria-live="polite"></div>

<script>
(function () {
  var tg = window.Telegram && window.Telegram.WebApp;
  function syncTelegramTheme() {
    if (!tg) return;
    if (tg.colorScheme === "dark" || tg.colorScheme === "light") {
      document.documentElement.setAttribute("data-tg-scheme", tg.colorScheme);
    }
  }
  if (tg) {
    try { tg.ready(); } catch (e) {}
    try { tg.expand(); } catch (e) {}
    syncTelegramTheme();
    try {
      if (typeof tg.onEvent === "function") {
        tg.onEvent("themeChanged", syncTelegramTheme);
      }
    } catch (e) {}
  }

  function hydrateKatexMath() {
    if (!window.katex || typeof window.katex.render !== "function") return;
    var nodes = document.querySelectorAll("[data-latex]");
    for (var i = 0; i < nodes.length; i++) {
      var el = nodes[i];
      if (el.getAttribute("data-katex-hydrated") === "1") continue;
      var encoded = el.getAttribute("data-latex");
      if (!encoded) continue;
      var latex = encoded;
      try { latex = decodeURIComponent(encoded); } catch (e) {}
      var isDisplay = el.classList.contains("math-display");
      try {
        window.katex.render(latex, el, {
          displayMode: isDisplay,
          throwOnError: true,
          strict: false,
          trust: false,
          output: "htmlAndMathml"
        });
        var katexEls = el.querySelectorAll(".katex, .katex-display");
        for (var j = 0; j < katexEls.length; j++) {
          katexEls[j].setAttribute("dir", "ltr");
        }
        el.setAttribute("data-katex-hydrated", "1");
      } catch (e) {
        // Keep clean lightweight fallback on malformed LaTeX
      }
    }
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", hydrateKatexMath);
  } else {
    hydrateKatexMath();
  }
  window.addEventListener("load", hydrateKatexMath);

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

  function triggerHaptic() {
    try {
      if (
        tg &&
        typeof tg.isVersionAtLeast === "function" &&
        tg.isVersionAtLeast("6.1") &&
        tg.HapticFeedback &&
        typeof tg.HapticFeedback.notificationOccurred === "function"
      ) {
        tg.HapticFeedback.notificationOccurred("success");
      }
    } catch (e) {}
  }

  function copyToClipboard(text) {
    if (navigator.clipboard && typeof navigator.clipboard.writeText === "function") {
      return navigator.clipboard.writeText(text).catch(function () {
        return legacyCopy(text);
      });
    }
    return Promise.resolve(legacyCopy(text));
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

  function handleMathCopy(target) {
    var encoded = target.getAttribute("data-latex");
    if (!encoded) return;
    var rawLatex = encoded;
    try {
      rawLatex = decodeURIComponent(encoded);
    } catch (e) {}
    copyToClipboard(rawLatex).then(function () {
      triggerHaptic();
      showToast("LaTeX copied");
    });
  }

  function handleCodeCopy(button) {
    var container = button.closest(".code-block");
    var codeEl = container && container.querySelector("pre code");
    if (!codeEl) return;
    var codeText = codeEl.textContent || "";
    copyToClipboard(codeText).then(function () {
      triggerHaptic();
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
</script>

</body>
</html>`;
}

function createDescription(result) {
  const firstAssistant = result.messages.find(
    (message) => message.role === "assistant"
  );

  if (!firstAssistant) {
    return result.title;
  }

  return firstAssistant.text
    .replace(/\s+/g, " ")
    .replace(/[`*_#]/g, "")
    .replace(/\$\$?[\s\S]*?\$\$?/g, "")
    .slice(0, 250);
}
