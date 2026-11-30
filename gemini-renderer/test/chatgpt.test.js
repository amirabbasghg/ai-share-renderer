import test from "node:test";
import assert from "node:assert/strict";
import {
  isChatGptShareUrl,
  resolveChatGptShare,
} from "../src/chatgpt/resolveShare.js";
import {
  cleanChatGptText,
  extractMessagesFromLegacyPayload,
  parseTurboStreamHtml,
} from "../src/chatgpt/parse.js";
import {
  extractChatGpt,
  resolveChatGptProxyUrl,
} from "../src/chatgpt/extract.js";
import { renderConversationHtml } from "../src/rendering/conversation.js";
import { handlePdf } from "../src/routes/pdf.js";
import {
  closeBrowserSafely,
  launchCloudflareBrowser,
} from "../src/utils/browser.js";

function encodeTurboStreamHtml(data) {
  const pool = [];
  function add(value) {
    const idx = pool.length;
    pool.push(null);
    if (value && typeof value === "object" && !Array.isArray(value)) {
      const encoded = {};
      for (const [key, child] of Object.entries(value)) {
        const keyIdx = add(String(key));
        const childIdx = add(child);
        encoded[`_${keyIdx}`] = childIdx;
      }
      pool[idx] = encoded;
      return idx;
    }
    if (Array.isArray(value)) {
      pool[idx] = value.map((child) => add(child));
      return idx;
    }
    pool[idx] = value;
    return idx;
  }

  add(data);
  const encoded = JSON.stringify(JSON.stringify(pool));
  return `<script>window.__reactRouterContext.streamController.enqueue(${encoded});</script>`;
}

test("isChatGptShareUrl & resolveChatGptShare validate hosts, paths, and share IDs", () => {
  assert.equal(
    isChatGptShareUrl("https://chatgpt.com/share/6b02f5a6-8cc8-83ed-b0d4-83f4b7662d81"),
    true
  );
  assert.equal(
    isChatGptShareUrl("https://chat.openai.com/share/6b02f5a6-8cc8-83ed-b0d4-83f4b7662d81"),
    true
  );
  assert.equal(
    isChatGptShareUrl("https://chatgpt.com/s/t_69b1f761e57c81919921439ae31c0a40"),
    true
  );
  assert.equal(isChatGptShareUrl("https://chatgpt.com/c/12345678"), false);
  assert.equal(isChatGptShareUrl("https://gemini.google.com/share/abc12345"), false);
  assert.equal(isChatGptShareUrl("javascript:alert(1)"), false);

  const resolved = resolveChatGptShare(
    "https://chat.openai.com/share/6b02f5a6-8cc8-83ed-b0d4-83f4b7662d81"
  );
  assert.equal(resolved.platform, "chatgpt");
  assert.equal(resolved.shareType, "share");
  assert.equal(resolved.shareId, "6b02f5a6-8cc8-83ed-b0d4-83f4b7662d81");
  assert.equal(
    resolved.canonicalUrl,
    "https://chatgpt.com/share/6b02f5a6-8cc8-83ed-b0d4-83f4b7662d81"
  );

  assert.throws(() => resolveChatGptShare("https://chatgpt.com/share/bad"));
});

test("cleanChatGptText decodes entity/url markers and strips cite markers", () => {
  const input =
    'سلام \ue200entity\ue202["people","Alice"]\ue201 لینک: \ue200url\ue202GitHub\ue202https://github.com/wuaishare/sharextract\ue201 \ue200cite\ue202turn0search0\ue202turn0search1\ue201';
  assert.equal(
    cleanChatGptText(input),
    "سلام Alice لینک: [GitHub](https://github.com/wuaishare/sharextract)"
  );
});

test("parseTurboStreamHtml hydrates React Router turbo-stream and filters non-dialogue nodes", () => {
  const html = encodeTurboStreamHtml({
    title: "ساخت بات پیش‌نمایش",
    linear_conversation: [
      {
        message: {
          author: { role: "system" },
          content: { content_type: "text", parts: ["internal system prompt"] },
        },
      },
      {
        message: {
          author: { role: "user" },
          recipient: "all",
          content: { content_type: "text", parts: ["سلام چت‌جی‌پی‌تی"] },
          create_time: 1700000001,
        },
      },
      {
        message: {
          author: { role: "assistant" },
          recipient: "web.run",
          content: { content_type: "text", parts: ['{"search_query":"test"}'] },
        },
      },
      {
        message: {
          author: { role: "assistant" },
          recipient: "all",
          content: { content_type: "thoughts", parts: ["secret thinking"] },
        },
      },
      {
        message: {
          author: { role: "assistant" },
          recipient: "all",
          content: {
            content_type: "text",
            parts: ["سلام! پاسخ نهایی اینجاست.\ue200cite\ue202turn0search0\ue201"],
          },
          create_time: 1700000002,
        },
      },
    ],
  });

  const parsed = parseTurboStreamHtml(html);
  assert.ok(parsed);
  assert.equal(parsed.title, "ساخت بات پیش‌نمایش");
  assert.equal(parsed.messages.length, 2);
  assert.equal(parsed.messages[0].role, "user");
  assert.equal(parsed.messages[0].text, "سلام چت‌جی‌پی‌تی");
  assert.equal(parsed.messages[1].role, "assistant");
  assert.equal(parsed.messages[1].text, "سلام! پاسخ نهایی اینجاست.");
});

