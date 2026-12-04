import {
  buildOfflineHtml,
  extractTitleFromHtml,
} from "../rendering/offline.js";

const CHAT_ID_RE = /^[A-Za-z0-9_-]{2,64}$/;

export function buildOfflineContentDisposition(title, chatId) {
  const safeId = String(chatId || "conversation").replace(/[^A-Za-z0-9_-]/g, "");
  const fallbackBase = `chat-${safeId || "conversation"}`;
  const cleanTitle = String(title || "")
    .replace(/[/\\?%*:|"<>]/g, "_")
    .replace(/[\r\n]+/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 80);

  if (!cleanTitle) {
    return `attachment; filename="${fallbackBase}.html"`;
  }

  const asciiBase =
    cleanTitle
      .replace(/[^\x20-\x7E]/g, "")
      .replace(/["\\;]/g, "")
      .replace(/\s+/g, "-")
      .replace(/^-+|-+$/g, "") || fallbackBase;

  return `attachment; filename="${asciiBase}.html"; filename*=UTF-8''${encodeURIComponent(`${cleanTitle}.html`)}`;
}

export function extractChatIdForOffline(url) {
  if (url.pathname.startsWith("/html/")) {
    return url.pathname.slice("/html/".length).trim();
  }
  if (url.pathname.startsWith("/chat/")) {
    return url.pathname.slice("/chat/".length).trim();
  }
  return "";
}

export function createOfflineHtmlResponse(storedHtml, chatId) {
  const title = extractTitleFromHtml(storedHtml);
  const offlineHtml = buildOfflineHtml(storedHtml);

  return new Response(offlineHtml, {
    status: 200,
    headers: {
      "Content-Type": "text/html; charset=utf-8",
      "Content-Disposition": buildOfflineContentDisposition(title, chatId),
      "Cache-Control": "public, max-age=3600",
    },
  });
}

export async function handleOfflineHtml(url, env) {
  const chatId = extractChatIdForOffline(url);

  if (!chatId || !CHAT_ID_RE.test(chatId)) {
    return new Response("Valid chat ID is required.", { status: 400 });
  }

  const storedHtml = await env.GEMINI_CHATS.get(chatId);

  if (!storedHtml) {
    return new Response("Chat not found.", { status: 404 });
  }

  return createOfflineHtmlResponse(storedHtml, chatId);
}
