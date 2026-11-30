const SHARE_ID_RE = /^[A-Za-z0-9_-]{8,256}$/;
const STREAM_RE = /streamController\.enqueue\((".*?")\);<\/script>/gs;
const VISIBLE_CONTENT_TYPES = new Set(["text", "multimodal_text"]);

const ENTITY_MARKER_RE = /\ue200entity\ue202(\[[\s\S]*?\])\ue201/g;
const URL_MARKER_RE = /\ue200url\ue202([^\ue201\ue202]+)\ue202(https?:\/\/[^\ue201\ue202]+)\ue201/g;
const GENERIC_PUA_MARKER_RE = /\ue200[\s\S]*?\ue201/g;

const BROWSER_HEADERS = {
  "User-Agent":
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36",
  "Accept-Language": "en-US,en;q=0.9",
  "Sec-Fetch-Site": "same-origin",
  "Sec-Fetch-Mode": "cors",
  "Sec-Fetch-Dest": "empty",
};

const FETCH_TIMEOUT_MS = 25000;

function cleanText(value) {
  let text = String(value || "");

  text = text.replace(ENTITY_MARKER_RE, (_, jsonArray) => {
    try {
      const parsed = JSON.parse(jsonArray);
      if (Array.isArray(parsed)) {
        for (let i = parsed.length - 1; i >= 0; i--) {
          if (typeof parsed[i] === "string" && parsed[i].trim()) {
            return parsed[i].trim();
          }
        }
      }
    } catch {
      // ignore malformed marker
    }
    return "";
  });

  text = text.replace(URL_MARKER_RE, (_, label, href) => {
    const cleanLabel = label.trim().replace(/[\[\]]/g, "");
    const cleanHref = href.trim();
    if (!/^https?:\/\//i.test(cleanHref)) {
      return cleanLabel;
    }
    if (!cleanLabel || cleanLabel === cleanHref) {
      return cleanHref;
    }
    return `[${cleanLabel}](${cleanHref})`;
  });

  text = text.replace(GENERIC_PUA_MARKER_RE, "");

  return text
    .replace(/\u200b/g, "")
    .replace(/[ \t]+\n/g, "\n")
    .trim();
}

function toIsoTimestamp(value) {
  if (typeof value !== "number" || !Number.isFinite(value) || value <= 0) {
    return null;
  }
  try {
    return new Date(value * 1000).toISOString();
  } catch {
    return null;
  }
}