test("extractMessagesFromLegacyPayload traverses mapping parent chain in order", () => {
  const messages = extractMessagesFromLegacyPayload({
    title: "Legacy Share",
    current_node: "node2",
    mapping: {
      node1: {
        id: "node1",
        parent: null,
        message: {
          author: { role: "user" },
          content: { content_type: "text", parts: ["First"] },
          create_time: 100,
        },
      },
      node2: {
        id: "node2",
        parent: "node1",
        message: {
          author: { role: "assistant" },
          content: { content_type: "text", parts: ["Second"] },
          create_time: 200,
        },
      },
    },
  });

  assert.equal(messages.length, 2);
  assert.equal(messages[0].text, "First");
  assert.equal(messages[1].text, "Second");
});

test("extractChatGpt falls back to turbo-stream HTML when backend JSON fails", async () => {
  const html = encodeTurboStreamHtml({
    title: "Fallback Share",
    messages: [
      {
        author: { role: "user" },
        content: { content_type: "text", parts: ["Question"] },
      },
      {
        author: { role: "assistant" },
        content: { content_type: "text", parts: ["Answer"] },
      },
    ],
  });

  const mockFetch = async (url) => {
    if (String(url).includes("/backend-api/share/")) {
      return new Response("Not Found", { status: 404 });
    }
    return new Response(html, {
      status: 200,
      headers: { "Content-Type": "text/html; charset=utf-8" },
    });
  };

  const result = await extractChatGpt(
    "https://chatgpt.com/share/6b02f5a6-8cc8-83ed-b0d4-83f4b7662d81",
    { fetchImpl: mockFetch }
  );

  assert.equal(result.platform, "chatgpt");
  assert.equal(result.extractionMethod, "first_party_embedded_turbo_stream");
  assert.equal(result.title, "Fallback Share");
  assert.equal(result.messages.length, 2);

  const rendered = renderConversationHtml(result);
  assert.ok(rendered.includes("🤖 ChatGPT"));
  assert.ok(rendered.includes("ChatGPT shared conversation"));
});

test("resolveChatGptProxyUrl prefers CHATGPT_PROXY and auto-derives from GEMINI_RPC_PROXY", () => {
  assert.equal(
    resolveChatGptProxyUrl({
      GEMINI_RPC_PROXY: "https://my-proxy.vercel.app/api/gemini-rpc",
    }),
    "https://my-proxy.vercel.app/api/chatgpt-share"
  );

  assert.equal(
    resolveChatGptProxyUrl({
      GEMINI_RPC_PROXY: "https://my-proxy.vercel.app/api/gemini-rpc",
      CHATGPT_PROXY: "https://custom.example.com/chatgpt",
    }),
    "https://custom.example.com/chatgpt"
  );

  assert.equal(resolveChatGptProxyUrl({}), null);
  assert.equal(resolveChatGptProxyUrl({ GEMINI_RPC_PROXY: "not-a-url" }), null);
});

test("extractChatGpt uses proxy first and falls back to direct route when proxy fails", async () => {
  const shareUrl = "https://chatgpt.com/share/6b02f5a6-8cc8-83ed-b0d4-83f4b7662d81";
  const calls = [];

  const proxySuccessFetch = async (url, init) => {
    calls.push({ url: String(url), method: init?.method });
    assert.equal(String(url), "https://my-proxy.vercel.app/api/chatgpt-share");
    assert.equal(init?.method, "POST");
    return Response.json({
      success: true,
      title: "Proxy Title",
      extractionMethod: "vercel_proxy_backend_json",
      messages: [
        { role: "user", text: "Hello from proxy", createdAt: null, media: [] },
        { role: "assistant", text: "Reply from proxy", createdAt: null, media: [] },
      ],
      media: [],
    });
  };

  const viaProxy = await extractChatGpt(shareUrl, {
    GEMINI_RPC_PROXY: "https://my-proxy.vercel.app/api/gemini-rpc",
    fetchImpl: proxySuccessFetch,
  });
  assert.equal(viaProxy.extractionMethod, "vercel_proxy_backend_json");
  assert.equal(viaProxy.title, "Proxy Title");
  assert.equal(viaProxy.messages.length, 2);
  assert.equal(calls.length, 1);

  const fallbackFetch = async (url) => {
    const u = String(url);
    if (u.includes("/api/chatgpt-share")) {
      return new Response("Not Found", { status: 404 });
    }
    if (u.includes("/backend-api/share/")) {
      return Response.json({
        title: "Direct Fallback",
        linear_conversation: [
          {
            message: {
              author: { role: "user" },
              content: { content_type: "text", parts: ["Direct Q"] },
            },
          },
          {
            message: {
              author: { role: "assistant" },
              content: { content_type: "text", parts: ["Direct A"] },
            },
          },
        ],
      });
    }
    return new Response("Forbidden", { status: 403 });
  };

  const viaDirect = await extractChatGpt(shareUrl, {
    GEMINI_RPC_PROXY: "https://my-proxy.vercel.app/api/gemini-rpc",
    fetchImpl: fallbackFetch,
  });
  assert.equal(viaDirect.extractionMethod, "first_party_backend_json");
  assert.equal(viaDirect.title, "Direct Fallback");
});

