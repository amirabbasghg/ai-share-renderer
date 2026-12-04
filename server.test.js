import test from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import { createAppServer } from "./server.js";

async function startTestServer(options = {}) {
  const { server, env } = createAppServer(options);
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address();
  return {
    server,
    env,
    baseUrl: `http://127.0.0.1:${port}`,
    async close() {
      await new Promise((resolve) => server.close(resolve));
    },
  };
}

test("GET / returns HTML landing page for browsers and 400 usage text for API clients", async () => {
  const app = await startTestServer();
  try {
    const htmlRes = await fetch(`${app.baseUrl}/`, {
      headers: { Accept: "text/html" },
    });
    assert.equal(htmlRes.status, 200);
    const html = await htmlRes.text();
    assert.ok(html.includes("<title>Gemini &amp; ChatGPT Share Renderer</title>"));
    assert.ok(html.includes('name="url"'));
    assert.ok(html.includes("/chat/demo"));
    assert.ok(html.includes("/chat/demo-chatgpt"));

    const apiRes = await fetch(`${app.baseUrl}/`, {
      headers: { Accept: "application/json" },
    });
    assert.equal(apiRes.status, 400);
    const text = await apiRes.text();
    assert.ok(text.includes("Use: /?url="));
  } finally {
    await app.close();
  }
});

test("GET /chat/demo and /chat/demo-chatgpt serve seeded RTL conversations and missing returns 404", async () => {
  const app = await startTestServer();
  try {
    const res = await fetch(`${app.baseUrl}/chat/demo`);
    assert.equal(res.status, 200);
    assert.ok((res.headers.get("content-type") || "").includes("text/html"));
    const html = await res.text();
    assert.ok(html.includes('dir="rtl"'));
    assert.ok(html.includes("Vazirmatn"));
    assert.ok(html.includes("math-display"));
    assert.ok(html.includes("solveQuadratic"));

    const gptRes = await fetch(`${app.baseUrl}/chat/demo-chatgpt`);
    assert.equal(gptRes.status, 200);
    const gptHtml = await gptRes.text();
    assert.ok(gptHtml.includes("🤖 ChatGPT"));
    assert.ok(gptHtml.includes("ChatGPT shared conversation"));

    const missing = await fetch(`${app.baseUrl}/chat/does-not-exist`);
    assert.equal(missing.status, 404);
  } finally {
    await app.close();
  }
});

test("GET /pdf/demo supports ?format=html, browser print toolbar, and 501 for binary PDF API clients", async () => {
  const app = await startTestServer();
  try {
    const htmlRes = await fetch(`${app.baseUrl}/pdf/demo?format=html`);
    assert.equal(htmlRes.status, 200);
    const html = await htmlRes.text();
    assert.ok(html.includes("<math"));
    assert.ok(html.includes("pdf-math-display"));
    assert.ok(html.includes("<base href="));

    const browserPdfRes = await fetch(`${app.baseUrl}/pdf/demo-chatgpt`, {
      headers: { Accept: "text/html" },
    });
    assert.equal(browserPdfRes.status, 200);
    const browserPdfHtml = await browserPdfRes.text();
    assert.ok(browserPdfHtml.includes("Print / Save as PDF"));
    assert.ok(browserPdfHtml.includes("<math"));

    const binaryRes = await fetch(`${app.baseUrl}/pdf/demo`, {
      headers: { Accept: "application/pdf" },
    });
    assert.equal(binaryRes.status, 501);
  } finally {
    await app.close();
  }
});

test("GET /image validates URLs, blocks local/private hosts, and returns 1x1 PNG fallback for placeholders", async () => {
  const app = await startTestServer();
  try {
    const invalidRes = await fetch(`${app.baseUrl}/image?url=not-a-url`);
    assert.equal(invalidRes.status, 400);

    const loopbackRes = await fetch(
      `${app.baseUrl}/image?url=${encodeURIComponent("http://127.0.0.1:3000/health")}`
    );
    assert.equal(loopbackRes.status, 400);

    const metadataRes = await fetch(
      `${app.baseUrl}/image?url=${encodeURIComponent("http://169.254.169.254/latest/meta-data/")}`
    );
    assert.equal(metadataRes.status, 400);

    const placeholderRes = await fetch(
      `${app.baseUrl}/image?url=${encodeURIComponent("http://googleusercontent.com/lmdx_image/12345")}`
    );
    assert.equal(placeholderRes.status, 200);
    assert.equal(placeholderRes.headers.get("content-type"), "image/png");
    const bytes = new Uint8Array(await placeholderRes.arrayBuffer());
    assert.equal(bytes[0], 0x89);
    assert.equal(bytes[1], 0x50);
    assert.equal(bytes[2], 0x4e);
    assert.equal(bytes[3], 0x47);
  } finally {
    await app.close();
  }
});

test("POST /api/gemini-rpc validates HTTP method and shareId", async () => {
  const app = await startTestServer();
  try {
    const getRes = await fetch(`${app.baseUrl}/api/gemini-rpc`);
    assert.equal(getRes.status, 405);

    const badRes = await fetch(`${app.baseUrl}/api/gemini-rpc`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ shareId: "bad" }),
    });
    assert.equal(badRes.status, 400);
    const payload = await badRes.json();
    assert.equal(payload.success, false);
  } finally {
    await app.close();
  }
});

