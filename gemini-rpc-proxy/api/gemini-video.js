const GEMINI_API_ORIGIN = "https://generativelanguage.googleapis.com";
const MAX_MEDIA_BYTES = 20 * 1024 * 1024;

const BOT_TOKEN_RE = /^\d{6,15}:[A-Za-z0-9_-]{20,80}$/;
const TG_FILE_PATH_RE = /^[A-Za-z0-9_./-]{1,256}$/;
const MIME_TYPE_RE = /^(?:video|audio)\/[a-z0-9.+-]{1,64}$/i;
const MODEL_NAME_RE = /^[a-z0-9][a-z0-9._-]{1,63}$/i;

const FREE_TIER_MODEL_FALLBACKS = [
  "gemini-3.1-flash-lite",
  "gemini-4-hydrogen",
  "gemini-2.5-flash-lite",
  "gemini-2.5-flash",
];

function timingSafeEqual(a, b) {
  if (typeof a !== "string" || typeof b !== "string") return false;
  const enc = new TextEncoder();
  const ba = enc.encode(a);
  const bb = enc.encode(b);
  const len = Math.max(ba.length, bb.length);
  let diff = ba.length ^ bb.length;
  for (let i = 0; i < len; i++) {
    diff |= (ba[i] || 0) ^ (bb[i] || 0);
  }
  return diff === 0;
}

function getHeader(headers, name) {
  if (!headers) return "";
  const lower = name.toLowerCase();
  const val = headers[lower] ?? headers[name];
  if (Array.isArray(val)) return String(val[0] || "").trim();
  return typeof val === "string" ? val.trim() : "";
}

function buildModelCandidates(preferredModel) {
  const candidates = [];
  if (typeof preferredModel === "string") {
    const trimmed = preferredModel.trim();
    if (trimmed && MODEL_NAME_RE.test(trimmed)) {
      candidates.push(trimmed);
    }
  }
  for (const model of FREE_TIER_MODEL_FALLBACKS) {
    if (!candidates.includes(model)) {
      candidates.push(model);
    }
  }
  return candidates;
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function uploadResumableToGemini(fileBuffer, mimeType, displayName, apiKey) {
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
    const error = new Error(
      `Gemini File Upload start failed (${startRes.status}): ${errText}`
    );
    error.statusCode = startRes.status;
    throw error;
  }

  const uploadUrl = startRes.headers.get("x-goog-upload-url");
  if (!uploadUrl || !uploadUrl.startsWith(`${GEMINI_API_ORIGIN}/`)) {
    throw new Error("Gemini File API did not return a valid upload URL.");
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
    const error = new Error(
      `Gemini File Upload finalize failed (${uploadRes.status}): ${errText}`
    );
    error.statusCode = uploadRes.status;
    throw error;
  }

  const json = await uploadRes.json();
  const file = json?.file || json;
  if (!file?.name || !file?.uri) {
    throw new Error("Gemini File API returned an invalid file payload.");
  }
  return file;
}

async function waitForFileActive(file, apiKey) {
  let current = file;
  const maxAttempts = 15;

  for (let i = 0; i < maxAttempts; i++) {
    if (current.state === "ACTIVE") return current;
    if (current.state === "FAILED") {
      const reason = current.error?.message ? `: ${current.error.message}` : "";
      throw new Error(`Gemini file processing failed${reason}`);
    }

    await sleep(Math.min(1200 + i * 350, 3000));

    const checkRes = await fetch(`${GEMINI_API_ORIGIN}/v1beta/${current.name}`, {
      headers: { "x-goog-api-key": apiKey },
    });
    if (checkRes.ok) {
      const data = await checkRes.json();
      current = data?.file || data;
    }
  }

  throw new Error("Timed out waiting for Gemini to process the video file.");
}

async function generateWithFallbackModels({
  fileUri,
  mimeType,
  prompt,
  systemInstruction,
  preferredModel,
  apiKey,
}) {
  const candidates = buildModelCandidates(preferredModel);
  const requestBody = JSON.stringify({
    ...(systemInstruction
      ? { systemInstruction: { parts: [{ text: systemInstruction }] } }
      : {}),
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

  let lastStatus = 502;
  let lastErrorText = "No Gemini models succeeded";

  for (const model of candidates) {
    const endpoint = `${GEMINI_API_ORIGIN}/v1beta/models/${encodeURIComponent(model)}:generateContent`;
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
            ? `Model returned empty output (${blockReason}).`
            : "Model returned empty output."
        );
      }

      return { text: outputText, model };
    }

    lastStatus = res.status;
    lastErrorText = await res.text();

    // Fall back to the next lighter/available model on 404 (not found), 429 (quota), or 503 (overloaded)
    if (lastStatus === 404 || lastStatus === 429 || lastStatus === 503) {
      continue;
    }

    // Non-recoverable error (e.g., 401/403 API key/project denied or 400 invalid input)
    break;
  }

  const error = new Error(
    `Gemini generateContent failed (${lastStatus}): ${lastErrorText.slice(0, 500)}`
  );
  error.statusCode = lastStatus;
  throw error;
}

