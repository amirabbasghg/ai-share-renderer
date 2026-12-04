const GEMINI_RENDERER =
  "https://gemini-renderer.hsynysydamyrbas.workers.dev";

const GEMINI_RHASH =
  "3486ceebe3928a";

const RHASH_MAP = {
  "filmzi.com": "05f5de27e9bb44",
  "zoomg.ir": "3bfd60cb9c4468",
  "zoomit.ir": "90574c27dd262d",
};

const DEFAULT_GEMINI_MODEL = "gemini-3.1-flash-lite";

const FREE_TIER_MODEL_FALLBACKS = [
  "gemini-3.1-flash-lite",
  "gemini-4-hydrogen",
  "gemini-2.5-flash-lite",
  "gemini-2.5-flash",
];

const DEFAULT_VIDEO_PROMPT =
  "این رو جمله به جمله انگلیسی و فارسی بگو";

const TRANSLATION_SYSTEM_INSTRUCTION = `You are an expert English-to-Persian audiovisual translator.
Transcribe and translate the spoken content sentence-by-sentence.

Strict Formatting Rules:
1. Break the speech down into natural, complete sentences.
2. For each sentence, write the exact English transcription in bold on its own line: **[English Sentence]**
3. Leave one blank line, then write the natural, idiomatic Persian translation on its own line.
4. If the sentence contains important idioms, phrasal verbs, or slang, add a short Persian bullet point below the translation explaining it.
5. Separate each sentence pair with a horizontal rule (---).
6. Output ONLY the bilingual sentences with no introductory or concluding text.`;

const CUSTOM_PROMPT_SYSTEM_INSTRUCTION = `You are an expert multimodal AI assistant analyzing the attached video or audio carefully.
Follow the user's request accurately and thoroughly based on both visual and spoken content.
Format your response in clean, readable Markdown with clear headings, bullet points, code blocks, or LaTeX math when helpful.
Match the language of the user's request (using clear, natural Persian when the prompt is in Persian).
When helpful, begin with a concise top-level Markdown heading (# Title) summarizing the result.`;

const AI_SHARE_URL_RE =
  /https?:\/\/(?:share\.gemini\.google\/[^\s<>()"']+|gemini\.google\.com\/share\/[^\s<>()"']+|g\.co\/gemini\/share\/[^\s<>()"']+|(?:chatgpt\.com|chat\.openai\.com)\/(?:share|s)\/[^\s<>()"']+)/i;

const GENERIC_URL_RE = /https?:\/\/[^\s<>()"']+/i;
const CHAT_ID_RE = /^[A-Za-z0-9_-]{4,64}$/;
const MODEL_NAME_RE = /^[a-z0-9][a-z0-9._-]{1,63}$/i;
const GEMINI_API_ORIGIN = "https://generativelanguage.googleapis.com";
const MAX_TG_BYTES = 20 * 1024 * 1024;

const MEDIA_EXT_MIME_MAP = {
  mp4: "video/mp4",
  mov: "video/quicktime",
  webm: "video/webm",
  mkv: "video/x-matroska",
  mp3: "audio/mpeg",
  m4a: "audio/mp4",
  ogg: "audio/ogg",
  oga: "audio/ogg",
  wav: "audio/wav",
};

export default {
  async fetch(request, env, ctx) {
    if (request.method !== "POST") {
      return new Response("OK");
    }

    try {
      const update = await request.json();

      if (update.callback_query) {
        const task = handleCallbackQuery(update.callback_query, env).catch(
          (error) => console.error("Callback error:", error)
        );
        if (ctx && typeof ctx.waitUntil === "function") {
          ctx.waitUntil(task);
        } else {
          await task;
        }
        return new Response("OK");
      }

      if (update.message) {
        const task = handleMessage(update.message, env).catch((error) =>
          console.error("Message error:", error)
        );
        if (ctx && typeof ctx.waitUntil === "function") {
          ctx.waitUntil(task);
        } else {
          await task;
        }
      }

      return new Response("OK");
    } catch (error) {
      console.error("Bot error:", error);
      return new Response("OK");
    }
  },
};

/*
 * Telegram message
 */

async function handleMessage(message, env) {
  const chatId = message.chat.id;
  const chatType = message.chat?.type;

  // ۱. بررسی پیام‌های ویدیویی یا صوتی
  const media = extractMediaInfo(message);
  if (media) {
    await handleMediaMessage(media, message.caption, chatId, chatType, env);
    return;
  }

  if (!message.text) {
    return;
  }

  const text = message.text.trim();

  if (text === "/start" || text === "/help") {
    const activeDefaultPrompt =
      (typeof env?.DEFAULT_VIDEO_PROMPT === "string" &&
        env.DEFAULT_VIDEO_PROMPT.trim()) ||
      DEFAULT_VIDEO_PROMPT;

    await sendMessage(
      chatId,
      [
        "🤖 <b>AI Share Renderer Bot</b>",
        "",
        "۱) <b>تبدیل لینک اشتراک‌گذاری Gemini و ChatGPT به Instant View، Mini App، فایل HTML آفلاین و PDF:</b>",
        "• <code>https://chatgpt.com/share/...</code> / <code>/s/...</code>",
        "• <code>https://gemini.google.com/share/...</code>",
        "• <code>https://share.gemini.google/...</code>",
        "• <code>https://g.co/gemini/share/...</code>",
        "",
        "۲) <b>ارسال مستقیم ویدیو یا فایل صوتی به Gemini (تا ۲۰ مگابایت):</b>",
        `• بدون کپشن: با پرامپت پیش‌فرض اجرا می‌شود:\n  <code>${escapeHtml(activeDefaultPrompt)}</code>`,
        "• با کپشن دلخواه: دقیقاً همان متن کپشن به‌عنوان پرامپت به Gemini ارسال می‌شود.",
        "• خروجی به‌صورت لینک <b>Instant View</b>، نمایش تعاملی <b>Mini App</b>، <b>فایل HTML آفلاین</b>، لینک <b>Source</b> و دکمه <b>PDF</b> تحویل داده می‌شود.",
      ].join("\n"),
      env
    );
    return;
  }

  // ۲. بررسی لینک‌های اشتراک‌گذاری Gemini و ChatGPT (حتی اگر همراه متن ارسال شوند)
  const shareUrl = extractAiShareUrl(text);
  if (shareUrl) {
    await handleAiShare(shareUrl, chatId, chatType, env);
    return;
  }

  // ۳. سایت‌های خبری دارای RHASH
  const newsUrl = extractNewsUrl(text);
  if (newsUrl) {
    const rhash = findRhash(newsUrl);
    if (rhash) {
      const ivUrl = buildInstantViewUrl(newsUrl, rhash);
      await sendMessage(
        chatId,
        `⚡ <a href="${escapeAttr(ivUrl)}">Instant View</a> | 🔗 <a href="${escapeAttr(newsUrl)}">Source</a>`,
        env
      );
    }
  }
}

/*
 * Gemini & ChatGPT Share
 */

function stripTrailingPunctuation(url) {
  return url.replace(/[.,!?;:)\]]+$/, "");
}

function extractAiShareUrl(text) {
  const match = text.match(AI_SHARE_URL_RE);
  if (!match) return null;
  const candidate = stripTrailingPunctuation(match[0]);
  try {
    const parsed = new URL(candidate);
    if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
      return null;
    }
    return parsed.toString();
  } catch {
    return null;
  }
}