test("POST /api/chatgpt-share validates HTTP method, shareId, and shareType", async () => {
  const app = await startTestServer();
  try {
    const getRes = await fetch(`${app.baseUrl}/api/chatgpt-share`);
    assert.equal(getRes.status, 405);

    const missingIdRes = await fetch(`${app.baseUrl}/api/chatgpt-share`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({}),
    });
    assert.equal(missingIdRes.status, 400);

    const badIdRes = await fetch(`${app.baseUrl}/api/chatgpt-share`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ shareId: "../etc/passwd" }),
    });
    assert.equal(badIdRes.status, 400);

    const badTypeRes = await fetch(`${app.baseUrl}/api/chatgpt-share`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        shareType: "evil",
        shareId: "6b02f5a6-8cc8-83ed-b0d4-83f4b7662d81",
      }),
    });
    assert.equal(badTypeRes.status, 400);
  } finally {
    await app.close();
  }
});

test("GET /?url=... extracts Gemini conversation via RPC proxy, stores HTML in KV, and serves it at chatUrl", async () => {
  const shareId = "abc123XYZ789";
  const mockRpcServer = http.createServer((req, res) => {
    const nestedConversation = [
      [
        null,
        [
          [
            ["conv1", "resp1"],
            null,
            [["Hello Gemini!"]],
            [[[null, ["Hello! Here is $E = mc^2$."]]]],
            [1700000000, 0],
          ],
        ],
        [null, "Mocked Gemini Share"],
        shareId,
      ],
    ];
    const outer = [["wrb.fr", "ujx1Bf", JSON.stringify(nestedConversation)]];
    const body = `)]}'\n\n${JSON.stringify(outer)}\n`;

    res.statusCode = 200;
    res.setHeader("Content-Type", "application/json");
    res.end(JSON.stringify({ success: true, status: 200, location: null, body }));
  });

  await new Promise((resolve) => mockRpcServer.listen(0, "127.0.0.1", resolve));
  const rpcPort = mockRpcServer.address().port;

  const app = await startTestServer({
    rpcProxyUrl: `http://127.0.0.1:${rpcPort}/api/gemini-rpc`,
  });

  try {
    const res = await fetch(
      `${app.baseUrl}/?url=${encodeURIComponent(`https://gemini.google.com/share/${shareId}`)}`
    );
    assert.equal(res.status, 200);
    const json = await res.json();
    assert.equal(json.success, true);
    assert.equal(json.platform, "gemini");
    assert.equal(json.shareId, shareId);
    assert.equal(json.title, "Mocked Gemini Share");
    assert.equal(json.messages.length, 2);
    assert.ok(json.chatUrl.startsWith(`${app.baseUrl}/chat/`));
    assert.ok(json.pdfUrl.startsWith(`${app.baseUrl}/pdf/`));

    const storedRes = await fetch(json.chatUrl);
    assert.equal(storedRes.status, 200);
    const storedHtml = await storedRes.text();
    assert.ok(storedHtml.includes("Mocked Gemini Share"));
    assert.ok(storedHtml.includes("Hello Gemini!"));
  } finally {
    await app.close();
    await new Promise((resolve) => mockRpcServer.close(resolve));
  }
});

test("GET /?url=https://chatgpt.com/share/... extracts ChatGPT conversation for Instant View and PDF", async () => {
  const shareId = "6b02f5a6-8cc8-83ed-b0d4-83f4b7662d81";
  const mockFetch = async (url) => {
    const u = String(url);
    if (u.includes("/api/chatgpt-share")) {
      return new Response(
        JSON.stringify({
          success: true,
          title: "گفتگوی تست چت‌جی‌پی‌تی",
          extractionMethod: "vercel_proxy_backend_json",
          messages: [
            {
              role: "user",
              text: "سلام چت‌جی‌پی‌تی",
              createdAt: "2023-11-14T22:13:30.000Z",
              media: [],
            },
            {
              role: "assistant",
              text: "سلام! فرمول: $a^2 + b^2 = c^2$",
              createdAt: "2023-11-14T22:13:32.000Z",
              media: [],
            },
          ],
          media: [],
        }),
        { status: 200, headers: { "Content-Type": "application/json" } }
      );
    }
    return new Response("Unexpected fetch", { status: 500 });
  };

  const app = await startTestServer({ fetchImpl: mockFetch });

  try {
    const shareUrl = `https://chatgpt.com/share/${shareId}`;
    const res = await fetch(
      `${app.baseUrl}/?url=${encodeURIComponent(shareUrl)}`
    );
    assert.equal(res.status, 200);
    const json = await res.json();
    assert.equal(json.success, true);
    assert.equal(json.platform, "chatgpt");
    assert.equal(json.shareId, shareId);
    assert.equal(json.title, "گفتگوی تست چت‌جی‌پی‌تی");
    assert.equal(json.messages.length, 2);
    assert.ok(!json.messages[1].text.includes("\ue200"));

    const chatRes = await fetch(json.chatUrl);
    assert.equal(chatRes.status, 200);
    const chatHtml = await chatRes.text();
    assert.ok(chatHtml.includes("🤖 ChatGPT"));
    assert.ok(chatHtml.includes("گفتگوی تست چت‌جی‌پی‌تی"));

    const pdfRedirectRes = await fetch(
      `${app.baseUrl}/?url=${encodeURIComponent(shareUrl)}&format=pdf`,
      { redirect: "manual" }
    );
    assert.equal(pdfRedirectRes.status, 302);
    assert.ok((pdfRedirectRes.headers.get("location") || "").startsWith("/pdf/"));
  } finally {
    await app.close();
  }
});