export default async function handler(req, res) {
  if (req.method !== "POST") {
    return res.status(405).json({
      success: false,
      error: "Method not allowed",
    });
  }

  const expectedRenderToken = process.env.RENDER_TOKEN;
  if (expectedRenderToken) {
    const auth = getHeader(req.headers, "authorization");
    const match = auth.match(/^Bearer\s+(.+)$/i);
    if (!match || !timingSafeEqual(match[1].trim(), expectedRenderToken)) {
      return res.status(401).json({
        success: false,
        error: "Unauthorized",
      });
    }
  }

  let uploadedFileName = null;
  let apiKey = "";

  try {
    const body = req.body || {};
    const tgFilePath =
      typeof body.tgFilePath === "string" ? body.tgFilePath.trim() : "";
    const mimeType =
      typeof body.mimeType === "string" ? body.mimeType.trim() : "";
    const fileName =
      typeof body.fileName === "string" && body.fileName.trim()
        ? body.fileName.trim().slice(0, 120)
        : "video.mp4";
    const prompt = typeof body.prompt === "string" ? body.prompt.trim() : "";
    const systemInstruction =
      typeof body.systemInstruction === "string"
        ? body.systemInstruction.trim()
        : "";
    const preferredModel =
      typeof body.model === "string" ? body.model.trim() : "";

    const botToken = getHeader(req.headers, "x-telegram-bot-token");
    apiKey =
      getHeader(req.headers, "x-goog-api-key") ||
      (process.env.GEMINI_API_KEY || "").trim();

    if (!botToken || !BOT_TOKEN_RE.test(botToken)) {
      return res.status(400).json({
        success: false,
        error: "Valid x-telegram-bot-token header is required",
      });
    }

    if (
      !tgFilePath ||
      tgFilePath.startsWith("/") ||
      tgFilePath.includes("..") ||
      !TG_FILE_PATH_RE.test(tgFilePath)
    ) {
      return res.status(400).json({
        success: false,
        error: "Invalid tgFilePath",
      });
    }

    if (!mimeType || !MIME_TYPE_RE.test(mimeType)) {
      return res.status(400).json({
        success: false,
        error: "Invalid video/audio mimeType",
      });
    }

    if (!prompt) {
      return res.status(400).json({
        success: false,
        error: "prompt is required",
      });
    }

    if (!apiKey) {
      return res.status(400).json({
        success: false,
        error: "x-goog-api-key header is required",
      });
    }

    // 1. Download video/audio directly from Telegram servers (bypasses Vercel's 4.5MB incoming body cap)
    const encodedPath = tgFilePath
      .split("/")
      .map((seg) => encodeURIComponent(seg))
      .join("/");
    const telegramFileUrl = `https://api.telegram.org/file/bot${botToken}/${encodedPath}`;
    const mediaRes = await fetch(telegramFileUrl);

    if (!mediaRes.ok) {
      return res.status(502).json({
        success: false,
        error: `Failed to download file from Telegram (HTTP ${mediaRes.status})`,
      });
    }

    const fileBuffer = await mediaRes.arrayBuffer();
    if (fileBuffer.byteLength > MAX_MEDIA_BYTES) {
      return res.status(413).json({
        success: false,
        error: "File exceeds 20MB limit",
      });
    }

    // 2. Upload to Gemini File API from US Vercel region (iad1)
    const uploaded = await uploadResumableToGemini(
      fileBuffer,
      mimeType,
      fileName,
      apiKey
    );
    uploadedFileName = uploaded.name;

    // 3. Wait for ACTIVE state
    const activeFile = await waitForFileActive(uploaded, apiKey);

    // 4. Generate response with automatic lightweight free-tier model fallback
    const result = await generateWithFallbackModels({
      fileUri: activeFile.uri,
      mimeType: activeFile.mimeType || mimeType,
      prompt,
      systemInstruction,
      preferredModel,
      apiKey,
    });

    return res.status(200).json({
      success: true,
      text: result.text,
      model: result.model,
    });
  } catch (error) {
    const status =
      typeof error?.statusCode === "number" &&
      error.statusCode >= 400 &&
      error.statusCode < 600
        ? error.statusCode
        : 500;
    return res.status(status).json({
      success: false,
      error: error?.message || String(error),
    });
  } finally {
    if (uploadedFileName && apiKey) {
      await fetch(`${GEMINI_API_ORIGIN}/v1beta/${uploadedFileName}`, {
        method: "DELETE",
        headers: { "x-goog-api-key": apiKey },
      }).catch(() => {});
    }
  }
}
