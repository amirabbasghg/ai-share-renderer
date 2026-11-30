function timingSafeStringEqual(a, b) {
  if (typeof a !== "string" || typeof b !== "string") {
    return false;
  }
  const encoder = new TextEncoder();
  const bytesA = encoder.encode(a);
  const bytesB = encoder.encode(b);
  const maxLen = Math.max(bytesA.length, bytesB.length);
  let diff = bytesA.length ^ bytesB.length;
  for (let i = 0; i < maxLen; i++) {
    diff |= (bytesA[i] || 0) ^ (bytesB[i] || 0);
  }
  return diff === 0;
}

export function resolveGeminiVideoProxyUrl(env) {
  const explicit =
    typeof env?.GEMINI_VIDEO_PROXY === "string"
      ? env.GEMINI_VIDEO_PROXY.trim()
      : "";
  if (explicit) {
    try {
      const parsed = new URL(explicit);
      if (parsed.protocol === "https:" || parsed.protocol === "http:") {
        return parsed.toString();
      }
    } catch {
      // ignore invalid GEMINI_VIDEO_PROXY
    }
  }

  const rpcProxy =
    typeof env?.GEMINI_RPC_PROXY === "string" ? env.GEMINI_RPC_PROXY.trim() : "";
  if (rpcProxy) {
    try {
      const parsed = new URL(rpcProxy);
      if (parsed.protocol === "https:" || parsed.protocol === "http:") {
        return new URL("/api/gemini-video", parsed.origin).toString();
      }
    } catch {
      // ignore invalid GEMINI_RPC_PROXY
    }
  }

  return null;
}

export async function handleGeminiVideo(request, env) {
  if (request.method !== "POST") {
    return Response.json(
      { success: false, error: "Method not allowed" },
      { status: 405 }
    );
  }

  const expectedToken = env?.RENDER_TOKEN;
  if (!expectedToken || typeof expectedToken !== "string") {
    return Response.json(
      { success: false, error: "RENDER_TOKEN is not configured on the renderer." },
      { status: 503 }
    );
  }

  const authHeader = request.headers.get("Authorization") || "";
  const match = authHeader.match(/^Bearer\s+(.+)$/i);
  if (!match || !timingSafeStringEqual(match[1].trim(), expectedToken)) {
    return Response.json(
      { success: false, error: "Unauthorized" },
      { status: 401 }
    );
  }

  const proxyUrl = resolveGeminiVideoProxyUrl(env);
  if (!proxyUrl) {
    return Response.json(
      {
        success: false,
        error: "GEMINI_RPC_PROXY or GEMINI_VIDEO_PROXY is not configured.",
      },
      { status: 503 }
    );
  }

  const fetchImpl = typeof env?.fetchImpl === "function" ? env.fetchImpl : fetch;
  const bodyText = await request.text();

  const forwardHeaders = {
    "Content-Type": "application/json",
    Accept: "application/json",
  };
  const apiKey = request.headers.get("x-goog-api-key");
  const botToken = request.headers.get("x-telegram-bot-token");
  if (apiKey) forwardHeaders["x-goog-api-key"] = apiKey;
  if (botToken) forwardHeaders["x-telegram-bot-token"] = botToken;
  if (expectedToken) forwardHeaders["Authorization"] = `Bearer ${expectedToken}`;

  const upstream = await fetchImpl(proxyUrl, {
    method: "POST",
    headers: forwardHeaders,
    body: bodyText,
  });

  const responseText = await upstream.text();
  return new Response(responseText, {
    status: upstream.status,
    headers: {
      "Content-Type":
        upstream.headers.get("Content-Type") || "application/json; charset=UTF-8",
    },
  });
}