test("POST /render enforces Bearer RENDER_TOKEN and stores rendered turns", async () => {
  const noTokenApp = await startTestServer({ renderToken: "" });
  try {
    const res = await fetch(`${noTokenApp.baseUrl}/render`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ title: "Test", turns: [{ role: "user", text: "Hi" }] }),
    });
    assert.equal(res.status, 503);
  } finally {
    await noTokenApp.close();
  }

  const app = await startTestServer({ renderToken: "secret-test-token" });
  try {
    const unauth = await fetch(`${app.baseUrl}/render`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: "Bearer wrong-token",
      },
      body: JSON.stringify({ title: "Test", turns: [{ role: "user", text: "Hi" }] }),
    });
    assert.equal(unauth.status, 401);

    const okRes = await fetch(`${app.baseUrl}/render`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: "Bearer secret-test-token",
      },
      body: JSON.stringify({
        title: "ترجمه جمله‌به‌جمله ویدیو",
        turns: [
          { role: "user", text: "ترجمه کن" },
          { role: "model", text: "**Hello world**\n\nسلام دنیا" },
        ],
      }),
    });
    assert.equal(okRes.status, 200);
    const json = await okRes.json();
    assert.equal(json.success, true);
    assert.ok(json.chatUrl.startsWith(`${app.baseUrl}/chat/`));

    const htmlRes = await fetch(json.chatUrl);
    assert.equal(htmlRes.status, 200);
    const html = await htmlRes.text();
    assert.ok(html.includes("ترجمه جمله‌به‌جمله ویدیو"));
    assert.ok(html.includes("Hello world"));
  } finally {
    await app.close();
  }
});

test("Telegram bot worker handles ChatGPT share URL inside text and iv:/pdf: callbacks", async () => {
  const { default: botWorker } = await import("./telegram-bot/src/index.js");

  const telegramCalls = [];
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async (url, init) => {
    const urlStr = String(url);
    if (urlStr.startsWith("https://api.telegram.org/botTEST_TOKEN/")) {
      const method = urlStr.split("/").pop();
      const body = init?.body && typeof init.body === "string" ? JSON.parse(init.body) : null;
      telegramCalls.push({ method, body });
      return new Response(
        JSON.stringify({ ok: true, result: { message_id: 99 } }),
        { status: 200, headers: { "Content-Type": "application/json" } }
      );
    }
    return originalFetch(url, init);
  };

  try {
    const fakeEnv = {
      BOT_TOKEN: "TEST_TOKEN",
      GEMINI_RENDERER: {
        async fetch(url) {
          const parsed = new URL(url);
          if (parsed.pathname === "/") {
            const target = parsed.searchParams.get("url");
            assert.equal(
              target,
              "https://chatgpt.com/share/6b02f5a6-8cc8-83ed-b0d4-83f4b7662d81"
            );
            return Response.json({
              success: true,
              platform: "chatgpt",
              title: "ساخت بات پیش‌نمایش",
              chatId: "abcd1234efgh5678",
              chatUrl: "https://gemini-renderer.hsynysydamyrbas.workers.dev/chat/abcd1234efgh5678",
            });
          }
          return new Response("Not Found", { status: 404 });
        },
      },
    };

    const req = new Request("https://bot.example.com/", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        message: {
          chat: { id: 12345 },
          text: "ببین اینو تبدیل کن https://chatgpt.com/share/6b02f5a6-8cc8-83ed-b0d4-83f4b7662d81.",
        },
      }),
    });

    const res = await botWorker.fetch(req, fakeEnv);
    assert.equal(res.status, 200);
    assert.equal(telegramCalls.length, 2);
    assert.equal(telegramCalls[0].method, "sendMessage");
    assert.ok(telegramCalls[0].body.text.includes("ChatGPT"));
    assert.equal(telegramCalls[1].method, "editMessageText");
    assert.ok(telegramCalls[1].body.text.includes("ساخت بات پیش‌نمایش"));
    assert.equal(
      telegramCalls[1].body.reply_markup.inline_keyboard[0][0].callback_data,
      "pdf:abcd1234efgh5678"
    );
    assert.equal(
      telegramCalls[1].body.reply_markup.inline_keyboard[0][1].callback_data,
      "iv:abcd1234efgh5678"
    );

    // Test invalid callback_data guard
    telegramCalls.length = 0;
    const badCbReq = new Request("https://bot.example.com/", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        callback_query: {
          id: "cb1",
          data: "pdf:../../etc/passwd",
          message: { chat: { id: 12345 }, message_id: 99 },
        },
      }),
    });
    await botWorker.fetch(badCbReq, fakeEnv);
    assert.equal(telegramCalls[1].method, "editMessageText");
    assert.ok(telegramCalls[1].body.text.includes("نامعتبر"));
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("POST /api/gemini-video validates method, bot token, file path traversal, mimeType, and API key", async () => {
  const app = await startTestServer({ renderToken: "secret-tok" });
  try {
    const getRes = await fetch(`${app.baseUrl}/api/gemini-video`);
    assert.equal(getRes.status, 405);

    const badTokenRes = await fetch(`${app.baseUrl}/api/gemini-video`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-telegram-bot-token": "not-a-valid-token",
        "x-goog-api-key": "key123",
      },
      body: JSON.stringify({
        tgFilePath: "videos/demo.mp4",
        mimeType: "video/mp4",
        prompt: "summarize",
      }),
    });
    assert.equal(badTokenRes.status, 400);

    const traversalRes = await fetch(`${app.baseUrl}/api/gemini-video`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-telegram-bot-token": "123456789:ABCDEFGHIJKLMNOPQRSTUVWXYZ_1234",
        "x-goog-api-key": "key123",
      },
      body: JSON.stringify({
        tgFilePath: "../../etc/passwd",
        mimeType: "video/mp4",
        prompt: "summarize",
      }),
    });
    assert.equal(traversalRes.status, 400);

    const badMimeRes = await fetch(`${app.baseUrl}/api/gemini-video`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-telegram-bot-token": "123456789:ABCDEFGHIJKLMNOPQRSTUVWXYZ_1234",
        "x-goog-api-key": "key123",
      },
      body: JSON.stringify({
        tgFilePath: "videos/demo.mp4",
        mimeType: "text/html",
        prompt: "summarize",
      }),
    });
    assert.equal(badMimeRes.status, 400);

    // Renderer /gemini-video enforces Bearer RENDER_TOKEN
    const unauthBridgeRes = await fetch(`${app.baseUrl}/gemini-video`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: "Bearer wrong-token",
      },
      body: JSON.stringify({}),
    });
    assert.equal(unauthBridgeRes.status, 401);
  } finally {
    await app.close();
  }
});