function extractNewsUrl(text) {
  const match = text.match(GENERIC_URL_RE);
  if (!match) return null;
  const candidate = stripTrailingPunctuation(match[0]);
  try {
    const parsed = new URL(candidate);
    if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
      return null;
    }
    return parsed.toString();
  } catch {
    return null;
  }
}

function rendererFetch(url, init, env) {
  if (env?.GEMINI_RENDERER && typeof env.GEMINI_RENDERER.fetch === "function") {
    return env.GEMINI_RENDERER.fetch(url, init);
  }
  return fetch(url, init);
}

async function handleAiShare(shareUrl, chatId, chatType, env) {
  const isChatGpt =
    shareUrl.includes("chatgpt.com/") || shareUrl.includes("chat.openai.com/");
  const platformLabel = isChatGpt ? "ChatGPT" : "Gemini";

  const statusMsg = await sendMessage(
    chatId,
    `⏳ در حال استخراج مکالمه ${platformLabel}...`,
    env
  );
  const statusMsgId = statusMsg.result.message_id;

  try {
    const result = await extractAiChat(shareUrl, env);
    const rendererChatId = extractRendererChatId(result.chatUrl);
    const publicChatUrl = `${GEMINI_RENDERER}/chat/${rendererChatId}`;

    const detectedLabel =
      result.platform === "chatgpt" ? "🤖 ChatGPT" : "🤖 Gemini";
    const titleLine = result.title
      ? `${detectedLabel} — <b>${escapeHtml(result.title)}</b>\n\n`
      : `${detectedLabel}\n\n`;

    await telegramRequest(
      "editMessageText",
      {
        chat_id: chatId,
        message_id: statusMsgId,
        text: `${titleLine}فرمت خروجی را انتخاب کنید:`,
        parse_mode: "HTML",
        reply_markup: {
          inline_keyboard: [
            [
              {
                text: "📄 PDF",
                callback_data: `pdf:${rendererChatId}`,
              },
              {
                text: "⚡ Instant View",
                callback_data: `iv:${rendererChatId}`,
              },
            ],
            [buildInteractiveViewButton(publicChatUrl, chatType)],
            [buildOfflineHtmlButton(rendererChatId)],
          ],
        },
      },
      env
    );
  } catch (error) {
    console.error("AI Share error:", error);

    await safeEditMessage(
      chatId,
      statusMsgId,
      `❌ خطا در پردازش لینک ${platformLabel}:\n\n${escapeHtml(error.message)}`,
      env
    );
  }
}

export function summarizeWorkerError(responseText) {
  const raw = String(responseText || "").trim();
  if (!raw) return "پاسخ خالی از سرور";

  try {
    const parsed = JSON.parse(raw);
    if (parsed?.error) return String(parsed.error);
  } catch {
    // not JSON
  }

  if (/<(!doctype|html)\b/i.test(raw)) {
    if (/\b1102\b|CPU time limit/i.test(raw)) {
      return "محدودیت CPU سرور Cloudflare Worker (Error 1102)";
    }
    const titleMatch = raw.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
    if (titleMatch && titleMatch[1]) {
      return titleMatch[1].replace(/\s+/g, " ").trim().slice(0, 180);
    }
    return "خطای داخلی سرور (HTML Error Page)";
  }

  return raw.slice(0, 300);
}

