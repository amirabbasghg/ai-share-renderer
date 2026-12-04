import test from "node:test";
import assert from "node:assert/strict";
import {
  renderConversationHtml,
  WEB_VIEW_CSP,
} from "../src/rendering/conversation.js";
import { sanitizeGeneratedHtml } from "../src/rendering/sanitize.js";
import { renderLatexForPdf } from "../src/routes/pdf.js";

test("renderConversationHtml includes Vazirmatn, Fira Code, Telegram WebApp SDK, and theme CSS variables", () => {
  const mockResult = {
    title: "تست فونت فارسی",
    sourceUrl: "https://gemini.google.com/share/123",
    canonicalUrl: "https://example.com/chat/123",
    messages: [
      {
        role: "user",
        text: "سلام، این یک متن تست است.",
        media: [],
      },
      {
        role: "assistant",
        text: "سلام! این پاسخ مدل به زبان فارسی است.\n```js\nconsole.log('hello');\n```",
        media: [],
      },
    ],
  };

  const html = renderConversationHtml(mockResult);

  // Google Fonts & KaTeX CSS checks
  assert.ok(html.includes("fonts.googleapis.com"));
  assert.ok(html.includes("family=Vazirmatn"));
  assert.ok(html.includes("family=Fira+Code"));
  assert.ok(html.includes("cdn.jsdelivr.net/npm/katex@"));
  assert.ok(html.includes('"Vazirmatn"'));
  assert.ok(html.includes('"Fira Code"'));

  // Telegram Mini App SDK & lifecycle calls
  assert.ok(html.includes("https://telegram.org/js/telegram-web-app.js"));
  assert.ok(html.includes("tg.ready()"));
  assert.ok(html.includes("tg.expand()"));

  // Telegram theme CSS variables
  assert.ok(html.includes("--tg-theme-bg-color"));
  assert.ok(html.includes("--tg-theme-text-color"));
  assert.ok(html.includes("--tg-theme-secondary-bg-color"));
  assert.ok(html.includes("--tg-theme-hint-color"));
  assert.ok(html.includes("--tg-theme-link-color"));

  // Print & PDF media queries
  assert.ok(html.includes("@media print"));

  // CSP allows Telegram WebApp & KaTeX CDN
  assert.ok(WEB_VIEW_CSP.includes("https://telegram.org"));
  assert.ok(WEB_VIEW_CSP.includes("https://cdn.jsdelivr.net"));
});

test("renderConversationHtml renders all KaTeX inline/display delimiters with LTR isolation, copy UX, table scroll wrapper, and dir=auto prose", () => {
  const html = renderConversationHtml({
    title: "ریاضی و کد",
    sourceUrl: "https://gemini.google.com/share/math1",
    canonicalUrl: "https://example.com/chat/math1",
    messages: [
      {
        role: "assistant",
        text: [
          "فرمول خطی اول $E = mc^2$ و فرمول خطی دوم \\(\\alpha + \\beta = \\gamma\\) در متن فارسی.",
          "",
          "$$x = \\frac{-b \\pm \\sqrt{b^2 - 4ac}}{2a}$$",
          "",
          "\\[\\int_{0}^{\\infty} e^{-x^2}\\,dx = \\frac{\\sqrt{\\pi}}{2}\\]",
          "",
          "| ستون A | ستون B |",
          "| --- | --- |",
          "| $a_1$ | $b_1$ |",
          "",
          "کد خطی `$not_math$` نباید فرمول شود.",
          "",
          "```python",
          "def add(a, b):",
          "    return a + b",
          "```",
        ].join("\n"),
        media: [],
      },
    ],
  });

  // Prose has dir="auto"
  assert.ok(html.includes('<p dir="auto">'));

  // KaTeX inline & display rendering with dir="ltr" and data-latex
  assert.ok(html.includes('class="math-inline" dir="ltr"'));
  assert.ok(html.includes('class="math-display" dir="ltr"'));
  assert.ok(html.includes('class="katex" dir="ltr"'));
  assert.ok(html.includes('class="katex-display" dir="ltr"'));
  assert.ok(html.includes(`data-latex="${encodeURIComponent("E = mc^2")}"`));
  assert.ok(
    html.includes(`data-latex="${encodeURIComponent("\\alpha + \\beta = \\gamma")}"`)
  );
  assert.ok(
    html.includes(
      `data-latex="${encodeURIComponent("x = \\frac{-b \\pm \\sqrt{b^2 - 4ac}}{2a}")}"`
    )
  );
  assert.ok(
    html.includes(
      `data-latex="${encodeURIComponent("\\int_{0}^{\\infty} e^{-x^2}\\,dx = \\frac{\\sqrt{\\pi}}{2}")}"`
    )
  );

  // Inline code protected from math parsing and forced LTR
  assert.ok(html.includes('<code dir="ltr">$not_math$</code>'));

  // Table wrapped in scrollable container
  assert.ok(html.includes('<div class="table-wrap"><table>'));

  // Code block wrapped with copy button & dir="ltr"
  assert.ok(html.includes('class="code-block" dir="ltr"'));
  assert.ok(html.includes('class="code-copy-btn"'));
  assert.ok(html.includes('<pre dir="ltr"><code'));

  // Toast notification for copy feedback
  assert.ok(html.includes('id="copy-toast"'));
  assert.ok(html.includes('"LaTeX copied"'));
});