test("Telegram bot video workflow uses waitUntil, US Vercel proxy, automatic free-tier model fallback, smart title, /render, and temp file cleanup", async () => {
  const {
    default: botWorker,
    deriveVideoTitle,
    extractMediaInfo,
    resolveGeminiModel,
    resolveVideoPromptConfig,
  } = await import("./telegram-bot/src/index.js");

  // Helper checks
  assert.equal(resolveGeminiModel({}), "gemini-3.1-flash-lite");
  assert.equal(resolveGeminiModel({ GEMINI_MODEL: "gemini-2.5-flash" }), "gemini-2.5-flash");
  assert.equal(resolveGeminiModel({ GEMINI_MODEL: "../bad model" }), "gemini-3.1-flash-lite");

  const defaultCfg = resolveVideoPromptConfig("", {
    DEFAULT_VIDEO_PROMPT: "پرامپت پیش‌فرض سفارشی",
  });
  assert.equal(defaultCfg.isCustomPrompt, false);
  assert.equal(defaultCfg.prompt, "پرامپت پیش‌فرض سفارشی");
  assert.ok(defaultCfg.systemInstruction.includes("bilingual"));

  const customCfg = resolveVideoPromptConfig("این ویدیو را در ۳ نکته خلاصه کن", {});
  assert.equal(customCfg.isCustomPrompt, true);
  assert.equal(customCfg.prompt, "این ویدیو را در ۳ نکته خلاصه کن");
  assert.ok(!customCfg.systemInstruction.includes("bilingual"));

  assert.equal(
    deriveVideoTitle({
      markdown: "# خلاصه آموزش شبکه\n\n- نکته اول",
      caption: "خلاصه کن",
      isCustomPrompt: true,
      media: { kind: "video", fileName: "clip.mp4" },
    }),
    "خلاصه آموزش شبکه"
  );

  assert.equal(
    extractMediaInfo({
      document: {
        file_id: "doc1",
        file_size: 1000,
        mime_type: "application/octet-stream",
        file_name: "lecture.mp4",
      },
    })?.mimeType,
    "video/mp4"
  );

  // Full end-to-end test wired through real local renderer (/gemini-video -> /api/gemini-video) and /render
  const VALID_BOT_TOKEN = "123456789:ABCDEFGHIJKLMNOPQRSTUVWXYZ_1234";
  const renderApp = await startTestServer({ renderToken: "bot-render-secret" });
  const telegramCalls = [];
  const geminiCalls = [];
  const originalFetch = globalThis.fetch;

  globalThis.fetch = async (url, init = {}) => {
    const urlStr = String(url);

    // 1. Telegram Bot API
    if (urlStr.startsWith(`https://api.telegram.org/bot${VALID_BOT_TOKEN}/`)) {
      const method = urlStr.split("/").pop();
      const body =
        init.body && typeof init.body === "string" ? JSON.parse(init.body) : null;
      telegramCalls.push({ method, body });
      if (method === "getFile") {
        return Response.json({ ok: true, result: { file_path: "videos/demo.mp4" } });
      }
      return Response.json({ ok: true, result: { message_id: 555 } });
    }

    // 2. Telegram file download (called by /api/gemini-video on Vercel proxy)
    if (urlStr === `https://api.telegram.org/file/bot${VALID_BOT_TOKEN}/videos/demo.mp4`) {
      geminiCalls.push("tg_download");
      return new Response(new Uint8Array([0x00, 0x00, 0x00, 0x18, 0x66, 0x74, 0x79, 0x70]), {
        status: 200,
        headers: { "Content-Type": "video/mp4" },
      });
    }

    // 3. Gemini Resumable Upload start
    if (urlStr === "https://generativelanguage.googleapis.com/upload/v1beta/files") {
      assert.equal(init.headers["x-goog-api-key"], "TEST_GEMINI_KEY");
      assert.equal(init.headers["X-Goog-Upload-Protocol"], "resumable");
      assert.ok(!urlStr.includes("key="));
      geminiCalls.push("upload_start");
      return new Response("", {
        status: 200,
        headers: {
          "x-goog-upload-url":
            "https://generativelanguage.googleapis.com/upload/v1beta/files?upload_id=abc123",
        },
      });
    }

    // 4. Gemini Resumable Upload finalize
    if (
      urlStr ===
      "https://generativelanguage.googleapis.com/upload/v1beta/files?upload_id=abc123"
    ) {
      assert.equal(init.headers["X-Goog-Upload-Command"], "upload, finalize");
      geminiCalls.push("upload_finalize");
      return Response.json({
        file: {
          name: "files/video123",
          uri: "https://generativelanguage.googleapis.com/v1beta/files/video123",
          mimeType: "video/mp4",
          state: "ACTIVE",
        },
      });
    }

    // 5. Gemini File DELETE cleanup
    if (urlStr === "https://generativelanguage.googleapis.com/v1beta/files/video123") {
      assert.equal(init.headers["x-goog-api-key"], "TEST_GEMINI_KEY");
      if (init.method === "DELETE") {
        geminiCalls.push("delete_file");
        return new Response("", { status: 200 });
      }
      return Response.json({
        name: "files/video123",
        uri: "https://generativelanguage.googleapis.com/v1beta/files/video123",
        mimeType: "video/mp4",
        state: "ACTIVE",
      });
    }

    // 6. Gemini generateContent: simulate 404 on first model -> automatic fallback to next free-tier model
    if (
      urlStr ===
      "https://generativelanguage.googleapis.com/v1beta/models/gemini-3.1-flash-lite:generateContent"
    ) {
      geminiCalls.push("model_3.1_404");
      return new Response("Model not found", { status: 404 });
    }

    if (
      urlStr ===
      "https://generativelanguage.googleapis.com/v1beta/models/gemini-4-hydrogen:generateContent"
    ) {
      assert.equal(init.headers["x-goog-api-key"], "TEST_GEMINI_KEY");
      assert.ok(!urlStr.includes("key="));
      const payload = JSON.parse(init.body);
      geminiCalls.push({
        step: "generate_fallback_ok",
        prompt: payload.contents[0].parts[1].text,
        system: payload.systemInstruction.parts[0].text,
      });
      return Response.json({
        candidates: [
          {
            content: {
              parts: [
                {
                  text: "# خلاصه ویدیوی آموزشی\n\n- نکته کلیدی اول\n- نکته کلیدی دوم",
                },
              ],
            },
          },
        ],
      });
    }

    return originalFetch(url, init);
  };

  try {
    const fakeEnv = {
      BOT_TOKEN: VALID_BOT_TOKEN,
      GEMINI_API_KEY: "TEST_GEMINI_KEY",
      RENDER_TOKEN: "bot-render-secret",
      _sleep: async () => {},
      GEMINI_RENDERER: {
        fetch(url, init) {
          const parsed = new URL(url);
          return originalFetch(`${renderApp.baseUrl}${parsed.pathname}${parsed.search}`, init);
        },
      },
    };

    const waitUntilPromises = [];
    const fakeCtx = {
      waitUntil(p) {
        waitUntilPromises.push(p);
      },
    };

    const videoReq = new Request("https://bot.example.com/", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        message: {
          chat: { id: 777 },
          caption: "این ویدیو را در دو نکته خلاصه کن",
          video: {
            file_id: "vid_file_1",
            file_size: 1024,
            mime_type: "video/mp4",
            file_name: "lesson.mp4",
            duration: 85,
          },
        },
      }),
    });

    const webhookRes = await botWorker.fetch(videoReq, fakeEnv, fakeCtx);
    assert.equal(webhookRes.status, 200);
    assert.equal(waitUntilPromises.length, 1);
    await Promise.all(waitUntilPromises);

    assert.equal(geminiCalls[0], "tg_download");
    assert.equal(geminiCalls[1], "upload_start");
    assert.equal(geminiCalls[2], "upload_finalize");
    assert.equal(geminiCalls[3], "model_3.1_404");
    assert.equal(geminiCalls[4].step, "generate_fallback_ok");
    assert.equal(geminiCalls[4].prompt, "این ویدیو را در دو نکته خلاصه کن");
    assert.ok(!geminiCalls[4].system.includes("bilingual"));
    assert.equal(geminiCalls[5], "delete_file");

    const finalEdit = telegramCalls[telegramCalls.length - 1];
    assert.equal(finalEdit.method, "editMessageText");
    assert.ok(finalEdit.body.text.includes("خلاصه ویدیوی آموزشی"));
    assert.ok(finalEdit.body.text.includes("https://t.me/iv?url="));
    const pdfCallback = finalEdit.body.reply_markup.inline_keyboard[0][0].callback_data;
    assert.ok(pdfCallback.startsWith("pdf:"));

    const storedChatId = pdfCallback.slice(4);
    const renderedHtmlRes = await originalFetch(`${renderApp.baseUrl}/chat/${storedChatId}`);
    assert.equal(renderedHtmlRes.status, 200);
    const renderedHtml = await renderedHtmlRes.text();
    assert.ok(renderedHtml.includes("خلاصه ویدیوی آموزشی"));
    assert.ok(renderedHtml.includes("lesson.mp4"));
    assert.ok(renderedHtml.includes("نکته کلیدی اول"));

    // Oversized (>20MB) guard check
    telegramCalls.length = 0;
    const bigReq = new Request("https://bot.example.com/", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        message: {
          chat: { id: 777 },
          video: {
            file_id: "big_vid",
            file_size: 25 * 1024 * 1024,
            mime_type: "video/mp4",
          },
        },
      }),
    });
    await botWorker.fetch(bigReq, fakeEnv);
    assert.equal(telegramCalls.length, 1);
    assert.ok(telegramCalls[0].body.text.includes("۲۰ مگابایت"));
  } finally {
    globalThis.fetch = originalFetch;
    await renderApp.close();
  }
});