async function extractAiChat(shareUrl, env) {
  const workerUrl = `${GEMINI_RENDERER}/?url=${encodeURIComponent(shareUrl)}`;

  const response = await rendererFetch(workerUrl, { method: "GET" }, env);
  const responseText = await response.text();

  if (!response.ok) {
    const errMsg = summarizeWorkerError(responseText);
    throw new Error(`Worker returned ${response.status}: ${errMsg}`);
  }

  const result = JSON.parse(responseText);

  if (!result.success || !result.chatUrl) {
    throw new Error(`Invalid Worker response: ${responseText}`);
  }

  return result;
}

/*
 * Video / Audio -> Gemini -> Instant View & PDF
 */

export function extractMediaInfo(message) {
  if (message.video) {
    return {
      kind: "video",
      fileId: message.video.file_id,
      fileSize: message.video.file_size || 0,
      mimeType: message.video.mime_type || "video/mp4",
      fileName: message.video.file_name || "video.mp4",
      duration: message.video.duration || 0,
    };
  }
  if (message.video_note) {
    return {
      kind: "video_note",
      fileId: message.video_note.file_id,
      fileSize: message.video_note.file_size || 0,
      mimeType: "video/mp4",
      fileName: "video_note.mp4",
      duration: message.video_note.duration || 0,
    };
  }
  if (message.voice) {
    return {
      kind: "voice",
      fileId: message.voice.file_id,
      fileSize: message.voice.file_size || 0,
      mimeType: message.voice.mime_type || "audio/ogg",
      fileName: "voice.ogg",
      duration: message.voice.duration || 0,
    };
  }
  if (message.audio) {
    return {
      kind: "audio",
      fileId: message.audio.file_id,
      fileSize: message.audio.file_size || 0,
      mimeType: message.audio.mime_type || "audio/mpeg",
      fileName: message.audio.file_name || "audio.mp3",
      duration: message.audio.duration || 0,
    };
  }
  if (message.document) {
    const docMime = message.document.mime_type || "";
    const docName = message.document.file_name || "media";
    const ext = docName.includes(".")
      ? docName.split(".").pop().toLowerCase()
      : "";
    const inferredMime = MEDIA_EXT_MIME_MAP[ext] || "";

    if (
      docMime.startsWith("video/") ||
      docMime.startsWith("audio/") ||
      inferredMime
    ) {
      const effectiveMime =
        docMime.startsWith("video/") || docMime.startsWith("audio/")
          ? docMime
          : inferredMime;
      return {
        kind: effectiveMime.startsWith("audio/") ? "audio" : "video",
        fileId: message.document.file_id,
        fileSize: message.document.file_size || 0,
        mimeType: effectiveMime,
        fileName: docName,
        duration: 0,
      };
    }
  }
  return null;
}

export function resolveVideoPromptConfig(caption, env = {}) {
  const trimmedCaption = typeof caption === "string" ? caption.trim() : "";

  if (trimmedCaption) {
    return {
      isCustomPrompt: true,
      prompt: trimmedCaption,
      systemInstruction: CUSTOM_PROMPT_SYSTEM_INSTRUCTION,
    };
  }

  const defaultPrompt =
    (typeof env?.DEFAULT_VIDEO_PROMPT === "string" &&
      env.DEFAULT_VIDEO_PROMPT.trim()) ||
    DEFAULT_VIDEO_PROMPT;

  const defaultInstruction =
    (typeof env?.VIDEO_SYSTEM_INSTRUCTION === "string" &&
      env.VIDEO_SYSTEM_INSTRUCTION.trim()) ||
    TRANSLATION_SYSTEM_INSTRUCTION;

  return {
    isCustomPrompt: false,
    prompt: defaultPrompt,
    systemInstruction: defaultInstruction,
  };
}

export function resolveGeminiModel(env = {}) {
  const configured =
    typeof env?.GEMINI_MODEL === "string" ? env.GEMINI_MODEL.trim() : "";
  if (configured && MODEL_NAME_RE.test(configured)) {
    return configured;
  }
  return DEFAULT_GEMINI_MODEL;
}