test("sanitizeGeneratedHtml strips dangerous tags and inline event handlers while preserving safe markup", () => {
  const dirty =
    '<p onclick="alert(1)">سلام</p><script>evil()</script><a href="javascript:alert(2)">bad</a><a href="https://example.com">good</a>';
  const clean = sanitizeGeneratedHtml(dirty);

  assert.ok(!clean.includes("<script"));
  assert.ok(!clean.includes("onclick="));
  assert.ok(!clean.includes("javascript:"));
  assert.ok(clean.includes('<p dir="auto">سلام</p>'));
  assert.ok(clean.includes('href="https://example.com"'));
});

test("renderLatexForPdf cleanly replaces nested KaTeX SSR spans/divs with MathML", () => {
  const html = renderConversationHtml({
    title: "تست PDF ریاضی",
    sourceUrl: "https://gemini.google.com/share/pdf1",
    canonicalUrl: "https://example.com/chat/pdf1",
    messages: [
      {
        role: "assistant",
        text: "مقدار $a^2 + b^2 = c^2$ و معادله:\n\n$$\\sum_{k=1}^{n} k = \\frac{n(n+1)}{2}$$",
        media: [],
      },
    ],
  });

  const pdfHtml = renderLatexForPdf(html);

  assert.ok(pdfHtml.includes('class="pdf-math-inline"'));
  assert.ok(pdfHtml.includes('class="pdf-math-display"'));
  assert.ok(pdfHtml.includes("<math"));
  assert.ok(!pdfHtml.includes('class="katex-html"'));
  assert.ok(!pdfHtml.includes('class="math-inline"'));
  assert.ok(!pdfHtml.includes('class="math-display"'));
});