test("GET /chat/demo and POST /render expose Telegram Mini App CSP headers and webAppUrl", async () => {
  const app = await startTestServer({ renderToken: "miniapp-secret" });
  try {
    const chatRes = await fetch(`${app.baseUrl}/chat/demo`);
    assert.equal(chatRes.status, 200);
    const csp = chatRes.headers.get("content-security-policy") || "";
    assert.ok(csp.includes("https://telegram.org"));
    assert.ok(csp.includes("https://cdn.jsdelivr.net"));
    const html = await chatRes.text();
    assert.ok(html.includes("https://telegram.org/js/telegram-web-app.js"));
    assert.ok(html.includes('class="katex" dir="ltr"'));
    assert.ok(html.includes('class="table-wrap"'));
    assert.ok(html.includes('class="code-copy-btn"'));

    const renderRes = await fetch(`${app.baseUrl}/render`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: "Bearer miniapp-secret",
      },
      body: JSON.stringify({
        title: "تست مینی‌اپ",
        turns: [{ role: "model", text: "فرمول \\(x^2 + 1 = 0\\)" }],
      }),
    });
    assert.equal(renderRes.status, 200);
    const json = await renderRes.json();
    assert.equal(json.webAppUrl, json.chatUrl);

    const renderHtmlRes = await fetch(`${app.baseUrl}/render?format=html`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: "Bearer miniapp-secret",
      },
      body: JSON.stringify({
        title: "تست HTML مستقیم",
        turns: [{ role: "model", text: "$$a^2 + b^2 = c^2$$" }],
      }),
    });
    assert.equal(renderHtmlRes.status, 200);
    assert.ok(
      (renderHtmlRes.headers.get("content-security-policy") || "").includes(
        "https://telegram.org"
      )
    );
    const directHtml = await renderHtmlRes.text();
    assert.ok(directHtml.includes("https://telegram.org/js/telegram-web-app.js"));
  } finally {
    await app.close();
  }
});

