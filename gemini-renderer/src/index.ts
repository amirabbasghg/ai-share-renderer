// TypeScript worker entrypoint delegating renderer routes (including /html/:id offline export)
import rendererWorker from "./index.js";

interface Env {
  BROWSER?: { launch?: () => Promise<any> };
  GEMINI_CHATS?: {
    get: (key: string) => Promise<string | null>;
    put: (key: string, value: string) => Promise<void>;
  };
  RENDER_TOKEN?: string;
}

export default {
  async fetch(
    request: Request,
    env: Env,
  ): Promise<Response> {
    const requestUrl = new URL(request.url);

    if (
      requestUrl.pathname.startsWith("/html/") ||
      requestUrl.pathname.startsWith("/chat/") ||
      requestUrl.pathname.startsWith("/pdf/") ||
      requestUrl.pathname === "/render" ||
      requestUrl.pathname === "/image" ||
      requestUrl.pathname === "/gemini-video" ||
      requestUrl.searchParams.get("format") === "offline"
    ) {
      return rendererWorker.fetch(request, env);
    }

    const targetUrl = requestUrl.searchParams.get("url");

    if (!targetUrl) {
      return new Response(
        "Use: /?url=https://share.gemini.google/...",
        {
          status: 400,
        },
      );
    }

    let browser: any;

    try {
      if (!env?.BROWSER?.launch) {
        return Response.json(
          {
            success: false,
            error: "Cloudflare Browser Rendering is unavailable in Node.js runtime.",
          },
          { status: 501 },
        );
      }

      browser = await env.BROWSER.launch();

      const page = await browser.newPage();

      console.log("Opening Gemini URL...");

      await page.goto(targetUrl, {
        waitUntil: "domcontentloaded",
        timeout: 30000,
      });

      console.log("Page loaded.");

      // کمی صبر برای اینکه JavaScript صفحه اجرا شود
      await new Promise((resolve) =>
        setTimeout(resolve, 3000),
      );

      const html = await page.content();

      const text = await page.$eval(
        "body",
        (element) => element.textContent ?? "",
      );

      return Response.json({
        success: true,
        finalUrl: page.url(),
        title: await page.title(),
        text,
        html,
      });

    } catch (error) {
      console.error(error);

      return Response.json(
        {
          success: false,
          error:
            error instanceof Error
              ? error.message
              : String(error),
        },
        {
          status: 500,
        },
      );

    } finally {
      if (browser) {
        console.log("Closing browser...");

        await browser.close();

        console.log("Browser closed.");
      }
    }
  },
} satisfies ExportedHandler<Env>;