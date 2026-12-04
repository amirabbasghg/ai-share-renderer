import katex from "katex";
import {
  closeBrowserSafely,
  launchCloudflareBrowser,
} from "../utils/browser.js";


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

const DEFAULT_PDF_KATEX_BUDGET_MS = 5;

export function renderLatexForPdf(html, options = {}) {
  const openTagRe =
    /<(span|div)\b([^>]*\bclass="[^"]*\bmath-(?:inline|display)\b[^"]*"[^>]*\bdata-latex="([^"]*)"[^>]*)>/gi;

  const budgetMs =
    typeof options.maxKatexMs === "number"
      ? options.maxKatexMs
      : DEFAULT_PDF_KATEX_BUDGET_MS;
  const startTime =
    typeof performance !== "undefined" && typeof performance.now === "function"
      ? performance.now()
      : Date.now();
  const mathmlCache = new Map();

  let output = "";
  let cursor = 0;
  let match;
  let budgetExceeded = false;

  while ((match = openTagRe.exec(html)) !== null) {
    const [, rawTag, , encodedLatex] = match;
    const tag = rawTag.toLowerCase();
    const closeInfo = findClosingTagIndex(html, tag, openTagRe.lastIndex);
    if (!closeInfo) {
      continue;
    }

    output += html.slice(cursor, match.index);
    const full = html.slice(match.index, closeInfo.outerEnd);
    const fallback = html.slice(openTagRe.lastIndex, closeInfo.innerEnd);
    cursor = closeInfo.outerEnd;
    openTagRe.lastIndex = closeInfo.outerEnd;

    let latex;
    try {
      latex = decodeURIComponent(unescapeHtmlAttribute(encodedLatex));
    } catch {
      output += full;
      continue;
    }

    const isInline = tag === "span";
    const cacheKey = `${isInline ? "I" : "D"}:${latex}`;
    let mathml = mathmlCache.get(cacheKey);

    if (mathml === undefined) {
      if (!budgetExceeded && budgetMs > 0) {
        const now =
          typeof performance !== "undefined" && typeof performance.now === "function"
            ? performance.now()
            : Date.now();
        if (now - startTime >= budgetMs) {
          budgetExceeded = true;
        }
      }

      if (!budgetExceeded) {
        try {
          mathml = katex.renderToString(latex, {
            throwOnError: true,
            strict: false,
            output: "mathml",
            displayMode: !isInline,
          });
          mathmlCache.set(cacheKey, mathml);
        } catch {
          mathml = null;
          mathmlCache.set(cacheKey, null);
        }
      } else {
        mathml = null;
      }
    }

    const innerContent = mathml || fallback;

    if (isInline) {
      output += `
<span
  class="pdf-math-inline"
  dir="ltr"
  style="
    display: inline-block;
    white-space: nowrap;
    vertical-align: middle;
  "
>
  ${innerContent}
</span>
`;
    } else {
      output += `
<div
  class="pdf-math-display"
  dir="ltr"
  style="
    display: block;
    text-align: center;
    margin: 0.5em 0;
  "
>
  ${innerContent}
</div>
`;
    }
  }

  output += html.slice(cursor);
  return output;
}