function extractMediaFromPart(part) {
  if (!part || typeof part !== "object") return null;

  const candidateUrl =
    typeof part.url === "string"
      ? part.url
      : typeof part.image_url === "string"
        ? part.image_url
        : typeof part.image_url?.url === "string"
          ? part.image_url.url
          : null;

  if (!candidateUrl || !/^https?:\/\//i.test(candidateUrl)) {
    return null;
  }

  const normalized = candidateUrl.replace(/^http:\/\//i, "https://");
  if (/\.(mp4|webm)([?#]|$)/i.test(normalized)) {
    return { type: "video", url: normalized };
  }
  return { type: "image", url: normalized };
}

function normalizeMessage(message) {
  if (!message || typeof message !== "object") return null;

  const author = message.author;
  const rawRole =
    author && typeof author === "object"
      ? String(author.role || "")
      : String(message.role || "");
  const role = rawRole.toLowerCase();

  if (role !== "user" && role !== "assistant") return null;
  if (message.metadata?.is_visually_hidden_from_conversation === true) return null;
  if (
    typeof message.recipient === "string" &&
    message.recipient.length > 0 &&
    message.recipient !== "all"
  ) {
    return null;
  }

  const content = message.content;
  const contentType =
    content && typeof content === "object" && typeof content.content_type === "string"
      ? content.content_type
      : null;

  if (contentType && !VISIBLE_CONTENT_TYPES.has(contentType)) {
    return null;
  }

  const textParts = [];
  const media = [];
  const seenMedia = new Set();

  if (content && typeof content === "object") {
    if (Array.isArray(content.parts)) {
      for (const part of content.parts) {
        if (typeof part === "string") {
          const cleaned = cleanText(part);
          if (cleaned) textParts.push(cleaned);
        } else if (part && typeof part === "object") {
          if (typeof part.text === "string") {
            const cleaned = cleanText(part.text);
            if (cleaned) textParts.push(cleaned);
          }
          const mediaItem = extractMediaFromPart(part);
          if (mediaItem && !seenMedia.has(mediaItem.url)) {
            seenMedia.add(mediaItem.url);
            media.push(mediaItem);
          }
        }
      }
    } else if (typeof content.text === "string") {
      const cleaned = cleanText(content.text);
      if (cleaned) textParts.push(cleaned);
    }
  } else if (typeof content === "string") {
    const cleaned = cleanText(content);
    if (cleaned) textParts.push(cleaned);
  }

  const text = textParts.join("\n\n").trim();
  if (!text && media.length === 0) return null;

  return {
    role,
    text,
    createdAt: toIsoTimestamp(message.create_time),
    media,
  };
}

function hydratePool(pool, index, depth = 0) {
  if (
    depth > 100 ||
    typeof index !== "number" ||
    !Number.isInteger(index) ||
    index < 0 ||
    index >= pool.length
  ) {
    return null;
  }

  const value = pool[index];

  if (value && typeof value === "object" && !Array.isArray(value)) {
    const result = {};
    for (const [encodedKey, childIndex] of Object.entries(value)) {
      if (!encodedKey.startsWith("_") || !/^\d+$/.test(encodedKey.slice(1))) {
        continue;
      }
      const keyIndex = Number(encodedKey.slice(1));
      const key =
        keyIndex >= 0 && keyIndex < pool.length ? pool[keyIndex] : null;
      if (typeof key === "string") {
        result[key] = hydratePool(pool, childIndex, depth + 1);
      }
    }
    return result;
  }

  if (Array.isArray(value)) {
    if (value.length > 0 && typeof value[0] === "string") {
      return null;
    }
    return value.map((child) => hydratePool(pool, child, depth + 1));
  }

  return value;
}

function findKey(value, targetKey, depth = 0) {
  if (depth > 40 || value === null || value === undefined || typeof value !== "object") {
    return null;
  }
  if (!Array.isArray(value)) {
    if (Object.prototype.hasOwnProperty.call(value, targetKey)) {
      return value[targetKey];
    }
    for (const child of Object.values(value)) {
      const found = findKey(child, targetKey, depth + 1);
      if (found !== null) return found;
    }
  } else {
    for (const child of value) {
      const found = findKey(child, targetKey, depth + 1);
      if (found !== null) return found;
    }
  }
  return null;
}

function parseTurboStream(pageHtml) {
  STREAM_RE.lastIndex = 0;
  let match;
  while ((match = STREAM_RE.exec(pageHtml)) !== null) {
    let pool;
    try {
      pool = JSON.parse(JSON.parse(match[1]));
    } catch {
      continue;
    }
    if (!Array.isArray(pool) || pool.length === 0) continue;

    const data = hydratePool(pool, 0);
    const linear = findKey(data, "linear_conversation");
    const rawList =
      Array.isArray(linear) && linear.length > 0
        ? linear.map((node) => (node && typeof node === "object" ? node.message : null))
        : findKey(data, "messages");

    if (!Array.isArray(rawList) || rawList.length === 0) continue;

    const messages = [];
    for (const item of rawList) {
      const normalized = normalizeMessage(item);
      if (normalized) messages.push(normalized);
    }

    const title = findKey(data, "title");
    return {
      title: typeof title === "string" ? title.trim() : "",
      messages,
    };
  }
  return null;
}

function extractMessagesFromJsonPayload(payload) {
  if (!payload || typeof payload !== "object") return [];

  if (Array.isArray(payload.linear_conversation) && payload.linear_conversation.length > 0) {
    const out = [];
    for (const node of payload.linear_conversation) {
      const normalized = normalizeMessage(node?.message);
      if (normalized) out.push(normalized);
    }
    if (out.length > 0) return out;
  }

  if (Array.isArray(payload.messages) && payload.messages.length > 0) {
    const out = [];
    for (const item of payload.messages) {
      const normalized = normalizeMessage(item);
      if (normalized) out.push(normalized);
    }
    if (out.length > 0) return out;
  }

  const mapping = payload.mapping;
  if (!mapping || typeof mapping !== "object") return [];

  const current = payload.current_node;
  let orderedNodes = [];
  if (typeof current === "string" && Object.prototype.hasOwnProperty.call(mapping, current)) {
    const seen = new Set();
    let cursor = current;
    while (cursor && !seen.has(cursor) && Object.prototype.hasOwnProperty.call(mapping, cursor)) {
      seen.add(cursor);
      const node = mapping[cursor];
      if (!node || typeof node !== "object") break;
      orderedNodes.push(node);
      cursor = typeof node.parent === "string" ? node.parent : null;
    }
    orderedNodes.reverse();
  } else {
    orderedNodes = Object.values(mapping).filter((n) => n && typeof n === "object");
    orderedNodes.sort(
      (a, b) => (Number(a?.message?.create_time) || 0) - (Number(b?.message?.create_time) || 0)
    );
  }

  const out = [];
  for (const node of orderedNodes) {
    const normalized = normalizeMessage(node.message);
    if (normalized) out.push(normalized);
  }
  return out;
}

function collectMedia(messages) {
  const media = [];
  const seen = new Set();
  for (const msg of messages) {
    for (const item of msg.media || []) {
      if (!seen.has(item.url)) {
        seen.add(item.url);
        media.push(item);
      }
    }
  }
  return media;
}

async function fetchWithTimeout(url, options) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);
  try {
    return await fetch(url, { ...options, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

export default async function handler(req, res) {
  if (req.method !== "POST") {
    return res.status(405).json({
      success: false,
      error: "Method not allowed",
    });
  }

  try {
    const body = req.body;
    if (
      body?.shareType !== undefined &&
      body.shareType !== "share" &&
      body.shareType !== "s"
    ) {
      return res.status(400).json({
        success: false,
        error: "Invalid shareType",
      });
    }
    const shareType = body?.shareType === "s" ? "s" : "share";
    const shareId = typeof body?.shareId === "string" ? body.shareId.trim() : "";

    if (!shareId) {
      return res.status(400).json({
        success: false,
        error: "shareId is required",
      });
    }

    if (!SHARE_ID_RE.test(shareId)) {
      return res.status(400).json({
        success: false,
        error: "Invalid shareId",
      });
    }

    const canonicalUrl = `https://chatgpt.com/${shareType}/${shareId}`;
    const defaultTitle =
      shareType === "share"
        ? "ChatGPT shared conversation"
        : "ChatGPT shared content";

    let jsonError = "";
    let pageError = "";

    // 1. Fast JSON route for /share/<id>
    if (shareType === "share") {
      const jsonEndpoint =
        `https://chatgpt.com/backend-api/share/${encodeURIComponent(shareId)}`;
      try {
        const response = await fetchWithTimeout(jsonEndpoint, {
          method: "GET",
          redirect: "follow",
          headers: {
            ...BROWSER_HEADERS,
            Accept: "application/json",
            Referer: canonicalUrl,
          },
        });

        if (!response.ok) {
          jsonError = `HTTP ${response.status}`;
        } else {
          const payload = await response.json();
          const messages = extractMessagesFromJsonPayload(payload);
          if (messages.length > 0) {
            const title =
              (typeof payload?.title === "string" && payload.title.trim()) ||
              defaultTitle;
            return res.status(200).json({
              success: true,
              platform: "chatgpt",
              shareId,
              shareType,
              canonicalUrl,
              extractionMethod: "vercel_proxy_backend_json",
              title,
              messages,
              media: collectMedia(messages),
            });
          }
          jsonError = "JSON endpoint returned no readable messages";
        }
      } catch (err) {
        jsonError = err?.message || String(err);
      }
    }

    // 2. Embedded turbo-stream HTML fallback (and primary for /s/<id>)
    try {
      const response = await fetchWithTimeout(canonicalUrl, {
        method: "GET",
        redirect: "follow",
        headers: {
          "User-Agent": BROWSER_HEADERS["User-Agent"],
          Accept: "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
          "Accept-Language": "en-US,en;q=0.9",
        },
      });

      if (!response.ok) {
        pageError = `HTTP ${response.status}`;
      } else {
        const html = await response.text();
        const parsed = parseTurboStream(html);
        if (parsed && parsed.messages.length > 0) {
          return res.status(200).json({
            success: true,
            platform: "chatgpt",
            shareId,
            shareType,
            canonicalUrl: response.url || canonicalUrl,
            extractionMethod: "vercel_proxy_turbo_stream",
            title: parsed.title || defaultTitle,
            messages: parsed.messages,
            media: collectMedia(parsed.messages),
          });
        }
        pageError = "turbo-stream contained no extractable messages";
      }
    } catch (err) {
      pageError = err?.message || String(err);
    }

    return res.status(502).json({
      success: false,
      error:
        shareType === "share"
          ? `ChatGPT proxy failed. JSON route: ${jsonError}. Page route: ${pageError}.`
          : `ChatGPT proxy failed. Page route: ${pageError}.`,
    });
  } catch (error) {
    return res.status(500).json({
      success: false,
      error: error?.message || String(error),
    });
  }
}
