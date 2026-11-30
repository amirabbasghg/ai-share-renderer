import { resolveChatGptShare } from "./resolveShare.js";
import {
  collectUniqueMedia,
  extractMessagesFromLegacyPayload,
  parseTurboStreamHtml,
} from "./parse.js";

const BROWSER_USER_AGENT =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36";

const FETCH_TIMEOUT_MS = 25000;

async function fetchWithTimeout(fetchImpl, url, options = {}) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);
  try {
    return await fetchImpl(url, {
      ...options,
      signal: controller.signal,
    });
  } finally {
    clearTimeout(timer);
  }
}

export function resolveChatGptProxyUrl(env) {
  const explicit =
    typeof env?.CHATGPT_PROXY === "string" ? env.CHATGPT_PROXY.trim() : "";
  if (explicit) {
    try {
      const parsed = new URL(explicit);
      if (parsed.protocol === "https:" || parsed.protocol === "http:") {
        return parsed.toString();
      }
    } catch {
      // ignore invalid CHATGPT_PROXY
    }
  }

  const geminiProxy =
    typeof env?.GEMINI_RPC_PROXY === "string" ? env.GEMINI_RPC_PROXY.trim() : "";
  if (geminiProxy) {
    try {
      const parsed = new URL(geminiProxy);
      if (parsed.protocol === "https:" || parsed.protocol === "http:") {
        return new URL("/api/chatgpt-share", parsed.origin).toString();
      }
    } catch {
      // ignore invalid GEMINI_RPC_PROXY
    }
  }

  return null;
}

async function extractViaProxy(proxyUrl, { shareType, shareId, sourceUrl, canonicalUrl, defaultTitle }, fetchImpl) {
  const response = await fetchWithTimeout(fetchImpl, proxyUrl, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Accept: "application/json",
    },
    body: JSON.stringify({ shareType, shareId }),
  });

  if (!response.ok) {
    let detail = `HTTP ${response.status}`;
    try {
      const errJson = await response.json();
      if (errJson?.error) detail = `${detail}: ${errJson.error}`;
    } catch {
      // ignore non-json error body
    }
    throw new Error(detail);
  }

  const data = await response.json();
  if (!data?.success || !Array.isArray(data.messages) || data.messages.length === 0) {
    throw new Error(data?.error || "Proxy returned no readable messages");
  }

  return {
    platform: "chatgpt",
    sourceUrl,
    canonicalUrl: data.canonicalUrl || canonicalUrl,
    shareId,
    shareType,
    extractionMethod: data.extractionMethod || "proxy_chatgpt_share",
    title: (typeof data.title === "string" && data.title.trim()) || defaultTitle,
    messages: data.messages,
    media: Array.isArray(data.media) ? data.media : collectUniqueMedia(data.messages),
  };
}

async function launchBrowser(browserBinding) {
  if (typeof browserBinding?.launch === "function") {
    return browserBinding.launch();
  }
  const mod = await import("@cloudflare/puppeteer");
  const puppeteer = mod.default || mod;
  return puppeteer.launch(browserBinding);
}

async function extractViaBrowser(canonicalUrl, { shareType, shareId, sourceUrl, defaultTitle }, browserBinding) {
  const browser = await launchBrowser(browserBinding);
  try {
    const page = await browser.newPage();
    await page.setUserAgent(BROWSER_USER_AGENT);
    await page.goto(canonicalUrl, {
      waitUntil: "domcontentloaded",
      timeout: FETCH_TIMEOUT_MS,
    });
    const html = await page.content();
    const parsed = parseTurboStreamHtml(html);
    if (parsed && parsed.messages.length > 0) {
      return {
        platform: "chatgpt",
        sourceUrl,
        canonicalUrl: page.url() || canonicalUrl,
        shareId,
        shareType,
        extractionMethod: "browser_embedded_turbo_stream",
        title: parsed.title || defaultTitle,
        messages: parsed.messages,
        media: collectUniqueMedia(parsed.messages),
      };
    }
    throw new Error("Browser page did not contain readable ChatGPT turbo-stream");
  } finally {
    await browser.close();
  }
}