function cleanHeadingText(raw) {
  return String(raw || "")
    .replace(/\[([^\]]+)\]\([^)]+\)/g, "$1")
    .replace(/[*_`~#]+/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

export function deriveVideoTitle({ markdown, caption, isCustomPrompt, media }) {
  const headingMatch = String(markdown || "").match(/^#{1,3}\s+(.+)$/m);
  if (headingMatch && headingMatch[1]) {
    const cleaned = cleanHeadingText(headingMatch[1]);
    if (cleaned.length >= 3) {
      return cleaned.slice(0, 80);
    }
  }

  if (isCustomPrompt && typeof caption === "string" && caption.trim()) {
    const firstLine = caption.trim().split(/\r?\n/)[0].trim();
    if (firstLine.length >= 3) {
      return firstLine.length > 70 ? `${firstLine.slice(0, 67)}...` : firstLine;
    }
  }

  if (!isCustomPrompt) {
    return media?.kind === "voice" || media?.kind === "audio"
      ? "ترجمه جمله‌به‌جمله فایل صوتی"
      : "ترجمه جمله‌به‌جمله ویدیو";
  }

  const baseName = String(media?.fileName || "")
    .replace(/\.[^.]+$/, "")
    .replace(/[_-]+/g, " ")
    .trim();
  if (baseName && baseName.toLowerCase() !== "video" && baseName.toLowerCase() !== "media") {
    return baseName.slice(0, 70);
  }

  return "تحلیل ویدیو با Gemini";
}

function formatDuration(seconds) {
  const total = Math.floor(Number(seconds) || 0);
  if (total <= 0) return "";
  const mins = Math.floor(total / 60);
  const secs = total % 60;
  return `${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
}

function formatUserTurnText(prompt, media) {
  const isAudio = media?.kind === "voice" || media?.kind === "audio";
  const icon = isAudio ? "🎙️" : "🎬";
  const durationLabel = formatDuration(media?.duration);
  const metaParts = [];
  if (media?.fileName) metaParts.push(media.fileName);
  if (durationLabel) metaParts.push(durationLabel);

  if (metaParts.length > 0) {
    return `${icon} ${metaParts.join(" · ")}\n\n${prompt}`;
  }
  return prompt;
}

function sleep(ms, env) {
  if (typeof env?._sleep === "function") {
    return env._sleep(ms);
  }
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function handleMediaMessage(media, caption, chatId, chatType, env) {
  if (media.fileSize > MAX_TG_BYTES) {
    await sendMessage(
      chatId,
      "❌ حجم فایل بیشتر از ۲۰ مگابایت است و طبق محدودیت Telegram Bot API امکان دانلود مستقیم توسط بات وجود ندارد.",
      env
    );
    return;
  }

  const statusMsg = await sendMessage(
    chatId,
    "⏳ در حال دریافت فایل از تلگرام...",
    env
  );
  const statusMsgId = statusMsg.result.message_id;

  let uploadedFileName = null;

  try {
    if (!env.GEMINI_API_KEY) {
      throw new Error("GEMINI_API_KEY در تنظیمات ورکر بات تعریف نشده است.");
    }
    if (!env.RENDER_TOKEN) {
      throw new Error("RENDER_TOKEN در تنظیمات ورکر بات تعریف نشده است.");
    }

    // ۱. دریافت مسیر فایل از تلگرام
    const fileRes = await telegramRequest(
      "getFile",
      { file_id: media.fileId },
      env
    );
    const tgFilePath = fileRes.result.file_path;

    const { isCustomPrompt, prompt, systemInstruction } =
      resolveVideoPromptConfig(caption, env);
    const model = resolveGeminiModel(env);

    // ۲. تلاش اول: پردازش از طریق پروکسی آمریکا (Vercel iad1) برای دور زدن محدودیت منطقه اروپا روی Free Tier
    await safeEditMessage(
      chatId,
      statusMsgId,
      "☁️ در حال ارسال ویدیو به Gemini و تحلیل آن...",
      env
    );

    let markdownResult = null;
    const proxyAttempt = await tryAnalyzeVideoViaProxy({
      tgFilePath,
      mimeType: media.mimeType,
      fileName: media.fileName,
      prompt,
      systemInstruction,
      model,
      env,
    });

    if (proxyAttempt.handled) {
      markdownResult = proxyAttempt.text;
    } else {
      // ۳. مسیر پشتیبان مستقیم (اگر پروکسی هنوز روی Vercel/Renderer دیپلوی نشده باشد)
      const downloadUrl = `https://api.telegram.org/file/bot${env.BOT_TOKEN}/${tgFilePath}`;
      const mediaResponse = await fetch(downloadUrl);

      if (!mediaResponse.ok) {
        throw new Error(
          `خطا در دانلود فایل از تلگرام: HTTP ${mediaResponse.status}`
        );
      }
      const fileBuffer = await mediaResponse.arrayBuffer();
      if (fileBuffer.byteLength > MAX_TG_BYTES) {
        throw new Error("حجم فایل دانلودشده بیشتر از سقف ۲۰ مگابایت است.");
      }

      const uploadedFile = await uploadToGeminiFileApi(
        fileBuffer,
        media.mimeType,
        media.fileName,
        env.GEMINI_API_KEY
      );
      uploadedFileName = uploadedFile.name;

      const activeFile = await waitForGeminiFileActive(
        uploadedFile,
        env.GEMINI_API_KEY,
        env
      );

      await safeEditMessage(
        chatId,
        statusMsgId,
        "🧠 در حال تحلیل و تولید پاسخ با Gemini...",
        env
      );

      markdownResult = await generateVideoAnalysis({
        fileUri: activeFile.uri,
        mimeType: activeFile.mimeType || media.mimeType,
        prompt,
        systemInstruction,
        model,
        apiKey: env.GEMINI_API_KEY,
        env,
      });
    }

    // ۴. ارسال به روت /render در gemini-renderer
    await safeEditMessage(
      chatId,
      statusMsgId,
      "📄 در حال ساخت لینک Instant View و PDF...",
      env
    );

    const title = deriveVideoTitle({
      markdown: markdownResult,
      caption,
      isCustomPrompt,
      media,
    });

    const userTurnText = formatUserTurnText(prompt, media);

    const rendered = await sendToRenderer(
      {
        platform: "gemini",
        title,
        prompt: userTurnText,
        markdown: markdownResult,
        turns: [
          { role: "user", text: userTurnText },
          { role: "model", text: markdownResult },
        ],
      },
      env
    );

    const rendererChatId = extractRendererChatId(rendered.chatUrl);
    const publicChatUrl = `${GEMINI_RENDERER}/chat/${rendererChatId}`;
    const ivUrl = buildInstantViewUrl(publicChatUrl, GEMINI_RHASH);

    await telegramRequest(
      "editMessageText",
      {
        chat_id: chatId,
        message_id: statusMsgId,
        text: `🤖 <b>Gemini</b> — <b>${escapeHtml(title)}</b>\n\n⚡ <a href="${escapeAttr(ivUrl)}">Instant View</a> | 🔗 <a href="${escapeAttr(publicChatUrl)}">Source</a>`,
        parse_mode: "HTML",
        disable_web_page_preview: false,
        reply_markup: {
          inline_keyboard: [
            [
              {
                text: "📄 PDF",
                callback_data: `pdf:${rendererChatId}`,
              },
              buildOfflineHtmlButton(rendererChatId),
            ],
            [buildInteractiveViewButton(publicChatUrl, chatType)],
          ],
        },
      },
      env
    );
  } catch (error) {
    console.error("Media processing error:", error);
    await safeEditMessage(
      chatId,
      statusMsgId,
      `❌ خطا در پردازش ویدیو:\n\n${escapeHtml(error.message)}`,
      env
    );
  } finally {
    if (uploadedFileName && env.GEMINI_API_KEY) {
      await fetch(`${GEMINI_API_ORIGIN}/v1beta/${uploadedFileName}`, {
        method: "DELETE",
        headers: {
          "x-goog-api-key": env.GEMINI_API_KEY,
        },
      }).catch(() => {});
    }
  }
}

async function uploadToGeminiFileApi(fileBuffer, mimeType, displayName, apiKey) {
  const startRes = await fetch(`${GEMINI_API_ORIGIN}/upload/v1beta/files`, {
    method: "POST",
    headers: {
      "x-goog-api-key": apiKey,
      "X-Goog-Upload-Protocol": "resumable",
      "X-Goog-Upload-Command": "start",
      "X-Goog-Upload-Header-Content-Length": String(fileBuffer.byteLength),
      "X-Goog-Upload-Header-Content-Type": mimeType,
      "Content-Type": "application/json; charset=UTF-8",
    },
    body: JSON.stringify({ file: { display_name: displayName } }),
  });

  if (!startRes.ok) {
    const errText = await startRes.text();
    throw new Error(formatGeminiError(startRes.status, errText, false));
  }

  const uploadUrl = startRes.headers.get("x-goog-upload-url");
  if (!uploadUrl || !uploadUrl.startsWith(`${GEMINI_API_ORIGIN}/`)) {
    throw new Error("آدرس آپلود معتبر از Gemini File API دریافت نشد.");
  }

  const uploadRes = await fetch(uploadUrl, {
    method: "POST",
    headers: {
      "X-Goog-Upload-Offset": "0",
      "X-Goog-Upload-Command": "upload, finalize",
      "Content-Type": mimeType,
    },
    body: fileBuffer,
  });

  if (!uploadRes.ok) {
    const errText = await uploadRes.text();
    throw new Error(
      `آپلود فایل در Gemini ناموفق بود (${uploadRes.status}): ${errText}`
    );
  }

  const json = await uploadRes.json();
  const file = json?.file || json;
  if (!file?.name || !file?.uri) {
    throw new Error("پاسخ نامعتبر از Gemini File API پس از آپلود دریافت شد.");
  }

  return file;
}

async function waitForGeminiFileActive(file, apiKey, env) {
  let current = file;
  const maxAttempts = 18;

  for (let i = 0; i < maxAttempts; i++) {
    if (current.state === "ACTIVE") {
      return current;
    }
    if (current.state === "FAILED") {
      const reason = current.error?.message ? `: ${current.error.message}` : "";
      throw new Error(`پردازش فایل ویدیویی توسط Gemini ناموفق بود${reason}`);
    }

    const delayMs = Math.min(1500 + i * 500, 4000);
    await sleep(delayMs, env);

    const checkRes = await fetch(
      `${GEMINI_API_ORIGIN}/v1beta/${current.name}`,
      {
        headers: {
          "x-goog-api-key": apiKey,
        },
      }
    );

    if (checkRes.ok) {
      const data = await checkRes.json();
      current = data?.file || data;
    }
  }

  throw new Error("زمان پردازش ویدیو در سرور Gemini به پایان رسید.");
}

function formatGeminiError(status, errorText, viaUsProxy = false) {
  const lower = String(errorText || "").toLowerCase();

  if (status === 403 && lower.includes("free tier is not available")) {
    if (viaUsProxy) {
      return (
        "گوگل نسخه رایگان را روی پروژه فعلی این API Key بسته است (403).\n" +
        "در سایت aistudio.google.com/apikey یک کلید جدید داخل یک «پروژه جدید» (Create API key in new project) بسازید و جایگزین GEMINI_API_KEY کنید."
      );
    }
    return (
      "درخواست مستقیم از سرور اروپایی Cloudflare توسط Free Tier گوگل رد شد (403).\n" +
      "پروژه‌های gemini-rpc-proxy (روی Vercel) و gemini-renderer را دوباره دیپلوی کنید تا درخواست از سرور آمریکا ارسال شود."
    );
  }

  if (status === 403 || status === 401) {
    return `کلید GEMINI_API_KEY نامعتبر است یا دسترسی لازم را ندارد (${status}).`;
  }
  if (status === 404) {
    return "مدل Gemini در دسترس نیست. مقدار GEMINI_MODEL را بررسی کنید.";
  }
  if (status === 429) {
    return "سهمیه رایگان Gemini API موقتاً پر شده است (429). چند دقیقه بعد دوباره امتحان کنید.";
  }

  return `خطای Gemini API (${status}): ${String(errorText || "").slice(0, 300)}`;
}

async function tryAnalyzeVideoViaProxy({
  tgFilePath,
  mimeType,
  fileName,
  prompt,
  systemInstruction,
  model,
  env,
}) {
  const explicitProxy =
    typeof env?.GEMINI_VIDEO_PROXY === "string"
      ? env.GEMINI_VIDEO_PROXY.trim()
      : "";

  const headers = {
    "Content-Type": "application/json",
    Accept: "application/json",
    Authorization: `Bearer ${env.RENDER_TOKEN}`,
    "x-goog-api-key": env.GEMINI_API_KEY,
    "x-telegram-bot-token": env.BOT_TOKEN,
  };

  const payload = JSON.stringify({
    tgFilePath,
    mimeType,
    fileName,
    prompt,
    systemInstruction,
    model,
  });

  let response;
  try {
    if (explicitProxy) {
      response = await fetch(explicitProxy, {
        method: "POST",
        headers,
        body: payload,
      });
    } else {
      response = await rendererFetch(
        `${GEMINI_RENDERER}/gemini-video`,
        {
          method: "POST",
          headers,
          body: payload,
        },
        env
      );
    }
  } catch {
    return { handled: false };
  }

  // Proxy route not yet deployed or not configured -> fall back to direct mode
  if (response.status === 404 || response.status === 503) {
    return { handled: false };
  }

  const rawText = await response.text();
  let parsed = null;
  try {
    parsed = JSON.parse(rawText);
  } catch {
    // non-json response
  }

  if (!response.ok || !parsed?.success || !parsed?.text) {
    const errMsg = parsed?.error || rawText;
    throw new Error(formatGeminiError(response.status, errMsg, true));
  }

  return {
    handled: true,
    text: parsed.text,
    model: parsed.model || model,
  };
}

function buildModelCandidates(preferredModel) {
  const candidates = [];
  if (typeof preferredModel === "string" && MODEL_NAME_RE.test(preferredModel)) {
    candidates.push(preferredModel);
  }
  for (const m of FREE_TIER_MODEL_FALLBACKS) {
    if (!candidates.includes(m)) candidates.push(m);
  }
  return candidates;
}

async function generateVideoAnalysis({
  fileUri,
  mimeType,
  prompt,
  systemInstruction,
  model,
  apiKey,
  env,
}) {
  const candidates = buildModelCandidates(model);
  const requestBody = JSON.stringify({
    systemInstruction: {
      parts: [{ text: systemInstruction }],
    },
    contents: [
      {
        role: "user",
        parts: [
          { fileData: { mimeType, fileUri } },
          { text: prompt },
        ],
      },
    ],
  });

  let lastErrorText = "";
  let lastStatus = 0;

  for (const candidateModel of candidates) {
    const endpoint = `${GEMINI_API_ORIGIN}/v1beta/models/${encodeURIComponent(candidateModel)}:generateContent`;

    const res = await fetch(endpoint, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-goog-api-key": apiKey,
        "User-Agent": "aistudio-build",
      },
      body: requestBody,
    });

    if (res.ok) {
      const data = await res.json();
      const outputText = data.candidates?.[0]?.content?.parts
        ?.map((p) => p.text || "")
        .join("")
        .trim();

      if (!outputText) {
        const blockReason =
          data.promptFeedback?.blockReason ||
          data.candidates?.[0]?.finishReason;
        throw new Error(
          blockReason
            ? `پاسخ متنی از مدل دریافت نشد (${blockReason}).`
            : "پاسخ متنی از مدل دریافت نشد."
        );
      }

      return outputText;
    }

    lastStatus = res.status;
    lastErrorText = await res.text();

    if (lastStatus === 404 || lastStatus === 429 || lastStatus === 503) {
      await sleep(800, env);
      continue;
    }
    break;
  }

  throw new Error(formatGeminiError(lastStatus, lastErrorText, false));
}

async function sendToRenderer(payload, env) {
  const response = await rendererFetch(
    `${GEMINI_RENDERER}/render`,
    {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${env.RENDER_TOKEN}`,
      },
      body: JSON.stringify(payload),
    },
    env
  );

  const responseText = await response.text();
  if (!response.ok) {
    throw new Error(
      `Renderer /render returned ${response.status}: ${summarizeWorkerError(responseText)}`
    );
  }

  const result = JSON.parse(responseText);
  if (!result.success || !result.chatUrl) {
    throw new Error(`Invalid /render response: ${responseText}`);
  }

  return result;
}

/*
 * Helpers & Callbacks
 */

function extractRendererChatId(chatUrl) {
  const url = new URL(
    chatUrl.replace("https://gemini-renderer", GEMINI_RENDERER),
    GEMINI_RENDERER
  );

  const parts = url.pathname.split("/").filter(Boolean);

  if (parts.length < 2 || parts[0] !== "chat" || !CHAT_ID_RE.test(parts[1])) {
    throw new Error("Invalid rendered chat URL.");
  }

  return parts[1];
}

function findRhash(urlStr) {
  try {
    const host = new URL(urlStr).hostname.toLowerCase();
    for (const [domain, rhash] of Object.entries(RHASH_MAP)) {
      if (host === domain || host.endsWith(`.${domain}`)) {
        return rhash;
      }
    }
  } catch {
    return null;
  }
  return null;
}

function buildInstantViewUrl(url, rhash) {
  return (
    `https://t.me/iv?url=` +
    `${encodeURIComponent(url)}` +
    `&rhash=${rhash}`
  );
}

export function buildInteractiveViewButton(url, chatType) {
  if (chatType === "private") {
    return {
      text: "📖 مشاهده تعاملی (Mini App)",
      web_app: { url },
    };
  }

  return {
    text: "📖 مشاهده در مرورگر",
    url,
  };
}

export function buildOfflineHtmlButton(rendererChatId) {
  return {
    text: "🌐 فایل HTML آفلاین",
    callback_data: `html:${rendererChatId}`,
  };
}

async function handleCallbackQuery(callbackQuery, env) {
  const callbackId = callbackQuery.id;
  const chatId = callbackQuery.message.chat.id;
  const chatType = callbackQuery.message.chat?.type;
  const messageId = callbackQuery.message.message_id;
  const data = callbackQuery.data || "";

  await answerCallbackQuery(callbackId, env);

  if (data.startsWith("iv:")) {
    await handleInstantViewCallback(data, chatId, chatType, messageId, env);
    return;
  }

  if (data.startsWith("pdf:")) {
    await handlePdfCallback(data, chatId, chatType, messageId, env);
    return;
  }

  if (data.startsWith("html:")) {
    await handleOfflineHtmlCallback(data, chatId, chatType, messageId, env);
  }
}

async function handleInstantViewCallback(data, chatId, chatType, messageId, env) {
  const rendererChatId = data.slice(3).trim();
  if (!CHAT_ID_RE.test(rendererChatId)) {
    await safeEditMessage(chatId, messageId, "❌ شناسه مکالمه نامعتبر است.", env);
    return;
  }

  const publicChatUrl = `${GEMINI_RENDERER}/chat/${rendererChatId}`;
  const ivUrl = buildInstantViewUrl(publicChatUrl, GEMINI_RHASH);

  await safeEditMessage(
    chatId,
    messageId,
    `⚡ <a href="${escapeAttr(ivUrl)}">Instant View</a> | 🔗 <a href="${escapeAttr(publicChatUrl)}">Source</a>`,
    env,
    {
      inline_keyboard: [
        [buildInteractiveViewButton(publicChatUrl, chatType)],
        [buildOfflineHtmlButton(rendererChatId)],
      ],
    }
  );
}

async function handlePdfCallback(data, chatId, chatType, messageId, env) {
  const rendererChatId = data.slice(4).trim();
  if (!CHAT_ID_RE.test(rendererChatId)) {
    await safeEditMessage(chatId, messageId, "❌ شناسه مکالمه نامعتبر است.", env);
    return;
  }

  const publicChatUrl = `${GEMINI_RENDERER}/chat/${rendererChatId}`;

  await safeEditMessage(chatId, messageId, "📄 در حال ساخت PDF...", env);

  try {
    const { pdf, fileName } = await fetchPdf(rendererChatId, env);
    await sendPdf(chatId, fileName, pdf, env);

    await safeEditMessage(
      chatId,
      messageId,
      `✅ فایل PDF آماده و ارسال شد.\n🔗 <a href="${escapeAttr(publicChatUrl)}">Source</a>`,
      env,
      {
        inline_keyboard: [
          [buildInteractiveViewButton(publicChatUrl, chatType)],
          [buildOfflineHtmlButton(rendererChatId)],
        ],
      }
    );
  } catch (error) {
    console.error("PDF error:", error);
    await safeEditMessage(
      chatId,
      messageId,
      `❌ خطا در ساخت PDF:\n\n${escapeHtml(error.message)}`,
      env
    );
  }
}

async function handleOfflineHtmlCallback(data, chatId, chatType, messageId, env) {
  const rendererChatId = data.slice(5).trim();
  if (!CHAT_ID_RE.test(rendererChatId)) {
    await safeEditMessage(chatId, messageId, "❌ شناسه مکالمه نامعتبر است.", env);
    return;
  }

  const publicChatUrl = `${GEMINI_RENDERER}/chat/${rendererChatId}`;

  await safeEditMessage(chatId, messageId, "🌐 در حال ساخت فایل HTML آفلاین...", env);

  try {
    const { htmlBytes, fileName } = await fetchOfflineHtml(rendererChatId, env);
    await sendOfflineHtml(chatId, fileName, htmlBytes, env);

    await safeEditMessage(
      chatId,
      messageId,
      `✅ فایل HTML آفلاین آماده و ارسال شد.\n🔗 <a href="${escapeAttr(publicChatUrl)}">Source</a>`,
      env,
      {
        inline_keyboard: [[buildInteractiveViewButton(publicChatUrl, chatType)]],
      }
    );
  } catch (error) {
    console.error("Offline HTML error:", error);
    await safeEditMessage(
      chatId,
      messageId,
      `❌ خطا در ساخت فایل HTML آفلاین:\n\n${escapeHtml(error.message)}`,
      env
    );
  }
}

function extractFilenameFromHeader(disposition) {
  if (!disposition) return null;

  const utf8Match = disposition.match(/filename\*=UTF-8''([^;]+)/i);
  if (utf8Match && utf8Match[1]) {
    try {
      return decodeURIComponent(utf8Match[1]);
    } catch {
      return utf8Match[1];
    }
  }

  const regularMatch = disposition.match(/filename="?([^";]+)"?/i);
  if (regularMatch && regularMatch[1]) {
    return regularMatch[1].trim();
  }

  return null;
}

function sanitizeFilename(name, fallbackId) {
  if (!name) return `chat-${fallbackId}.pdf`;
  let clean = name.replace(/[/\\?%*:|"<>]/g, "_").trim();
  if (!clean.toLowerCase().endsWith(".pdf")) {
    clean += ".pdf";
  }
  return clean;
}

function sanitizeHtmlFilename(name, fallbackId) {
  if (!name) return `chat-${fallbackId}.html`;
  let clean = name.replace(/[/\\?%*:|"<>]/g, "_").trim();
  if (!clean.toLowerCase().endsWith(".html")) {
    clean += ".html";
  }
  return clean;
}

async function fetchPdf(rendererChatId, env) {
  const pdfUrl = `${GEMINI_RENDERER}/pdf/${rendererChatId}`;
  const response = await rendererFetch(
    pdfUrl,
    {
      method: "GET",
      headers: { Accept: "application/pdf" },
    },
    env
  );

  if (!response.ok) {
    const errorText = await response.text();
    throw new Error(
      `PDF server returned ${response.status}: ${summarizeWorkerError(errorText)}`
    );
  }

  const contentType = response.headers.get("content-type") || "";
  if (!contentType.toLowerCase().includes("application/pdf")) {
    throw new Error(`Unexpected PDF content-type: ${contentType || "unknown"}`);
  }

  const disposition =
    response.headers.get("content-disposition") ||
    response.headers.get("Content-Disposition");

  const customTitle =
    response.headers.get("x-chat-title") ||
    response.headers.get("x-title");

  let fileName = extractFilenameFromHeader(disposition);
  if (!fileName && customTitle) {
    fileName = `${customTitle}.pdf`;
  }

  fileName = sanitizeFilename(fileName, rendererChatId);
  const pdf = await response.arrayBuffer();

  return { pdf, fileName };
}

async function fetchOfflineHtml(rendererChatId, env) {
  const offlineUrl = `${GEMINI_RENDERER}/html/${rendererChatId}`;
  const response = await rendererFetch(
    offlineUrl,
    {
      method: "GET",
      headers: { Accept: "text/html" },
    },
    env
  );

  if (!response.ok) {
    const errorText = await response.text();
    throw new Error(
      `Offline HTML server returned ${response.status}: ${summarizeWorkerError(errorText)}`
    );
  }

  const contentType = response.headers.get("content-type") || "";
  if (!contentType.toLowerCase().includes("text/html")) {
    throw new Error(
      `Unexpected offline HTML content-type: ${contentType || "unknown"}`
    );
  }

  const disposition =
    response.headers.get("content-disposition") ||
    response.headers.get("Content-Disposition");

  let fileName = extractFilenameFromHeader(disposition);
  fileName = sanitizeHtmlFilename(fileName, rendererChatId);
  const htmlBytes = await response.arrayBuffer();

  return { htmlBytes, fileName };
}

async function sendPdf(chatId, fileName, pdf, env) {
  const form = new FormData();
  form.append("chat_id", String(chatId));
  form.append(
    "document",
    new Blob([pdf], { type: "application/pdf" }),
    fileName
  );

  const response = await fetch(
    `https://api.telegram.org/bot${env.BOT_TOKEN}/sendDocument`,
    {
      method: "POST",
      body: form,
    }
  );

  const result = await response.json();
  if (!response.ok || !result.ok) {
    throw new Error(`Telegram sendDocument failed: ${JSON.stringify(result)}`);
  }
}

async function sendOfflineHtml(chatId, fileName, htmlBytes, env) {
  const form = new FormData();
  form.append("chat_id", String(chatId));
  form.append(
    "document",
    new Blob([htmlBytes], { type: "text/html; charset=utf-8" }),
    fileName
  );
  form.append(
    "caption",
    "🌐 فایل HTML — در هر مرورگری باز می‌شود؛ نمایش کامل فرمول‌های ریاضی با کتابخانه MathJax (همراه با نمایش آفلاین)، کپی کد و تغییر تم روشن/تیره."
  );

  const response = await fetch(
    `https://api.telegram.org/bot${env.BOT_TOKEN}/sendDocument`,
    {
      method: "POST",
      body: form,
    }
  );

  const result = await response.json();
  if (!response.ok || !result.ok) {
    throw new Error(`Telegram sendDocument failed: ${JSON.stringify(result)}`);
  }
}

/*
 * Telegram API
 */

function escapeHtml(text) {
  return String(text)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
}

function escapeAttr(text) {
  return escapeHtml(text).replace(/"/g, "&quot;");
}

async function answerCallbackQuery(callbackId, env) {
  await telegramRequest(
    "answerCallbackQuery",
    { callback_query_id: callbackId },
    env
  );
}

async function safeEditMessage(chatId, messageId, text, env, replyMarkup = null) {
  try {
    await telegramRequest(
      "editMessageText",
      {
        chat_id: chatId,
        message_id: messageId,
        text,
        parse_mode: "HTML",
        disable_web_page_preview: false,
        ...(replyMarkup ? { reply_markup: replyMarkup } : {}),
      },
      env
    );
  } catch (error) {
    if (!String(error?.message || "").includes("message is not modified")) {
      console.error("editMessageText error:", error);
    }
  }
}

async function sendMessage(chatId, text, env) {
  return telegramRequest(
    "sendMessage",
    {
      chat_id: chatId,
      text,
      parse_mode: "HTML",
      disable_web_page_preview: false,
    },
    env
  );
}

async function telegramRequest(method, body, env) {
  const response = await fetch(
    `https://api.telegram.org/bot${env.BOT_TOKEN}/${method}`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    }
  );

  if (!response.ok) {
    throw new Error(`Telegram API ${method} failed: HTTP ${response.status}`);
  }

  const result = await response.json();
  if (!result.ok) {
    throw new Error(`Telegram API ${method} failed: ${JSON.stringify(result)}`);
  }

  return result;
}