test("Telegram bot attaches Mini App web_app button in private chats and falls back to url button in groups/channels", async () => {
  const { default: botWorker, buildInteractiveViewButton } = await import(
    "./telegram-bot/src/index.js"
  );

  const sampleUrl = "https://gemini-renderer.hsynysydamyrbas.workers.dev/chat/abcd1234";
  assert.deepEqual(buildInteractiveViewButton(sampleUrl, "private"), {
    text: "📖 مشاهده تعاملی (Mini App)",
    web_app: { url: sampleUrl },
  });
  for (const nonPrivateType of ["group", "supergroup", "channel", undefined]) {
    const btn = buildInteractiveViewButton(sampleUrl, nonPrivateType);
    assert.deepEqual(btn, {
      text: "📖 مشاهده در مرورگر",
      url: sampleUrl,
    });
    assert.equal("web_app" in btn, false);
  }

  const telegramCalls = [];
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async (url, init) => {
    const urlStr = String(url);
    if (urlStr.startsWith("https://api.telegram.org/botTEST_MINIAPP_TOKEN/")) {
      const method = urlStr.split("/").pop();
      const body =
        init?.body && typeof init.body === "string" ? JSON.parse(init.body) : null;
      telegramCalls.push({ method, body });
      return Response.json({ ok: true, result: { message_id: 42 } });
    }
    return originalFetch(url, init);
  };

  try {
    const fakeEnv = {
      BOT_TOKEN: "TEST_MINIAPP_TOKEN",
      GEMINI_RENDERER: {
        async fetch() {
          return Response.json({
            success: true,
            platform: "gemini",
            title: "تست دکمه مینی‌اپ",
            chatId: "mini1234app5678",
            chatUrl:
              "https://gemini-renderer.hsynysydamyrbas.workers.dev/chat/mini1234app5678",
          });
        },
      },
    };

    // 1. Private chat AI share -> web_app Mini App button
    await botWorker.fetch(
      new Request("https://bot.example.com/", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          message: {
            chat: { id: 1001, type: "private" },
            text: "https://gemini.google.com/share/abc12345",
          },
        }),
      }),
      fakeEnv
    );

    const privateEdit = telegramCalls.find((c) => c.method === "editMessageText");
    const privateMiniBtn =
      privateEdit.body.reply_markup.inline_keyboard[1][0];
    assert.deepEqual(privateMiniBtn, {
      text: "📖 مشاهده تعاملی (Mini App)",
      web_app: {
        url: "https://gemini-renderer.hsynysydamyrbas.workers.dev/chat/mini1234app5678",
      },
    });

    // 2. Supergroup chat AI share -> browser url fallback button (no web_app)
    telegramCalls.length = 0;
    await botWorker.fetch(
      new Request("https://bot.example.com/", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          message: {
            chat: { id: -100999, type: "supergroup" },
            text: "https://gemini.google.com/share/abc12345",
          },
        }),
      }),
      fakeEnv
    );

    const groupEdit = telegramCalls.find((c) => c.method === "editMessageText");
    const groupBtn = groupEdit.body.reply_markup.inline_keyboard[1][0];
    assert.deepEqual(groupBtn, {
      text: "📖 مشاهده در مرورگر",
      url: "https://gemini-renderer.hsynysydamyrbas.workers.dev/chat/mini1234app5678",
    });
    assert.equal("web_app" in groupBtn, false);

    // 3. Instant View callback preserves appropriate button per chat type
    telegramCalls.length = 0;
    await botWorker.fetch(
      new Request("https://bot.example.com/", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          callback_query: {
            id: "cb-private",
            data: "iv:mini1234app5678",
            message: { chat: { id: 1001, type: "private" }, message_id: 42 },
          },
        }),
      }),
      fakeEnv
    );
    const ivEdit = telegramCalls.find((c) => c.method === "editMessageText");
    assert.deepEqual(ivEdit.body.reply_markup.inline_keyboard[0][0], {
      text: "📖 مشاهده تعاملی (Mini App)",
      web_app: {
        url: "https://gemini-renderer.hsynysydamyrbas.workers.dev/chat/mini1234app5678",
      },
    });
    assert.deepEqual(ivEdit.body.reply_markup.inline_keyboard[1][0], {
      text: "🌐 فایل HTML آفلاین",
      callback_data: "html:mini1234app5678",
    });
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("GET /html/:id, GET /chat/:id?format=offline, and POST /render?format=offline serve self-contained offline .html attachments", async () => {
  const app = await startTestServer({ renderToken: "offline-secret" });
  try {
    const res = await fetch(`${app.baseUrl}/html/demo`);
    assert.equal(res.status, 200);
    assert.equal(
      (res.headers.get("content-type") || "").toLowerCase(),
      "text/html; charset=utf-8"
    );
    const disposition = res.headers.get("content-disposition") || "";
    assert.ok(disposition.startsWith("attachment;"));
    assert.ok(disposition.includes(".html"));
    const html = await res.text();
    assert.ok(!/<link\b/i.test(html));
    assert.ok(html.includes("mathjax@3/es5/tex-svg.js"));
    assert.ok(html.includes("window.MathJax"));
    assert.ok(html.includes("hydrateMathJax"));
    assert.ok(html.includes('id="theme-toggle"'));
    assert.ok(html.includes('class="code-copy-btn"'));

    // ?format=offline on /chat/:id
    const queryRes = await fetch(`${app.baseUrl}/chat/demo?format=offline`);
    assert.equal(queryRes.status, 200);
    assert.ok((queryRes.headers.get("content-disposition") || "").startsWith("attachment;"));

    // Invalid & missing IDs
    const badRes = await fetch(`${app.baseUrl}/html/../../etc/passwd`);
    assert.equal(badRes.status, 400);
    const missingRes = await fetch(`${app.baseUrl}/html/doesNotExist123`);
    assert.equal(missingRes.status, 404);

    // POST /render returns htmlUrl and supports ?format=offline
    const renderJsonRes = await fetch(`${app.baseUrl}/render`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: "Bearer offline-secret",
      },
      body: JSON.stringify({
        title: "Offline Render Check",
        turns: [{ role: "model", text: "Result: $x^2 + y^2 = r^2$" }],
      }),
    });
    assert.equal(renderJsonRes.status, 200);
    const json = await renderJsonRes.json();
    assert.ok(json.htmlUrl.startsWith(`${app.baseUrl}/html/`));

    const directOfflineRes = await fetch(`${app.baseUrl}/render?format=offline`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: "Bearer offline-secret",
      },
      body: JSON.stringify({
        title: "Direct Offline Export",
        turns: [{ role: "model", text: "Formula: $$E = mc^2$$" }],
      }),
    });
    assert.equal(directOfflineRes.status, 200);
    assert.ok(
      (directOfflineRes.headers.get("content-disposition") || "").includes(
        'filename="Direct-Offline-Export.html"'
      )
    );
    const directHtml = await directOfflineRes.text();
    assert.ok(directHtml.includes("mathjax@3/es5/tex-svg.js"));
    assert.ok(directHtml.includes("data-latex="));
    assert.ok(!directHtml.includes("telegram.org"));
  } finally {
    await app.close();
  }
});