test("extractChatGpt falls back to browser launcher when direct fetch returns 403", async () => {
  const html = encodeTurboStreamHtml({
    title: "Browser Extracted",
    messages: [
      {
        author: { role: "user" },
        content: { content_type: "text", parts: ["Browser Q"] },
      },
      {
        author: { role: "assistant" },
        content: { content_type: "text", parts: ["Browser A"] },
      },
    ],
  });

  let closed = false;
  const launchBrowser = async () => ({
    async newPage() {
      return {
        async setUserAgent() {},
        async goto() {},
        async content() {
          return html;
        },
        url() {
          return "https://chatgpt.com/share/6b02f5a6-8cc8-83ed-b0d4-83f4b7662d81";
        },
      };
    },
    async close() {
      closed = true;
    },
  });

  const result = await extractChatGpt(
    "https://chatgpt.com/share/6b02f5a6-8cc8-83ed-b0d4-83f4b7662d81",
    {
      fetchImpl: async () => new Response("Forbidden", { status: 403 }),
      launchBrowser,
    }
  );

  assert.equal(result.extractionMethod, "browser_embedded_turbo_stream");
  assert.equal(result.title, "Browser Extracted");
  assert.equal(result.messages.length, 2);
  assert.equal(closed, true);
});

test("launchCloudflareBrowser never calls env.BROWSER.launch() on Cloudflare RPC Proxy bindings", async () => {
  let proxyLaunchCalled = false;
  // Simulates Cloudflare Workers Fetcher/RpcStub Proxy where any property access returns a function
  const cfRpcProxyBinding = new Proxy(
    {},
    {
      get(_, prop) {
        return () => {
          if (prop === "launch") proxyLaunchCalled = true;
          return {};
        };
      },
    }
  );

  // Without @cloudflare/puppeteer installed in local Node.js, launchCloudflareBrowser
  // must attempt to import @cloudflare/puppeteer and NEVER invoke cfRpcProxyBinding.launch()
  await assert.rejects(() => launchCloudflareBrowser({ BROWSER: cfRpcProxyBinding }));
  assert.equal(proxyLaunchCalled, false);

  // closeBrowserSafely must never throw even if browser lacks a .close() method
  await closeBrowserSafely({});
  await closeBrowserSafely(null);
});

test("handlePdf generates PDF response and safely cleans up browser without throwing close errors", async () => {
  const sampleHtml =
    '<!doctype html><html><head><title>ساخت بات پیش‌نمایش</title></head><body><p>سلام</p></body></html>';
  let closed = false;
  const fakePdfBytes = new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x2d]);

  const env = {
    GEMINI_CHATS: {
      async get(id) {
        return id === "abc123" ? sampleHtml : null;
      },
    },
    BROWSER: {},
    async launchBrowser() {
      return {
        async newPage() {
          return {
            async setContent() {},
            async evaluate() {},
            async pdf() {
              return fakePdfBytes;
            },
          };
        },
        async close() {
          closed = true;
        },
      };
    },
  };

  const url = new URL("https://example.workers.dev/pdf/abc123");
  const res = await handlePdf(url, env, new Request(url));
  assert.equal(res.status, 200);
  assert.equal(res.headers.get("content-type"), "application/pdf");
  assert.ok((res.headers.get("content-disposition") || "").includes("filename*=UTF-8''"));
  assert.equal(closed, true);

  // If browser launch returns a malformed object without .close(), handlePdf returns clean 500 instead of throwing
  const brokenRes = await handlePdf(
    url,
    {
      GEMINI_CHATS: env.GEMINI_CHATS,
      BROWSER: {},
      async launchBrowser() {
        return { notABrowser: true };
      },
    },
    new Request(url)
  );
  assert.equal(brokenRes.status, 500);
  const errText = await brokenRes.text();
  assert.ok(errText.includes("PDF generation failed:"));
  assert.ok(!errText.includes("browser.close is not a function"));
});