test("buildOfflineHtml produces a 100% self-contained offline HTML document with zero external dependencies, KaTeX MathML, theme toggle, and copy UX", async () => {
  const { buildOfflineHtml } = await import("../src/rendering/offline.js");
  const { buildOfflineContentDisposition } = await import("../src/routes/html.js");

  const storedHtml = renderConversationHtml({
    title: "درس معادلات / دیفرانسیل: فصل ۱",
    sourceUrl: "https://gemini.google.com/share/offline1",
    canonicalUrl: "https://example.com/chat/offline1",
    messages: [
      {
        role: "user",
        text: "معادله اویلر چیست؟",
        media: [],
      },
      {
        role: "assistant",
        text: [
          "رابطه اویلر به صورت $e^{i\\pi} + 1 = 0$ و همچنین \\(\\cos\\theta + i\\sin\\theta\\) نوشته می‌شود:",
          "",
          "$$\\int_{-\\infty}^{\\infty} e^{-x^2}\\,dx = \\sqrt{\\pi}$$",
          "",
          "```python",
          "import cmath",
          "print(round((cmath.exp(1j * cmath.pi) + 1).real, 6))",
          "```",
        ].join("\n"),
        media: [],
      },
    ],
  });

  const offlineHtml = buildOfflineHtml(storedHtml);

  // Zero external network assets (no <link>, no <script src>, no CDN URLs, no relative fonts/*.woff2)
  assert.ok(!/<link\b/i.test(offlineHtml));
  assert.ok(!/<script\b[^>]*\bsrc=/i.test(offlineHtml));
  assert.ok(!offlineHtml.includes("fonts.googleapis.com"));
  assert.ok(!offlineHtml.includes("cdn.jsdelivr.net"));
  assert.ok(!offlineHtml.includes("telegram.org"));
  assert.ok(!offlineHtml.includes("fonts/KaTeX_"));

  // Single inline <style> and single inline <script>
  assert.equal((offlineHtml.match(/<style>/g) || []).length, 1);
  assert.equal((offlineHtml.match(/<script>/g) || []).length, 1);

  // Server-side KaTeX MathML output with preserved data-latex & LTR isolation
  assert.ok(offlineHtml.includes("<math"));
  assert.ok(offlineHtml.includes('dir="ltr"'));
  assert.ok(offlineHtml.includes('dir="auto"'));
  assert.ok(
    offlineHtml.includes(`data-latex="${encodeURIComponent("e^{i\\pi} + 1 = 0")}"`)
  );
  assert.ok(
    offlineHtml.includes(
      `data-latex="${encodeURIComponent("\\int_{-\\infty}^{\\infty} e^{-x^2}\\,dx = \\sqrt{\\pi}")}"`
    )
  );

  // Offline interactive controls: theme toggle, LaTeX copy, code copy
  assert.ok(offlineHtml.includes('id="theme-toggle"'));
  assert.ok(offlineHtml.includes('class="code-copy-btn"'));
  assert.ok(offlineHtml.includes('"LaTeX copied"'));
  assert.ok(offlineHtml.includes("execCommand"));

  // Content-Disposition sanitization
  const disposition = buildOfflineContentDisposition(
    'درس معادلات / دیفرانسیل: "فصل ۱"',
    "abc123"
  );
  assert.ok(disposition.startsWith("attachment; filename="));
  assert.ok(disposition.includes('.html"'));
  assert.ok(disposition.includes("filename*=UTF-8''"));
  assert.ok(!disposition.includes("/"));
});

test("renderConversationHtml uses client-side KaTeX hydration and renders math-heavy linear algebra conversations rapidly", async () => {
  const { renderMathBlocksForOffline } = await import("../src/rendering/offline.js");

  const blocks = [];
  for (let i = 0; i < 60; i++) {
    blocks.push(
      `تمرین ${i + 1}: ماتریس $A_{${i}} = \\begin{pmatrix} ${i} & 1 \\\\ 0 & ${i + 2} \\end{pmatrix}$ و دترمینان $\\det(A_{${i}}) = ${i * (i + 2)}$:\n\n$$\\int_0^{${i + 1}} \\frac{x^2 + \\sqrt{x^2 + 1}}{\\alpha_{${i}} + \\beta} \\, dx = \\sum_{k=1}^{n} \\frac{(-1)^k}{k!}$$`
    );
  }

  const start = performance.now();
  const html = renderConversationHtml({
    title: "حل تمرین‌های جبر خطی و هندسه",
    sourceUrl: "https://share.gemini.google/JmIVVD3rXAaD",
    canonicalUrl: "https://example.com/chat/linalg",
    messages: [{ role: "assistant", text: blocks.join("\n\n"), media: [] }],
  });
  const elapsedMs = performance.now() - start;

  // Client-side KaTeX script & hydration hook included (avoids CF Workers Error 1102)
  assert.ok(html.includes("/dist/katex.min.js"));
  assert.ok(html.includes("hydrateKatexMath"));
  assert.ok(html.includes('data-katex-hydrated'));

  // All 180 math expressions preserved with data-latex and lightweight SSR fallback
  const dataLatexMatches = html.match(/data-latex="/g) || [];
  assert.equal(dataLatexMatches.length, 180);

  // Should run in a small fraction of a second even cold (vs 600ms+ before fix)
  assert.ok(elapsedMs < 150, `Expected fast math rendering, took ${elapsedMs.toFixed(1)}ms`);

  // Offline renderer respects maxKatexMs budget gracefully without throwing or losing equations
  const offlineBudgeted = renderMathBlocksForOffline(html, { maxKatexMs: 1 });
  const offlineLatexMatches = offlineBudgeted.match(/data-latex="/g) || [];
  assert.equal(offlineLatexMatches.length, 180);
});