test("Telegram bot handles html:<id> callback by fetching /html/<id> and sending a .html document with Persian offline caption", async () => {
  const { default: botWorker } = await import("./telegram-bot/src/index.js");
  const renderApp = await startTestServer();
  const telegramCalls = [];
  const originalFetch = globalThis.fetch;

  globalThis.fetch = async (url, init = {}) => {
    const urlStr = String(url);
    if (urlStr.startsWith("https://api.telegram.org/botTEST_OFFLINE_TOKEN/")) {
      const method = urlStr.split("/").pop();
      if (method === "sendDocument" && init.body instanceof FormData) {
        const doc = init.body.get("document");
        const caption = init.body.get("caption");
        const chatId = init.body.get("chat_id");
        const docText = await doc.text();
        telegramCalls.push({
          method,
          chatId,
          fileName: doc.name,
          mimeType: doc.type,
          caption,
          docText,
        });
        return Response.json({ ok: true, result: { message_id: 77 } });
      }
      const body =
        init.body && typeof init.body === "string" ? JSON.parse(init.body) : null;
      telegramCalls.push({ method, body });
      return Response.json({ ok: true, result: { message_id: 77 } });
    }
    return originalFetch(url, init);
  };

  try {
    const fakeEnv = {
      BOT_TOKEN: "TEST_OFFLINE_TOKEN",
      GEMINI_RENDERER: {
        fetch(url, init) {
          const parsed = new URL(url);
          return originalFetch(
            `${renderApp.baseUrl}${parsed.pathname}${parsed.search}`,
            init
          );
        },
      },
    };

    const cbReq = new Request("https://bot.example.com/", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        callback_query: {
          id: "cb-html-1",
          data: "html:demo",
          message: { chat: { id: 2002, type: "private" }, message_id: 77 },
        },
      }),
    });

    const res = await botWorker.fetch(cbReq, fakeEnv);
    assert.equal(res.status, 200);

    const docCall = telegramCalls.find((c) => c.method === "sendDocument");
    assert.ok(docCall, "Expected sendDocument call for offline HTML");
    assert.equal(docCall.chatId, "2002");
    assert.ok(docCall.fileName.endsWith(".html"));
    assert.ok(docCall.caption.includes("MathJax"));
    assert.ok(docCall.caption.includes("مرورگر"));
    assert.ok(docCall.docText.includes("mathjax@3/es5/tex-svg.js"));
    assert.ok(docCall.docText.includes('id="theme-toggle"'));
    assert.ok(!docCall.docText.includes("telegram.org"));
    assert.ok(!/<link\b/i.test(docCall.docText));

    const finalEdit = telegramCalls[telegramCalls.length - 1];
    assert.equal(finalEdit.method, "editMessageText");
    assert.ok(finalEdit.body.text.includes("فایل HTML آفلاین"));
    assert.deepEqual(finalEdit.body.reply_markup.inline_keyboard[0][0], {
      text: "📖 مشاهده تعاملی (Mini App)",
      web_app: {
        url: "https://gemini-renderer.hsynysydamyrbas.workers.dev/chat/demo",
      },
    });
  } finally {
    globalThis.fetch = originalFetch;
    await renderApp.close();
  }
});