export function prepareHtmlForPdf(
  html,
  baseUrl
) {
  /*
   * relative URLs مثل:
   *
   * /image?url=...
   *
   * را به Worker اصلی وصل می‌کنیم.
   */

  const baseTag =
    `<base href="${baseUrl}/">`;


  /*
   * عکس‌های lazy را eager می‌کنیم
   * تا Chromium قبل از ساخت PDF
   * آن‌ها را واقعاً دانلود کند.
   */

  let prepared =
    html.replace(
      /<link\b[^>]*>\s*/gi,
      (tag) => tag
    );


  prepared =
    prepared.replace(
      /\sloading\s*=\s*["']lazy["']/gi,
      ""
    );


  /*
   * LaTeX → MathML
   */

  prepared =
    renderLatexForPdf(
      prepared
    );


  /*
   * Base URL
   */

  if (
    /<head[\s>]/i.test(
      prepared
    )
  ) {
    prepared =
      prepared.replace(
        /<head([^>]*)>/i,
        `<head$1>${baseTag}`
      );

  } else {
    prepared =
      `${baseTag}${prepared}`;
  }


  return prepared;
}


async function waitForImages(
  page
) {
  await page.evaluate(
    async () => {
      const images =
        Array.from(
          document.images
        );

      await Promise.all(
        images.map(
          (image) => {
            if (
              image.complete &&
              image.naturalWidth > 0
            ) {
              return Promise.resolve();
            }

            return new Promise(
              (resolve) => {
                const timer = setTimeout(done, 8000);

                function done() {
                  clearTimeout(timer);
                  image.removeEventListener("load", done);
                  image.removeEventListener("error", done);
                  resolve();
                }

                image.addEventListener("load", done);
                image.addEventListener("error", done);
              }
            );
          }
        )
      );
    }
  );
}


function injectPrintToolbar(pdfHtml, chatId) {
  const safeChatId = encodeURIComponent(chatId);
  const toolbarStyle = `
<style>
  .pdf-print-toolbar {
    position: sticky;
    top: 0;
    z-index: 50;
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 10px;
    padding: 10px 18px;
    background: #f8fafc;
    border-bottom: 1px solid #e2e8f0;
    direction: ltr;
    font-family: "Vazirmatn", system-ui, -apple-system, sans-serif;
  }
  .pdf-print-toolbar-actions {
    display: flex;
    gap: 8px;
    align-items: center;
  }
  .pdf-print-btn {
    background: #2563eb;
    color: #ffffff;
    border: none;
    border-radius: 8px;
    padding: 8px 14px;
    font-size: 0.9rem;
    font-weight: 600;
    font-family: inherit;
    cursor: pointer;
  }
  .pdf-print-btn:hover { background: #1d4ed8; }
  .pdf-print-link {
    display: inline-block;
    padding: 7px 12px;
    border-radius: 8px;
    border: 1px solid #cbd5e1;
    background: #ffffff;
    color: #1f2937;
    font-size: 0.88rem;
    font-weight: 500;
    text-decoration: none;
  }
  .pdf-print-link:hover { background: #f1f5f9; text-decoration: none; }
  .pdf-print-hint {
    font-size: 0.84rem;
    color: #4b5563;
  }
  @media print {
    .pdf-print-toolbar { display: none !important; }
  }
</style>`;

  const toolbarHtml = `
<div class="pdf-print-toolbar" role="region" aria-label="PDF print controls">
  <span class="pdf-print-hint">KaTeX Print / PDF View</span>
  <div class="pdf-print-toolbar-actions">
    <a class="pdf-print-link" href="/chat/${safeChatId}">Instant View</a>
    <a class="pdf-print-link" href="/">Home</a>
    <button type="button" class="pdf-print-btn" onclick="window.print()">Print / Save as PDF</button>
  </div>
</div>`;

  let out = pdfHtml;
  if (/<\/head>/i.test(out)) {
    out = out.replace(/<\/head>/i, `${toolbarStyle}</head>`);
  } else {
    out = `${toolbarStyle}${out}`;
  }
  if (/<body([^>]*)>/i.test(out)) {
    out = out.replace(/<body([^>]*)>/i, `<body$1>${toolbarHtml}`);
  } else {
    out = `${toolbarHtml}${out}`;
  }
  return out;
}


function extractTitleFromHtml(html) {
  const match = html.match(/<title>([\s\S]*?)<\/title>/i);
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

function buildContentDisposition(title, chatId) {
  const fallbackName = `chat-${chatId}.pdf`;
  const cleanTitle = (title || "")
    .replace(/[/\\?%*:|"<>]/g, "_")
    .replace(/[\r\n]+/g, " ")
    .trim()
    .slice(0, 80);

  if (!cleanTitle) {
    return `inline; filename="${fallbackName}"`;
  }

  const asciiName =
    cleanTitle.replace(/[^\x20-\x7E]/g, "").replace(/["\\;]/g, "").trim() ||
    `chat-${chatId}`;

  return `inline; filename="${asciiName}.pdf"; filename*=UTF-8''${encodeURIComponent(`${cleanTitle}.pdf`)}`;
}

export async function handlePdf(
  url,
  env,
  request
) {
  const chatId =
    url.pathname
      .slice(
        "/pdf/".length
      )
      .trim();


  if (!chatId) {
    return new Response(
      "Chat ID is required.",
      {
        status: 400,
      }
    );
  }


  const html =
    await env.GEMINI_CHATS.get(
      chatId
    );


  if (!html) {
    return new Response(
      "Chat not found.",
      {
        status: 404,
      }
    );
  }


  const baseUrl =
    `${url.protocol}//${url.host}`;


  const pdfHtml =
    prepareHtmlForPdf(
      html,
      baseUrl
    );


  if (url.searchParams.get("format") === "html") {
    return new Response(pdfHtml, {
      status: 200,
      headers: {
        "Content-Type": "text/html; charset=UTF-8",
        "Cache-Control": "public, max-age=3600",
      },
    });
  }


  if (!env?.BROWSER && typeof env?.launchBrowser !== "function") {
    const accept = String(request?.headers?.get("accept") || "");
    if (accept.includes("text/html")) {
      return new Response(injectPrintToolbar(pdfHtml, chatId), {
        status: 200,
        headers: {
          "Content-Type": "text/html; charset=UTF-8",
          "Cache-Control": "public, max-age=300",
        },
      });
    }

    return new Response(
      `PDF binary generation requires Cloudflare Browser Rendering (unavailable in local Node.js runtime). Open /pdf/${chatId}?format=html or /chat/${chatId} and use browser Print to PDF.`,
      {
        status: 501,
        headers: {
          "Content-Type": "text/plain; charset=UTF-8",
        },
      }
    );
  }


  let browser;


  try {

    browser =
      await launchCloudflareBrowser(env);


    const page =
      await browser.newPage();


    await page.setContent(
      pdfHtml,
      {
        waitUntil:
          "networkidle0",
      }
    );


    /*
     * صبر برای عکس‌ها
     */

    await waitForImages(
      page
    );


    /*
     * اطمینان از بارگیری کامل فونت‌ها
     * و دو frame برای تکمیل rendering
     */

    await page.evaluate(
      async () => {
        if (document.fonts && document.fonts.ready) {
          await document.fonts.ready;
        }

        await new Promise(
          (resolve) =>
            requestAnimationFrame(
              () =>
                requestAnimationFrame(
                  resolve
                )
            )
        );
      }
    );


    const pdf =
      await page.pdf({
        format:
          "A4",

        printBackground:
          true,

        preferCSSPageSize:
          false,

        margin: {
          top:
            "15mm",

          right:
            "12mm",

          bottom:
            "15mm",

          left:
            "12mm",
        },
      });


    const title = extractTitleFromHtml(html);

    return new Response(
      pdf,
      {
        status: 200,

        headers: {
          "Content-Type":
            "application/pdf",

          "Content-Disposition":
            buildContentDisposition(title, chatId),

          "Cache-Control":
            "public, max-age=3600",
        },
      }
    );

  } catch (error) {

    return new Response(
      `PDF generation failed: ${
        error?.message ||
        String(error)
      }`,
      {
        status: 500,
      }
    );

  } finally {
    await closeBrowserSafely(browser);
  }
}