export async function extractChatGpt(sourceUrl, env = {}) {
  const fetchImpl = typeof env?.fetchImpl === "function" ? env.fetchImpl : fetch;
  const { shareType, shareId, canonicalUrl } = resolveChatGptShare(sourceUrl);

  const defaultTitle =
    shareType === "share"
      ? "ChatGPT shared conversation"
      : "ChatGPT shared content";

  let proxyError = "";
  let jsonError = "";
  let pageError = "";
  let browserError = "";

  // 1. Proxy path (recommended on Cloudflare Workers to bypass Workers -> chatgpt.com 403 WAF)
  const proxyUrl = resolveChatGptProxyUrl(env);
  if (proxyUrl) {
    try {
      return await extractViaProxy(
        proxyUrl,
        { shareType, shareId, sourceUrl, canonicalUrl, defaultTitle },
        fetchImpl
      );
    } catch (error) {
      proxyError = error instanceof Error ? error.message : String(error);
    }
  }

  // 2. Direct fast path for /share/<id>: first-party backend-api share JSON
  if (shareType === "share") {
    const jsonEndpoint =
      `https://chatgpt.com/backend-api/share/${encodeURIComponent(shareId)}`;
    try {
      const response = await fetchWithTimeout(fetchImpl, jsonEndpoint, {
        method: "GET",
        headers: {
          Accept: "application/json",
          "Accept-Language": "en-US,en;q=0.9",
          "User-Agent": BROWSER_USER_AGENT,
        },
        redirect: "follow",
      });

      if (!response.ok) {
        jsonError = `HTTP ${response.status}`;
      } else {
        const payload = await response.json();
        const messages = extractMessagesFromLegacyPayload(payload);
        if (messages.length > 0) {
          const title =
            (typeof payload?.title === "string" && payload.title.trim()) ||
            defaultTitle;

          return {
            platform: "chatgpt",
            sourceUrl,
            canonicalUrl,
            shareId,
            shareType,
            extractionMethod: "first_party_backend_json",
            title,
            messages,
            media: collectUniqueMedia(messages),
          };
        }
        jsonError = "JSON endpoint returned no readable user/assistant messages";
      }
    } catch (error) {
      jsonError = error instanceof Error ? error.message : String(error);
    }
  }

  // 3. Direct embedded React Router turbo-stream in public HTML page
  try {
    const response = await fetchWithTimeout(fetchImpl, canonicalUrl, {
      method: "GET",
      headers: {
        Accept: "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
        "Accept-Language": "en-US,en;q=0.9",
        "User-Agent": BROWSER_USER_AGENT,
      },
      redirect: "follow",
    });

    if (!response.ok) {
      pageError = `HTTP ${response.status}`;
    } else {
      const html = await response.text();
      const parsed = parseTurboStreamHtml(html);
      if (parsed && parsed.messages.length > 0) {
        return {
          platform: "chatgpt",
          sourceUrl,
          canonicalUrl: response.url || canonicalUrl,
          shareId,
          shareType,
          extractionMethod: "first_party_embedded_turbo_stream",
          title: parsed.title || defaultTitle,
          messages: parsed.messages,
          media: collectUniqueMedia(parsed.messages),
        };
      }
      pageError = parsed
        ? "public turbo-stream contained no extractable user/assistant messages"
        : "public turbo-stream payload was not found";
    }
  } catch (error) {
    pageError = error instanceof Error ? error.message : String(error);
  }

  // 4. Optional Cloudflare Browser Rendering fallback when env.BROWSER is bound
  if (env?.BROWSER) {
    try {
      return await extractViaBrowser(
        canonicalUrl,
        { shareType, shareId, sourceUrl, defaultTitle },
        env.BROWSER
      );
    } catch (error) {
      browserError = error instanceof Error ? error.message : String(error);
    }
  }

  const details = [];
  if (proxyError) details.push(`Proxy route: ${proxyError}`);
  if (jsonError) details.push(`JSON route: ${jsonError}`);
  if (pageError) details.push(`Page route: ${pageError}`);
  if (browserError) details.push(`Browser route: ${browserError}`);

  throw new Error(
    `ChatGPT public share could not be decoded. ${details.join(". ")}.`
  );
}