test("Telegram bot summarizes Cloudflare Error 1102 HTML responses cleanly without dumping raw HTML", async () => {
  const { default: botWorker, summarizeWorkerError } = await import(
    "./telegram-bot/src/index.js"
  );

  const cf1102Html =
    "<!DOCTYPE html><html><head><title>Worker exceeded resource limits | Cloudflare</title></head><body><h1>Error 1102</h1><p>Worker exceeded CPU time limit</p></body></html>";

  const summary = summarizeWorkerError(cf1102Html);
  assert.ok(summary.includes("Error 1102"));
  assert.ok(!summary.includes("<!DOCTYPE"));
  assert.ok(!summary.includes("<html"));

  const telegramCalls = [];
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async (url, init = {}) => {
    const urlStr = String(url);
    if (urlStr.startsWith("https://api.telegram.org/botTEST_1102_TOKEN/")) {
      const method = urlStr.split("/").pop();
      const body =
        init.body && typeof init.body === "string" ? JSON.parse(init.body) : null;
      telegramCalls.push({ method, body });
      return Response.json({ ok: true, result: { message_id: 88 } });
    }
    return originalFetch(url, init);
  };

  try {
    const fakeEnv = {
      BOT_TOKEN: "TEST_1102_TOKEN",
      GEMINI_RENDERER: {
        async fetch() {
          return new Response(cf1102Html, {
            status: 500,
            headers: { "Content-Type": "text/html" },
          });
        },
      },
    };

    const res = await botWorker.fetch(
      new Request("https://bot.example.com/", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          message: {
            chat: { id: 3003, type: "private" },
            text: "https://share.gemini.google/JmIVVD3rXAaD",
          },
        }),
      }),
      fakeEnv
    );

    assert.equal(res.status, 200);
    const errorEdit = telegramCalls.find((c) => c.method === "editMessageText");
    assert.ok(errorEdit);
    assert.ok(errorEdit.body.text.includes("Error 1102"));
    assert.ok(!errorEdit.body.text.includes("<!DOCTYPE"));
    assert.ok(!errorEdit.body.text.includes("<html>"));
  } finally {
    globalThis.fetch = originalFetch;
  }
});





